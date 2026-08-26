import { notFound } from "next/navigation";
import { updateNpcAction } from "@/app/actions";
import { EntityForm } from "@/components/entity-form";
import { PageHeader } from "@/components/page-header";
import { npcFields } from "@/features/npcs/form-fields";
import { prisma } from "@/lib/prisma";

export default async function EditNpcPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [npc, campaigns, monsters] = await Promise.all([
    prisma.npc.findUnique({ where: { id } }),
    prisma.campaign.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.monster.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, sourceType: true },
    }),
  ]);
  if (!npc) notFound();
  return (
    <>
      <PageHeader eyebrow="NPC" title={`Edit ${npc.name}`} />
      <EntityForm
        action={updateNpcAction.bind(null, id)}
        fields={npcFields(campaigns, monsters)}
        values={npc}
        submitLabel="Save NPC"
        cancelHref={`/npcs/${id}`}
      />
    </>
  );
}
