import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

const label = (value: string) =>
  value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());
export default async function SpellPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const spell = await prisma.spell.findUnique({
    where: { slug },
    include: {
      sources: {
        include: { sourceBook: true, sourceDocument: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!spell) notFound();
  const components = [spell.verbal && "V", spell.somatic && "S", spell.material && "M"]
    .filter(Boolean)
    .join(", ");
  return (
    <>
      <PageHeader
        eyebrow="Compendium · Spell"
        title={spell.name}
        description={`${spell.level === 0 ? "Cantrip" : `Level ${spell.level}`} · ${label(spell.school)}`}
        actions={
          <Link className="button" href="/compendium/spells">
            Back to spells
          </Link>
        }
      />
      <article className="card prose">
        <dl className="detail-list">
          <div style={{ display: "contents" }}>
            <dt>Casting Time</dt>
            <dd>{spell.castingTime}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Range</dt>
            <dd>{spell.range}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Components</dt>
            <dd>
              {components}
              {spell.materialDescription ? ` (${spell.materialDescription})` : ""}
            </dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Duration</dt>
            <dd>{spell.duration}</dd>
          </div>
        </dl>
        <p>{spell.description}</p>
        {spell.higherLevels ? (
          <section>
            <h2>At Higher Levels</h2>
            <p>{spell.higherLevels}</p>
          </section>
        ) : null}
        {spell.classNames.length ? (
          <p>
            <strong>Classes:</strong> {spell.classNames.join(", ")}
          </p>
        ) : null}
      </article>
      <section className="section">
        <h2 className="section-title">Sources</h2>
        {spell.sources.length ? (
          <div className="list">
            {spell.sources.map((source) => (
              <div className="list-item" key={source.id}>
                <span>
                  <strong>{source.sourceBook.title}</strong>
                  <span className="muted small block-text">
                    {source.pageStart
                      ? source.pageEnd && source.pageEnd > source.pageStart
                        ? `pp. ${source.pageStart}–${source.pageEnd}`
                        : `p. ${source.pageStart}`
                      : "Page unavailable"}{" "}
                    · {label(source.ruleset)}
                  </span>
                </span>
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
        ) : (
          <p>{spell.sourceReference}</p>
        )}
      </section>
    </>
  );
}
