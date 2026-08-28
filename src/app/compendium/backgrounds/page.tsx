import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Backgrounds" };
const label = (value: string) =>
  value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());

export default async function BackgroundsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    skill?: string;
    tables?: string;
    ruleset?: string;
    source?: string;
  }>;
}) {
  const query = await searchParams;
  const [items, skills, books] = await Promise.all([
    prisma.background.findMany({
      where: {
        name: query.q ? { contains: query.q, mode: "insensitive" } : undefined,
        skillProficiencies: query.skill ? { has: query.skill } : undefined,
        characteristicTables:
          query.tables === "yes" ? { some: {} } : query.tables === "no" ? { none: {} } : undefined,
        ruleset: query.ruleset
          ? (query.ruleset as "DND_5E_2014" | "DND_5E_2024" | "OTHER")
          : undefined,
        sources: query.source ? { some: { sourceBookId: query.source } } : undefined,
      },
      include: {
        features: { orderBy: { order: "asc" }, take: 1 },
        originFeat: true,
        sources: { include: { sourceBook: true }, take: 1 },
      },
      orderBy: { name: "asc" },
    }),
    prisma.background.findMany({ select: { skillProficiencies: true } }),
    prisma.sourceBook.findMany({
      where: { backgroundSources: { some: {} } },
      orderBy: { title: "asc" },
    }),
  ]);
  const skillOptions = [...new Set(skills.flatMap((item) => item.skillProficiencies))].sort();
  return (
    <>
      <PageHeader
        eyebrow="Compendium"
        title="Backgrounds"
        description="2014 and 2024 Background references with proficiencies, descriptive features, Origin Feats, equipment, and rollable characteristic data."
      />
      <form className="filter-bar" method="get">
        <input
          className="input"
          name="q"
          type="search"
          defaultValue={query.q}
          placeholder="Search Backgrounds…"
        />
        <select className="input" name="skill" defaultValue={query.skill ?? ""}>
          <option value="">All skills</option>
          {skillOptions.map((skill) => (
            <option key={skill} value={skill}>
              {skill}
            </option>
          ))}
        </select>
        <select className="input" name="tables" defaultValue={query.tables ?? ""}>
          <option value="">Any characteristics</option>
          <option value="yes">Has tables</option>
          <option value="no">No tables</option>
        </select>
        <select className="input" name="ruleset" defaultValue={query.ruleset ?? ""}>
          <option value="">All rulesets</option>
          <option value="DND_5E_2014">5e 2014</option>
          <option value="DND_5E_2024">5e 2024</option>
          <option value="OTHER">Other</option>
        </select>
        <select className="input" name="source" defaultValue={query.source ?? ""}>
          <option value="">All sources</option>
          {books.map((book) => (
            <option key={book.id} value={book.id}>
              {book.title}
            </option>
          ))}
        </select>
        <button className="button" type="submit">
          Filter
        </button>
      </form>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Skills</th>
              <th>Feature / Origin Feat</th>
              <th>Ruleset</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>
                  <Link href={`/compendium/backgrounds/${item.slug}`}>
                    <strong>{item.name}</strong>
                  </Link>
                </td>
                <td>{item.skillProficiencies.join(", ") || "—"}</td>
                <td>
                  {item.originFeat?.name ?? item.originFeatText ?? item.features[0]?.name ?? "—"}
                </td>
                <td>{label(item.ruleset)}</td>
                <td>{item.sources[0]?.sourceBook.title ?? item.sourceReference}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!items.length ? <p className="empty">No Backgrounds match these filters.</p> : null}
    </>
  );
}
