import type { Prisma, PrismaClient } from "../../generated/prisma/client";
import { slugify } from "../../domain/monster";
import type { DuplicateResolution } from "./candidate-importer";
import { normalizedMonsterName } from "./monster-data";
import {
  candidateClassSchema,
  candidateFeatSchema,
  type CandidateClassData,
  type CandidateFeatData,
} from "./schemas";
import {
  assertCanApprove,
  isBulkImportable,
  legacyIssueBuckets,
  resolveClassFeatureLevels,
  validateClassCandidate,
  validateFeatCandidateData,
} from "./validation";

type DatabaseClient = PrismaClient;
type CandidateSubclass = Extract<
  CandidateClassData,
  { candidateKind: "CLASS" }
>["subclasses"][number];

const importMethod = (method: "NATIVE" | "OCR" | "HYBRID") =>
  method === "OCR"
    ? ("PRIVATE_PDF_OCR" as const)
    : method === "HYBRID"
      ? ("PRIVATE_PDF_HYBRID" as const)
      : ("PRIVATE_PDF_NATIVE" as const);

const sourceReference = (title: string, start: number, end: number) =>
  `${title} · ${end > start ? `pp. ${start}–${end}` : `p. ${start}`}`;

async function uniqueSlug(
  transaction: Prisma.TransactionClient,
  kind: "class" | "subclass" | "feat",
  name: string,
) {
  const base = slugify(name) || kind;
  let value = base;
  let suffix = 2;
  const exists = async () => {
    if (kind === "class")
      return transaction.characterClass.findUnique({
        where: { slug: value },
        select: { id: true },
      });
    if (kind === "subclass")
      return transaction.subclass.findUnique({ where: { slug: value }, select: { id: true } });
    return transaction.feat.findUnique({ where: { slug: value }, select: { id: true } });
  };
  while (await exists()) value = `${base}-${suffix++}`;
  return value;
}

async function refreshJob(
  transaction: Prisma.TransactionClient,
  jobId: string,
  kind: "CLASS" | "FEAT",
) {
  const activeStatuses = ["DETECTED", "PARSED", "NEEDS_REVIEW", "APPROVED"] as const;
  const [importedCandidates, pending] =
    kind === "CLASS"
      ? await Promise.all([
          transaction.classImportCandidate.count({
            where: { importJobId: jobId, status: "IMPORTED" },
          }),
          transaction.classImportCandidate.count({
            where: { importJobId: jobId, status: { in: [...activeStatuses] } },
          }),
        ])
      : await Promise.all([
          transaction.featImportCandidate.count({
            where: { importJobId: jobId, status: "IMPORTED" },
          }),
          transaction.featImportCandidate.count({
            where: { importJobId: jobId, status: { in: [...activeStatuses] } },
          }),
        ]);
  await transaction.importJob.update({
    where: { id: jobId },
    data: {
      importedCandidates,
      status: pending ? "REVIEW_REQUIRED" : "COMPLETED",
      completedAt: pending ? undefined : new Date(),
    },
  });
}

async function createSubclass(
  transaction: Prisma.TransactionClient,
  input: CandidateSubclass,
  classId: string,
  book: { id: string; ruleset: "DND_5E_2014" | "DND_5E_2024" | "OTHER"; title: string },
  documentId: string,
  method: ReturnType<typeof importMethod>,
) {
  const reference = sourceReference(book.title, input.pageStart, input.pageEnd);
  const subclass = await transaction.subclass.create({
    data: {
      classId,
      slug: await uniqueSlug(transaction, "subclass", input.name),
      normalizedName: normalizedMonsterName(input.name),
      name: input.name,
      description: input.description,
      sourceType: "PRIVATE_PDF",
      sourceReference: reference,
      ruleset: book.ruleset,
    },
  });
  const includedFeatures = input.features.filter((feature) => !feature.excluded);
  if (includedFeatures.length) {
    await transaction.subclassFeature.createMany({
      data: includedFeatures.map((feature, index) => ({
        subclassId: subclass.id,
        name: feature.name,
        level: feature.level!,
        description: feature.description,
        order: index,
        sourceDocumentId: documentId,
        pageStart: feature.pageStart,
        pageEnd: feature.pageEnd,
      })),
    });
  }
  await transaction.subclassSource.create({
    data: {
      subclassId: subclass.id,
      sourceBookId: book.id,
      sourceDocumentId: documentId,
      pageStart: input.pageStart,
      pageEnd: input.pageEnd,
      ruleset: book.ruleset,
      importMethod: method,
    },
  });
  return subclass;
}

export async function importClassCandidate(
  client: DatabaseClient,
  candidateId: string,
  parsedData?: CandidateClassData,
  resolution?: DuplicateResolution,
  selectedParentClassId?: string,
) {
  return client.$transaction(async (transaction) => {
    const candidate = await transaction.classImportCandidate.findUnique({
      where: { id: candidateId },
      include: {
        duplicateClass: true,
        duplicateSubclass: true,
        matchedParentClass: true,
        importJob: { include: { sourceDocument: { include: { sourceBook: true } } } },
      },
    });
    if (!candidate) throw new Error("Class import candidate not found.");
    if (["IMPORTED", "REJECTED", "FAILED"].includes(candidate.status))
      throw new Error("This candidate has already been resolved.");
    if ((candidate.duplicateClassId || candidate.duplicateSubclassId) && !resolution)
      throw new Error("Choose how to resolve the possible duplicate.");
    if (resolution === "SKIP") {
      await transaction.classImportCandidate.update({
        where: { id: candidate.id },
        data: { status: "REJECTED" },
      });
      await refreshJob(transaction, candidate.importJobId, "CLASS");
      return { jobId: candidate.importJobId, entityId: null };
    }
    const book = candidate.importJob.sourceDocument.sourceBook;
    if (!book) throw new Error("The candidate source book no longer exists.");
    const data = resolveClassFeatureLevels(
      parsedData ?? candidateClassSchema.parse(candidate.reviewedData ?? candidate.parsedData),
    );
    const validation = validateClassCandidate(data, {
      ruleset: book.ruleset,
      privateImport: true,
      sourceBookId: book.id,
      sourceDocumentId: candidate.importJob.sourceDocument.id,
      sourcePageStart: candidate.sourcePageStart,
      sourcePageEnd: candidate.sourcePageEnd,
      sourcePageCount: candidate.importJob.sourceDocument.pageCount,
      duplicate: Boolean(candidate.duplicateClassId || candidate.duplicateSubclassId),
      parentEntityResolved:
        data.candidateKind === "CLASS" ||
        Boolean(selectedParentClassId || candidate.matchedParentClassId),
    });
    assertCanApprove(validation);
    const legacy = legacyIssueBuckets(validation);
    const documentId = candidate.importJob.sourceDocument.id;
    const method = importMethod(candidate.extractionMethod);
    let importedClassId: string | undefined;
    let importedSubclassId: string | undefined;

    if (data.candidateKind === "SUBCLASS") {
      const parentId = selectedParentClassId || candidate.matchedParentClassId;
      if (!parentId) throw new Error("Select a parent class before importing this subclass.");
      const parent = await transaction.characterClass.findUnique({ where: { id: parentId } });
      if (!parent || parent.ruleset !== book.ruleset)
        throw new Error("The selected parent class does not exist in this ruleset.");
      if (candidate.duplicateSubclass && resolution === "ADD_SOURCE") {
        importedSubclassId = candidate.duplicateSubclass.id;
        const source = {
          subclassId: importedSubclassId,
          sourceBookId: book.id,
          sourceDocumentId: documentId,
          pageStart: candidate.sourcePageStart,
          pageEnd: candidate.sourcePageEnd,
          ruleset: book.ruleset,
          importMethod: method,
        };
        if (!(await transaction.subclassSource.findFirst({ where: source, select: { id: true } })))
          await transaction.subclassSource.create({ data: source });
      } else {
        if (candidate.duplicateSubclass && resolution === "REPLACE") {
          await transaction.subclassFeature.deleteMany({
            where: { subclassId: candidate.duplicateSubclass.id },
          });
          await transaction.subclass.update({
            where: { id: candidate.duplicateSubclass.id },
            data: { name: data.subclass.name, description: data.subclass.description },
          });
          importedSubclassId = candidate.duplicateSubclass.id;
          await transaction.subclassFeature.createMany({
            data: data.subclass.features
              .filter((feature) => !feature.excluded)
              .map((feature, index) => ({
                subclassId: importedSubclassId!,
                name: feature.name,
                level: feature.level!,
                description: feature.description,
                order: index,
                sourceDocumentId: documentId,
                pageStart: feature.pageStart,
                pageEnd: feature.pageEnd,
              })),
          });
          await transaction.subclassSource.create({
            data: {
              subclassId: importedSubclassId,
              sourceBookId: book.id,
              sourceDocumentId: documentId,
              pageStart: candidate.sourcePageStart,
              pageEnd: candidate.sourcePageEnd,
              ruleset: book.ruleset,
              importMethod: method,
            },
          });
        } else {
          importedSubclassId = (
            await createSubclass(transaction, data.subclass, parentId, book, documentId, method)
          ).id;
        }
      }
    } else if (candidate.duplicateClass && resolution === "ADD_SOURCE") {
      importedClassId = candidate.duplicateClass.id;
      const source = {
        classId: importedClassId,
        sourceBookId: book.id,
        sourceDocumentId: documentId,
        pageStart: candidate.sourcePageStart,
        pageEnd: candidate.sourcePageEnd,
        ruleset: book.ruleset,
        importMethod: method,
      };
      if (!(await transaction.classSource.findFirst({ where: source, select: { id: true } })))
        await transaction.classSource.create({ data: source });
    } else {
      const reference = sourceReference(
        book.title,
        candidate.sourcePageStart,
        candidate.sourcePageEnd,
      );
      if (candidate.duplicateClass && resolution === "REPLACE") {
        importedClassId = candidate.duplicateClass.id;
        await transaction.classProgressionLevel.deleteMany({ where: { classId: importedClassId } });
        await transaction.classFeature.deleteMany({ where: { classId: importedClassId } });
        await transaction.characterClass.update({
          where: { id: importedClassId },
          data: {
            name: data.name,
            description: data.description,
            hitDie: data.hitDie!,
            hitDieSourceText: data.hitDieSourceText,
            primaryAbilities: data.primaryAbilities,
            savingThrowProficiencies: data.savingThrowProficiencies,
            armorProficiencies: data.armorProficiencies,
            weaponProficiencies: data.weaponProficiencies,
            toolProficiencies: data.toolProficiencies,
            skillChoices: data.skillChoices as Prisma.InputJsonValue,
            startingEquipment: data.startingEquipment as Prisma.InputJsonValue,
            startingGold: data.startingGold,
            sourceReference: reference,
          },
        });
      } else {
        importedClassId = (
          await transaction.characterClass.create({
            data: {
              slug: await uniqueSlug(transaction, "class", data.name),
              normalizedName: normalizedMonsterName(data.name),
              name: data.name,
              description: data.description,
              hitDie: data.hitDie!,
              hitDieSourceText: data.hitDieSourceText,
              primaryAbilities: data.primaryAbilities,
              savingThrowProficiencies: data.savingThrowProficiencies,
              armorProficiencies: data.armorProficiencies,
              weaponProficiencies: data.weaponProficiencies,
              toolProficiencies: data.toolProficiencies,
              skillChoices: data.skillChoices as Prisma.InputJsonValue,
              startingEquipment: data.startingEquipment as Prisma.InputJsonValue,
              startingGold: data.startingGold,
              sourceType: "PRIVATE_PDF",
              sourceReference: reference,
              ruleset: book.ruleset,
            },
          })
        ).id;
      }
      if (data.progression.length)
        await transaction.classProgressionLevel.createMany({
          data: [...data.progression]
            .sort((left, right) => left.level - right.level)
            .map((row) => ({
              classId: importedClassId!,
              level: row.level,
              proficiencyBonus: row.proficiencyBonus,
              featureNames: row.featureNames,
              progressionData: row.progressionData as Prisma.InputJsonValue,
              sourceDocumentId: documentId,
              sourcePage: row.sourcePage,
              tableConfidence: row.tableConfidence,
            })),
        });
      const includedClassFeatures = data.features.filter((feature) => !feature.excluded);
      if (includedClassFeatures.length)
        await transaction.classFeature.createMany({
          data: includedClassFeatures.map((feature, index) => ({
            classId: importedClassId!,
            name: feature.name,
            level: feature.level!,
            description: feature.description,
            order: index,
            sourceDocumentId: documentId,
            pageStart: feature.pageStart,
            pageEnd: feature.pageEnd,
          })),
        });
      await transaction.classSource.create({
        data: {
          classId: importedClassId,
          sourceBookId: book.id,
          sourceDocumentId: documentId,
          pageStart: candidate.sourcePageStart,
          pageEnd: candidate.sourcePageEnd,
          ruleset: book.ruleset,
          importMethod: method,
        },
      });
      for (const subclass of data.subclasses.filter((item) => !item.excluded))
        await createSubclass(transaction, subclass, importedClassId, book, documentId, method);
    }
    await transaction.classImportCandidate.update({
      where: { id: candidate.id },
      data: {
        reviewedData: data as Prisma.InputJsonValue,
        validationIssues: validation.issues as Prisma.InputJsonValue,
        validatedAt: new Date(),
        validationErrors: legacy.validationErrors as Prisma.InputJsonValue,
        warnings: legacy.warnings as Prisma.InputJsonValue,
        status: "IMPORTED",
        importedClassId,
        importedSubclassId,
      },
    });
    await refreshJob(transaction, candidate.importJobId, "CLASS");
    return { jobId: candidate.importJobId, entityId: importedClassId ?? importedSubclassId! };
  });
}

export async function importFeatCandidate(
  client: DatabaseClient,
  candidateId: string,
  parsedData?: CandidateFeatData,
  resolution?: DuplicateResolution,
) {
  return client.$transaction(async (transaction) => {
    const candidate = await transaction.featImportCandidate.findUnique({
      where: { id: candidateId },
      include: {
        duplicateFeat: true,
        importJob: { include: { sourceDocument: { include: { sourceBook: true } } } },
      },
    });
    if (!candidate) throw new Error("Feat import candidate not found.");
    if (["IMPORTED", "REJECTED", "FAILED"].includes(candidate.status))
      throw new Error("This candidate has already been resolved.");
    if (candidate.duplicateFeatId && !resolution)
      throw new Error("Choose how to resolve the possible duplicate.");
    if (resolution === "SKIP") {
      await transaction.featImportCandidate.update({
        where: { id: candidate.id },
        data: { status: "REJECTED" },
      });
      await refreshJob(transaction, candidate.importJobId, "FEAT");
      return { jobId: candidate.importJobId, entityId: null };
    }
    const book = candidate.importJob.sourceDocument.sourceBook;
    if (!book) throw new Error("The candidate source book no longer exists.");
    const data =
      parsedData ?? candidateFeatSchema.parse(candidate.reviewedData ?? candidate.parsedData);
    const validation = validateFeatCandidateData(data, {
      ruleset: book.ruleset,
      privateImport: true,
      sourceBookId: book.id,
      sourceDocumentId: candidate.importJob.sourceDocument.id,
      sourcePageStart: candidate.sourcePageStart,
      sourcePageEnd: candidate.sourcePageEnd,
      sourcePageCount: candidate.importJob.sourceDocument.pageCount,
      duplicate: Boolean(candidate.duplicateFeatId),
    });
    assertCanApprove(validation);
    const legacy = legacyIssueBuckets(validation);
    const documentId = candidate.importJob.sourceDocument.id;
    const method = importMethod(candidate.extractionMethod);
    const attach = async (featId: string) => {
      const source = {
        featId,
        sourceBookId: book.id,
        sourceDocumentId: documentId,
        pageStart: candidate.sourcePageStart,
        pageEnd: candidate.sourcePageEnd,
        ruleset: book.ruleset,
        importMethod: method,
      };
      if (!(await transaction.featSource.findFirst({ where: source, select: { id: true } })))
        await transaction.featSource.create({ data: source });
    };
    let entityId: string;
    if (candidate.duplicateFeat && resolution === "ADD_SOURCE") {
      entityId = candidate.duplicateFeat.id;
      await attach(entityId);
    } else if (candidate.duplicateFeat && resolution === "REPLACE") {
      entityId = candidate.duplicateFeat.id;
      await transaction.feat.update({
        where: { id: entityId },
        data: {
          name: data.name,
          description: data.description,
          prerequisiteText: data.prerequisiteText,
          repeatable: data.repeatable,
          sourceReference: sourceReference(
            book.title,
            candidate.sourcePageStart,
            candidate.sourcePageEnd,
          ),
        },
      });
      await attach(entityId);
    } else {
      entityId = (
        await transaction.feat.create({
          data: {
            slug: await uniqueSlug(transaction, "feat", data.name),
            normalizedName: normalizedMonsterName(data.name),
            name: data.name,
            description: data.description,
            prerequisiteText: data.prerequisiteText,
            repeatable: data.repeatable,
            sourceType: "PRIVATE_PDF",
            sourceReference: sourceReference(
              book.title,
              candidate.sourcePageStart,
              candidate.sourcePageEnd,
            ),
            ruleset: book.ruleset,
          },
        })
      ).id;
      await attach(entityId);
    }
    await transaction.featImportCandidate.update({
      where: { id: candidate.id },
      data: {
        reviewedData: data as Prisma.InputJsonValue,
        validationIssues: validation.issues as Prisma.InputJsonValue,
        validatedAt: new Date(),
        validationErrors: legacy.validationErrors as Prisma.InputJsonValue,
        warnings: legacy.warnings as Prisma.InputJsonValue,
        status: "IMPORTED",
        importedFeatId: entityId,
      },
    });
    await refreshJob(transaction, candidate.importJobId, "FEAT");
    return { jobId: candidate.importJobId, entityId };
  });
}

export async function importHighConfidenceFeats(client: DatabaseClient, jobId: string) {
  const job = await client.importJob.findUnique({
    where: { id: jobId },
    include: { sourceDocument: { include: { sourceBook: true } } },
  });
  const book = job?.sourceDocument.sourceBook;
  if (!job || !book) return 0;
  const candidates = await client.featImportCandidate.findMany({
    where: { importJobId: jobId, confidenceLevel: "HIGH", status: "PARSED", duplicateFeatId: null },
    orderBy: { sourcePageStart: "asc" },
  });
  let imported = 0;
  for (const candidate of candidates) {
    const parsed = candidateFeatSchema.safeParse(candidate.reviewedData ?? candidate.parsedData);
    if (!parsed.success) continue;
    const validation = validateFeatCandidateData(parsed.data, {
      ruleset: book.ruleset,
      privateImport: true,
      sourceBookId: book.id,
      sourceDocumentId: job.sourceDocument.id,
      sourcePageStart: candidate.sourcePageStart,
      sourcePageEnd: candidate.sourcePageEnd,
      sourcePageCount: job.sourceDocument.pageCount,
    });
    if (
      !isBulkImportable({
        confidenceLevel: candidate.confidenceLevel,
        status: candidate.status,
        hasDuplicate: Boolean(candidate.duplicateFeatId),
        validation,
      })
    )
      continue;
    await importFeatCandidate(client, candidate.id, parsed.data);
    imported += 1;
  }
  return imported;
}
