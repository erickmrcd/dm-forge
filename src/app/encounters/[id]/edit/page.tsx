import { notFound } from "next/navigation";
import { updateEncounterAction } from "@/app/actions";
import { EntityForm } from "@/components/entity-form";
import { PageHeader } from "@/components/page-header";
import { encounterFields } from "@/features/encounters/form-fields";
import { prisma } from "@/lib/prisma";

export default async function EditEncounterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [encounter, adventures] = await Promise.all([
    prisma.encounter.findUnique({ where: { id } }),
    prisma.adventure.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!encounter) notFound();
  return (
    <>
      <PageHeader eyebrow="Encounter" title={`Edit ${encounter.name}`} />
      <EntityForm
        action={updateEncounterAction.bind(null, id)}
        fields={encounterFields(adventures)}
        values={encounter}
        submitLabel="Save encounter"
        cancelHref={`/encounters/${id}`}
      />
    </>
  );
}
