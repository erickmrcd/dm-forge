import Link from "next/link";
import { createNpcAction } from "@/app/actions";
import { EntityForm } from "@/components/entity-form";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { npcFields } from "@/features/npcs/form-fields";
import { prisma } from "@/lib/prisma";

export default async function NewNpcPage({
  searchParams,
}: {
  searchParams: Promise<{ campaignId?: string }>;
}) {
  const { campaignId } = await searchParams;
  const [campaigns, monsters] = await Promise.all([
    prisma.campaign.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.monster.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, sourceType: true },
    }),
  ]);
  return (
    <>
      <PageHeader eyebrow="Knowledge base" title="New NPC" />
      {campaigns.length === 0 ? (
        <EmptyState>
          Create a <Link href="/campaigns/new">campaign</Link> first.
        </EmptyState>
      ) : (
        <EntityForm
          action={createNpcAction}
          fields={npcFields(campaigns, monsters)}
          values={{ campaignId: campaignId ?? campaigns[0]!.id }}
          submitLabel="Create NPC"
          cancelHref="/npcs"
        />
      )}
    </>
  );
}
