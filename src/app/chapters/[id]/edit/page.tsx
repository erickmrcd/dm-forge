import { notFound } from "next/navigation";
import { updateChapterAction } from "@/app/actions";
import { EntityForm } from "@/components/entity-form";
import { PageHeader } from "@/components/page-header";
import { chapterFields } from "@/features/chapters/form-fields";
import { prisma } from "@/lib/prisma";

export default async function EditChapterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const chapter = await prisma.chapter.findUnique({ where: { id } });
  if (!chapter) notFound();
  return (
    <>
      <PageHeader eyebrow="Chapter" title={`Edit ${chapter.title}`} />
      <EntityForm
        action={updateChapterAction.bind(null, id)}
        fields={chapterFields}
        values={chapter}
        submitLabel="Save chapter"
        cancelHref={`/chapters/${id}`}
      />
    </>
  );
}
