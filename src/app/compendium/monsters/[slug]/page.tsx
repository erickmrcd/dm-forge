import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Pencil } from "lucide-react";
import { MonsterStatBlock } from "@/components/monster-stat-block";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export default async function CompendiumMonsterPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const monster = await prisma.monster.findUnique({
    where: { slug },
    include: {
      sources: {
        include: { sourceBook: true, sourceDocument: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!monster) notFound();
  const primarySource = monster.sources[0];
  const sourceDescription = primarySource
    ? `${primarySource.sourceBook.title}${primarySource.pageStart ? ` · p. ${primarySource.pageStart}` : ""}`
    : monster.sourceReference || (monster.sourceType === "HOMEBREW" ? "Homebrew" : "SRD 5.1");
  return (
    <>
      <PageHeader
        eyebrow={`Compendium monster · ${monster.sourceType === "HOMEBREW" ? "Homebrew" : "Read only"}`}
        title={monster.name}
        description={`Source: ${sourceDescription}`}
        actions={
          <>
            {primarySource?.sourceDocument && !primarySource.sourceDocument.deletedAt ? (
              <Link
                className="button button-primary"
                href={`/api/source-documents/${primarySource.sourceDocument.id}#page=${primarySource.pageStart ?? 1}`}
                target="_blank"
              >
                <ExternalLink size={14} /> Open source
              </Link>
            ) : null}
            {monster.sourceType === "HOMEBREW" ? (
              <Link className="button" href={`/monsters/${monster.id}/edit`}>
                <Pencil size={14} /> Edit homebrew
              </Link>
            ) : null}
          </>
        }
      />
      <MonsterStatBlock monster={monster} />
      <p className="source-note section">
        {monster.sourceType === "PRIVATE_PDF"
          ? "Private imported content remains local. Reprocess its source document to improve extraction."
          : monster.sourceType === "SRD_5_1"
            ? "SRD 5.1 content is read-only. Use it directly in an encounter or as an NPC base statblock."
            : "This homebrew monster can be edited from the homebrew library."}
      </p>
    </>
  );
}
