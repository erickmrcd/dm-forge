import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDown, ArrowUp, Pencil, Plus } from "lucide-react";
import { deleteChapterAction, moveSceneAction } from "@/app/actions";
import { DeleteButton } from "@/components/delete-button";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export default async function ChapterPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  const chapter = await prisma.chapter.findUnique({
    where: { id },
    include: { adventure: true, scenes: { orderBy: { order: "asc" } } },
  });
  if (!chapter) notFound();
  return (
    <>
      <PageHeader
        eyebrow={`Chapter ${chapter.order} · ${chapter.adventure.name}`}
        title={chapter.title}
        description={chapter.summary || "No summary yet."}
        actions={
          <>
            <Link className="button" href={`/chapters/${id}/edit`}>
              <Pencil size={14} /> Edit
            </Link>
            <DeleteButton action={deleteChapterAction.bind(null, id)} />
          </>
        }
      />
      {error ? <p className="form-error">{error}</p> : null}
      <section className="section">
        <div className="section-heading">
          <h2 className="section-title">Scenes</h2>
          <Link className="button button-quiet" href={`/scenes/new?chapterId=${id}`}>
            <Plus size={14} /> Add scene
          </Link>
        </div>
        {chapter.scenes.length === 0 ? (
          <EmptyState>No scenes in this chapter.</EmptyState>
        ) : (
          <div className="list">
            {chapter.scenes.map((scene, index) => (
              <div className="list-item" key={scene.id}>
                <Link href={`/scenes/${scene.id}`} style={{ flex: 1 }}>
                  <span className="list-index">{index + 1}</span>
                  <strong>{scene.title}</strong>
                  <div className="muted small" style={{ marginLeft: "2.5rem" }}>
                    {scene.summary}
                  </div>
                </Link>
                <div className="actions">
                  <form action={moveSceneAction.bind(null, scene.id, "up")}>
                    <button
                      className="button button-quiet"
                      disabled={index === 0}
                      aria-label="Move scene up"
                    >
                      <ArrowUp size={14} />
                    </button>
                  </form>
                  <form action={moveSceneAction.bind(null, scene.id, "down")}>
                    <button
                      className="button button-quiet"
                      disabled={index === chapter.scenes.length - 1}
                      aria-label="Move scene down"
                    >
                      <ArrowDown size={14} />
                    </button>
                  </form>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
