import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Subclasses" };
export default async function SubclassesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; parent?: string; source?: string; ruleset?: string }>;
}) {
  const query = await searchParams;
  const [items, classes, books] = await Promise.all([
    prisma.subclass.findMany({
      where: {
        name: query.q ? { contains: query.q, mode: "insensitive" } : undefined,
        classId: query.parent || undefined,
        ruleset: query.ruleset
          ? (query.ruleset as "DND_5E_2014" | "DND_5E_2024" | "OTHER")
          : undefined,
        sources: query.source ? { some: { sourceBookId: query.source } } : undefined,
      },
      include: { characterClass: true, sources: { include: { sourceBook: true }, take: 1 } },
      orderBy: { name: "asc" },
    }),
    prisma.characterClass.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.sourceBook.findMany({
      where: { subclassSources: { some: {} } },
      orderBy: { title: "asc" },
    }),
  ]);
  return (
    <>
      <PageHeader
        eyebrow="Compendium"
        title="Subclasses"
        description="Subclass options remain attached to a parent class and retain independent sources."
      />
      <form className="filter-bar" method="get">
        <input
          className="input"
          name="q"
          type="search"
          defaultValue={query.q}
          placeholder="Search subclasses…"
        />
        <select className="input" name="parent" defaultValue={query.parent ?? ""}>
          <option value="">All classes</option>
          {classes.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        <select className="input" name="source" defaultValue={query.source ?? ""}>
          <option value="">All sources</option>
          {books.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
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
              <th>Subclass</th>
              <th>Parent Class</th>
              <th>Ruleset</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>
                  <Link href={`/compendium/subclasses/${item.slug}`}>
                    <strong>{item.name}</strong>
                  </Link>
                </td>
                <td>
                  <Link href={`/compendium/classes/${item.characterClass.slug}`}>
                    {item.characterClass.name}
                  </Link>
                </td>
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
