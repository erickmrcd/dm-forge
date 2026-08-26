import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil, Plus } from "lucide-react";
import { DeleteButton } from "@/components/delete-button";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { deleteCampaignAction } from "@/app/actions";
import { levelRange, labelForStatus } from "@/lib/format";
import { prisma } from "@/lib/prisma";

export default async function CampaignPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  const campaign = await prisma.campaign.findUnique({
    where: { id },
    include: {
      adventures: {
        orderBy: { updatedAt: "desc" },
        include: { _count: { select: { chapters: true, encounters: true, puzzles: true } } },
      },
      npcs: { orderBy: { name: "asc" }, take: 6 },
    },
  });
  if (!campaign) notFound();
  return (
    <>
      <PageHeader
        eyebrow="Campaign"
        title={campaign.name}
        description={campaign.description || "No description yet."}
        actions={
          <>
            <Link className="button" href={`/campaigns/${id}/edit`}>
              <Pencil size={14} /> Edit
            </Link>
            <DeleteButton action={deleteCampaignAction.bind(null, id)} />
          </>
        }
      />
      {error ? <p className="form-error">{error}</p> : null}
      <section className="section">
        <div className="section-heading">
          <h2 className="section-title">Adventures</h2>
          <Link className="button button-quiet" href={`/adventures/new?campaignId=${id}`}>
            <Plus size={14} /> Add adventure
          </Link>
        </div>
        {campaign.adventures.length === 0 ? (
          <EmptyState>No adventures in this campaign.</EmptyState>
        ) : (
          <div className="grid grid-2">
            {campaign.adventures.map((adventure) => (
              <Link
                className="card card-link"
                href={`/adventures/${adventure.id}`}
                key={adventure.id}
              >
                <span className="badge">{labelForStatus(adventure.status)}</span>
                <h3 className="card-title" style={{ marginTop: ".8rem" }}>
                  {adventure.name}
                </h3>
                <p className="muted small">
                  {levelRange(adventure.recommendedLevelMin, adventure.recommendedLevelMax)}
                </p>
                <div className="meta-row">
                  <span>{adventure._count.chapters} chapters</span>
                  <span>{adventure._count.encounters} encounters</span>
                  <span>{adventure._count.puzzles} puzzles</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
      <section className="section">
        <div className="section-heading">
          <h2 className="section-title">Campaign NPCs</h2>
          <Link className="button button-quiet" href={`/npcs/new?campaignId=${id}`}>
            <Plus size={14} /> Add NPC
          </Link>
        </div>
        {campaign.npcs.length === 0 ? (
          <EmptyState>No campaign NPCs yet.</EmptyState>
        ) : (
          <div className="list">
            {campaign.npcs.map((npc) => (
              <Link className="list-item" href={`/npcs/${npc.id}`} key={npc.id}>
                <div>
                  <strong>{npc.name}</strong>
                  <div className="muted small">{npc.title || "No title"}</div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
