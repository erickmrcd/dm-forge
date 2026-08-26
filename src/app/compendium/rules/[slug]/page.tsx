import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export default async function RuleDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const rule = await prisma.ruleArticle.findFirst({ where: { slug, sourceType: "SRD_5_1" } });
  if (!rule) notFound();

  return (
    <>
      <PageHeader
        eyebrow={`${rule.category} · Read only`}
        title={rule.title}
        description={rule.sourceReference}
      />
      <article className="card prose-block">{rule.content}</article>
      <p className="source-note section">SRD 5.1 content is read-only.</p>
    </>
  );
}
