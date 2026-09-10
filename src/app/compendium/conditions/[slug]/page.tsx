import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export default async function ConditionPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const condition = await prisma.condition.findFirst({ where: { slug, sourceType: "SRD_5_1" } });
  if (!condition) notFound();

  return (
    <>
      <PageHeader
        eyebrow="Condition · Read only"
        title={condition.name}
        description={condition.sourceReference}
      />
      <article className="card prose-block">{condition.description}</article>
      <p className="source-note section">SRD 5.1 content is read-only.</p>
    </>
  );
}
