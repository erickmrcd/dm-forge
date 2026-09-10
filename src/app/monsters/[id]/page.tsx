import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";
import { deleteMonsterAction } from "@/app/actions";
import { DeleteButton } from "@/components/delete-button";
import { MonsterStatBlock } from "@/components/monster-stat-block";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export default async function MonsterPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  const monster = await prisma.monster.findFirst({
    where: { id, sourceType: "HOMEBREW" },
  });
  if (!monster) notFound();
  return (
    <>
      <PageHeader
        eyebrow="Monster statblock"
        title={monster.name}
        description={
          monster.sourceReference ? `Source: ${monster.sourceReference}` : "User / homebrew content"
        }
        actions={
          <>
            <Link className="button" href={`/monsters/${id}/edit`}>
              <Pencil size={14} /> Edit
            </Link>
            <DeleteButton action={deleteMonsterAction.bind(null, id)} />
          </>
        }
      />
      {error ? <p className="form-error">{error}</p> : null}
      <MonsterStatBlock monster={monster} />
      {monster.notes ? (
        <section className="section">
          <div className="section-heading">
            <h2 className="section-title">DM notes</h2>
          </div>
          <div className="prose-block">{monster.notes}</div>
        </section>
      ) : null}
    </>
  );
}
