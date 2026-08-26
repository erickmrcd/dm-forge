import Link from "next/link";
import { Plus } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Puzzles" };

export default async function PuzzlesPage() {
  const puzzles = await prisma.puzzle.findMany({
    orderBy: { name: "asc" },
    include: { adventure: true, _count: { select: { clues: true, scenes: true } } },
  });
  return (
    <>
      <PageHeader
        eyebrow="Knowledge base"
        title="Puzzles"
        description="Structured setups, clues, solutions, and explicit outcomes."
        actions={
          <Link className="button button-primary" href="/puzzles/new">
            <Plus size={15} /> New puzzle
          </Link>
        }
      />
      {puzzles.length === 0 ? (
        <EmptyState>No puzzles yet.</EmptyState>
      ) : (
        <div className="grid grid-2">
          {puzzles.map((puzzle) => (
            <Link className="card card-link" href={`/puzzles/${puzzle.id}`} key={puzzle.id}>
              <p className="eyebrow">{puzzle.adventure.name}</p>
              <h2 className="card-title">{puzzle.name}</h2>
              <p className="muted small">{puzzle.purpose || "No purpose defined"}</p>
              <div className="meta-row">
                <span>{puzzle._count.clues} clues</span>
                <span>{puzzle._count.scenes} linked scenes</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
