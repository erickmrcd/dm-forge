import Link from "next/link";
import type { Prisma, Ruleset, SpellSchool } from "@/generated/prisma/client";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Compendium Spells" };
const PAGE_SIZE = 20;
const schools = new Set<SpellSchool>([
  "ABJURATION",
  "CONJURATION",
  "DIVINATION",
  "ENCHANTMENT",
  "EVOCATION",
  "ILLUSION",
  "NECROMANCY",
  "TRANSMUTATION",
]);
const rulesets = new Set<Ruleset>(["DND_5E_2014", "DND_5E_2024", "OTHER"]);
const bool = (value: string) => (value === "true" ? true : value === "false" ? false : undefined);
const label = (value: string) =>
  value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^./, (character) => character.toUpperCase());

export default async function SpellsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const value = (key: string) => (typeof raw[key] === "string" ? raw[key] : "");
  const q = value("q").trim();
  const level = value("level");
  const school = schools.has(value("school") as SpellSchool)
    ? (value("school") as SpellSchool)
    : undefined;
  const concentration = bool(value("concentration"));
  const ritual = bool(value("ritual"));
  const book = value("book");
  const ruleset = rulesets.has(value("ruleset") as Ruleset)
    ? (value("ruleset") as Ruleset)
    : undefined;
  const sort = ["name", "level", "school"].includes(value("sort")) ? value("sort") : "name";
  const requested = Number(value("page"));
  const requestedPage = Number.isInteger(requested) && requested > 0 ? requested : 1;
  const where: Prisma.SpellWhereInput = {
    ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
    ...(level !== "" && Number.isInteger(Number(level)) ? { level: Number(level) } : {}),
    ...(school ? { school } : {}),
    ...(concentration !== undefined ? { concentration } : {}),
    ...(ritual !== undefined ? { ritual } : {}),
    ...(book ? { sources: { some: { sourceBookId: book } } } : {}),
    ...(ruleset ? { ruleset } : {}),
  };
  const [count, books] = await Promise.all([
    prisma.spell.count({ where }),
    prisma.sourceBook.findMany({
      where: { spellSources: { some: {} } },
      select: { id: true, title: true },
      orderBy: { title: "asc" },
    }),
  ]);
  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const page = Math.min(requestedPage, totalPages);
  const spells = await prisma.spell.findMany({
    where,
    include: { sources: { include: { sourceBook: true }, orderBy: { createdAt: "asc" }, take: 1 } },
    orderBy: [{ [sort]: "asc" }, { name: "asc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });
  const params = Object.fromEntries(
    Object.entries({
      q,
      level,
      school: school ?? "",
      concentration: value("concentration"),
      ritual: value("ritual"),
      book,
      ruleset: ruleset ?? "",
      sort,
    }).filter(([, item]) => item !== ""),
  );
  const href = (target: number) => {
    const query = new URLSearchParams(params);
    query.set("page", String(target));
    return `/compendium/spells?${query}`;
  };
  return (
    <>
      <PageHeader
        eyebrow="Compendium · Spells"
        title="Spells"
        description="Reviewed spells from private local sources, separated by ruleset."
        actions={
          <Link className="button button-primary" href="/compendium/import">
            Import PDF
          </Link>
        }
      />
      <form className="filter-bar" method="get">
        <input
          className="input"
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Search spells…"
        />
        <select className="input" name="level" defaultValue={level}>
          <option value="">All levels</option>
          {Array.from({ length: 10 }, (_, index) => (
            <option key={index} value={index}>
              {index === 0 ? "Cantrip" : `Level ${index}`}
            </option>
          ))}
        </select>
        <select className="input" name="school" defaultValue={school ?? ""}>
          <option value="">All schools</option>
          {[...schools].map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <select className="input" name="concentration" defaultValue={value("concentration")}>
          <option value="">Any concentration</option>
          <option value="true">Concentration</option>
          <option value="false">No concentration</option>
        </select>
        <select className="input" name="ritual" defaultValue={value("ritual")}>
          <option value="">Any ritual</option>
          <option value="true">Ritual</option>
          <option value="false">Not ritual</option>
        </select>
        <select className="input" name="book" defaultValue={book}>
          <option value="">All source books</option>
          {books.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
        <select className="input" name="ruleset" defaultValue={ruleset ?? ""}>
          <option value="">All rulesets</option>
          {[...rulesets].map((item) => (
            <option key={item}>{label(item)}</option>
          ))}
        </select>
        <select className="input" name="sort" defaultValue={sort}>
          <option value="name">Sort: Name</option>
          <option value="level">Sort: Level</option>
          <option value="school">Sort: School</option>
        </select>
        <button className="button button-primary">Apply</button>
      </form>
      {!spells.length ? (
        <EmptyState>No spells match these filters.</EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Level</th>
                <th>School</th>
                <th>Concentration</th>
                <th>Ritual</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {spells.map((spell) => (
                <tr key={spell.id}>
                  <td>
                    <Link href={`/compendium/spells/${spell.slug}`}>
                      <strong>{spell.name}</strong>
                    </Link>
                  </td>
                  <td>{spell.level === 0 ? "Cantrip" : spell.level}</td>
                  <td>{label(spell.school)}</td>
                  <td>{spell.concentration ? "Yes" : "No"}</td>
                  <td>{spell.ritual ? "Yes" : "No"}</td>
                  <td>
                    <span className="badge">
                      {spell.sources[0]?.sourceBook.title ?? spell.sourceReference}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="pagination">
        <span className="muted small">
          {count} results · page {page} of {totalPages}
        </span>
        <div className="actions">
          {page > 1 ? (
            <Link className="button button-quiet" href={href(page - 1)}>
              Previous
            </Link>
          ) : null}
          {page < totalPages ? (
            <Link className="button button-quiet" href={href(page + 1)}>
              Next
            </Link>
          ) : null}
        </div>
      </div>
    </>
  );
}
