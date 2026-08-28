import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import {
  addEncounterMonsterAction,
  deleteEncounterAction,
  removeEncounterMonsterAction,
} from "@/app/actions";
import { DeleteButton } from "@/components/delete-button";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { monsterHref } from "@/domain/monster";
import { prisma } from "@/lib/prisma";

export default async function EncounterPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  const [encounter, monsters] = await Promise.all([
    prisma.encounter.findUnique({
      where: { id },
      include: {
        adventure: true,
        monsters: { include: { monster: true }, orderBy: { monster: { name: "asc" } } },
        scenes: { orderBy: { title: "asc" } },
      },
    }),
    prisma.monster.findMany({ orderBy: { name: "asc" } }),
  ]);
  if (!encounter) notFound();
  const totalXp = encounter.monsters.reduce(
    (sum, participant) => sum + (participant.monster.experiencePoints ?? 0) * participant.quantity,
    0,
  );
  return (
    <>
      <PageHeader
        eyebrow={`Encounter · ${encounter.adventure.name}`}
        title={encounter.name}
        description={encounter.description || "No description yet."}
        actions={
          <>
            <Link className="button" href={`/encounters/${id}/edit`}>
              <Pencil size={14} /> Edit
            </Link>
            <DeleteButton action={deleteEncounterAction.bind(null, id)} />
          </>
        }
      />
      {error ? <p className="form-error">{error}</p> : null}
      {encounter.notes ? (
        <section className="card">
          <p className="section-title">DM notes</p>
          <div className="prose-block">{encounter.notes}</div>
        </section>
      ) : null}
      <section className="section">
        <div className="section-heading">
          <h2 className="section-title">Creatures</h2>
          <strong>{totalXp.toLocaleString()} base XP</strong>
        </div>
        {encounter.monsters.length === 0 ? (
          <EmptyState>Add at least one monster to complete this encounter.</EmptyState>
        ) : (
          <div className="list">
            {encounter.monsters.map((participant) => (
              <div className="list-item" key={participant.id}>
                <Link href={monsterHref(participant.monster)}>
                  <strong>
                    {participant.quantity} × {participant.monster.name}
                  </strong>
                  <div className="muted small">
                    CR {participant.monster.challengeRating} ·{" "}
                    {participant.monster.experiencePoints?.toLocaleString() ?? "—"} XP each ·{" "}
                    {participant.monster.sourceType === "SRD_5_1"
                      ? "SRD 5.1"
                      : participant.monster.sourceType === "PRIVATE_PDF"
                        ? "Private PDF"
                        : "Homebrew"}
                    {participant.notes ? ` · ${participant.notes}` : ""}
                  </div>
                </Link>
                <form action={removeEncounterMonsterAction.bind(null, id, participant.id)}>
                  <button
                    className="button button-quiet button-danger"
                    aria-label="Remove monster"
                    type="submit"
                  >
                    <Trash2 size={14} />
                  </button>
                </form>
              </div>
            ))}
          </div>
        )}
        <form
          action={addEncounterMonsterAction.bind(null, id)}
          className="inline-form"
          style={{ marginTop: ".8rem" }}
        >
          <select className="input" name="monsterId" required defaultValue="">
            <option value="" disabled>
              Select monster…
            </option>
            {monsters.map((monster) => (
              <option value={monster.id} key={monster.id}>
                {monster.name} (CR {monster.challengeRating} ·{" "}
                {monster.sourceType === "SRD_5_1"
                  ? "SRD"
                  : monster.sourceType === "PRIVATE_PDF"
                    ? "Private PDF"
                    : "Homebrew"}
                )
              </option>
            ))}
          </select>
          <input
            className="input"
            name="quantity"
            type="number"
            min="1"
            defaultValue="1"
            aria-label="Quantity"
          />
          <input className="input" name="notes" placeholder="Participant notes" />
          <button className="button" type="submit">
            Add / update
          </button>
        </form>
      </section>
      <section className="section">
        <div className="section-heading">
          <h2 className="section-title">Linked scenes</h2>
        </div>
        {encounter.scenes.length === 0 ? (
          <EmptyState>Link this encounter from a scene page.</EmptyState>
        ) : (
          <div className="list">
            {encounter.scenes.map((scene) => (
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
