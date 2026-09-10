import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export default async function SubclassPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const item = await prisma.subclass.findUnique({
    where: { slug },
    include: {
      characterClass: true,
      features: {
        include: { sourceDocument: true },
        orderBy: [{ level: "asc" }, { order: "asc" }],
      },
      sources: { include: { sourceBook: true, sourceDocument: true } },
    },
  });
  if (!item) notFound();
  return (
    <>
      <PageHeader
        eyebrow="Compendium · Subclass"
        title={item.name}
        description={`Parent: ${item.characterClass.name}`}
        actions={
          <Link className="button" href={`/compendium/classes/${item.characterClass.slug}`}>
            Open parent class
          </Link>
        }
      />
      {item.description ? <article className="card prose-block">{item.description}</article> : null}
      <section className="section">
        <h2 className="section-title">Features</h2>
        {item.features.map((feature) => (
          <article className="feature-card" key={feature.id}>
            <h3>
              Level {feature.level} · {feature.name}
            </h3>
            <p>{feature.description}</p>
            {feature.sourceDocument && !feature.sourceDocument.deletedAt ? (
              <Link
                className="button button-quiet"
                href={`/api/source-documents/${feature.sourceDocument.id}#page=${feature.pageStart ?? 1}`}
                target="_blank"
              >
                <ExternalLink size={12} /> Open source p. {feature.pageStart ?? "?"}
              </Link>
            ) : null}
          </article>
        ))}
      </section>
      <section className="section">
        <h2 className="section-title">Sources</h2>
        <div className="list">
          {item.sources.map((source) => (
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
