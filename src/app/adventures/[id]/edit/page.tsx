import { notFound } from "next/navigation";
import { updateAdventureAction } from "@/app/actions";
import { EntityForm } from "@/components/entity-form";
import { PageHeader } from "@/components/page-header";
import { adventureFields } from "@/features/adventures/form-fields";
import { prisma } from "@/lib/prisma";

export default async function EditAdventurePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [adventure, campaigns] = await Promise.all([
    prisma.adventure.findUnique({ where: { id } }),
    prisma.campaign.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!adventure) notFound();
  return (
    <>
      <PageHeader eyebrow="Adventure" title={`Edit ${adventure.name}`} />
      <EntityForm
        action={updateAdventureAction.bind(null, id)}
        fields={adventureFields(campaigns)}
        values={adventure}
        submitLabel="Save adventure"
        cancelHref={`/adventures/${id}`}
      />
    </>
  );
}
