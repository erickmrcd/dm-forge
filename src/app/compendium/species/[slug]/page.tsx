import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

const label = (value: string) =>
  value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^./, (character) => character.toUpperCase());
const bonuses = (value: unknown) =>
  Array.isArray(value)
    ? value
        .filter(
          (item): item is { ability: string; bonus: number } =>
            !!item && typeof item === "object" && "ability" in item && "bonus" in item,
        )
        .map((item) => `${label(item.ability)} +${item.bonus}`)
        .join(", ")
    : "";

export default async function SpeciesDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const item = await prisma.species.findUnique({
    where: { slug },
    include: {
      traits: { include: { sourceDocument: true }, orderBy: { order: "asc" } },
      variants: {
        include: {
          traits: { include: { sourceDocument: true }, orderBy: { order: "asc" } },
          sources: {
            include: { sourceBook: true, sourceDocument: true },
            orderBy: { createdAt: "asc" },
          },
        },
        orderBy: { name: "asc" },
      },
      sources: {
        include: { sourceBook: true, sourceDocument: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!item) notFound();
  const size = item.size
    ? label(item.size)
    : item.sizeOptions.map(label).join(" or ") || "Not stated";
  return (
    <>
      <PageHeader
        eyebrow={`Compendium · Species${item.sourceEntityTerm ? ` · source term: ${item.sourceEntityTerm}` : ""}`}
        title={item.name}
        description={`${size} · ${item.speed ?? (item.walkSpeed ? `${item.walkSpeed} ft.` : "Speed not stated")}`}
        actions={
          <Link className="button" href="/compendium/species">
            Back to Species
          </Link>
        }
      />
      <section className="card">
        {item.description ? <p className="prose-block">{item.description}</p> : null}
        <dl className="detail-list">
          <div style={{ display: "contents" }}>
            <dt>Size</dt>
            <dd>{size}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Speed</dt>
            <dd>{item.speed ?? "—"}</dd>
          </div>
          {item.creatureType ? (
            <div style={{ display: "contents" }}>
              <dt>Creature type</dt>
              <dd>{item.creatureType}</dd>
            </div>
          ) : null}
          {item.typicalAlignment ? (
            <div style={{ display: "contents" }}>
              <dt>Typical alignment</dt>
              <dd>{item.typicalAlignment}</dd>
            </div>
          ) : null}
          {item.ageDescription ? (
            <div style={{ display: "contents" }}>
              <dt>Age</dt>
              <dd>{item.ageDescription}</dd>
            </div>
          ) : null}
          <div style={{ display: "contents" }}>
            <dt>Languages</dt>
            <dd>{item.languages.join(", ") || item.languageChoiceDescription || "—"}</dd>
          </div>
          {bonuses(item.abilityScoreBonuses) ? (
            <div style={{ display: "contents" }}>
              <dt>Ability scores</dt>
              <dd>{bonuses(item.abilityScoreBonuses)}</dd>
            </div>
          ) : null}
          <div style={{ display: "contents" }}>
            <dt>Ruleset</dt>
            <dd>{label(item.ruleset)}</dd>
          </div>
        </dl>
      </section>
      <section className="section">
        <div className="section-heading">
          <h2 className="section-title">Traits</h2>
          <span className="badge">{item.traits.length}</span>
        </div>
        {item.traits.map((trait) => (
          <article className="feature-card" key={trait.id}>
            <h3>{trait.name}</h3>
            <p>{trait.description}</p>
            {trait.pageStart ? (
              <span className="muted small">
                Source p. {trait.pageStart}
                {trait.pageEnd && trait.pageEnd !== trait.pageStart ? `–${trait.pageEnd}` : ""}
              </span>
            ) : null}
            {trait.sourceDocument && !trait.sourceDocument.deletedAt ? (
              <Link
                className="button button-quiet"
                href={`/api/source-documents/${trait.sourceDocument.id}#page=${trait.pageStart ?? 1}`}
                target="_blank"
              >
                <ExternalLink size={12} /> Open source
              </Link>
            ) : null}
          </article>
        ))}
      </section>
      {item.variants.length ? (
        <section className="section">
          <div className="section-heading">
            <h2 className="section-title">Variants</h2>
            <span className="badge">{item.variants.length}</span>
          </div>
          {item.variants.map((variant) => (
            <article className="card" key={variant.id} id={variant.slug}>
              <div className="section-heading">
                <div>
                  <h3>{variant.name}</h3>
                  <p className="muted small">
                    {label(variant.variantType)} · inherits {item.traits.length} Species traits
                  </p>
                </div>
              </div>
              {variant.description ? <p className="prose-block">{variant.description}</p> : null}
              {variant.traits.map((trait) => (
                <div className="feature-card" key={trait.id}>
                  <h4>{trait.name}</h4>
                  <p>{trait.description}</p>
                  {trait.sourceDocument && !trait.sourceDocument.deletedAt ? (
                    <Link
                      className="button button-quiet"
                      href={`/api/source-documents/${trait.sourceDocument.id}#page=${trait.pageStart ?? 1}`}
                      target="_blank"
                    >
                      <ExternalLink size={12} /> Open source
                    </Link>
                  ) : null}
                </div>
              ))}
              {variant.sources.map((source) => (
                <p className="muted small" key={source.id}>
                  {source.sourceBook.title} · p. {source.pageStart ?? "?"}
                  {source.pageEnd && source.pageEnd !== source.pageStart
                    ? `–${source.pageEnd}`
                    : ""}
                </p>
              ))}
            </article>
          ))}
        </section>
      ) : null}
      <section className="section">
        <h2 className="section-title">Sources</h2>
        <div className="list">
          {item.sources.map((source) => (
            <div className="list-item" key={source.id}>
              <strong>
                {source.sourceBook.title} · p. {source.pageStart ?? "?"}
                {source.pageEnd && source.pageEnd !== source.pageStart ? `–${source.pageEnd}` : ""}
              </strong>
              {source.sourceDocument && !source.sourceDocument.deletedAt ? (
                <Link
                  className="button button-quiet"
                  href={`/api/source-documents/${source.sourceDocument.id}#page=${source.pageStart ?? 1}`}
                  target="_blank"
                >
                  <ExternalLink size={13} /> Open source
                </Link>
              ) : null}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
