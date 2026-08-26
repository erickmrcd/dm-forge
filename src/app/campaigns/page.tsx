import Link from "next/link";
import { Plus } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Campaigns" };

export default async function CampaignsPage() {
  const campaigns = await prisma.campaign.findMany({
    orderBy: { updatedAt: "desc" },
    include: { _count: { select: { adventures: true, npcs: true } } },
  });
  return (
    <>
      <PageHeader
        eyebrow="Library"
        title="Campaigns"
        description="The top-level worlds and stories you run."
        actions={
          <Link className="button button-primary" href="/campaigns/new">
            <Plus size={15} /> New campaign
          </Link>
        }
      />
      {campaigns.length === 0 ? (
        <EmptyState>No campaigns yet.</EmptyState>
      ) : (
        <div className="list">
          {campaigns.map((campaign) => (
            <Link className="list-item" href={`/campaigns/${campaign.id}`} key={campaign.id}>
              <div>
                <strong>{campaign.name}</strong>
                <div className="muted small">{campaign.description || "No description"}</div>
              </div>
              <div className="meta-row">
                <span>{campaign._count.adventures} adventures</span>
                <span>{campaign._count.npcs} NPCs</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
