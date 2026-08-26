import type { Monster } from "@/generated/prisma/client";
import { formatAbilityModifier, parseStatBlockEntries } from "@/domain/monster";

function jsonRecord(value: unknown): Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

function joinRecord(value: unknown): string {
  return Object.entries(jsonRecord(value))
    .map(([key, item]) => `${key.toUpperCase()} ${item}`)
    .join(", ");
}

function EntrySection({ title, entries }: { title: string; entries: unknown }) {
  const parsed = parseStatBlockEntries(entries);
  if (parsed.length === 0) return null;
  return (
    <section className="statblock-section">
      <h3>{title}</h3>
      {parsed.map((entry, index) => (
        <p className="statblock-entry" key={`${entry.name}-${index}`}>
          <strong>{entry.name}.</strong> {entry.description}
        </p>
      ))}
    </section>
  );
}

export function MonsterStatBlock({ monster }: { monster: Monster }) {
  const abilities = [
    ["STR", monster.strength],
    ["DEX", monster.dexterity],
    ["CON", monster.constitution],
    ["INT", monster.intelligence],
    ["WIS", monster.wisdom],
    ["CHA", monster.charisma],
  ] as const;
  const lines = [
    ["Saving Throws", joinRecord(monster.savingThrows)],
    ["Skills", joinRecord(monster.skills)],
    ["Damage Vulnerabilities", monster.damageVulnerabilities.join(", ")],
    ["Damage Resistances", monster.damageResistances.join(", ")],
    ["Damage Immunities", monster.damageImmunities.join(", ")],
    ["Condition Immunities", monster.conditionImmunities.join(", ")],
    ["Senses", monster.senses],
    ["Passive Perception", monster.passivePerception?.toString() ?? ""],
    ["Languages", monster.languages],
    ["Proficiency Bonus", monster.proficiencyBonus === null ? "" : `+${monster.proficiencyBonus}`],
  ].filter(([, value]) => value);

  return (
    <article className="statblock">
      <header className="statblock-head">
        <h2 className="statblock-name">{monster.name}</h2>
        <p className="muted small">
          {monster.size} {monster.type}
          {monster.subtype ? ` (${monster.subtype})` : ""}, {monster.alignment}
        </p>
      </header>
      <div className="statblock-body">
        <div className="monster-core">
          <div>
            <strong>AC</strong>
            <br />
            {monster.armorClass}
            {monster.armorClassDescription ? ` (${monster.armorClassDescription})` : ""}
          </div>
          <div>
            <strong>HP</strong>
            <br />
            {monster.hitPoints} ({monster.hitDice})
          </div>
          <div>
            <strong>Speed</strong>
            <br />
            {monster.speed}
          </div>
          <div>
            <strong>CR</strong>
            <br />
            {monster.challengeRating}{" "}
            {monster.experiencePoints ? `(${monster.experiencePoints.toLocaleString()} XP)` : ""}
          </div>
        </div>
        <div className="abilities">
          {abilities.map(([name, score]) => (
            <div key={name}>
              <span className="ability-name">{name}</span>
              {score} ({formatAbilityModifier(score)})
            </div>
          ))}
        </div>
        <dl className="detail-list">
          {lines.map(([label, value]) => (
            <div key={label} style={{ display: "contents" }}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <EntrySection title="Traits" entries={monster.traits} />
        <EntrySection title="Actions" entries={monster.actions} />
        <EntrySection title="Bonus Actions" entries={monster.bonusActions} />
        <EntrySection title="Reactions" entries={monster.reactions} />
        <EntrySection title="Legendary Actions" entries={monster.legendaryActions} />
        <EntrySection title="Lair Actions" entries={monster.lairActions} />
        <EntrySection title="Regional Effects" entries={monster.regionalEffects} />
        <EntrySection title="Spellcasting" entries={monster.spellcasting} />
      </div>
    </article>
  );
}
