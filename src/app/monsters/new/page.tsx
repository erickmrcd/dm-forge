import { createMonsterAction } from "@/app/actions";
import { EntityForm } from "@/components/entity-form";
import { PageHeader } from "@/components/page-header";
import { monsterFields } from "@/features/monsters/form-fields";

export default function NewMonsterPage() {
  return (
    <>
      <PageHeader
        eyebrow="Knowledge base"
        title="New monster"
        description="Create an original or properly licensed statblock. Variable sections use one named entry per line."
      />
      <EntityForm
        action={createMonsterAction}
        fields={monsterFields}
        values={{
          strength: 10,
          dexterity: 10,
          constitution: 10,
          intelligence: 10,
          wisdom: 10,
          charisma: 10,
        }}
        submitLabel="Create monster"
        cancelHref="/monsters"
      />
    </>
  );
}
