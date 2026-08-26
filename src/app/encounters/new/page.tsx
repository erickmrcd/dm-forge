import Link from "next/link";
import { createEncounterAction } from "@/app/actions";
import { EntityForm } from "@/components/entity-form";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { encounterFields } from "@/features/encounters/form-fields";
import { prisma } from "@/lib/prisma";

export default async function NewEncounterPage({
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
      <PageHeader eyebrow="Encounters" title="New encounter" />
      {adventures.length === 0 ? (
        <EmptyState>
          Create an <Link href="/adventures/new">adventure</Link> first.
        </EmptyState>
      ) : (
        <EntityForm
          action={createEncounterAction}
          fields={encounterFields(adventures)}
          values={{ adventureId: adventureId ?? adventures[0]!.id }}
          submitLabel="Create encounter"
          cancelHref="/encounters"
        />
      )}
    </>
  );
}
