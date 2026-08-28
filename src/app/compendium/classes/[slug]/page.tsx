import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const display = (value: unknown) =>
  Array.isArray(value)
    ? value.join(", ")
    : value === null || value === undefined
      ? "—"
      : String(value);

export default async function ClassPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const item = await prisma.characterClass.findUnique({
    where: { slug },
    include: {
      progressionLevels: { orderBy: { level: "asc" } },
      features: {
        include: { sourceDocument: true },
        orderBy: [{ level: "asc" }, { order: "asc" }],
      },
      subclasses: { orderBy: { name: "asc" } },
      sources: {
        include: { sourceBook: true, sourceDocument: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!item) notFound();
  const columns = [
    ...new Set(item.progressionLevels.flatMap((row) => Object.keys(record(row.progressionData)))),
  ];
  const levels = new Map<number, typeof item.features>();
  for (const feature of item.features)
    levels.set(feature.level, [...(levels.get(feature.level) ?? []), feature]);
  return (
    <>
      <PageHeader
        eyebrow="Compendium · Class"
        title={item.name}
        description={`d${item.hitDie} Hit Die · ${item.primaryAbilities.join(", ") || "Primary ability not stated"}`}
        actions={
          <Link className="button" href="/compendium/classes">
            Back to classes
          </Link>
        }
      />
      <section className="card">
        <dl className="detail-list">
          <div style={{ display: "contents" }}>
            <dt>Hit Die</dt>
            <dd>d{item.hitDie}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Primary Ability</dt>
            <dd>{item.primaryAbilities.join(", ") || "—"}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Saving Throws</dt>
            <dd>{item.savingThrowProficiencies.join(", ") || "—"}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Armor</dt>
            <dd>{item.armorProficiencies.join(", ") || "—"}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Weapons</dt>
            <dd>{item.weaponProficiencies.join(", ") || "—"}</dd>
          </div>
          <div style={{ display: "contents" }}>
            <dt>Tools</dt>
            <dd>{item.toolProficiencies.join(", ") || "—"}</dd>
          </div>
        </dl>
        {item.description ? <p className="prose-block">{item.description}</p> : null}
      </section>
      <section className="section">
        <div className="section-heading">
          <h2 className="section-title">Class progression</h2>
          <span className="badge">{item.progressionLevels.length} levels</span>
        </div>
        <div className="table-wrap progression-table">
          <table className="data-table">
            <thead>
              <tr>
                <th>Level</th>
                <th>PB</th>
                <th>Features</th>
                {columns.map((column) => (
                  <th key={column}>{column}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {item.progressionLevels.map((row) => (
                <tr key={row.id}>
                  <td>{row.level}</td>
                  <td>{row.proficiencyBonus ? `+${row.proficiencyBonus}` : "—"}</td>
                  <td>{row.featureNames.join(", ") || "—"}</td>
                  {columns.map((column) => (
                    <td key={column}>{display(record(row.progressionData)[column])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="section">
        <div className="section-heading">
          <h2 className="section-title">Features</h2>
          <span className="badge">{item.features.length}</span>
        </div>
        {[...levels].map(([level, features]) => (
          <div className="feature-level" key={level}>
            <h3>Level {level}</h3>
            {features.map((feature) => (
              <details className="feature-card" key={feature.id} open>
                <summary>{feature.name}</summary>
                <p>{feature.description}</p>
                <span className="muted small">
                  Source p. {feature.pageStart ?? "?"}
                  {feature.pageEnd && feature.pageEnd !== feature.pageStart
                    ? `–${feature.pageEnd}`
                    : ""}
                </span>
                {feature.sourceDocument && !feature.sourceDocument.deletedAt ? (
                  <Link
                    className="button button-quiet"
                    href={`/api/source-documents/${feature.sourceDocument.id}#page=${feature.pageStart ?? 1}`}
                    target="_blank"
                  >
                    <ExternalLink size={12} /> Open source
                  </Link>
                ) : null}
              </details>
            ))}
          </div>
        ))}
      </section>
      <section className="section">
        <div className="section-heading">
          <h2 className="section-title">Subclasses</h2>
          <span className="badge">{item.subclasses.length}</span>
        </div>
        <div className="list">
          {item.subclasses.map((subclass) => (
            <Link
              className="list-item"
              key={subclass.id}
              href={`/compendium/subclasses/${subclass.slug}`}
            >
              <strong>{subclass.name}</strong>
              <span className="badge">Open</span>
            </Link>
          ))}
        </div>
      </section>
      <section className="section">
        <h2 className="section-title">Sources</h2>
        <div className="list">
          {item.sources.map((source) => (
            <div className="list-item" key={source.id}>
              <span>
                <strong>{source.sourceBook.title}</strong>
                <span className="muted small block-text">
                  p. {source.pageStart ?? "?"}
                  {source.pageEnd && source.pageEnd !== source.pageStart
                    ? `–${source.pageEnd}`
                    : ""}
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
      </section>
    </>
  );
}
