import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Compendium Monsters" };
const PAGE_SIZE = 20;

function pageHref(params: Record<string, string>, page: number): string {
  const query = new URLSearchParams(params);
  query.set("page", String(page));
  return `/compendium/monsters?${query.toString()}`;
}

export default async function CompendiumMonstersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const stringValue = (key: string) => (typeof raw[key] === "string" ? raw[key] : "");
  const q = stringValue("q").trim();
  const cr = stringValue("cr");
  const size = stringValue("size");
  const type = stringValue("type");
  const sort = ["name", "cr", "hp", "ac"].includes(stringValue("sort"))
    ? stringValue("sort")
    : "name";
  const requestedPage = Number(stringValue("page"));
  const requestedPageNumber =
    Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;

  const where: Prisma.MonsterWhereInput = {
    sourceType: "SRD_5_1",
    ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
    ...(cr ? { challengeRating: cr } : {}),
    ...(size ? { size } : {}),
    ...(type ? { type } : {}),
  };
  const orderBy: Prisma.MonsterOrderByWithRelationInput =
    sort === "cr"
      ? { challengeRatingValue: "asc" }
      : sort === "hp"
        ? { hitPoints: "desc" }
        : sort === "ac"
          ? { armorClass: "desc" }
          : { name: "asc" };

  const [count, crRows, sizes, types] = await Promise.all([
    prisma.monster.count({ where }),
    prisma.monster.findMany({
      where: { sourceType: "SRD_5_1" },
      distinct: ["challengeRating"],
      select: { challengeRating: true, challengeRatingValue: true },
      orderBy: { challengeRatingValue: "asc" },
    }),
    prisma.monster.findMany({
      where: { sourceType: "SRD_5_1" },
      distinct: ["size"],
      select: { size: true },
      orderBy: { size: "asc" },
    }),
    prisma.monster.findMany({
      where: { sourceType: "SRD_5_1" },
      distinct: ["type"],
      select: { type: true },
      orderBy: { type: "asc" },
    }),
  ]);
  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const page = Math.min(requestedPageNumber, totalPages);
  const monsters = await prisma.monster.findMany({
    where,
    orderBy: [orderBy, { name: "asc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });
  const persisted = Object.fromEntries(
    Object.entries({ q, cr, size, type, sort }).filter(([, value]) => value),
  );

  return (
    <>
      <PageHeader
        eyebrow="Compendium · SRD 5.1"
        title="Monsters"
        description="Read-only statblocks compatible with the 2014 fifth-edition rules."
        actions={
          <>
            <Link className="button" href="/monsters">
              Homebrew library
            </Link>
            <Link className="button button-primary" href="/monsters/new">
              New homebrew
            </Link>
          </>
        }
      />
      <form className="filter-bar" method="get">
        <input
          className="input"
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Search by name…"
        />
        <select className="input" name="cr" defaultValue={cr}>
          <option value="">All CRs</option>
          {crRows.map((row) => (
            <option key={row.challengeRating} value={row.challengeRating}>
              {row.challengeRating}
            </option>
          ))}
        </select>
        <select className="input" name="size" defaultValue={size}>
          <option value="">All sizes</option>
          {sizes.map((row) => (
            <option key={row.size}>{row.size}</option>
          ))}
        </select>
        <select className="input" name="type" defaultValue={type}>
          <option value="">All types</option>
          {types.map((row) => (
            <option key={row.type}>{row.type}</option>
          ))}
        </select>
        <select className="input" name="sort" defaultValue={sort}>
          <option value="name">Sort: Name</option>
          <option value="cr">Sort: CR</option>
          <option value="hp">Sort: HP</option>
          <option value="ac">Sort: AC</option>
        </select>
        <button className="button button-primary" type="submit">
          Apply
        </button>
      </form>
      {monsters.length === 0 ? (
        <EmptyState>No monsters match these filters.</EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Type</th>
                <th>Size</th>
                <th>CR</th>
                <th>AC</th>
                <th>HP</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {monsters.map((monster) => (
                <tr key={monster.id}>
                  <td>
                    <Link href={`/compendium/monsters/${monster.slug}`}>
                      <strong>{monster.name}</strong>
                    </Link>
                  </td>
                  <td>
                    {monster.type}
                    {monster.subtype ? ` (${monster.subtype})` : ""}
                  </td>
                  <td>{monster.size}</td>
                  <td>{monster.challengeRating}</td>
                  <td>{monster.armorClass}</td>
                  <td>{monster.hitPoints}</td>
                  <td>
                    <span className="badge">SRD 5.1</span>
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
            <Link className="button button-quiet" href={pageHref(persisted, page - 1)}>
              Previous
            </Link>
          ) : null}
          {page < totalPages ? (
            <Link className="button button-quiet" href={pageHref(persisted, page + 1)}>
              Next
            </Link>
          ) : null}
        </div>
      </div>
    </>
  );
}
