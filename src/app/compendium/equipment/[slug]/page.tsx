import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

export default async function EquipmentDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const item = await prisma.equipment.findFirst({ where: { slug, sourceType: "SRD_5_1" } });
  if (!item) notFound();
  const properties = stringList(item.properties);

  return (
    <>
      <PageHeader
        eyebrow="Equipment · Read only"
        title={item.name}
        description={item.sourceReference}
      />
      <dl className="detail-list">
        <dt>Category</dt>
        <dd>{item.category}</dd>
        <dt>Cost</dt>
        <dd>{item.cost ?? "—"}</dd>
        <dt>Weight</dt>
        <dd>{item.weight === null ? "—" : `${Number(item.weight)} lb.`}</dd>
        <dt>Properties</dt>
        <dd>{properties.length ? properties.join(", ") : "—"}</dd>
      </dl>
      <section className="section">
        <div className="prose-block">{item.description}</div>
      </section>
      <p className="source-note section">SRD 5.1 content is read-only.</p>
    </>
  );
}
