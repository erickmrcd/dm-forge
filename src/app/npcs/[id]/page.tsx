import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";
import { deleteNpcAction } from "@/app/actions";
import { DeleteButton } from "@/components/delete-button";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { monsterHref } from "@/domain/monster";
import { prisma } from "@/lib/prisma";

export default async function NpcPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  const npc = await prisma.npc.findUnique({
    where: { id },
    include: {
      campaign: true,
      baseMonster: true,
      scenes: { orderBy: { title: "asc" }, include: { chapter: true } },
    },
  });
  if (!npc) notFound();
  const details = [
    ["Description", npc.description],
    ["Appearance", npc.appearance],
    ["Personality", npc.personality],
    ["Motivation", npc.motivation],
    ["Secret", npc.secret],
    ["Notes", npc.notes],
  ].filter(([, value]) => value);
  const hasStats = npc.armorClass !== null || npc.hitPoints !== null;
  return (
    <>
      <PageHeader
        eyebrow={`NPC · ${npc.campaign.name}`}
        title={npc.name}
        description={npc.title || undefined}
        actions={
          <>
            <Link className="button" href={`/npcs/${id}/edit`}>
              <Pencil size={14} /> Edit
            </Link>
            <DeleteButton action={deleteNpcAction.bind(null, id)} />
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
      {npc.baseMonster ? (
        <section className="section">
          <div className="section-heading">
            <h2 className="section-title">Base statblock</h2>
          </div>
          <Link className="card card-link" href={monsterHref(npc.baseMonster)}>
            <p className="eyebrow">
              {npc.baseMonster.sourceType === "SRD_5_1"
                ? "SRD 5.1"
                : npc.baseMonster.sourceType === "PRIVATE_PDF"
                  ? "Private PDF"
                  : "Homebrew"}
            </p>
            <h3 className="card-title">{npc.baseMonster.name}</h3>
            <p className="muted small">
              CR {npc.baseMonster.challengeRating} · AC {npc.baseMonster.armorClass} ·{" "}
              {npc.baseMonster.hitPoints} HP
            </p>
          </Link>
        </section>
      ) : null}
      {hasStats ? (
        <section className="section">
          <div className="section-heading">
            <h2 className="section-title">Combat profile</h2>
          </div>
          <div className="stat-grid">
            <div className="stat">
              <span className="stat-value">{npc.armorClass ?? "—"}</span>
              <span className="stat-label">AC</span>
            </div>
            <div className="stat">
              <span className="stat-value">{npc.hitPoints ?? "—"}</span>
              <span className="stat-label">HP</span>
            </div>
            <div className="stat">
              <span className="stat-value">{npc.speed ?? "—"}</span>
              <span className="stat-label">Speed</span>
            </div>
            <div className="stat">
              <span className="stat-value">{npc.strength ?? "—"}</span>
              <span className="stat-label">STR</span>
            </div>
            <div className="stat">
              <span className="stat-value">{npc.dexterity ?? "—"}</span>
              <span className="stat-label">DEX</span>
            </div>
          </div>
          <div
            className="stat-grid"
            style={{ marginTop: ".7rem", gridTemplateColumns: "repeat(4, 1fr)" }}
          >
            <div className="stat">
              <span className="stat-value">{npc.constitution ?? "—"}</span>
              <span className="stat-label">CON</span>
            </div>
            <div className="stat">
              <span className="stat-value">{npc.intelligence ?? "—"}</span>
              <span className="stat-label">INT</span>
            </div>
            <div className="stat">
              <span className="stat-value">{npc.wisdom ?? "—"}</span>
              <span className="stat-label">WIS</span>
            </div>
            <div className="stat">
              <span className="stat-value">{npc.charisma ?? "—"}</span>
              <span className="stat-label">CHA</span>
            </div>
          </div>
        </section>
      ) : null}
      <section className="section">
        <div className="section-heading">
          <h2 className="section-title">Scenes</h2>
        </div>
        {npc.scenes.length === 0 ? (
          <EmptyState>This NPC is not linked to a scene.</EmptyState>
        ) : (
          <div className="list">
            {npc.scenes.map((scene) => (
              <Link className="list-item" href={`/scenes/${scene.id}`} key={scene.id}>
                <div>
                  <strong>{scene.title}</strong>
                  <div className="muted small">{scene.chapter.title}</div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
