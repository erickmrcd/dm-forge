import type { FormField } from "@/components/entity-form";

export const chapterFields: FormField[] = [
  { name: "adventureId", label: "Adventure", type: "hidden" },
  { name: "title", label: "Chapter title", required: true, wide: true },
  { name: "summary", label: "Summary", type: "textarea", wide: true },
];
