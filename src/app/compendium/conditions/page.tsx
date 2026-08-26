import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Compendium Conditions" };

export default async function ConditionsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q = "" } = await searchParams;
  const query = q.trim();
  const conditions = await prisma.condition.findMany({
    where: {
      sourceType: "SRD_5_1",
      ...(query ? { name: { contains: query, mode: "insensitive" } } : {}),
    },
    orderBy: { name: "asc" },
  });

  return (
    <>
      <PageHeader
        eyebrow="Compendium · SRD 5.1"
        title="Conditions"
        description="A read-only reference to the conditions defined by the 2014-compatible SRD."
      />
      <form className="search-form" method="get">
        <input
          className="input"
          name="q"
          type="search"
          defaultValue={query}
          placeholder="Search conditions…"
        />
        <button className="button button-primary" type="submit">
          Search
        </button>
      </form>
      <section className="section">
        {conditions.length === 0 ? (
          <EmptyState>No conditions match this search.</EmptyState>
        ) : (
          <div className="list">
            {conditions.map((condition) => (
              <Link
                className="list-item"
                href={`/compendium/conditions/${condition.slug}`}
                key={condition.id}
              >
                <strong>{condition.name}</strong>
                <span className="badge">SRD 5.1</span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
