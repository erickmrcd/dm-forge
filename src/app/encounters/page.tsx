import Link from "next/link";
import { Plus } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Encounters" };

export default async function EncountersPage() {
  const encounters = await prisma.encounter.findMany({
    orderBy: { name: "asc" },
    include: { adventure: true, monsters: true, _count: { select: { scenes: true } } },
  });
  return (
    <>
      <PageHeader
        eyebrow="Knowledge base"
        title="Encounters"
        description="Reusable encounter notes and their monster rosters."
        actions={
          <Link className="button button-primary" href="/encounters/new">
            <Plus size={15} /> New encounter
          </Link>
        }
      />
      {encounters.length === 0 ? (
        <EmptyState>No encounters yet.</EmptyState>
      ) : (
        <div className="grid grid-2">
          {encounters.map((encounter) => (
            <Link
              className="card card-link"
              href={`/encounters/${encounter.id}`}
              key={encounter.id}
            >
              <p className="eyebrow">{encounter.adventure.name}</p>
              <h2 className="card-title">{encounter.name}</h2>
              <p className="muted small">{encounter.description || "No description"}</p>
              <div className="meta-row">
                <span>
                  {encounter.monsters.reduce((sum, item) => sum + item.quantity, 0)} creatures
                </span>
                <span>{encounter._count.scenes} linked scenes</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
