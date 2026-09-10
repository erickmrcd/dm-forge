import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

type Entry = { roll?: number | string; text: string };
const entries = (value: unknown): Entry[] =>
  Array.isArray(value)
    ? value.filter(
        (item): item is Entry =>
          !!item && typeof item === "object" && "text" in item && typeof item.text === "string",
      )
    : [];

export default async function BackgroundDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const item = await prisma.background.findUnique({
    where: { slug },
    include: {
      originFeat: true,
      features: { include: { sourceDocument: true }, orderBy: { order: "asc" } },
      characteristicTables: { orderBy: { order: "asc" } },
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
        eyebrow="Compendium · Background"
        title={item.name}
        description={
          item.originFeatText
            ? `Origin Feat: ${item.originFeatText}`
            : (item.features[0]?.name ?? "Background reference")
        }
        actions={
          <Link className="button" href="/compendium/backgrounds">
            Back to Backgrounds
          </Link>
        }
      />
      <section className="card">
        {item.description ? <p className="prose-block">{item.description}</p> : null}
        <h2 className="section-title">Proficiencies</h2>
        <dl className="detail-list">
          <div style={{ display: "contents" }}>
            <dt>Skills</dt>
            <dd>{item.skillProficiencies.join(", ") || "—"}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Tools</dt>
            <dd>{item.toolProficiencies.join(", ") || "—"}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Languages</dt>
            <dd>{item.languages.join(", ") || item.languageChoiceDescription || "—"}</dd>
          </div>
        </dl>
      </section>
      {item.equipmentDescription ? (
        <section className="section card">
          <h2 className="section-title">Equipment</h2>
          <p>{item.equipmentDescription}</p>
          {item.startingGold ? (
            <p>
              <strong>Starting gold:</strong> {item.startingGold}
            </p>
          ) : null}
        </section>
      ) : null}
      {item.originFeatText ? (
        <section className="section card">
          <h2 className="section-title">Origin Feat</h2>
          {item.originFeat ? (
            <Link href={`/compendium/feats/${item.originFeat.slug}`}>{item.originFeat.name}</Link>
          ) : (
            <p>
              {item.originFeatText} <span className="muted small">(unresolved reference)</span>
            </p>
          )}
        </section>
      ) : null}
      {item.features.length ? (
        <section className="section">
          <div className="section-heading">
            <h2 className="section-title">Features</h2>
            <span className="badge">{item.features.length}</span>
          </div>
          {item.features.map((feature) => (
            <article className="feature-card" key={feature.id}>
              <h3>{feature.name}</h3>
              <p>{feature.description}</p>
              {feature.sourceDocument && !feature.sourceDocument.deletedAt ? (
                <Link
                  className="button button-quiet"
                  href={`/api/source-documents/${feature.sourceDocument.id}#page=${feature.pageStart ?? 1}`}
                  target="_blank"
                >
                  <ExternalLink size={12} /> Open source
                </Link>
              ) : null}
            </article>
          ))}
        </section>
      ) : null}
      {item.characteristicTables.length ? (
        <section className="section">
          <div className="section-heading">
            <h2 className="section-title">Suggested characteristics</h2>
            <span className="badge">{item.characteristicTables.length} tables</span>
          </div>
          {item.characteristicTables.map((table) => (
            <article className="card" key={table.id}>
              <h3>{table.title}</h3>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{table.dieExpression ?? "Roll"}</th>
                      <th>Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries(table.entries).map((entry, index) => (
                      <tr key={`${entry.roll ?? "entry"}-${index}`}>
                        <td>{entry.roll ?? "—"}</td>
                        <td>{entry.text}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
