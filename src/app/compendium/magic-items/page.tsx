import Link from "next/link";
import type {
  MagicItemCategory,
  MagicItemRarity,
  Prisma,
  Ruleset,
} from "@/generated/prisma/client";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Compendium Magic Items" };
const PAGE_SIZE = 20;
const categories = new Set<MagicItemCategory>([
  "ARMOR",
  "POTION",
  "RING",
  "ROD",
  "SCROLL",
  "STAFF",
  "WAND",
  "WEAPON",
  "WONDROUS_ITEM",
  "OTHER",
]);
const rarities = new Set<MagicItemRarity>([
  "COMMON",
  "UNCOMMON",
  "RARE",
  "VERY_RARE",
  "LEGENDARY",
  "ARTIFACT",
  "VARIES",
  "UNKNOWN",
]);
const rulesets = new Set<Ruleset>(["DND_5E_2014", "DND_5E_2024", "OTHER"]);
const label = (value: string) =>
  value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());
const bool = (value: string) => (value === "true" ? true : value === "false" ? false : undefined);
export default async function MagicItemsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const value = (key: string) => (typeof raw[key] === "string" ? raw[key] : "");
  const q = value("q").trim();
  const category = categories.has(value("category") as MagicItemCategory)
    ? (value("category") as MagicItemCategory)
    : undefined;
  const rarity = rarities.has(value("rarity") as MagicItemRarity)
    ? (value("rarity") as MagicItemRarity)
    : undefined;
  const attunement = bool(value("attunement"));
  const book = value("book");
  const ruleset = rulesets.has(value("ruleset") as Ruleset)
    ? (value("ruleset") as Ruleset)
    : undefined;
  const sort = ["name", "rarity", "category"].includes(value("sort")) ? value("sort") : "name";
  const requested = Number(value("page"));
  const requestedPage = Number.isInteger(requested) && requested > 0 ? requested : 1;
  const where: Prisma.MagicItemWhereInput = {
    ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
    ...(category ? { category } : {}),
    ...(rarity ? { rarity } : {}),
    ...(attunement !== undefined ? { requiresAttunement: attunement } : {}),
    ...(book ? { sources: { some: { sourceBookId: book } } } : {}),
    ...(ruleset ? { ruleset } : {}),
  };
  const [count, books] = await Promise.all([
    prisma.magicItem.count({ where }),
    prisma.sourceBook.findMany({
      where: { magicItemSources: { some: {} } },
      select: { id: true, title: true },
      orderBy: { title: "asc" },
    }),
  ]);
  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const page = Math.min(requestedPage, totalPages);
  const items = await prisma.magicItem.findMany({
    where,
    include: { sources: { include: { sourceBook: true }, orderBy: { createdAt: "asc" }, take: 1 } },
    orderBy: [{ [sort]: "asc" }, { name: "asc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });
  const persisted = Object.fromEntries(
    Object.entries({
      q,
      category: category ?? "",
      rarity: rarity ?? "",
      attunement: value("attunement"),
      book,
      ruleset: ruleset ?? "",
      sort,
    }).filter(([, item]) => item),
  );
  const href = (target: number) => {
    const query = new URLSearchParams(persisted);
    query.set("page", String(target));
    return `/compendium/magic-items?${query}`;
  };
  return (
    <>
      <PageHeader
        eyebrow="Compendium · Magic Items"
        title="Magic Items"
        description="Reviewed magic items from private local sources, kept separate from general equipment."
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
          placeholder="Search magic items…"
        />
        <select className="input" name="category" defaultValue={category ?? ""}>
          <option value="">All categories</option>
          {[...categories].map((item) => (
            <option key={item} value={item}>
              {label(item)}
            </option>
          ))}
        </select>
        <select className="input" name="rarity" defaultValue={rarity ?? ""}>
          <option value="">All rarities</option>
          {[...rarities].map((item) => (
            <option key={item} value={item}>
              {label(item)}
            </option>
          ))}
        </select>
        <select className="input" name="attunement" defaultValue={value("attunement")}>
          <option value="">Any attunement</option>
          <option value="true">Requires attunement</option>
          <option value="false">No attunement</option>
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
          <option value="rarity">Sort: Rarity</option>
          <option value="category">Sort: Category</option>
        </select>
        <button className="button button-primary">Apply</button>
      </form>
      {!items.length ? (
        <EmptyState>No magic items match these filters.</EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Category</th>
                <th>Rarity</th>
                <th>Attunement</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <Link href={`/compendium/magic-items/${item.slug}`}>
                      <strong>{item.name}</strong>
                    </Link>
                  </td>
                  <td>{label(item.category)}</td>
                  <td>{label(item.rarity)}</td>
                  <td>{item.requiresAttunement ? "Yes" : "No"}</td>
                  <td>
                    <span className="badge">
                      {item.sources[0]?.sourceBook.title ?? item.sourceReference}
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
