"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Boxes,
  BrainCircuit,
  Castle,
  Drama,
  FileUp,
  Hammer,
  Map,
  PackageSearch,
  Search,
  ScrollText,
  ShieldCheck,
  Swords,
  BookOpen,
  Gem,
} from "lucide-react";
import { DMFORGE_VERSION } from "@/lib/version";

const groups = [
  {
    label: "Campaigns",
    items: [{ href: "/campaigns", label: "Campaigns", icon: Castle }],
  },
  {
    label: "Create",
    items: [
      { href: "/adventures", label: "Adventures", icon: Map },
      { href: "/npcs", label: "NPCs", icon: Drama },
      { href: "/encounters", label: "Encounters", icon: Swords },
      { href: "/puzzles", label: "Puzzles", icon: BrainCircuit },
    ],
  },
  {
    label: "Compendium",
    items: [
      { href: "/compendium/monsters", label: "Monsters", icon: Boxes },
      { href: "/compendium/spells", label: "Spells", icon: BookOpen },
      { href: "/compendium/magic-items", label: "Magic Items", icon: Gem },
      { href: "/compendium/classes", label: "Classes", icon: BookOpen },
      { href: "/compendium/subclasses", label: "Subclasses", icon: ScrollText },
      { href: "/compendium/feats", label: "Feats", icon: ShieldCheck },
      { href: "/compendium/species", label: "Species", icon: Drama },
      { href: "/compendium/backgrounds", label: "Backgrounds", icon: ScrollText },
      { href: "/compendium/conditions", label: "Conditions", icon: ShieldCheck },
      { href: "/compendium/equipment", label: "Equipment", icon: PackageSearch },
      { href: "/compendium/rules", label: "Rules", icon: ScrollText },
      { href: "/compendium/import", label: "Import", icon: FileUp },
    ],
  },
  {
    label: "Tools",
    items: [{ href: "/search", label: "Search", icon: Search }],
  },
] as const;

export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="sidebar">
      <Link href="/" className="brand">
        <span className="brand-mark">
          <Hammer size={17} />
        </span>
        DM FORGE
      </Link>
      <nav aria-label="Main navigation">
        {groups.map((group) => (
          <div className="nav-group" key={group.label}>
            <p className="nav-label">{group.label.toUpperCase()}</p>
            {group.items.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              const Icon = item.icon;
              return (
                <Link
                  className={`nav-link${active ? " active" : ""}`}
                  href={item.href}
                  key={`${group.label}-${item.label}`}
                >
                  <Icon size={16} />
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <p className="sidebar-version">DM Forge v{DMFORGE_VERSION}</p>
    </aside>
  );
}
