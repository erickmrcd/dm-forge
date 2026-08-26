import { EntityForm } from "@/components/entity-form";
import { PageHeader } from "@/components/page-header";
import { campaignFields } from "@/features/campaigns/form-fields";
import { createCampaignAction } from "@/app/actions";

export const metadata = { title: "New campaign" };

export default function NewCampaignPage() {
  return (
    <>
      <PageHeader
        eyebrow="Campaigns"
        title="New campaign"
        description="Start with a durable home for related adventures and NPCs."
      />
      <EntityForm
        action={createCampaignAction}
        fields={campaignFields}
        submitLabel="Create campaign"
        cancelHref="/campaigns"
      />
    </>
  );
}
