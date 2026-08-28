import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Species" };
const label = (value: string) =>
  value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^./, (character) => character.toUpperCase());

export default async function SpeciesPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    size?: string;
    variants?: string;
    source?: string;
    ruleset?: string;
  }>;
}) {
  const query = await searchParams;
  const size = ["TINY", "SMALL", "MEDIUM", "LARGE", "HUGE", "GARGANTUAN"].includes(query.size ?? "")
    ? (query.size as "TINY" | "SMALL" | "MEDIUM" | "LARGE" | "HUGE" | "GARGANTUAN")
    : undefined;
  const [items, books] = await Promise.all([
    prisma.species.findMany({
      where: {
        name: query.q ? { contains: query.q, mode: "insensitive" } : undefined,
        OR: size ? [{ size }, { sizeOptions: { has: size } }] : undefined,
        variants:
          query.variants === "yes"
            ? { some: {} }
            : query.variants === "no"
              ? { none: {} }
              : undefined,
        ruleset: query.ruleset
          ? (query.ruleset as "DND_5E_2014" | "DND_5E_2024" | "OTHER")
          : undefined,
        sources: query.source ? { some: { sourceBookId: query.source } } : undefined,
      },
      include: {
        _count: { select: { variants: true } },
        sources: { include: { sourceBook: true }, take: 1 },
      },
      orderBy: { name: "asc" },
    }),
    prisma.sourceBook.findMany({
      where: { speciesSources: { some: {} } },
      orderBy: { title: "asc" },
    }),
  ]);
  return (
    <>
      <PageHeader
        eyebrow="Compendium"
        title="Species"
        description="Ruleset-aware Species, 2014 Races, descriptive traits, and inherited Variant references."
      />
      <form className="filter-bar" method="get">
        <input
          className="input"
          name="q"
          type="search"
          defaultValue={query.q}
          placeholder="Search Species…"
        />
        <select className="input" name="size" defaultValue={query.size ?? ""}>
          <option value="">All sizes</option>
          {["TINY", "SMALL", "MEDIUM", "LARGE", "HUGE", "GARGANTUAN"].map((value) => (
            <option key={value} value={value}>
              {label(value)}
            </option>
          ))}
        </select>
        <select className="input" name="variants" defaultValue={query.variants ?? ""}>
          <option value="">Any variants</option>
          <option value="yes">Has variants</option>
          <option value="no">No variants</option>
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
              <th>Size</th>
              <th>Speed</th>
              <th>Variants</th>
              <th>Ruleset</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>
                  <Link href={`/compendium/species/${item.slug}`}>
                    <strong>{item.name}</strong>
                  </Link>
                </td>
                <td>
                  {item.size ? label(item.size) : item.sizeOptions.map(label).join(" / ") || "—"}
                </td>
                <td>{item.speed ?? (item.walkSpeed ? `${item.walkSpeed} ft.` : "—")}</td>
                <td>{item._count.variants}</td>
                <td>{label(item.ruleset)}</td>
                <td>{item.sources[0]?.sourceBook.title ?? item.sourceReference}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!items.length ? <p className="empty">No Species match these filters.</p> : null}
    </>
  );
}
