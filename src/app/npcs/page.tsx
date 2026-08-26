import Link from "next/link";
import { Plus } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "NPCs" };

export default async function NpcsPage() {
  const npcs = await prisma.npc.findMany({
    orderBy: { name: "asc" },
    include: { campaign: true, _count: { select: { scenes: true } } },
  });
  return (
    <>
      <PageHeader
        eyebrow="Knowledge base"
        title="NPCs"
        description="Campaign people remain single records, even when they appear in many scenes."
        actions={
          <Link className="button button-primary" href="/npcs/new">
            <Plus size={15} /> New NPC
          </Link>
        }
      />
      {npcs.length === 0 ? (
        <EmptyState>No NPCs yet.</EmptyState>
      ) : (
        <div className="grid grid-3">
          {npcs.map((npc) => (
            <Link className="card card-link" href={`/npcs/${npc.id}`} key={npc.id}>
              <p className="eyebrow">{npc.campaign.name}</p>
              <h2 className="card-title">{npc.name}</h2>
              <p className="muted small">{npc.title || npc.description || "No description"}</p>
              <div className="meta-row">
                <span>{npc._count.scenes} linked scenes</span>
                {npc.armorClass !== null ? <span>AC {npc.armorClass}</span> : null}
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
