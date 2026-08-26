import type { FormField } from "@/components/entity-form";

export const sceneFields: FormField[] = [
  { name: "chapterId", label: "Chapter", type: "hidden" },
  { name: "title", label: "Scene title", required: true, wide: true },
  { name: "summary", label: "Summary", type: "textarea", wide: true },
  {
    name: "readAloud",
    label: "Read aloud",
    type: "textarea",
    wide: true,
    placeholder: "Text to read or paraphrase to the players…",
  },
  {
    name: "dmNotes",
    label: "DM notes",
    type: "textarea",
    wide: true,
    placeholder: "Secrets, consequences, and running notes…",
  },
];
