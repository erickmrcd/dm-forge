import { notFound } from "next/navigation";
import { createSceneAction } from "@/app/actions";
import { EntityForm } from "@/components/entity-form";
import { PageHeader } from "@/components/page-header";
import { sceneFields } from "@/features/scenes/form-fields";
import { prisma } from "@/lib/prisma";

export default async function NewScenePage({
  searchParams,
}: {
  searchParams: Promise<{ chapterId?: string }>;
}) {
  const { chapterId } = await searchParams;
  if (!chapterId) notFound();
  const chapter = await prisma.chapter.findUnique({
    where: { id: chapterId },
    select: { id: true, title: true },
  });
  if (!chapter) notFound();
  return (
    <>
      <PageHeader eyebrow={chapter.title} title="New scene" />
      <EntityForm
        action={createSceneAction}
        fields={sceneFields}
        values={{ chapterId }}
        submitLabel="Create scene"
        cancelHref={`/chapters/${chapterId}`}
      />
    </>
  );
}
