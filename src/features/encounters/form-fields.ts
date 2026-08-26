import type { FormField } from "@/components/entity-form";

export function encounterFields(adventures: Array<{ id: string; name: string }>): FormField[] {
  return [
    {
      name: "adventureId",
      label: "Adventure",
      type: "select",
      required: true,
      wide: true,
      options: adventures.map((adventure) => ({ label: adventure.name, value: adventure.id })),
    },
    { name: "name", label: "Encounter name", required: true, wide: true },
    { name: "description", label: "Description", type: "textarea", wide: true },
    { name: "notes", label: "DM notes", type: "textarea", wide: true },
  ];
}
