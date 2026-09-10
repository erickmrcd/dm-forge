import type { FormField } from "@/components/entity-form";

export function npcFields(
  campaigns: Array<{ id: string; name: string }>,
  monsters: Array<{
    id: string;
    name: string;
    sourceType: "SRD_5_1" | "PRIVATE_PDF" | "HOMEBREW";
  }> = [],
): FormField[] {
  return [
    {
      name: "campaignId",
      label: "Campaign",
      type: "select",
      required: true,
      wide: true,
      options: campaigns.map((campaign) => ({ label: campaign.name, value: campaign.id })),
    },
    { name: "name", label: "Name", required: true },
    { name: "title", label: "Title or role" },
    { name: "description", label: "Description", type: "textarea", wide: true },
    { name: "appearance", label: "Appearance", type: "textarea", wide: true },
    { name: "personality", label: "Personality", type: "textarea", wide: true },
    { name: "motivation", label: "Motivation", type: "textarea", wide: true },
    { name: "secret", label: "Secret (DM only)", type: "textarea", wide: true },
    { name: "notes", label: "Notes", type: "textarea", wide: true },
    {
      name: "baseMonsterId",
      label: "Base statblock (optional)",
      type: "select",
      wide: true,
      options: [
        { label: "No base statblock", value: "" },
        ...monsters.map((monster) => ({
          label: `${monster.name} · ${
            monster.sourceType === "SRD_5_1"
              ? "SRD 5.1"
              : monster.sourceType === "PRIVATE_PDF"
                ? "Private PDF"
                : "Homebrew"
          }`,
          value: monster.id,
        })),
      ],
    },
    { name: "armorClass", label: "Armor class", type: "number", min: 0, max: 40 },
    { name: "hitPoints", label: "Hit points", type: "number", min: 0 },
    { name: "speed", label: "Speed", placeholder: "30 ft." },
    { name: "strength", label: "Strength", type: "number", min: 1, max: 30 },
    { name: "dexterity", label: "Dexterity", type: "number", min: 1, max: 30 },
    { name: "constitution", label: "Constitution", type: "number", min: 1, max: 30 },
    { name: "intelligence", label: "Intelligence", type: "number", min: 1, max: 30 },
    { name: "wisdom", label: "Wisdom", type: "number", min: 1, max: 30 },
    { name: "charisma", label: "Charisma", type: "number", min: 1, max: 30 },
  ];
}
