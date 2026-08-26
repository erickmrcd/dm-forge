import Link from "next/link";
import { createPuzzleAction } from "@/app/actions";
import { EntityForm } from "@/components/entity-form";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { puzzleFields } from "@/features/puzzles/form-fields";
import { prisma } from "@/lib/prisma";

export default async function NewPuzzlePage({
  searchParams,
}: {
  searchParams: Promise<{ adventureId?: string }>;
}) {
  const { adventureId } = await searchParams;
  const adventures = await prisma.adventure.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  return (
    <>
      <PageHeader eyebrow="Puzzles" title="New puzzle" />
      {adventures.length === 0 ? (
        <EmptyState>
          Create an <Link href="/adventures/new">adventure</Link> first.
        </EmptyState>
      ) : (
        <EntityForm
          action={createPuzzleAction}
          fields={puzzleFields(adventures)}
          values={{ adventureId: adventureId ?? adventures[0]!.id }}
          submitLabel="Create puzzle"
          cancelHref="/puzzles"
        />
      )}
    </>
  );
}
