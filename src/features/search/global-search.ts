import { monsterHref } from "../../domain/monster";
import type { PrismaClient } from "../../generated/prisma/client";

export type GlobalSearchResult = {
  id: string;
  name: string;
  type: string;
  href: string;
  context?: string;
};

export async function globalSearch(
  rawQuery: string,
  client: PrismaClient,
): Promise<GlobalSearchResult[]> {
  const query = rawQuery.trim();
  if (!query) return [];

  const [
    campaigns,
    adventures,
    scenes,
    npcs,
    monsters,
    spells,
    magicItems,
    classes,
    subclasses,
    feats,
    species,
    backgrounds,
    encounters,
    puzzles,
    conditions,
    equipment,
    rules,
  ] = await Promise.all([
    client.campaign.findMany({
      where: { name: { contains: query, mode: "insensitive" } },
      take: 20,
    }),
    client.adventure.findMany({
      where: { name: { contains: query, mode: "insensitive" } },
      include: { campaign: true },
      take: 20,
    }),
    client.scene.findMany({
      where: { title: { contains: query, mode: "insensitive" } },
      include: { chapter: true },
      take: 20,
    }),
    client.npc.findMany({
      where: { name: { contains: query, mode: "insensitive" } },
      include: { campaign: true },
      take: 20,
    }),
    client.monster.findMany({
      where: { name: { contains: query, mode: "insensitive" } },
      take: 20,
    }),
    client.spell.findMany({
      where: { name: { contains: query, mode: "insensitive" } },
      take: 20,
    }),
    client.magicItem.findMany({
      where: { name: { contains: query, mode: "insensitive" } },
      take: 20,
    }),
    client.characterClass.findMany({
      where: { name: { contains: query, mode: "insensitive" } },
      take: 20,
    }),
    client.subclass.findMany({
      where: { name: { contains: query, mode: "insensitive" } },
      include: { characterClass: true },
      take: 20,
    }),
    client.feat.findMany({
      where: { name: { contains: query, mode: "insensitive" } },
      take: 20,
    }),
    client.species.findMany({
      where: { name: { contains: query, mode: "insensitive" } },
      take: 20,
    }),
    client.background.findMany({
      where: { name: { contains: query, mode: "insensitive" } },
      include: { originFeat: true, features: { orderBy: { order: "asc" }, take: 1 } },
      take: 20,
    }),
    client.encounter.findMany({
      where: { name: { contains: query, mode: "insensitive" } },
      include: { adventure: true },
      take: 20,
    }),
    client.puzzle.findMany({
      where: { name: { contains: query, mode: "insensitive" } },
      include: { adventure: true },
      take: 20,
    }),
    client.condition.findMany({
      where: { name: { contains: query, mode: "insensitive" }, sourceType: "SRD_5_1" },
      take: 20,
    }),
    client.equipment.findMany({
      where: { name: { contains: query, mode: "insensitive" }, sourceType: "SRD_5_1" },
      take: 20,
    }),
    client.ruleArticle.findMany({
      where: { title: { contains: query, mode: "insensitive" }, sourceType: "SRD_5_1" },
      take: 20,
    }),
  ]);

  return [
    ...campaigns.map((item) => ({
      id: item.id,
      name: item.name,
      type: "Campaign",
      href: `/campaigns/${item.id}`,
    })),
    ...adventures.map((item) => ({
      id: item.id,
      name: item.name,
      type: "Adventure",
      href: `/adventures/${item.id}`,
      context: item.campaign.name,
    })),
    ...scenes.map((item) => ({
      id: item.id,
      name: item.title,
      type: "Scene",
      href: `/scenes/${item.id}`,
      context: item.chapter.title,
    })),
    ...npcs.map((item) => ({
      id: item.id,
      name: item.name,
      type: "NPC",
      href: `/npcs/${item.id}`,
      context: item.campaign.name,
    })),
    ...monsters.map((item) => ({
      id: item.id,
      name: item.name,
      type:
        item.sourceType === "SRD_5_1"
          ? "Monster · SRD 5.1"
          : item.sourceType === "PRIVATE_PDF"
            ? "Monster · Private PDF"
            : "Monster · Homebrew",
      href: monsterHref(item),
      context: `CR ${item.challengeRating}`,
    })),
    ...spells.map((item) => ({
      id: item.id,
      name: item.name,
      type: "Spell",
      href: `/compendium/spells/${item.slug}`,
      context: `${item.level === 0 ? "Cantrip" : `Level ${item.level}`} · ${item.school.replaceAll("_", " ").toLowerCase()}`,
    })),
    ...magicItems.map((item) => ({
      id: item.id,
      name: item.name,
      type: "Magic Item",
      href: `/compendium/magic-items/${item.slug}`,
      context: `${item.rarity.replaceAll("_", " ").toLowerCase()} · ${item.category.replaceAll("_", " ").toLowerCase()}`,
    })),
    ...classes.map((item) => ({
      id: item.id,
      name: item.name,
      type: "Class",
      href: `/compendium/classes/${item.slug}`,
      context: `d${item.hitDie} · ${item.ruleset.replaceAll("_", " ")}`,
    })),
    ...subclasses.map((item) => ({
      id: item.id,
      name: item.name,
      type: "Subclass",
      href: `/compendium/subclasses/${item.slug}`,
      context: item.characterClass.name,
    })),
    ...feats.map((item) => ({
      id: item.id,
      name: item.name,
      type: "Feat",
      href: `/compendium/feats/${item.slug}`,
      context: item.prerequisiteText ?? "No prerequisite stated",
    })),
    ...species.map((item) => ({
      id: item.id,
      name: item.name,
      type: "Species",
      href: `/compendium/species/${item.slug}`,
      context: `${item.size ? item.size.replaceAll("_", " ") : item.sizeOptions.join(" / ") || "Size not stated"} · ${item.ruleset.replaceAll("_", " ")}`,
    })),
    ...backgrounds.map((item) => ({
      id: item.id,
      name: item.name,
      type: "Background",
      href: `/compendium/backgrounds/${item.slug}`,
      context:
        item.originFeat?.name ??
        item.originFeatText ??
        item.features[0]?.name ??
        item.ruleset.replaceAll("_", " "),
    })),
    ...encounters.map((item) => ({
      id: item.id,
      name: item.name,
      type: "Encounter",
      href: `/encounters/${item.id}`,
      context: item.adventure.name,
    })),
    ...puzzles.map((item) => ({
      id: item.id,
      name: item.name,
      type: "Puzzle",
      href: `/puzzles/${item.id}`,
      context: item.adventure.name,
    })),
    ...conditions.map((item) => ({
      id: item.id,
      name: item.name,
      type: "Condition",
      href: `/compendium/conditions/${item.slug}`,
      context: "SRD 5.1",
    })),
    ...equipment.map((item) => ({
      id: item.id,
      name: item.name,
      type: "Equipment",
      href: `/compendium/equipment/${item.slug}`,
      context: item.category,
    })),
    ...rules.map((item) => ({
      id: item.id,
      name: item.title,
      type: "Rule",
      href: `/compendium/rules/${item.slug}`,
      context: item.category,
    })),
  ];
}
