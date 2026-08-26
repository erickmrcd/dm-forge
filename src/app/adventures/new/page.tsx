import Link from "next/link";
import { createAdventureAction } from "@/app/actions";
import { EntityForm } from "@/components/entity-form";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { adventureFields } from "@/features/adventures/form-fields";
import { prisma } from "@/lib/prisma";

export default async function NewAdventurePage({
  searchParams,
}: {
  searchParams: Promise<{ campaignId?: string }>;
}) {
  const { campaignId } = await searchParams;
  const campaigns = await prisma.campaign.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  return (
    <>
      <PageHeader eyebrow="Adventures" title="New adventure" />
      {campaigns.length === 0 ? (
        <EmptyState>
          Create a <Link href="/campaigns/new">campaign</Link> first.
        </EmptyState>
      ) : (
        <EntityForm
          action={createAdventureAction}
          fields={adventureFields(campaigns)}
          values={{ campaignId: campaignId ?? campaigns[0]!.id, status: "DRAFT" }}
          submitLabel="Create adventure"
          cancelHref="/adventures"
        />
      )}
    </>
  );
}
