import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import { addPuzzleClueAction, deletePuzzleAction, removePuzzleClueAction } from "@/app/actions";
import { DeleteButton } from "@/components/delete-button";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export default async function PuzzlePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  const puzzle = await prisma.puzzle.findUnique({
    where: { id },
    include: {
      adventure: true,
      clues: { orderBy: { order: "asc" } },
      scenes: { orderBy: { title: "asc" } },
    },
  });
  if (!puzzle) notFound();
  const details = [
    ["Purpose", puzzle.purpose],
    ["Setup", puzzle.setup],
    ["Solution", puzzle.solution],
    ["Failure", puzzle.failureOutcome],
    ["Partial success", puzzle.partialSuccessOutcome],
    ["Success", puzzle.successOutcome],
    ["DM notes", puzzle.notes],
  ].filter(([, value]) => value);
  return (
    <>
      <PageHeader
        eyebrow={`Puzzle · ${puzzle.adventure.name}`}
        title={puzzle.name}
        actions={
          <>
            <Link className="button" href={`/puzzles/${id}/edit`}>
              <Pencil size={14} /> Edit
            </Link>
            <DeleteButton action={deletePuzzleAction.bind(null, id)} />
          </>
        }
      />
      {error ? <p className="form-error">{error}</p> : null}
      <dl className="detail-list">
        {details.map(([label, value]) => (
          <div style={{ display: "contents" }} key={label}>
            <dt>{label}</dt>
            <dd className="prose-block">{value}</dd>
          </div>
        ))}
      </dl>
      <section className="section">
        <div className="section-heading">
          <h2 className="section-title">Clues</h2>
        </div>
        {puzzle.clues.length === 0 ? (
          <EmptyState>No clues yet.</EmptyState>
        ) : (
          <div className="list">
            {puzzle.clues.map((clue) => (
              <div className="list-item" key={clue.id}>
                <div>
                  <span className="list-index">{clue.order}</span>
                  <strong>{clue.text}</strong>
                  <div className="muted small" style={{ marginLeft: "2.5rem" }}>
                    {clue.visibility.toLowerCase()}
                    {clue.skill ? ` · ${clue.skill}` : ""}
                    {clue.difficultyClass !== null ? ` DC ${clue.difficultyClass}` : ""}
                  </div>
                </div>
                <form action={removePuzzleClueAction.bind(null, id, clue.id)}>
                  <button
                    className="button button-quiet button-danger"
                    type="submit"
                    aria-label="Remove clue"
                  >
                    <Trash2 size={14} />
                  </button>
                </form>
              </div>
            ))}
          </div>
        )}
        <form
          action={addPuzzleClueAction.bind(null, id)}
          className="inline-form"
          style={{ marginTop: ".8rem" }}
        >
          <input className="input" name="text" required placeholder="Clue text" />
          <input className="input" name="skill" placeholder="Skill" />
          <input
            className="input"
            name="difficultyClass"
            type="number"
            min="0"
            max="40"
            placeholder="DC"
          />
          <select className="input" name="visibility" defaultValue="DISCOVERABLE">
            <option value="OBVIOUS">Obvious</option>
            <option value="DISCOVERABLE">Discoverable</option>
            <option value="HIDDEN">Hidden</option>
          </select>
          <button className="button" type="submit">
            Add clue
          </button>
        </form>
      </section>
      <section className="section">
        <div className="section-heading">
          <h2 className="section-title">Linked scenes</h2>
        </div>
        {puzzle.scenes.length === 0 ? (
          <EmptyState>Link this puzzle from a scene page.</EmptyState>
        ) : (
          <div className="list">
            {puzzle.scenes.map((scene) => (
              <Link className="list-item" href={`/scenes/${scene.id}`} key={scene.id}>
                <strong>{scene.title}</strong>
              </Link>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
