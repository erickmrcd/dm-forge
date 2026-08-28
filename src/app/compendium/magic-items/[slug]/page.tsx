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
export default async function MagicItemPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const item = await prisma.magicItem.findUnique({
    where: { slug },
    include: {
      sources: {
        include: { sourceBook: true, sourceDocument: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!item) notFound();
  return (
    <>
      <PageHeader
        eyebrow="Compendium · Magic Item"
        title={item.name}
        description={`${label(item.category)} · ${label(item.rarity)}`}
        actions={
          <Link className="button" href="/compendium/magic-items">
            Back to magic items
          </Link>
        }
      />
      <article className="card prose">
        <dl className="detail-list">
          <div style={{ display: "contents" }}>
            <dt>Category</dt>
            <dd>{label(item.category)}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Rarity</dt>
            <dd>{label(item.rarity)}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Attunement</dt>
            <dd>
              {item.requiresAttunement
                ? `Required${item.attunementRequirements ? ` ${item.attunementRequirements}` : ""}`
                : "Not required"}
            </dd>
          </div>
        </dl>
        <p>{item.description}</p>
      </article>
      <section className="section">
        <h2 className="section-title">Sources</h2>
        {item.sources.length ? (
          <div className="list">
            {item.sources.map((source) => (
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
          <p>{item.sourceReference}</p>
        )}
      </section>
    </>
  );
}
