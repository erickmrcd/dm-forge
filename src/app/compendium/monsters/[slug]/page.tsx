import { notFound } from "next/navigation";
import { MonsterStatBlock } from "@/components/monster-stat-block";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export default async function CompendiumMonsterPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const monster = await prisma.monster.findFirst({ where: { slug, sourceType: "SRD_5_1" } });
  if (!monster) notFound();
  return (
    <>
      <PageHeader
        eyebrow="Compendium monster · Read only"
        title={monster.name}
        description={`Source: ${monster.sourceReference}`}
      />
      <MonsterStatBlock monster={monster} />
      <p className="source-note section">
        SRD 5.1 content is read-only. Use it directly in an encounter or as an NPC base statblock.
      </p>
    </>
  );
}
