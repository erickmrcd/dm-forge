import type { Prisma, PrismaClient } from "../../generated/prisma/client";
import { slugify } from "../../domain/monster";
import type { DuplicateResolution } from "./candidate-importer";
import { normalizedMonsterName } from "./monster-data";
import {
  candidateBackgroundSchema,
  candidateSpeciesSchema,
  type CandidateBackgroundData,
  type CandidateSpeciesData,
} from "./schemas";
import {
  assertCanApprove,
  isBulkImportable,
  legacyIssueBuckets,
  validateBackgroundCandidateData,
  validateSpeciesCandidateData,
} from "./validation";

type DatabaseClient = PrismaClient;
type SpeciesPayload = Extract<CandidateSpeciesData, { candidateKind: "SPECIES" }>;
type VariantPayload = SpeciesPayload["variants"][number];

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
  kind: "species" | "variant" | "background",
  name: string,
) {
  const base = slugify(name) || kind;
  let value = base;
  let suffix = 2;
  const exists = async () => {
    if (kind === "species")
      return transaction.species.findUnique({ where: { slug: value }, select: { id: true } });
    if (kind === "variant")
      return transaction.speciesVariant.findUnique({
        where: { slug: value },
        select: { id: true },
      });
    return transaction.background.findUnique({ where: { slug: value }, select: { id: true } });
  };
  while (await exists()) value = `${base}-${suffix++}`;
  return value;
}

async function refreshJob(
  transaction: Prisma.TransactionClient,
  jobId: string,
  kind: "SPECIES" | "BACKGROUND",
) {
  const active = ["DETECTED", "PARSED", "NEEDS_REVIEW", "APPROVED"] as const;
  const [importedCandidates, pending] =
    kind === "SPECIES"
      ? await Promise.all([
          transaction.speciesImportCandidate.count({
            where: { importJobId: jobId, status: "IMPORTED" },
          }),
          transaction.speciesImportCandidate.count({
            where: { importJobId: jobId, status: { in: [...active] } },
          }),
        ])
      : await Promise.all([
          transaction.backgroundImportCandidate.count({
            where: { importJobId: jobId, status: "IMPORTED" },
          }),
          transaction.backgroundImportCandidate.count({
            where: { importJobId: jobId, status: { in: [...active] } },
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

async function createVariant(
  transaction: Prisma.TransactionClient,
  input: VariantPayload,
  speciesId: string,
  book: { id: string; ruleset: "DND_5E_2014" | "DND_5E_2024" | "OTHER"; title: string },
  documentId: string,
  method: ReturnType<typeof importMethod>,
) {
  const variant = await transaction.speciesVariant.create({
    data: {
      speciesId,
      slug: await uniqueSlug(transaction, "variant", input.name),
      normalizedName: normalizedMonsterName(input.name),
      name: input.name,
      variantType: input.variantType,
      sourceEntityTerm: input.sourceEntityTerm,
      description: input.description,
      abilityScoreBonuses: input.abilityScoreBonuses,
      abilityScoreSourceText: input.abilityScoreSourceText,
      sourceType: "PRIVATE_PDF",
      sourceReference: sourceReference(book.title, input.pageStart, input.pageEnd),
      ruleset: book.ruleset,
    },
  });
  const includedTraits = input.traits.filter((trait) => !trait.excluded);
  if (includedTraits.length)
    await transaction.speciesVariantTrait.createMany({
      data: includedTraits.map((trait, index) => ({
        speciesVariantId: variant.id,
        name: trait.name,
        description: trait.description,
        order: index,
        sourceDocumentId: documentId,
        pageStart: trait.pageStart,
        pageEnd: trait.pageEnd,
      })),
    });
  await transaction.speciesVariantSource.create({
    data: {
      speciesVariantId: variant.id,
      sourceBookId: book.id,
      sourceDocumentId: documentId,
      pageStart: input.pageStart,
      pageEnd: input.pageEnd,
      ruleset: book.ruleset,
      importMethod: method,
    },
  });
  return variant;
}

export async function importSpeciesCandidate(
  client: DatabaseClient,
  candidateId: string,
  parsedData?: CandidateSpeciesData,
  resolution?: DuplicateResolution,
  selectedParentSpeciesId?: string,
) {
  return client.$transaction(async (transaction) => {
    const candidate = await transaction.speciesImportCandidate.findUnique({
      where: { id: candidateId },
      include: {
        duplicateSpecies: true,
        duplicateVariant: true,
        matchedParentSpecies: true,
        importJob: { include: { sourceDocument: { include: { sourceBook: true } } } },
      },
    });
    if (!candidate) throw new Error("Species import candidate not found.");
    if (["IMPORTED", "REJECTED", "FAILED"].includes(candidate.status))
      throw new Error("This candidate has already been resolved.");
    if ((candidate.duplicateSpeciesId || candidate.duplicateVariantId) && !resolution)
      throw new Error("Choose how to resolve the possible duplicate.");
    if (resolution === "SKIP") {
      await transaction.speciesImportCandidate.update({
        where: { id: candidate.id },
        data: { status: "REJECTED" },
      });
      await refreshJob(transaction, candidate.importJobId, "SPECIES");
      return { jobId: candidate.importJobId, entityId: null };
    }
    const book = candidate.importJob.sourceDocument.sourceBook;
    if (!book) throw new Error("The candidate source book no longer exists.");
    const data =
      parsedData ?? candidateSpeciesSchema.parse(candidate.reviewedData ?? candidate.parsedData);
    const validation = validateSpeciesCandidateData(data, {
      ruleset: book.ruleset,
      privateImport: true,
      sourceBookId: book.id,
      sourceDocumentId: candidate.importJob.sourceDocument.id,
      sourcePageStart: candidate.sourcePageStart,
      sourcePageEnd: candidate.sourcePageEnd,
      sourcePageCount: candidate.importJob.sourceDocument.pageCount,
      duplicate: Boolean(candidate.duplicateSpeciesId || candidate.duplicateVariantId),
      parentEntityResolved:
        data.candidateKind === "SPECIES" ||
        Boolean(selectedParentSpeciesId || candidate.matchedParentSpeciesId),
    });
    assertCanApprove(validation);
    const legacy = legacyIssueBuckets(validation);
    const documentId = candidate.importJob.sourceDocument.id;
    const method = importMethod(candidate.extractionMethod);
    let importedSpeciesId: string | undefined;
    let importedVariantId: string | undefined;

    if (data.candidateKind === "VARIANT") {
      const parentId = selectedParentSpeciesId || candidate.matchedParentSpeciesId;
      if (!parentId) throw new Error("Select a parent Species before importing this Variant.");
      const parent = await transaction.species.findUnique({ where: { id: parentId } });
      if (!parent || parent.ruleset !== book.ruleset)
        throw new Error("The selected parent Species does not exist in this ruleset.");
      const input = data.variant;
      if (candidate.duplicateVariant && resolution === "ADD_SOURCE") {
        importedVariantId = candidate.duplicateVariant.id;
        const source = {
          speciesVariantId: importedVariantId,
          sourceBookId: book.id,
          sourceDocumentId: documentId,
          pageStart: candidate.sourcePageStart,
          pageEnd: candidate.sourcePageEnd,
          ruleset: book.ruleset,
          importMethod: method,
        };
        if (
          !(await transaction.speciesVariantSource.findFirst({
            where: source,
            select: { id: true },
          }))
        )
          await transaction.speciesVariantSource.create({ data: source });
      } else if (candidate.duplicateVariant && resolution === "REPLACE") {
        importedVariantId = candidate.duplicateVariant.id;
        await transaction.speciesVariantTrait.deleteMany({
          where: { speciesVariantId: importedVariantId },
        });
        await transaction.speciesVariant.update({
          where: { id: importedVariantId },
          data: {
            name: input.name,
            variantType: input.variantType,
            sourceEntityTerm: input.sourceEntityTerm,
            description: input.description,
            abilityScoreBonuses: input.abilityScoreBonuses,
            abilityScoreSourceText: input.abilityScoreSourceText,
            sourceReference: sourceReference(book.title, input.pageStart, input.pageEnd),
          },
        });
        const includedTraits = input.traits.filter((trait) => !trait.excluded);
        if (includedTraits.length)
          await transaction.speciesVariantTrait.createMany({
            data: includedTraits.map((trait, index) => ({
              speciesVariantId: importedVariantId!,
              name: trait.name,
              description: trait.description,
              order: index,
              sourceDocumentId: documentId,
              pageStart: trait.pageStart,
              pageEnd: trait.pageEnd,
            })),
          });
        await transaction.speciesVariantSource.create({
          data: {
            speciesVariantId: importedVariantId,
            sourceBookId: book.id,
            sourceDocumentId: documentId,
            pageStart: candidate.sourcePageStart,
            pageEnd: candidate.sourcePageEnd,
            ruleset: book.ruleset,
            importMethod: method,
          },
        });
      } else {
        importedVariantId = (
          await createVariant(transaction, input, parentId, book, documentId, method)
        ).id;
      }
    } else if (candidate.duplicateSpecies && resolution === "ADD_SOURCE") {
      importedSpeciesId = candidate.duplicateSpecies.id;
      const source = {
        speciesId: importedSpeciesId,
        sourceBookId: book.id,
        sourceDocumentId: documentId,
        pageStart: candidate.sourcePageStart,
        pageEnd: candidate.sourcePageEnd,
        ruleset: book.ruleset,
        importMethod: method,
      };
      if (!(await transaction.speciesSource.findFirst({ where: source, select: { id: true } })))
        await transaction.speciesSource.create({ data: source });
    } else {
      const reference = sourceReference(
        book.title,
        candidate.sourcePageStart,
        candidate.sourcePageEnd,
      );
      const core = {
        normalizedName: normalizedMonsterName(data.name),
        name: data.name,
        description: data.description,
        sourceEntityTerm: data.sourceEntityTerm,
        size: data.size,
        sizeOptions: data.sizeOptions,
        sizeSourceText: data.sizeSourceText,
        speed: data.speed,
        walkSpeed: data.walkSpeed,
        flySpeed: data.flySpeed,
        swimSpeed: data.swimSpeed,
        climbSpeed: data.climbSpeed,
        creatureType: data.creatureType,
        typicalAlignment: data.typicalAlignment,
        ageDescription: data.ageDescription,
        languages: data.languages,
        languageChoiceCount: data.languageChoiceCount,
        languageChoiceDescription: data.languageChoiceDescription,
        abilityScoreBonuses: data.abilityScoreBonuses,
        abilityScoreSourceText: data.abilityScoreSourceText,
        sourceReference: reference,
      };
      if (candidate.duplicateSpecies && resolution === "REPLACE") {
        importedSpeciesId = candidate.duplicateSpecies.id;
        await transaction.speciesTrait.deleteMany({ where: { speciesId: importedSpeciesId } });
        await transaction.species.update({ where: { id: importedSpeciesId }, data: core });
      } else {
        importedSpeciesId = (
          await transaction.species.create({
            data: {
              ...core,
              slug: await uniqueSlug(transaction, "species", data.name),
              sourceType: "PRIVATE_PDF",
              ruleset: book.ruleset,
            },
          })
        ).id;
      }
      const includedTraits = data.traits.filter((trait) => !trait.excluded);
      if (includedTraits.length)
        await transaction.speciesTrait.createMany({
          data: includedTraits.map((trait, index) => ({
            speciesId: importedSpeciesId!,
            name: trait.name,
            description: trait.description,
            order: index,
            sourceDocumentId: documentId,
            pageStart: trait.pageStart,
            pageEnd: trait.pageEnd,
          })),
        });
      await transaction.speciesSource.create({
        data: {
          speciesId: importedSpeciesId,
          sourceBookId: book.id,
          sourceDocumentId: documentId,
          pageStart: candidate.sourcePageStart,
          pageEnd: candidate.sourcePageEnd,
          ruleset: book.ruleset,
          importMethod: method,
        },
      });
      for (const variant of data.variants.filter((item) => !item.excluded))
        await createVariant(transaction, variant, importedSpeciesId, book, documentId, method);
    }
    await transaction.speciesImportCandidate.update({
      where: { id: candidate.id },
      data: {
        reviewedData: data as Prisma.InputJsonValue,
        validationIssues: validation.issues as Prisma.InputJsonValue,
        validatedAt: new Date(),
        validationErrors: legacy.validationErrors as Prisma.InputJsonValue,
        warnings: legacy.warnings as Prisma.InputJsonValue,
        status: "IMPORTED",
        importedSpeciesId,
        importedVariantId,
      },
    });
    await refreshJob(transaction, candidate.importJobId, "SPECIES");
    return { jobId: candidate.importJobId, entityId: importedSpeciesId ?? importedVariantId! };
  });
}

export async function importBackgroundCandidate(
  client: DatabaseClient,
  candidateId: string,
  parsedData?: CandidateBackgroundData,
  resolution?: DuplicateResolution,
) {
  return client.$transaction(async (transaction) => {
    const candidate = await transaction.backgroundImportCandidate.findUnique({
      where: { id: candidateId },
      include: {
        duplicateBackground: true,
        importJob: { include: { sourceDocument: { include: { sourceBook: true } } } },
      },
    });
    if (!candidate) throw new Error("Background import candidate not found.");
    if (["IMPORTED", "REJECTED", "FAILED"].includes(candidate.status))
      throw new Error("This candidate has already been resolved.");
    if (candidate.duplicateBackgroundId && !resolution)
      throw new Error("Choose how to resolve the possible duplicate.");
    if (resolution === "SKIP") {
      await transaction.backgroundImportCandidate.update({
        where: { id: candidate.id },
        data: { status: "REJECTED" },
      });
      await refreshJob(transaction, candidate.importJobId, "BACKGROUND");
      return { jobId: candidate.importJobId, entityId: null };
    }
    const book = candidate.importJob.sourceDocument.sourceBook;
    if (!book) throw new Error("The candidate source book no longer exists.");
    const data =
      parsedData ?? candidateBackgroundSchema.parse(candidate.reviewedData ?? candidate.parsedData);
    const validation = validateBackgroundCandidateData(data, {
      ruleset: book.ruleset,
      privateImport: true,
      sourceBookId: book.id,
      sourceDocumentId: candidate.importJob.sourceDocument.id,
      sourcePageStart: candidate.sourcePageStart,
      sourcePageEnd: candidate.sourcePageEnd,
      sourcePageCount: candidate.importJob.sourceDocument.pageCount,
      duplicate: Boolean(candidate.duplicateBackgroundId),
    });
    assertCanApprove(validation);
    const legacy = legacyIssueBuckets(validation);
    const documentId = candidate.importJob.sourceDocument.id;
    const method = importMethod(candidate.extractionMethod);
    const attach = async (backgroundId: string) => {
      const source = {
        backgroundId,
        sourceBookId: book.id,
        sourceDocumentId: documentId,
        pageStart: candidate.sourcePageStart,
        pageEnd: candidate.sourcePageEnd,
        ruleset: book.ruleset,
        importMethod: method,
      };
      if (!(await transaction.backgroundSource.findFirst({ where: source, select: { id: true } })))
        await transaction.backgroundSource.create({ data: source });
    };
    let entityId: string;
    if (candidate.duplicateBackground && resolution === "ADD_SOURCE") {
      entityId = candidate.duplicateBackground.id;
      await attach(entityId);
    } else {
      const originMatches = data.originFeatText
        ? await transaction.feat.findMany({
            where: {
              normalizedName: normalizedMonsterName(data.originFeatText),
              ruleset: book.ruleset,
            },
            select: { id: true },
            take: 2,
          })
        : [];
      const core = {
        normalizedName: normalizedMonsterName(data.name),
        name: data.name,
        description: data.description,
        skillProficiencies: data.skillProficiencies,
        toolProficiencies: data.toolProficiencies,
        languages: data.languages,
        languageChoiceCount: data.languageChoiceCount,
        languageChoiceDescription: data.languageChoiceDescription,
        equipmentDescription: data.equipmentDescription,
        equipmentEntries: data.equipmentEntries as Prisma.InputJsonValue,
        startingGold: data.startingGold,
        abilityScoreOptions: data.abilityScoreOptions as Prisma.InputJsonValue,
        originFeatId: originMatches.length === 1 ? (originMatches[0]?.id ?? null) : null,
        originFeatText: data.originFeatText,
        sourceReference: sourceReference(
          book.title,
          candidate.sourcePageStart,
          candidate.sourcePageEnd,
        ),
      };
      if (candidate.duplicateBackground && resolution === "REPLACE") {
        entityId = candidate.duplicateBackground.id;
        await transaction.backgroundFeature.deleteMany({ where: { backgroundId: entityId } });
        await transaction.backgroundCharacteristicTable.deleteMany({
          where: { backgroundId: entityId },
        });
        await transaction.background.update({ where: { id: entityId }, data: core });
      } else {
        entityId = (
          await transaction.background.create({
            data: {
              ...core,
              slug: await uniqueSlug(transaction, "background", data.name),
              sourceType: "PRIVATE_PDF",
              ruleset: book.ruleset,
            },
          })
        ).id;
      }
      const includedFeatures = data.features.filter((feature) => !feature.excluded);
      if (includedFeatures.length)
        await transaction.backgroundFeature.createMany({
          data: includedFeatures.map((feature, index) => ({
            backgroundId: entityId,
            name: feature.name,
            description: feature.description,
            order: index,
            sourceDocumentId: documentId,
            pageStart: feature.pageStart,
            pageEnd: feature.pageEnd,
          })),
        });
      if (data.characteristicTables.length)
        await transaction.backgroundCharacteristicTable.createMany({
          data: data.characteristicTables.map((table, index) => ({
            backgroundId: entityId,
            type: table.type,
            title: table.title,
            dieExpression: table.dieExpression,
            entries: table.entries as Prisma.InputJsonValue,
            order: index,
          })),
        });
      await attach(entityId);
    }
    await transaction.backgroundImportCandidate.update({
      where: { id: candidate.id },
      data: {
        reviewedData: data as Prisma.InputJsonValue,
        validationIssues: validation.issues as Prisma.InputJsonValue,
        validatedAt: new Date(),
        validationErrors: legacy.validationErrors as Prisma.InputJsonValue,
        warnings: legacy.warnings as Prisma.InputJsonValue,
        status: "IMPORTED",
        importedBackgroundId: entityId,
      },
    });
    await refreshJob(transaction, candidate.importJobId, "BACKGROUND");
    return { jobId: candidate.importJobId, entityId };
  });
}

export async function importHighConfidenceSpecies(client: DatabaseClient, jobId: string) {
  const job = await client.importJob.findUnique({
    where: { id: jobId },
    include: { sourceDocument: { include: { sourceBook: true } } },
  });
  const book = job?.sourceDocument.sourceBook;
  if (!job || !book) return 0;
  const candidates = await client.speciesImportCandidate.findMany({
    where: {
      importJobId: jobId,
      confidenceLevel: "HIGH",
      status: "PARSED",
      duplicateSpeciesId: null,
      duplicateVariantId: null,
    },
    orderBy: { sourcePageStart: "asc" },
  });
  let imported = 0;
  for (const candidate of candidates) {
    const parsed = candidateSpeciesSchema.safeParse(candidate.reviewedData ?? candidate.parsedData);
    if (!parsed.success) continue;
    if (parsed.data.candidateKind === "VARIANT" && !candidate.matchedParentSpeciesId) continue;
    const validation = validateSpeciesCandidateData(parsed.data, {
      ruleset: book.ruleset,
      privateImport: true,
      sourceBookId: book.id,
      sourceDocumentId: job.sourceDocument.id,
      sourcePageStart: candidate.sourcePageStart,
      sourcePageEnd: candidate.sourcePageEnd,
      sourcePageCount: job.sourceDocument.pageCount,
      parentEntityResolved:
        parsed.data.candidateKind === "SPECIES" || Boolean(candidate.matchedParentSpeciesId),
    });
    if (
      !isBulkImportable({
        confidenceLevel: candidate.confidenceLevel,
        status: candidate.status,
        hasDuplicate: Boolean(candidate.duplicateSpeciesId || candidate.duplicateVariantId),
        validation,
      })
    )
      continue;
    await importSpeciesCandidate(client, candidate.id, parsed.data);
    imported += 1;
  }
  return imported;
}

export async function importHighConfidenceBackgrounds(client: DatabaseClient, jobId: string) {
  const job = await client.importJob.findUnique({
    where: { id: jobId },
    include: { sourceDocument: { include: { sourceBook: true } } },
  });
  const book = job?.sourceDocument.sourceBook;
  if (!job || !book) return 0;
  const candidates = await client.backgroundImportCandidate.findMany({
    where: {
      importJobId: jobId,
      confidenceLevel: "HIGH",
      status: "PARSED",
      duplicateBackgroundId: null,
    },
    orderBy: { sourcePageStart: "asc" },
  });
  let imported = 0;
  for (const candidate of candidates) {
    const parsed = candidateBackgroundSchema.safeParse(
      candidate.reviewedData ?? candidate.parsedData,
    );
    if (!parsed.success) continue;
    const validation = validateBackgroundCandidateData(parsed.data, {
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
        hasDuplicate: Boolean(candidate.duplicateBackgroundId),
        validation,
      })
    )
      continue;
    await importBackgroundCandidate(client, candidate.id, parsed.data);
    imported += 1;
  }
  return imported;
}
