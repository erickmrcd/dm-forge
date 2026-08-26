import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Compendium Equipment" };

export default async function EquipmentPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string }>;
}) {
  const { q = "", category = "" } = await searchParams;
  const query = q.trim();
  const [items, categories] = await Promise.all([
    prisma.equipment.findMany({
      where: {
        sourceType: "SRD_5_1",
        ...(query ? { name: { contains: query, mode: "insensitive" } } : {}),
        ...(category ? { category } : {}),
      },
      orderBy: { name: "asc" },
    }),
    prisma.equipment.findMany({
      where: { sourceType: "SRD_5_1" },
      distinct: ["category"],
      select: { category: true },
      orderBy: { category: "asc" },
    }),
  ]);

  return (
    <>
      <PageHeader
        eyebrow="Compendium · SRD 5.1"
        title="Equipment"
        description="A focused, read-only selection of weapons, armor, and adventuring gear."
      />
      <form className="filter-bar filter-bar-compact" method="get">
        <input
          className="input"
          name="q"
          type="search"
          defaultValue={query}
          placeholder="Search equipment…"
        />
        <select className="input" name="category" defaultValue={category}>
          <option value="">All categories</option>
          {categories.map((row) => (
            <option key={row.category}>{row.category}</option>
          ))}
        </select>
        <button className="button button-primary" type="submit">
          Apply
        </button>
      </form>
      {items.length === 0 ? (
        <EmptyState>No equipment matches these filters.</EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Category</th>
                <th>Cost</th>
                <th>Weight</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <Link href={`/compendium/equipment/${item.slug}`}>
                      <strong>{item.name}</strong>
                    </Link>
                  </td>
                  <td>{item.category}</td>
                  <td>{item.cost ?? "—"}</td>
                  <td>{item.weight === null ? "—" : `${Number(item.weight)} lb.`}</td>
                  <td>
                    <span className="badge">SRD 5.1</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
