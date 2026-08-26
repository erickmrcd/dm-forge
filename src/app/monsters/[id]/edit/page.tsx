import { notFound } from "next/navigation";
import { updateMonsterAction } from "@/app/actions";
import { EntityForm } from "@/components/entity-form";
import { PageHeader } from "@/components/page-header";
import { monsterFields } from "@/features/monsters/form-fields";
import { entriesToText } from "@/lib/format";
import { prisma } from "@/lib/prisma";

function mapToText(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  return Object.entries(value)
    .map(([key, item]) => `${key}:${String(item)}`)
    .join(", ");
}

export default async function EditMonsterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const monster = await prisma.monster.findFirst({
    where: { id, sourceType: "HOMEBREW" },
  });
  if (!monster) notFound();
  const values = {
    ...monster,
    savingThrows: mapToText(monster.savingThrows),
    skills: mapToText(monster.skills),
    damageVulnerabilities: monster.damageVulnerabilities.join(", "),
    damageResistances: monster.damageResistances.join(", "),
    damageImmunities: monster.damageImmunities.join(", "),
    conditionImmunities: monster.conditionImmunities.join(", "),
    traits: entriesToText(monster.traits),
    actions: entriesToText(monster.actions),
    bonusActions: entriesToText(monster.bonusActions),
    reactions: entriesToText(monster.reactions),
    legendaryActions: entriesToText(monster.legendaryActions),
  };
  return (
    <>
      <PageHeader eyebrow="Monster" title={`Edit ${monster.name}`} />
      <EntityForm
        action={updateMonsterAction.bind(null, id)}
        fields={monsterFields}
        values={values}
        submitLabel="Save monster"
        cancelHref={`/monsters/${id}`}
      />
    </>
  );
}
