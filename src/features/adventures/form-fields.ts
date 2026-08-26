import type { FormField } from "@/components/entity-form";

export function adventureFields(campaigns: Array<{ id: string; name: string }>): FormField[] {
  return [
    {
      name: "campaignId",
      label: "Campaign",
      type: "select",
      required: true,
      wide: true,
      options: campaigns.map((campaign) => ({ label: campaign.name, value: campaign.id })),
    },
    { name: "name", label: "Adventure name", required: true, wide: true },
    { name: "description", label: "Description", type: "textarea", wide: true },
    { name: "recommendedLevelMin", label: "Minimum level", type: "number", min: 1, max: 20 },
    { name: "recommendedLevelMax", label: "Maximum level", type: "number", min: 1, max: 20 },
    {
      name: "status",
      label: "Status",
      type: "select",
      options: ["DRAFT", "READY", "RUNNING", "COMPLETED", "ARCHIVED"].map((value) => ({
        value,
        label: value.charAt(0) + value.slice(1).toLowerCase(),
      })),
    },
  ];
}
