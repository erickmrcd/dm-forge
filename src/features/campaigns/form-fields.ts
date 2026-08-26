import type { FormField } from "@/components/entity-form";

export const campaignFields: FormField[] = [
  { name: "name", label: "Campaign name", required: true, wide: true },
  { name: "description", label: "Description", type: "textarea", wide: true },
];
