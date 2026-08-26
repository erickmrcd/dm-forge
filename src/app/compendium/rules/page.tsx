import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Compendium Rules" };

export default async function RulesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string }>;
}) {
  const { q = "", category = "" } = await searchParams;
  const query = q.trim();
  const [rules, categories] = await Promise.all([
    prisma.ruleArticle.findMany({
      where: {
        sourceType: "SRD_5_1",
        ...(query ? { title: { contains: query, mode: "insensitive" } } : {}),
        ...(category ? { category } : {}),
      },
      orderBy: { title: "asc" },
    }),
    prisma.ruleArticle.findMany({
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
        title="Rules"
        description="Concise, read-only articles for frequently consulted SRD rules."
      />
      <form className="filter-bar filter-bar-compact" method="get">
        <input
          className="input"
          name="q"
          type="search"
          defaultValue={query}
          placeholder="Search rules…"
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
      <section className="section">
        {rules.length === 0 ? (
          <EmptyState>No rules match these filters.</EmptyState>
        ) : (
          <div className="list">
            {rules.map((rule) => (
              <Link className="list-item" href={`/compendium/rules/${rule.slug}`} key={rule.id}>
                <div>
                  <strong>{rule.title}</strong>
                  <div className="muted small">{rule.category}</div>
                </div>
                <span className="badge">SRD 5.1</span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
