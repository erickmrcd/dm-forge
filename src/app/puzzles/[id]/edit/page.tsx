import { notFound } from "next/navigation";
import { updatePuzzleAction } from "@/app/actions";
import { EntityForm } from "@/components/entity-form";
import { PageHeader } from "@/components/page-header";
import { puzzleFields } from "@/features/puzzles/form-fields";
import { prisma } from "@/lib/prisma";

export default async function EditPuzzlePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [puzzle, adventures] = await Promise.all([
    prisma.puzzle.findUnique({ where: { id } }),
    prisma.adventure.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!puzzle) notFound();
  return (
    <>
      <PageHeader eyebrow="Puzzle" title={`Edit ${puzzle.name}`} />
      <EntityForm
        action={updatePuzzleAction.bind(null, id)}
        fields={puzzleFields(adventures)}
        values={puzzle}
        submitLabel="Save puzzle"
        cancelHref={`/puzzles/${id}`}
      />
    </>
  );
}
