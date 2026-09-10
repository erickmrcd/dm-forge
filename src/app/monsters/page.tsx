import Link from "next/link";
import { Plus } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Monsters" };

export default async function MonstersPage() {
  const monsters = await prisma.monster.findMany({
    where: { sourceType: "HOMEBREW" },
    orderBy: { name: "asc" },
    include: { _count: { select: { encounters: true } } },
  });
  return (
    <>
      <PageHeader
        eyebrow="Homebrew"
        title="Homebrew monsters"
        description="Editable original statblocks. SRD creatures live in the read-only Compendium."
        actions={
          <Link className="button button-primary" href="/monsters/new">
            <Plus size={15} /> New monster
          </Link>
        }
      />
      {monsters.length === 0 ? (
        <EmptyState>No monsters yet.</EmptyState>
      ) : (
        <div className="grid grid-3">
          {monsters.map((monster) => (
            <Link className="card card-link" href={`/monsters/${monster.id}`} key={monster.id}>
              <p className="eyebrow">CR {monster.challengeRating}</p>
              <h2 className="card-title">{monster.name}</h2>
              <p className="muted small">
                {monster.size} {monster.type}, {monster.alignment}
              </p>
              <div className="meta-row">
                <span>AC {monster.armorClass}</span>
                <span>{monster.hitPoints} HP</span>
                <span>{monster._count.encounters} encounters</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
