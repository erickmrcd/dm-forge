import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Feats" };
export default async function FeatsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; prerequisite?: string; source?: string; ruleset?: string }>;
}) {
  const query = await searchParams;
  const [items, books] = await Promise.all([
    prisma.feat.findMany({
      where: {
        name: query.q ? { contains: query.q, mode: "insensitive" } : undefined,
        prerequisiteText:
          query.prerequisite === "yes"
            ? { not: null }
            : query.prerequisite === "no"
              ? null
              : undefined,
        ruleset: query.ruleset
          ? (query.ruleset as "DND_5E_2014" | "DND_5E_2024" | "OTHER")
          : undefined,
        sources: query.source ? { some: { sourceBookId: query.source } } : undefined,
      },
      include: { sources: { include: { sourceBook: true }, take: 1 } },
      orderBy: { name: "asc" },
    }),
    prisma.sourceBook.findMany({ where: { featSources: { some: {} } }, orderBy: { title: "asc" } }),
  ]);
  return (
    <>
      <PageHeader
        eyebrow="Compendium"
        title="Feats"
        description="Descriptive feat references with prerequisites and source provenance."
      />
      <form className="filter-bar" method="get">
        <input
          className="input"
          name="q"
          type="search"
          defaultValue={query.q}
          placeholder="Search feats…"
        />
        <select className="input" name="prerequisite" defaultValue={query.prerequisite ?? ""}>
          <option value="">Any prerequisite</option>
          <option value="yes">Has prerequisite</option>
          <option value="no">No prerequisite</option>
        </select>
        <select className="input" name="source" defaultValue={query.source ?? ""}>
          <option value="">All sources</option>
          {books.map((book) => (
            <option key={book.id} value={book.id}>
              {book.title}
            </option>
          ))}
        </select>
        <select className="input" name="ruleset" defaultValue={query.ruleset ?? ""}>
          <option value="">All rulesets</option>
          <option value="DND_5E_2014">5e 2014</option>
          <option value="DND_5E_2024">5e 2024</option>
          <option value="OTHER">Other</option>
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
              <th>Prerequisite</th>
              <th>Ruleset</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>
                  <Link href={`/compendium/feats/${item.slug}`}>
                    <strong>{item.name}</strong>
                  </Link>
                </td>
                <td>{item.prerequisiteText ?? "—"}</td>
                <td>{item.ruleset.replaceAll("_", " ")}</td>
                <td>{item.sources[0]?.sourceBook.title ?? item.sourceReference}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
