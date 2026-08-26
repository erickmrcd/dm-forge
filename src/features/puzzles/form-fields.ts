import type { FormField } from "@/components/entity-form";

export function puzzleFields(adventures: Array<{ id: string; name: string }>): FormField[] {
  return [
    {
      name: "adventureId",
      label: "Adventure",
      type: "select",
      required: true,
      wide: true,
      options: adventures.map((adventure) => ({ label: adventure.name, value: adventure.id })),
    },
    { name: "name", label: "Puzzle name", required: true, wide: true },
    { name: "purpose", label: "Purpose", type: "textarea", wide: true },
    { name: "setup", label: "Setup", type: "textarea", wide: true },
    { name: "solution", label: "Solution", type: "textarea", wide: true },
    { name: "failureOutcome", label: "Failure outcome", type: "textarea", wide: true },
    {
      name: "partialSuccessOutcome",
      label: "Partial success outcome",
      type: "textarea",
      wide: true,
    },
    { name: "successOutcome", label: "Success outcome", type: "textarea", wide: true },
    { name: "notes", label: "DM notes", type: "textarea", wide: true },
  ];
}
