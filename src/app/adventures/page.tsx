import Link from "next/link";
import { Plus } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { labelForStatus, levelRange } from "@/lib/format";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Adventures" };

export default async function AdventuresPage() {
  const adventures = await prisma.adventure.findMany({
    orderBy: { updatedAt: "desc" },
    include: { campaign: true, _count: { select: { chapters: true } } },
  });
  return (
    <>
      <PageHeader
        eyebrow="Create"
        title="Adventures"
        description="Structured arcs contained by campaigns."
        actions={
          <Link className="button button-primary" href="/adventures/new">
            <Plus size={15} /> New adventure
          </Link>
        }
      />
      {adventures.length === 0 ? (
        <EmptyState>No adventures yet.</EmptyState>
      ) : (
        <div className="list">
          {adventures.map((adventure) => (
            <Link className="list-item" href={`/adventures/${adventure.id}`} key={adventure.id}>
              <div>
                <strong>{adventure.name}</strong>
                <div className="muted small">
                  {adventure.campaign.name} ·{" "}
                  {levelRange(adventure.recommendedLevelMin, adventure.recommendedLevelMax)}
                </div>
              </div>
              <div className="actions">
                <span className="badge">{labelForStatus(adventure.status)}</span>
                <span className="muted small">{adventure._count.chapters} chapters</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
