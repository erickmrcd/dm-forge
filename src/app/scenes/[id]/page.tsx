import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil, Unlink } from "lucide-react";
import {
  deleteSceneAction,
  linkSceneRelationAction,
  unlinkSceneRelationAction,
} from "@/app/actions";
import { DeleteButton } from "@/components/delete-button";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

function RelationSection({
  title,
  records,
  available,
  path,
  linkAction,
  unlinkAction,
}: {
  title: string;
  records: Array<{ id: string; name: string; subtitle?: string }>;
  available: Array<{ id: string; name: string }>;
  path: string;
  linkAction: (formData: FormData) => Promise<void>;
  unlinkAction: (id: string) => Promise<void>;
}) {
  return (
    <section className="section">
      <div className="section-heading">
        <h2 className="section-title">{title}</h2>
      </div>
      {records.length === 0 ? (
        <EmptyState>Nothing linked yet.</EmptyState>
      ) : (
        <div className="list">
          {records.map((record) => (
            <div className="list-item" key={record.id}>
              <Link href={`/${path}/${record.id}`}>
                <strong>{record.name}</strong>
                {record.subtitle ? <div className="muted small">{record.subtitle}</div> : null}
              </Link>
              <form action={unlinkAction.bind(null, record.id)}>
                <button
                  className="button button-quiet"
                  type="submit"
                  aria-label={`Unlink ${record.name}`}
                >
                  <Unlink size={14} />
                </button>
              </form>
            </div>
          ))}
        </div>
      )}
      {available.length ? (
        <form action={linkAction} className="inline-form" style={{ marginTop: ".7rem" }}>
          <select className="input" name="relatedId" required defaultValue="">
            <option value="" disabled>
              Link existing {title.toLowerCase().replace(/s$/, "")}…
            </option>
            {available.map((record) => (
              <option value={record.id} key={record.id}>
                {record.name}
              </option>
            ))}
          </select>
          <button className="button" type="submit">
            Link
          </button>
        </form>
      ) : null}
    </section>
  );
}

export default async function ScenePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  const scene = await prisma.scene.findUnique({
    where: { id },
    include: {
      chapter: { include: { adventure: { include: { campaign: true } } } },
      npcs: { orderBy: { name: "asc" } },
      encounters: { orderBy: { name: "asc" } },
      puzzles: { orderBy: { name: "asc" } },
    },
  });
  if (!scene) notFound();
  const [allNpcs, allEncounters, allPuzzles] = await Promise.all([
    prisma.npc.findMany({
      where: { campaignId: scene.chapter.adventure.campaignId },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.encounter.findMany({
      where: { adventureId: scene.chapter.adventureId },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.puzzle.findMany({
      where: { adventureId: scene.chapter.adventureId },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  const remaining = (all: Array<{ id: string; name: string }>, linked: Array<{ id: string }>) =>
    all.filter((item) => !linked.some((record) => record.id === item.id));
  return (
    <>
      <PageHeader
        eyebrow={`${scene.chapter.adventure.name} · ${scene.chapter.title}`}
        title={scene.title}
        description={scene.summary || "No scene summary."}
        actions={
          <>
            <Link className="button" href={`/scenes/${id}/edit`}>
              <Pencil size={14} /> Edit
            </Link>
            <DeleteButton action={deleteSceneAction.bind(null, id)} />
          </>
        }
      />
      {error ? <p className="form-error">{error}</p> : null}
      <section className="section">
        <div className="section-heading">
          <h2 className="section-title">Read aloud</h2>
        </div>
        <div className="read-aloud">{scene.readAloud || "No read-aloud text prepared."}</div>
      </section>
      <section className="section">
        <div className="section-heading">
          <h2 className="section-title">DM notes</h2>
        </div>
        <div className="prose-block">{scene.dmNotes || "No private notes yet."}</div>
      </section>
      <div className="grid grid-3">
        <RelationSection
          title="NPCs"
          path="npcs"
          records={scene.npcs.map((npc) => ({ id: npc.id, name: npc.name, subtitle: npc.title }))}
          available={remaining(allNpcs, scene.npcs)}
          linkAction={linkSceneRelationAction.bind(null, id, "npc")}
          unlinkAction={unlinkSceneRelationAction.bind(null, id, "npc")}
        />
        <RelationSection
          title="Encounters"
          path="encounters"
          records={scene.encounters}
          available={remaining(allEncounters, scene.encounters)}
          linkAction={linkSceneRelationAction.bind(null, id, "encounter")}
          unlinkAction={unlinkSceneRelationAction.bind(null, id, "encounter")}
        />
        <RelationSection
          title="Puzzles"
          path="puzzles"
          records={scene.puzzles}
          available={remaining(allPuzzles, scene.puzzles)}
          linkAction={linkSceneRelationAction.bind(null, id, "puzzle")}
          unlinkAction={unlinkSceneRelationAction.bind(null, id, "puzzle")}
        />
      </div>
    </>
  );
}
