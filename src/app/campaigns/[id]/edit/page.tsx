import { notFound } from "next/navigation";
import { updateCampaignAction } from "@/app/actions";
import { EntityForm } from "@/components/entity-form";
import { PageHeader } from "@/components/page-header";
import { campaignFields } from "@/features/campaigns/form-fields";
import { prisma } from "@/lib/prisma";

export default async function EditCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const campaign = await prisma.campaign.findUnique({ where: { id } });
  if (!campaign) notFound();
  return (
    <>
      <PageHeader eyebrow="Campaign" title={`Edit ${campaign.name}`} />
      <EntityForm
        action={updateCampaignAction.bind(null, id)}
        fields={campaignFields}
        values={campaign}
        submitLabel="Save campaign"
        cancelHref={`/campaigns/${id}`}
      />
    </>
  );
}
