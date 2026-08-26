import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil, Plus } from "lucide-react";
import { deleteAdventureAction } from "@/app/actions";
import { DeleteButton } from "@/components/delete-button";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { labelForStatus, levelRange } from "@/lib/format";
import { prisma } from "@/lib/prisma";

export default async function AdventurePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  const adventure = await prisma.adventure.findUnique({
    where: { id },
    include: {
      campaign: true,
      chapters: {
        orderBy: { order: "asc" },
        include: {
          scenes: { include: { npcs: { select: { id: true } } } },
          _count: { select: { scenes: true } },
        },
      },
      encounters: { orderBy: { name: "asc" } },
      puzzles: { orderBy: { name: "asc" } },
    },
  });
  if (!adventure) notFound();
  const sceneCount = adventure.chapters.reduce((sum, chapter) => sum + chapter._count.scenes, 0);
  const npcCount = new Set(
    adventure.chapters.flatMap((chapter) =>
      chapter.scenes.flatMap((scene) => scene.npcs.map((npc) => npc.id)),
    ),
  ).size;
  return (
    <>
      <PageHeader
        eyebrow={adventure.campaign.name}
        title={adventure.name}
        description={adventure.description || "No description yet."}
        actions={
          <>
            <Link className="button" href={`/adventures/${id}/edit`}>
              <Pencil size={14} /> Edit
            </Link>
            <DeleteButton action={deleteAdventureAction.bind(null, id)} />
          </>
        }
      />
      {error ? <p className="form-error">{error}</p> : null}
      <div className="actions" style={{ marginBottom: "1.5rem" }}>
        <span className="badge">{labelForStatus(adventure.status)}</span>
        <span className="muted small">
          {levelRange(adventure.recommendedLevelMin, adventure.recommendedLevelMax)}
        </span>
      </div>
      <div className="stat-grid">
        <div className="stat">
          <span className="stat-value">{adventure.chapters.length}</span>
          <span className="stat-label">Chapters</span>
        </div>
        <div className="stat">
          <span className="stat-value">{sceneCount}</span>
          <span className="stat-label">Scenes</span>
        </div>
        <div className="stat">
          <span className="stat-value">{npcCount}</span>
          <span className="stat-label">NPCs</span>
        </div>
        <div className="stat">
          <span className="stat-value">{adventure.encounters.length}</span>
          <span className="stat-label">Encounters</span>
        </div>
        <div className="stat">
          <span className="stat-value">{adventure.puzzles.length}</span>
          <span className="stat-label">Puzzles</span>
        </div>
      </div>
      <section className="section">
        <div className="section-heading">
          <h2 className="section-title">Chapters</h2>
          <Link className="button button-quiet" href={`/chapters/new?adventureId=${id}`}>
            <Plus size={14} /> Add chapter
          </Link>
        </div>
        {adventure.chapters.length === 0 ? (
          <EmptyState>No chapters yet.</EmptyState>
        ) : (
          <div className="list">
            {adventure.chapters.map((chapter) => (
              <Link className="list-item" href={`/chapters/${chapter.id}`} key={chapter.id}>
                <div>
                  <span className="list-index">{chapter.order}</span>
                  <strong>{chapter.title}</strong>
                  <div className="muted small" style={{ marginLeft: "2.5rem" }}>
                    {chapter.summary}
                  </div>
                </div>
                <span className="muted small">{chapter._count.scenes} scenes</span>
              </Link>
            ))}
          </div>
        )}
      </section>
      <div className="grid grid-2">
        <section className="section">
          <div className="section-heading">
            <h2 className="section-title">Encounters</h2>
            <Link className="button button-quiet" href={`/encounters/new?adventureId=${id}`}>
              Add
            </Link>
          </div>
          {adventure.encounters.length ? (
            <div className="list">
              {adventure.encounters.map((encounter) => (
                <Link className="list-item" href={`/encounters/${encounter.id}`} key={encounter.id}>
                  <strong>{encounter.name}</strong>
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState>None yet.</EmptyState>
          )}
        </section>
        <section className="section">
          <div className="section-heading">
            <h2 className="section-title">Puzzles</h2>
            <Link className="button button-quiet" href={`/puzzles/new?adventureId=${id}`}>
              Add
            </Link>
          </div>
          {adventure.puzzles.length ? (
            <div className="list">
              {adventure.puzzles.map((puzzle) => (
                <Link className="list-item" href={`/puzzles/${puzzle.id}`} key={puzzle.id}>
                  <strong>{puzzle.name}</strong>
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState>None yet.</EmptyState>
          )}
        </section>
      </div>
    </>
  );
}
