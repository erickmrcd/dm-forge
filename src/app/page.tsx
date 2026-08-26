import Link from "next/link";
import { ArrowRight, Plus } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { levelRange } from "@/lib/format";
import { prisma } from "@/lib/prisma";

export default async function DashboardPage() {
  const campaigns = await prisma.campaign.findMany({
    orderBy: { updatedAt: "desc" },
    include: {
      adventures: {
        orderBy: { updatedAt: "desc" },
        include: { chapters: { include: { _count: { select: { scenes: true } } } } },
      },
    },
  });

  return (
    <>
      <PageHeader
        eyebrow="Dungeon Master workspace"
        title="DM Forge"
        description="Build campaigns, connect reusable knowledge, and find what you need while the table is waiting."
        actions={
          <Link className="button button-primary" href="/campaigns/new">
            <Plus size={15} /> New campaign
          </Link>
        }
      />
      <div className="section-heading">
        <h2 className="section-title">Campaigns</h2>
        <span className="muted small">{campaigns.length} total</span>
      </div>
      {campaigns.length === 0 ? (
        <EmptyState>No campaigns yet. Create the first one to begin forging.</EmptyState>
      ) : (
        <div className="grid grid-2">
          {campaigns.map((campaign) => {
            const featured = campaign.adventures[0];
            const chapters = campaign.adventures.reduce(
              (sum, adventure) => sum + adventure.chapters.length,
              0,
            );
            const scenes = campaign.adventures.reduce(
              (sum, adventure) =>
                sum +
                adventure.chapters.reduce((inner, chapter) => inner + chapter._count.scenes, 0),
              0,
            );
            return (
              <Link className="card card-link" href={`/campaigns/${campaign.id}`} key={campaign.id}>
                <p className="eyebrow">Campaign</p>
                <h2 className="card-title">{campaign.name}</h2>
                <p className="muted small">{campaign.description || "No description yet."}</p>
                <div className="meta-row">
                  <span>{campaign.adventures.length} adventures</span>
                  <span>{chapters} chapters</span>
                  <span>{scenes} scenes</span>
                  {featured ? (
                    <span>
                      {levelRange(featured.recommendedLevelMin, featured.recommendedLevelMax)}
                    </span>
                  ) : null}
                </div>
                <div className="actions" style={{ marginTop: "1rem" }}>
                  <span className="small">Open campaign</span>
                  <ArrowRight size={14} />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
