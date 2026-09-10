import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Classes" };
const label = (value: string) =>
  value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());

export default async function ClassesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; hitDie?: string; ruleset?: string; source?: string }>;
}) {
  const query = await searchParams;
  const hitDie = Number(query.hitDie);
  const [classes, books] = await Promise.all([
    prisma.characterClass.findMany({
      where: {
        name: query.q ? { contains: query.q, mode: "insensitive" } : undefined,
        hitDie: Number.isInteger(hitDie) && hitDie > 0 ? hitDie : undefined,
        ruleset: query.ruleset
          ? (query.ruleset as "DND_5E_2014" | "DND_5E_2024" | "OTHER")
          : undefined,
        sources: query.source ? { some: { sourceBookId: query.source } } : undefined,
      },
      include: { sources: { include: { sourceBook: true }, take: 1 } },
      orderBy: { name: "asc" },
    }),
    prisma.sourceBook.findMany({
      where: { classSources: { some: {} } },
      orderBy: { title: "asc" },
    }),
  ]);
  return (
    <>
      <PageHeader
        eyebrow="Compendium"
        title="Classes"
        description="Reference classes with structured progression, features, subclasses, and source provenance."
      />
      <form className="filter-bar" method="get">
        <input
          className="input"
          type="search"
          name="q"
          defaultValue={query.q}
          placeholder="Search classes…"
        />
        <select className="input" name="hitDie" defaultValue={query.hitDie ?? ""}>
          <option value="">All hit dice</option>
          {[6, 8, 10, 12].map((die) => (
            <option key={die} value={die}>
              d{die}
            </option>
          ))}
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
              <th>Hit Die</th>
              <th>Primary Ability</th>
              <th>Ruleset</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {classes.map((item) => (
              <tr key={item.id}>
                <td>
                  <Link href={`/compendium/classes/${item.slug}`}>
                    <strong>{item.name}</strong>
                  </Link>
                </td>
                <td>d{item.hitDie}</td>
                <td>{item.primaryAbilities.join(", ") || "—"}</td>
                <td>{label(item.ruleset)}</td>
                <td>{item.sources[0]?.sourceBook.title ?? item.sourceReference}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!classes.length ? <p className="empty">No classes match these filters.</p> : null}
    </>
  );
}
