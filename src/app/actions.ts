"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/entity-form";
import { parseChallengeRating, slugify } from "@/domain/monster";
import { parseNamedEntries, splitList } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { normalizedMonsterName } from "@/features/pdf-import/monster-data";
import {
  adventureSchema,
  campaignSchema,
  chapterSchema,
  encounterMonsterSchema,
  encounterSchema,
  monsterSchema,
  npcSchema,
  puzzleClueSchema,
  puzzleSchema,
  sceneSchema,
} from "@/lib/schemas";

function values(formData: FormData): Record<string, FormDataEntryValue> {
  return Object.fromEntries(formData.entries());
}

function issueMessage(issues: Array<{ path: PropertyKey[]; message: string }>): string {
  return issues.map((issue) => `${issue.path.join(".") || "Input"}: ${issue.message}`).join(" ");
}

function databaseMessage(error: unknown): string {
  console.error(error);
  return "The change could not be saved. Check related records and try again.";
}

function parseMap(value: string): Record<string, string> {
  return Object.fromEntries(
    value
      .split(",")
      .map((pair) => pair.trim())
      .filter(Boolean)
      .map((pair) => {
        const separator = pair.indexOf(":");
        return separator < 0
          ? [pair, ""]
          : [pair.slice(0, separator).trim(), pair.slice(separator + 1).trim()];
      }),
  );
}

function monsterData(data: ReturnType<typeof monsterSchema.parse>) {
  return {
    ...data,
    normalizedName: normalizedMonsterName(data.name),
    subtype: data.subtype || null,
    armorClassDescription: data.armorClassDescription || null,
    challengeRatingValue: parseChallengeRating(data.challengeRating),
    savingThrows: parseMap(data.savingThrows),
    skills: parseMap(data.skills),
    damageVulnerabilities: splitList(data.damageVulnerabilities),
    damageResistances: splitList(data.damageResistances),
    damageImmunities: splitList(data.damageImmunities),
    conditionImmunities: splitList(data.conditionImmunities),
    traits: parseNamedEntries(data.traits),
    actions: parseNamedEntries(data.actions),
    bonusActions: parseNamedEntries(data.bonusActions),
    reactions: parseNamedEntries(data.reactions),
    legendaryActions: parseNamedEntries(data.legendaryActions),
  };
}

export async function createCampaignAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = campaignSchema.safeParse(values(formData));
  if (!parsed.success) return { error: issueMessage(parsed.error.issues) };
  let id: string;
  try {
    id = (await prisma.campaign.create({ data: parsed.data })).id;
  } catch (error) {
    return { error: databaseMessage(error) };
  }
  revalidatePath("/");
  redirect(`/campaigns/${id}`);
}

export async function updateCampaignAction(
  id: string,
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = campaignSchema.safeParse(values(formData));
  if (!parsed.success) return { error: issueMessage(parsed.error.issues) };
  try {
    await prisma.campaign.update({ where: { id }, data: parsed.data });
  } catch (error) {
    return { error: databaseMessage(error) };
  }
  revalidatePath(`/campaigns/${id}`);
  redirect(`/campaigns/${id}`);
}

export async function deleteCampaignAction(id: string): Promise<void> {
  try {
    await prisma.campaign.delete({ where: { id } });
  } catch (error) {
    redirect(`/campaigns/${id}?error=${encodeURIComponent(databaseMessage(error))}`);
  }
  revalidatePath("/");
  redirect("/campaigns");
}

export async function createAdventureAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = adventureSchema.safeParse(values(formData));
  if (!parsed.success) return { error: issueMessage(parsed.error.issues) };
  let id: string;
  try {
    id = (await prisma.adventure.create({ data: parsed.data })).id;
  } catch (error) {
    return { error: databaseMessage(error) };
  }
  revalidatePath(`/campaigns/${parsed.data.campaignId}`);
  redirect(`/adventures/${id}`);
}

export async function updateAdventureAction(
  id: string,
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = adventureSchema.safeParse(values(formData));
  if (!parsed.success) return { error: issueMessage(parsed.error.issues) };
  try {
    await prisma.adventure.update({ where: { id }, data: parsed.data });
  } catch (error) {
    return { error: databaseMessage(error) };
  }
  revalidatePath(`/adventures/${id}`);
  redirect(`/adventures/${id}`);
}

export async function deleteAdventureAction(id: string): Promise<void> {
  let campaignId: string;
  try {
    const adventure = await prisma.adventure.delete({
      where: { id },
      select: { campaignId: true },
    });
    campaignId = adventure.campaignId;
  } catch (error) {
    redirect(`/adventures/${id}?error=${encodeURIComponent(databaseMessage(error))}`);
  }
  revalidatePath("/adventures");
  redirect(`/campaigns/${campaignId!}`);
}

export async function createChapterAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = chapterSchema.safeParse(values(formData));
  if (!parsed.success) return { error: issueMessage(parsed.error.issues) };
  let id: string;
  try {
    const last = await prisma.chapter.aggregate({
      where: { adventureId: parsed.data.adventureId },
      _max: { order: true },
    });
    id = (
      await prisma.chapter.create({ data: { ...parsed.data, order: (last._max.order ?? 0) + 1 } })
    ).id;
  } catch (error) {
    return { error: databaseMessage(error) };
  }
  revalidatePath(`/adventures/${parsed.data.adventureId}`);
  redirect(`/chapters/${id}`);
}

export async function updateChapterAction(
  id: string,
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = chapterSchema.safeParse(values(formData));
  if (!parsed.success) return { error: issueMessage(parsed.error.issues) };
  try {
    await prisma.chapter.update({
      where: { id },
      data: { title: parsed.data.title, summary: parsed.data.summary },
    });
  } catch (error) {
    return { error: databaseMessage(error) };
  }
  revalidatePath(`/chapters/${id}`);
  redirect(`/chapters/${id}`);
}

export async function deleteChapterAction(id: string): Promise<void> {
  let adventureId: string;
  try {
    adventureId = (await prisma.chapter.delete({ where: { id }, select: { adventureId: true } }))
      .adventureId;
  } catch (error) {
    redirect(`/chapters/${id}?error=${encodeURIComponent(databaseMessage(error))}`);
  }
  revalidatePath(`/adventures/${adventureId!}`);
  redirect(`/adventures/${adventureId!}`);
}

export async function createSceneAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = sceneSchema.safeParse(values(formData));
  if (!parsed.success) return { error: issueMessage(parsed.error.issues) };
  let id: string;
  try {
    const last = await prisma.scene.aggregate({
      where: { chapterId: parsed.data.chapterId },
      _max: { order: true },
    });
    id = (
      await prisma.scene.create({ data: { ...parsed.data, order: (last._max.order ?? 0) + 1 } })
    ).id;
  } catch (error) {
    return { error: databaseMessage(error) };
  }
  revalidatePath(`/chapters/${parsed.data.chapterId}`);
  redirect(`/scenes/${id}`);
}

export async function updateSceneAction(
  id: string,
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = sceneSchema.safeParse(values(formData));
  if (!parsed.success) return { error: issueMessage(parsed.error.issues) };
  try {
    await prisma.scene.update({ where: { id }, data: parsed.data });
  } catch (error) {
    return { error: databaseMessage(error) };
  }
  revalidatePath(`/scenes/${id}`);
  redirect(`/scenes/${id}`);
}

export async function deleteSceneAction(id: string): Promise<void> {
  let chapterId: string;
  try {
    chapterId = (await prisma.scene.delete({ where: { id }, select: { chapterId: true } }))
      .chapterId;
  } catch (error) {
    redirect(`/scenes/${id}?error=${encodeURIComponent(databaseMessage(error))}`);
  }
  revalidatePath(`/chapters/${chapterId!}`);
  redirect(`/chapters/${chapterId!}`);
}

export async function moveSceneAction(sceneId: string, direction: "up" | "down"): Promise<void> {
  const scene = await prisma.scene.findUniqueOrThrow({ where: { id: sceneId } });
  const target = await prisma.scene.findFirst({
    where: {
      chapterId: scene.chapterId,
      order: direction === "up" ? { lt: scene.order } : { gt: scene.order },
    },
    orderBy: { order: direction === "up" ? "desc" : "asc" },
  });
  if (target) {
    await prisma.$transaction([
      prisma.scene.update({ where: { id: scene.id }, data: { order: -1 } }),
      prisma.scene.update({ where: { id: target.id }, data: { order: scene.order } }),
      prisma.scene.update({ where: { id: scene.id }, data: { order: target.order } }),
    ]);
  }
  revalidatePath(`/chapters/${scene.chapterId}`);
}

export async function createNpcAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = npcSchema.safeParse(values(formData));
  if (!parsed.success) return { error: issueMessage(parsed.error.issues) };
  let id: string;
  try {
    id = (await prisma.npc.create({ data: { ...parsed.data, speed: parsed.data.speed || null } }))
      .id;
  } catch (error) {
    return { error: databaseMessage(error) };
  }
  revalidatePath("/npcs");
  redirect(`/npcs/${id}`);
}

export async function updateNpcAction(
  id: string,
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = npcSchema.safeParse(values(formData));
  if (!parsed.success) return { error: issueMessage(parsed.error.issues) };
  try {
    await prisma.npc.update({
      where: { id },
      data: { ...parsed.data, speed: parsed.data.speed || null },
    });
  } catch (error) {
    return { error: databaseMessage(error) };
  }
  revalidatePath(`/npcs/${id}`);
  redirect(`/npcs/${id}`);
}

export async function deleteNpcAction(id: string): Promise<void> {
  try {
    await prisma.npc.delete({ where: { id } });
  } catch (error) {
    redirect(`/npcs/${id}?error=${encodeURIComponent(databaseMessage(error))}`);
  }
  revalidatePath("/npcs");
  redirect("/npcs");
}

export async function createMonsterAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = monsterSchema.safeParse(values(formData));
  if (!parsed.success) return { error: issueMessage(parsed.error.issues) };
  let id: string;
  try {
    const slug = `${slugify(parsed.data.name) || "monster"}-homebrew-${crypto.randomUUID().slice(0, 8)}`;
    id = (
      await prisma.monster.create({
        data: {
          ...monsterData(parsed.data),
          slug,
          sourceType: "HOMEBREW",
        },
      })
    ).id;
  } catch (error) {
    return { error: databaseMessage(error) };
  }
  revalidatePath("/monsters");
  redirect(`/monsters/${id}`);
}

export async function updateMonsterAction(
  id: string,
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = monsterSchema.safeParse(values(formData));
  if (!parsed.success) return { error: issueMessage(parsed.error.issues) };
  try {
    const monster = await prisma.monster.findUnique({
      where: { id },
      select: { sourceType: true },
    });
    if (!monster) return { error: "Monster not found." };
    if (monster.sourceType !== "HOMEBREW") {
      return {
        error: "Imported monsters are read-only. Review or reprocess their source instead.",
      };
    }
    await prisma.monster.update({ where: { id }, data: monsterData(parsed.data) });
  } catch (error) {
    return { error: databaseMessage(error) };
  }
  revalidatePath(`/monsters/${id}`);
  redirect(`/monsters/${id}`);
}

export async function deleteMonsterAction(id: string): Promise<void> {
  const monster = await prisma.monster.findUnique({
    where: { id },
    select: { sourceType: true },
  });
  if (monster && monster.sourceType !== "HOMEBREW") {
    redirect("/compendium/monsters?error=Imported+monsters+are+read-only.");
  }
  try {
    await prisma.monster.delete({ where: { id } });
  } catch (error) {
    redirect(`/monsters/${id}?error=${encodeURIComponent(databaseMessage(error))}`);
  }
  revalidatePath("/monsters");
  redirect("/monsters");
}

export async function createEncounterAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = encounterSchema.safeParse(values(formData));
  if (!parsed.success) return { error: issueMessage(parsed.error.issues) };
  let id: string;
  try {
    id = (await prisma.encounter.create({ data: parsed.data })).id;
  } catch (error) {
    return { error: databaseMessage(error) };
  }
  revalidatePath("/encounters");
  redirect(`/encounters/${id}`);
}

export async function updateEncounterAction(
  id: string,
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = encounterSchema.safeParse(values(formData));
  if (!parsed.success) return { error: issueMessage(parsed.error.issues) };
  try {
    await prisma.encounter.update({ where: { id }, data: parsed.data });
  } catch (error) {
    return { error: databaseMessage(error) };
  }
  revalidatePath(`/encounters/${id}`);
  redirect(`/encounters/${id}`);
}

export async function deleteEncounterAction(id: string): Promise<void> {
  try {
    await prisma.encounter.delete({ where: { id } });
  } catch (error) {
    redirect(`/encounters/${id}?error=${encodeURIComponent(databaseMessage(error))}`);
  }
  revalidatePath("/encounters");
  redirect("/encounters");
}

export async function addEncounterMonsterAction(
  encounterId: string,
  formData: FormData,
): Promise<void> {
  const parsed = encounterMonsterSchema.safeParse(values(formData));
  if (!parsed.success)
    redirect(
      `/encounters/${encounterId}?error=${encodeURIComponent(issueMessage(parsed.error.issues))}`,
    );
  const data = parsed.data!;
  try {
    await prisma.encounterMonster.upsert({
      where: { encounterId_monsterId: { encounterId, monsterId: data.monsterId } },
      create: { encounterId, ...data },
      update: { quantity: data.quantity, notes: data.notes },
    });
  } catch (error) {
    redirect(`/encounters/${encounterId}?error=${encodeURIComponent(databaseMessage(error))}`);
  }
  revalidatePath(`/encounters/${encounterId}`);
}

export async function removeEncounterMonsterAction(
  encounterId: string,
  participantId: string,
): Promise<void> {
  await prisma.encounterMonster.delete({ where: { id: participantId } });
  revalidatePath(`/encounters/${encounterId}`);
}

export async function createPuzzleAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = puzzleSchema.safeParse(values(formData));
  if (!parsed.success) return { error: issueMessage(parsed.error.issues) };
  let id: string;
  try {
    id = (await prisma.puzzle.create({ data: parsed.data })).id;
  } catch (error) {
    return { error: databaseMessage(error) };
  }
  revalidatePath("/puzzles");
  redirect(`/puzzles/${id}`);
}

export async function updatePuzzleAction(
  id: string,
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = puzzleSchema.safeParse(values(formData));
  if (!parsed.success) return { error: issueMessage(parsed.error.issues) };
  try {
    await prisma.puzzle.update({ where: { id }, data: parsed.data });
  } catch (error) {
    return { error: databaseMessage(error) };
  }
  revalidatePath(`/puzzles/${id}`);
  redirect(`/puzzles/${id}`);
}

export async function deletePuzzleAction(id: string): Promise<void> {
  try {
    await prisma.puzzle.delete({ where: { id } });
  } catch (error) {
    redirect(`/puzzles/${id}?error=${encodeURIComponent(databaseMessage(error))}`);
  }
  revalidatePath("/puzzles");
  redirect("/puzzles");
}

export async function addPuzzleClueAction(puzzleId: string, formData: FormData): Promise<void> {
  const parsed = puzzleClueSchema.safeParse(values(formData));
  if (!parsed.success)
    redirect(`/puzzles/${puzzleId}?error=${encodeURIComponent(issueMessage(parsed.error.issues))}`);
  try {
    const last = await prisma.puzzleClue.aggregate({ where: { puzzleId }, _max: { order: true } });
    await prisma.puzzleClue.create({
      data: { puzzleId, ...parsed.data!, order: (last._max.order ?? 0) + 1 },
    });
  } catch (error) {
    redirect(`/puzzles/${puzzleId}?error=${encodeURIComponent(databaseMessage(error))}`);
  }
  revalidatePath(`/puzzles/${puzzleId}`);
}

export async function removePuzzleClueAction(puzzleId: string, clueId: string): Promise<void> {
  await prisma.puzzleClue.delete({ where: { id: clueId } });
  revalidatePath(`/puzzles/${puzzleId}`);
}

type SceneRelation = "npc" | "encounter" | "puzzle";

export async function linkSceneRelationAction(
  sceneId: string,
  relation: SceneRelation,
  formData: FormData,
): Promise<void> {
  const relatedId = String(formData.get("relatedId") ?? "");
  if (!relatedId) redirect(`/scenes/${sceneId}?error=Select+a+record+to+link.`);
  const data =
    relation === "npc"
      ? { npcs: { connect: { id: relatedId } } }
      : relation === "encounter"
        ? { encounters: { connect: { id: relatedId } } }
        : { puzzles: { connect: { id: relatedId } } };
  try {
    await prisma.scene.update({ where: { id: sceneId }, data });
  } catch (error) {
    redirect(`/scenes/${sceneId}?error=${encodeURIComponent(databaseMessage(error))}`);
  }
  revalidatePath(`/scenes/${sceneId}`);
}

export async function unlinkSceneRelationAction(
  sceneId: string,
  relation: SceneRelation,
  relatedId: string,
): Promise<void> {
  const data =
    relation === "npc"
      ? { npcs: { disconnect: { id: relatedId } } }
      : relation === "encounter"
        ? { encounters: { disconnect: { id: relatedId } } }
        : { puzzles: { disconnect: { id: relatedId } } };
  await prisma.scene.update({ where: { id: sceneId }, data });
  revalidatePath(`/scenes/${sceneId}`);
}
