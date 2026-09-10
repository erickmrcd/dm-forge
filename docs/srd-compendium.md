# SRD 5.1 compendium

## Source and scope

The compendium uses only material from the Creative Commons release of System Reference Document 5.1, compatible with the 2014 fifth-edition rules. No D&D Beyond scraping or non-SRD content from proprietary rulebooks is used.

The bundled dataset is intentionally a verification subset:

- 6 monsters, covering fractional CR, multiple speeds, bonus actions, reactions, and legendary actions;
- all 15 SRD conditions, including Exhaustion;
- 8 basic equipment entries across weapons, armor, shields, and adventuring gear;
- 4 focused rule articles.

The local data is normalized and, in some rule and equipment descriptions, condensed for this application. See `THIRD_PARTY_NOTICES.md` for attribution and the modification notice.

## Import

After applying migrations, run:

```bash
pnpm srd:import
```

The command reads `data/srd-5.1/monsters.json`, `conditions.json`, `equipment.json`, and `rules.json`. Every entry is validated with Zod before any database write. The importer then uses one Prisma transaction and upserts records by stable slug. It is safe to run repeatedly.

The importer also upserts the canonical `SRD 5.1` `SourceBook` and one idempotent `MonsterSource` row per SRD monster. This lets the shared monster Compendium filter SRD and private books through the same provenance relationship without changing SRD editability.

The fictional application demo remains separate:

```bash
pnpm db:seed
pnpm srd:import
```

## JSON structure

The executable schemas in `src/features/compendium/schemas.ts` are authoritative. At a high level:

```text
Monster: slug, identity, AC/HP, normalized speeds, abilities,
         saves/skills, defenses, senses/languages, CR label/value,
         XP, typed named-entry arrays, sourceReference
Condition: slug, name, description, sourceReference
Equipment: slug, name, category, description, optional cost/weight,
           properties[], sourceReference
Rule: slug, title, category, content, sourceReference
```

Slugs must be lowercase kebab case. Monster CR must include both its display label and numeric value. Named statblock entries use `{ "name": string, "description": string }`. Unknown or missing required fields fail with a filename, array index, field path, and reason.

## SRD versus homebrew

Imported records use `sourceType = SRD_5_1` and are read-only in normal routes. User-created monsters use `sourceType = HOMEBREW` and remain editable. They share one Monster model so NPC and Encounter relationships work without copies or source-specific joins. A homebrew slug collision causes the importer to abort rather than overwrite user data.

## Adding entries and categories

To expand an existing category, add only verified SRD 5.1 entries matching its Zod schema, retain a precise `sourceReference`, run tests, and execute `pnpm srd:import` twice to verify idempotency.

For a future category:

1. confirm that every entry is actually present in the CC-licensed SRD 5.1;
2. add a source model with stable slug and source metadata;
3. add a strict Zod input schema and local JSON collection;
4. read all input before writes and upsert inside the existing transaction boundary;
5. add read-only list/detail routes, global-search results, indexes, tests, and documentation;
6. preserve the SRD/homebrew boundary and update the attribution notice if the source changes.

Do not add a rules automation layer to import descriptive SRD content. Mechanical interpretation belongs to a separate future feature.
