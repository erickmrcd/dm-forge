import { notFound } from "next/navigation";
import { updateSceneAction } from "@/app/actions";
import { EntityForm } from "@/components/entity-form";
import { PageHeader } from "@/components/page-header";
import { sceneFields } from "@/features/scenes/form-fields";
import { prisma } from "@/lib/prisma";

export default async function EditScenePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scene = await prisma.scene.findUnique({ where: { id } });
  if (!scene) notFound();
  return (
    <>
      <PageHeader eyebrow="Scene" title={`Edit ${scene.title}`} />
      <EntityForm
        action={updateSceneAction.bind(null, id)}
        fields={sceneFields}
        values={scene}
        submitLabel="Save scene"
        cancelHref={`/scenes/${id}`}
      />
    </>
  );
}
