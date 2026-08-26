import Link from "next/link";
import { Boxes, PackageSearch, ScrollText, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Compendium" };

const sections = [
  {
    href: "/compendium/monsters",
    label: "Monsters",
    description: "Read-only 2014-compatible statblocks with fast filters.",
    icon: Boxes,
    countKey: "monsters",
  },
  {
    href: "/compendium/conditions",
    label: "Conditions",
    description: "The complete SRD 5.1 condition reference.",
    icon: ShieldCheck,
    countKey: "conditions",
  },
  {
    href: "/compendium/equipment",
    label: "Equipment",
    description: "A focused equipment reference for quick consultation.",
    icon: PackageSearch,
    countKey: "equipment",
  },
  {
    href: "/compendium/rules",
    label: "Rules",
    description: "Useful SRD rules organized as concise articles.",
    icon: ScrollText,
    countKey: "rules",
  },
] as const;

export default async function CompendiumPage() {
  const [monsters, conditions, equipment, rules] = await Promise.all([
    prisma.monster.count({ where: { sourceType: "SRD_5_1" } }),
    prisma.condition.count({ where: { sourceType: "SRD_5_1" } }),
    prisma.equipment.count({ where: { sourceType: "SRD_5_1" } }),
    prisma.ruleArticle.count({ where: { sourceType: "SRD_5_1" } }),
  ]);
  const counts = { monsters, conditions, equipment, rules };
  return (
    <>
      <PageHeader
        eyebrow="SRD 5.1 · 2014 rules"
        title="Compendium"
        description="A fast, read-only rules reference sourced exclusively from the Creative Commons SRD 5.1."
      />
      <div className="grid grid-2">
        {sections.map((section) => {
          const Icon = section.icon;
          return (
            <Link className="card card-link" href={section.href} key={section.href}>
              <div className="actions">
                <span className="brand-mark">
                  <Icon size={17} />
                </span>
                <span className="badge">{counts[section.countKey]} entries</span>
              </div>
              <h2 className="card-title" style={{ marginTop: "1rem" }}>
                {section.label}
              </h2>
              <p className="muted small">{section.description}</p>
            </Link>
          );
        })}
      </div>
      <p className="source-note section">
        Source: SRD 5.1, licensed under CC-BY-4.0. See THIRD_PARTY_NOTICES.md.
      </p>
    </>
  );
}
