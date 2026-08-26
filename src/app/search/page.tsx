import Link from "next/link";
import { Search } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

type Result = { id: string; name: string; type: string; href: string; context?: string };

export const metadata = { title: "Search" };

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q = "" } = await searchParams;
  const query = q.trim();
  let results: Result[] = [];
  if (query) {
    const [campaigns, adventures, scenes, npcs, monsters, encounters, puzzles] = await Promise.all([
      prisma.campaign.findMany({
        where: { name: { contains: query, mode: "insensitive" } },
        take: 20,
      }),
      prisma.adventure.findMany({
        where: { name: { contains: query, mode: "insensitive" } },
        include: { campaign: true },
        take: 20,
      }),
      prisma.scene.findMany({
        where: { title: { contains: query, mode: "insensitive" } },
        include: { chapter: true },
        take: 20,
      }),
      prisma.npc.findMany({
        where: { name: { contains: query, mode: "insensitive" } },
        include: { campaign: true },
        take: 20,
      }),
      prisma.monster.findMany({
        where: { name: { contains: query, mode: "insensitive" } },
        take: 20,
      }),
      prisma.encounter.findMany({
        where: { name: { contains: query, mode: "insensitive" } },
        include: { adventure: true },
        take: 20,
      }),
      prisma.puzzle.findMany({
        where: { name: { contains: query, mode: "insensitive" } },
        include: { adventure: true },
        take: 20,
      }),
    ]);
    results = [
      ...campaigns.map((item) => ({
        id: item.id,
        name: item.name,
        type: "Campaign",
        href: `/campaigns/${item.id}`,
      })),
      ...adventures.map((item) => ({
        id: item.id,
        name: item.name,
        type: "Adventure",
        href: `/adventures/${item.id}`,
        context: item.campaign.name,
      })),
      ...scenes.map((item) => ({
        id: item.id,
        name: item.title,
        type: "Scene",
        href: `/scenes/${item.id}`,
        context: item.chapter.title,
      })),
      ...npcs.map((item) => ({
        id: item.id,
        name: item.name,
        type: "NPC",
        href: `/npcs/${item.id}`,
        context: item.campaign.name,
      })),
      ...monsters.map((item) => ({
        id: item.id,
        name: item.name,
        type: "Monster",
        href: `/monsters/${item.id}`,
        context: `CR ${item.challengeRating}`,
      })),
      ...encounters.map((item) => ({
        id: item.id,
        name: item.name,
        type: "Encounter",
        href: `/encounters/${item.id}`,
        context: item.adventure.name,
      })),
      ...puzzles.map((item) => ({
        id: item.id,
        name: item.name,
        type: "Puzzle",
        href: `/puzzles/${item.id}`,
        context: item.adventure.name,
      })),
    ];
  }
  return (
    <>
      <PageHeader
        eyebrow="Tools"
        title="Search"
        description="Find records by name across the entire knowledge base."
      />
      <form className="search-form" method="get">
        <input
          className="input"
          type="search"
          name="q"
          defaultValue={query}
          placeholder="Search campaigns, scenes, monsters…"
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
