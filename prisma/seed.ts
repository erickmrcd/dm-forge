import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { parseChallengeRating, slugify } from "../src/domain/monster";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required to seed the database.");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

const entry = (name: string, description: string) => ({ name, description });

async function main() {
  await prisma.campaign.deleteMany({ where: { name: "Boareskyr Chronicles" } });
  await prisma.monster.deleteMany({ where: { sourceReference: "DM Forge sample" } });

  const campaign = await prisma.campaign.create({
    data: {
      name: "Boareskyr Chronicles",
      description:
        "An original campaign about broken vows, a silent mining hold, and what waits below it.",
    },
  });

  const adventure = await prisma.adventure.create({
    data: {
      campaignId: campaign.id,
      name: "Mina de los Tres Juramentos",
      description:
        "The party enters the abandoned Khardum mine to learn why its three founding oaths were broken.",
      recommendedLevelMin: 5,
      recommendedLevelMax: 10,
      status: "DRAFT",
    },
  });

  const chapterData = [
    ["Llegada a Khardum", "The road, the silent gates, and the last living witness."],
    ["Las galerías abandonadas", "Old machinery, hungry shadows, and fragments of the oaths."],
    ["El corazón de la mina", "The anvil vault and its bound guardian."],
  ] as const;
  const chapters = await Promise.all(
    chapterData.map(([title, summary], index) =>
      prisma.chapter.create({
        data: { adventureId: adventure.id, title, summary, order: index + 1 },
      }),
    ),
  );

  const scenes = [];
  const sceneData = [
    [chapters[0]!.id, "Las puertas silenciosas", "A first look at the sealed mining hold."],
    [chapters[0]!.id, "La vigilia de Neral", "The survivor warns the party about the bells."],
    [chapters[1]!.id, "Galería occidental", "Collapsed rails conceal a scavenger nest."],
    [chapters[1]!.id, "El fresco de los hermanos", "A damaged mural preserves the first clue."],
    [chapters[2]!.id, "La sala de los yunques", "Three anvils wait beneath the founding vows."],
    [chapters[2]!.id, "El Guardián de Piedra", "The oathbound sentinel blocks the final descent."],
  ] as const;

  const chapterOrders = new Map<string, number>();
  for (const [chapterId, title, summary] of sceneData) {
    const order = (chapterOrders.get(chapterId) ?? 0) + 1;
    chapterOrders.set(chapterId, order);
    scenes.push(
      await prisma.scene.create({
        data: {
          chapterId,
          title,
          summary,
          order,
          readAloud:
            title === "La sala de los yunques"
              ? "Three black anvils stand in a triangle. Above them, three stone brothers hold out empty hands."
              : `The air changes as you enter ${title.toLowerCase()}; dust hangs motionless in your lantern light.`,
          dmNotes:
            title === "El Guardián de Piedra"
              ? "If Los Tres Juramentos was solved, remove Stone Resolve and begin the guardian at 72 HP."
              : "Reveal information gradually. Keep the broken-oath motif visible but unexplained.",
        },
      }),
    );
  }

  const npcs = await Promise.all(
    [
      {
        name: "Neral Voss",
        title: "Last watchman of Khardum",
        description: "A tired dwarf who refuses to abandon the gate.",
        appearance: "Ash-grey beard bound with a cracked bronze ring.",
        personality: "Careful, terse, and unexpectedly kind.",
        motivation: "See the founding vows restored.",
        secret: "He rang the evacuation bell too late.",
        notes: "Knows the first half of the capataz inscription.",
        armorClass: 13,
        hitPoints: 18,
        speed: "25 ft.",
        strength: 12,
        dexterity: 10,
        constitution: 14,
        intelligence: 11,
        wisdom: 14,
        charisma: 9,
      },
      {
        name: "Captain Ervan",
        title: "Missing expedition leader",
        description: "A disciplined surveyor trapped in the lower works.",
        appearance: "Red cloak, brass compass, scar over one eyebrow.",
        personality: "Direct and protective.",
        motivation: "Bring every surviving miner home.",
        secret: "He opened the western seal.",
        notes: "Can identify the guardian's maker mark.",
      },
      {
        name: "Sister Maela",
        title: "Keeper of the Third Oath",
        description: "An itinerant priest who followed the party to Khardum.",
        appearance: "Travel-stained blue robes and ink-black gloves.",
        personality: "Patient, incisive, never hurried.",
        motivation: "Prevent the oath spirit from escaping.",
        secret: "Her order destroyed the original oath tablet.",
        notes: "Offers context, not solutions.",
      },
      {
        name: "Brindle",
        title: "Tunnel scavenger",
        description: "A goblin prospector with a gift for surviving cave-ins.",
        appearance: "Oversized helmet covered in candle stubs.",
        personality: "Fast-talking and superstitious.",
        motivation: "Recover a silver tooth from the lower gallery.",
        secret: "Has already found a safe route around the rats.",
        notes: "Useful guide if treated fairly.",
      },
    ].map((data) => prisma.npc.create({ data: { campaignId: campaign.id, ...data } })),
  );

  await prisma.scene.update({
    where: { id: scenes[1]!.id },
    data: { npcs: { connect: [{ id: npcs[0]!.id }, { id: npcs[2]!.id }] } },
  });
  await prisma.scene.update({
    where: { id: scenes[2]!.id },
    data: { npcs: { connect: [{ id: npcs[3]!.id }, { id: npcs[1]!.id }] } },
  });

  const monsterData = [
    {
      name: "Oathbound Stone Guardian",
      size: "Large",
      type: "construct",
      alignment: "unaligned",
      armorClass: 17,
      hitPoints: 95,
      hitDice: "10d10 + 40",
      speed: "30 ft.",
      strength: 19,
      dexterity: 8,
      constitution: 18,
      intelligence: 6,
      wisdom: 12,
      charisma: 5,
      challengeRating: "5",
      proficiencyBonus: 3,
      experiencePoints: 1800,
      savingThrows: { con: "+7", wis: "+4" },
      skills: { perception: "+4" },
      damageResistances: ["bludgeoning from nonmagical attacks"],
      conditionImmunities: ["charmed", "exhaustion", "poisoned"],
      senses: "darkvision 60 ft., passive Perception 14",
      languages: "understands Dwarvish but cannot speak",
      traits: [
        entry("Stone Resolve", "The guardian has advantage on saves against being moved."),
        entry("Broken Oath", "This trait is disabled when Los Tres Juramentos is solved."),
      ],
      actions: [
        entry("Multiattack", "The guardian makes two Granite Fist attacks."),
        entry("Granite Fist", "+7 to hit, reach 10 ft.; 13 (2d8 + 4) bludgeoning damage."),
      ],
    },
    {
      name: "Ashen Tunnel Ghoul",
      size: "Medium",
      type: "undead",
      alignment: "chaotic evil",
      armorClass: 13,
      hitPoints: 27,
      hitDice: "5d8 + 5",
      speed: "30 ft., climb 20 ft.",
      strength: 13,
      dexterity: 16,
      constitution: 12,
      intelligence: 7,
      wisdom: 10,
      charisma: 6,
      challengeRating: "1",
      proficiencyBonus: 2,
      experiencePoints: 200,
      savingThrows: {},
      skills: { stealth: "+5" },
      damageImmunities: ["poison"],
      conditionImmunities: ["poisoned"],
      senses: "darkvision 60 ft., passive Perception 10",
      languages: "understands Common and Dwarvish",
      traits: [entry("Dust Camouflage", "Advantage on Dexterity (Stealth) checks in rubble.")],
      actions: [entry("Claws", "+5 to hit; 7 (1d8 + 3) slashing damage.")],
    },
    {
      name: "Ironwhisker Rat",
      size: "Small",
      type: "beast",
      alignment: "unaligned",
      armorClass: 12,
      hitPoints: 9,
      hitDice: "2d6 + 2",
      speed: "30 ft., climb 20 ft.",
      strength: 7,
      dexterity: 15,
      constitution: 12,
      intelligence: 2,
      wisdom: 11,
      charisma: 4,
      challengeRating: "1/8",
      proficiencyBonus: 2,
      experiencePoints: 25,
      savingThrows: {},
      skills: { perception: "+2" },
      senses: "darkvision 30 ft., passive Perception 12",
      languages: "—",
      traits: [entry("Keen Smell", "Advantage on Wisdom (Perception) checks relying on smell.")],
      actions: [entry("Bite", "+4 to hit; 4 (1d4 + 2) piercing damage.")],
    },
    {
      name: "Echo Moth Swarm",
      size: "Medium",
      type: "swarm of Tiny beasts",
      alignment: "unaligned",
      armorClass: 12,
      hitPoints: 22,
      hitDice: "5d8",
      speed: "5 ft., fly 40 ft.",
      strength: 3,
      dexterity: 15,
      constitution: 10,
      intelligence: 1,
      wisdom: 12,
      charisma: 3,
      challengeRating: "1/2",
      proficiencyBonus: 2,
      experiencePoints: 100,
      savingThrows: {},
      skills: {},
      damageResistances: ["bludgeoning", "piercing", "slashing"],
      conditionImmunities: ["charmed", "frightened", "grappled", "prone"],
      senses: "blindsight 30 ft., passive Perception 11",
      languages: "—",
      traits: [entry("Swarm", "The swarm can occupy another creature's space.")],
      actions: [entry("Wing Static", "Creatures in the swarm take 10 (4d4) thunder damage.")],
    },
  ];

  const monsters = [];
  for (const data of monsterData) {
    monsters.push(
      await prisma.monster.create({
        data: {
          ...data,
          slug: `${slugify(data.name)}-sample`,
          challengeRatingValue: parseChallengeRating(data.challengeRating),
          sourceType: "HOMEBREW",
          sourceReference: "DM Forge sample",
          notes: "Original sample creature; replace or adapt freely.",
          damageVulnerabilities: [],
          damageResistances: data.damageResistances ?? [],
          damageImmunities: data.damageImmunities ?? [],
          conditionImmunities: data.conditionImmunities ?? [],
          bonusActions: [],
          reactions: [],
          legendaryActions: [],
        },
      }),
    );
  }

  const westernEncounter = await prisma.encounter.create({
    data: {
      adventureId: adventure.id,
      name: "Scavengers of the Western Gallery",
      description: "Tunnel predators rush from beneath the collapsed ore carts.",
      notes: "Brindle can reveal the rats' approach before initiative.",
      monsters: {
        create: [
          { monsterId: monsters[1]!.id, quantity: 2, notes: "Cling to the overhead rails." },
          { monsterId: monsters[2]!.id, quantity: 3, notes: "Flee when one remains." },
        ],
      },
      scenes: { connect: { id: scenes[2]!.id } },
    },
  });

  const guardianEncounter = await prisma.encounter.create({
    data: {
      adventureId: adventure.id,
      name: "Guardián de Piedra",
      description: "The oathbound construct awakens when the inner door is touched.",
      notes:
        "Narrative consequence: if Los Tres Juramentos was solved, start the guardian at 72 HP and ignore Stone Resolve.",
      monsters: {
        create: [
          {
            monsterId: monsters[0]!.id,
            quantity: 1,
            notes: "Faces the last character to speak an oath.",
          },
        ],
      },
      scenes: { connect: { id: scenes[5]!.id } },
    },
  });

  const oathPuzzle = await prisma.puzzle.create({
    data: {
      adventureId: adventure.id,
      name: "Los Tres Juramentos",
      purpose: "Weaken the Oathbound Stone Guardian.",
      setup: "Three anvils and three damaged inscriptions represent craft, kin, and duty.",
      solution: "Strike the anvils in the order craft, kin, duty while speaking each restored vow.",
      failureOutcome: "The guardian activates normally.",
      partialSuccessOutcome: "The guardian loses Stone Resolve.",
      successOutcome: "The guardian starts at 72 HP and loses Stone Resolve.",
      notes: `Apply the outcome manually to the encounter “${guardianEncounter.name}”.`,
      clues: {
        create: [
          { text: "Fresco de los tres hermanos", visibility: "OBVIOUS", order: 1 },
          {
            text: "Inscripción del capataz",
            skill: "Investigation",
            difficultyClass: 12,
            visibility: "DISCOVERABLE",
            order: 2,
          },
          {
            text: "Marcas de desgaste en los yunques",
            skill: "Investigation",
            difficultyClass: 15,
            visibility: "HIDDEN",
            order: 3,
          },
        ],
      },
      scenes: { connect: [{ id: scenes[3]!.id }, { id: scenes[4]!.id }] },
    },
  });

  await prisma.puzzle.create({
    data: {
      adventureId: adventure.id,
      name: "La balanza sin peso",
      purpose: "Open the miners' emergency cache without collapsing its shelf.",
      setup: "A balance is carved into the door, but both stone pans are empty.",
      solution: "Place equal promises, written by two different people, on the pans.",
      failureOutcome: "The cache seals for ten minutes and releases choking dust.",
      partialSuccessOutcome: "The cache opens, but one potion is crushed.",
      successOutcome: "The party recovers the intact emergency supplies.",
      notes: "A small thematic puzzle; do not let it halt progress.",
      clues: {
        create: [
          {
            text: "The word ‘weight’ has been deliberately scratched out.",
            visibility: "OBVIOUS",
            order: 1,
          },
          {
            text: "Faded signatures appear beneath both pans.",
            skill: "Perception",
            difficultyClass: 11,
            visibility: "DISCOVERABLE",
            order: 2,
          },
        ],
      },
      scenes: { connect: { id: scenes[2]!.id } },
    },
  });

  console.info(
    `Seeded ${campaign.name}: ${chapters.length} chapters, ${scenes.length} scenes, ${npcs.length} NPCs, ${monsters.length} monsters, 2 encounters and 2 puzzles.`,
  );
  void westernEncounter;
  void oathPuzzle;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
