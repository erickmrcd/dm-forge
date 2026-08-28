import Link from "next/link";
import { Search } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { globalSearch } from "@/features/search/global-search";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Search" };

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q = "" } = await searchParams;
  const query = q.trim();
  const results = await globalSearch(query, prisma);
  return (
    <>
      <PageHeader
        eyebrow="Tools"
        title="Search"
        description="Find campaigns, creations, monsters, spells, magic items, character options, Species, Backgrounds, conditions, equipment, and rules."
      />
      <form className="search-form" method="get">
        <input
          className="input"
          type="search"
          name="q"
          defaultValue={query}
          placeholder="Search campaigns, classes, feats…"
          autoFocus
        />
        <button className="button button-primary" type="submit">
          <Search size={15} /> Search
        </button>
      </form>
      <section className="section">
        {!query ? (
          <EmptyState>Enter a name to search.</EmptyState>
        ) : results.length === 0 ? (
          <EmptyState>No results for “{query}”.</EmptyState>
        ) : (
          <>
            <div className="section-heading">
              <h2 className="section-title">Results</h2>
              <span className="muted small">{results.length} matches</span>
            </div>
            <div className="list">
              {results.map((result) => (
                <Link className="list-item" href={result.href} key={`${result.type}-${result.id}`}>
                  <div>
                    <strong>{result.name}</strong>
                    <div className="muted small">{result.context}</div>
                  </div>
                  <span className="badge">{result.type}</span>
                </Link>
              ))}
            </div>
          </>
        )}
      </section>
    </>
  );
}
