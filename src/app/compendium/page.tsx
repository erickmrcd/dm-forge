import Link from "next/link";
import { BookOpen, Boxes, FileUp, Gem, PackageSearch, ScrollText, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Compendium" };

const sections = [
  {
    href: "/compendium/classes",
    label: "Classes",
    description: "Class progression, features, proficiencies, and source provenance.",
    icon: BookOpen,
    countKey: "classes",
  },
  {
    href: "/compendium/subclasses",
    label: "Subclasses",
    description: "Subclass features linked to their parent classes and supplements.",
    icon: ScrollText,
    countKey: "subclasses",
  },
  {
    href: "/compendium/feats",
    label: "Feats",
    description: "Reviewed feats with prerequisite text and provenance.",
    icon: ShieldCheck,
    countKey: "feats",
  },
  {
    href: "/compendium/species",
    label: "Species",
    description: "Ruleset-aware Species, Races, Variants, and descriptive traits.",
    icon: Boxes,
    countKey: "species",
  },
  {
    href: "/compendium/backgrounds",
    label: "Backgrounds",
    description: "Proficiencies, features, Origin Feats, equipment, and characteristic tables.",
    icon: ScrollText,
    countKey: "backgrounds",
  },
  {
    href: "/compendium/spells",
    label: "Spells",
    description: "Reviewed spells with structured levels, schools, and provenance.",
    icon: BookOpen,
    countKey: "spells",
  },
  {
    href: "/compendium/magic-items",
    label: "Magic Items",
    description: "Magic items by category, rarity, attunement, and source.",
    icon: Gem,
    countKey: "magicItems",
  },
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
  const [
    monsters,
    spells,
    magicItems,
    classes,
    subclasses,
    feats,
    species,
    backgrounds,
    conditions,
    equipment,
    rules,
    privateDocuments,
  ] = await Promise.all([
    prisma.monster.count(),
    prisma.spell.count(),
    prisma.magicItem.count(),
    prisma.characterClass.count(),
    prisma.subclass.count(),
    prisma.feat.count(),
    prisma.species.count(),
    prisma.background.count(),
    prisma.condition.count({ where: { sourceType: "SRD_5_1" } }),
    prisma.equipment.count({ where: { sourceType: "SRD_5_1" } }),
    prisma.ruleArticle.count({ where: { sourceType: "SRD_5_1" } }),
    prisma.sourceDocument.count({ where: { deletedAt: null } }),
  ]);
  const counts = {
    monsters,
    spells,
    magicItems,
    classes,
    subclasses,
    feats,
    species,
    backgrounds,
    conditions,
    equipment,
    rules,
  };
  return (
    <>
      <PageHeader
        eyebrow="Compendium · Local knowledge"
        title="Compendium"
        description="SRD references and reviewed monsters, spells, magic items, character options, Species, and Backgrounds extracted locally from documents you provide."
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
      <Link className="card card-link section" href="/compendium/import">
        <div className="actions">
          <span className="brand-mark">
            <FileUp size={17} />
          </span>
          <span className="badge">{privateDocuments} private documents</span>
        </div>
        <h2 className="card-title" style={{ marginTop: "1rem" }}>
          Import private content
        </h2>
        <p className="muted small">
          Analyze native-text, scanned, or hybrid PDFs with local extraction and OCR.
        </p>
      </Link>
      <p className="source-note section">
        Source: SRD 5.1, licensed under CC-BY-4.0. See THIRD_PARTY_NOTICES.md.
      </p>
    </>
  );
}
