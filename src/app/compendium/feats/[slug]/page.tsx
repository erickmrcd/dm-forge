import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export default async function FeatPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const feat = await prisma.feat.findUnique({
    where: { slug },
    include: {
      sources: {
        include: { sourceBook: true, sourceDocument: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!feat) notFound();
  return (
    <>
      <PageHeader
        eyebrow="Compendium · Feat"
        title={feat.name}
        description={
          feat.prerequisiteText
            ? `Prerequisite: ${feat.prerequisiteText}`
            : "No prerequisite stated"
        }
        actions={
          <Link className="button" href="/compendium/feats">
            Back to feats
          </Link>
        }
      />
      <article className="card prose">
        <h2>Prerequisite</h2>
        <p>{feat.prerequisiteText ?? "None stated."}</p>
        <h2>Description</h2>
        <p className="prose-block">{feat.description}</p>
        {feat.repeatable !== null ? (
          <p>
            <strong>Repeatable:</strong> {feat.repeatable ? "Yes" : "No"}
          </p>
        ) : null}
      </article>
      <section className="section">
        <h2 className="section-title">Sources</h2>
        <div className="list">
          {feat.sources.map((source) => (
            <div className="list-item" key={source.id}>
              <strong>
                {source.sourceBook.title} · p. {source.pageStart ?? "?"}
                {source.pageEnd && source.pageEnd !== source.pageStart ? `–${source.pageEnd}` : ""}
              </strong>
              {source.sourceDocument && !source.sourceDocument.deletedAt ? (
                <Link
                  className="button button-quiet"
                  href={`/api/source-documents/${source.sourceDocument.id}#page=${source.pageStart ?? 1}`}
                  target="_blank"
                >
                  <ExternalLink size={13} /> Open source
                </Link>
              ) : null}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
