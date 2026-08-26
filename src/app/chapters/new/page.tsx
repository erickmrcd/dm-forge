import { notFound } from "next/navigation";
import { createChapterAction } from "@/app/actions";
import { EntityForm } from "@/components/entity-form";
import { PageHeader } from "@/components/page-header";
import { chapterFields } from "@/features/chapters/form-fields";
import { prisma } from "@/lib/prisma";

export default async function NewChapterPage({
  searchParams,
}: {
  searchParams: Promise<{ adventureId?: string }>;
}) {
  const { adventureId } = await searchParams;
  if (!adventureId) notFound();
  const adventure = await prisma.adventure.findUnique({
    where: { id: adventureId },
    select: { id: true, name: true },
  });
  if (!adventure) notFound();
  return (
    <>
      <PageHeader eyebrow={adventure.name} title="New chapter" />
      <EntityForm
        action={createChapterAction}
        fields={chapterFields}
        values={{ adventureId }}
        submitLabel="Create chapter"
        cancelHref={`/adventures/${adventureId}`}
      />
    </>
  );
}
