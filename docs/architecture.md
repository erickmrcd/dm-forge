# Architecture

DM Forge is a modular monolith built with the Next.js App Router and one PostgreSQL database. Version 0.2 extends the existing boundaries rather than introducing a service layer or a second monster model.

## Layers

- `src/app` contains routes, Server Components, and Server Actions. Pages query Prisma directly when a separate service would add no useful boundary.
- `src/components` contains reusable interface components such as the sidebar, validated entity form, and monster statblock.
- `src/features/<domain>` contains concrete domain behavior. The compendium importer and global search live here because both are shared outside a single route.
- `src/domain` contains framework-independent helpers for statblock JSON, ability modifiers, CR conversion, slugs, and monster links.
- `src/lib` contains the Prisma singleton, form schemas, and small formatting helpers.
- `prisma` is the source of truth for persistence and migrations. Its seed contains only fictional DM Forge demonstration content.
- `data/srd-5.1` is the versioned, normalized input to the compendium import; it is not a runtime API dependency.

## Request and mutation flow

Server Components read through the generated Prisma client. Mutating forms call Server Actions and validate untrusted `FormData` with Zod before Prisma receives it. Successful mutations revalidate affected routes and redirect to the saved record.

SRD records are exposed through read-only compendium routes. Homebrew monster actions set `sourceType = HOMEBREW`; update and delete actions reject `SRD_5_1` records. The UI derives editability from that source type rather than storing another boolean.

There is no separate REST API. The application does not need one for a single Next.js client.

## Import flow

```text
data/srd-5.1/*.json
        |
        v
Zod collection validation
        |
        v
Prisma transaction + slug upserts
        |
        v
read-only compendium records
```

`scripts/import-srd.ts` reads all four collections before opening the write transaction. Invalid JSON reports the filename, entry index, field path, and validation reason. A valid dataset is transformed and upserted by stable slug. Re-running it updates owned SRD records without creating duplicates. A collision with a homebrew monster slug aborts instead of overwriting user content.

## Rendering and queries

Pages and data components are Server Components by default. Only the sidebar (active-route state) and reusable entity form (`useActionState`) are Client Components.

The monster list composes PostgreSQL filters and ordering in one query, is paginated, and loads filter facets in parallel. Indexed source, name, numeric CR, size, and type columns support this access pattern. The global search executes one bounded query per entity type in parallel and constructs source-aware monster routes; it does not perform per-result lookups.

## Data ownership

Campaign owns Adventures and NPCs. Adventure owns Chapters, Encounters, and Puzzles. Chapter owns Scenes. Deletes cascade down this ownership tree. Monsters are global records; both SRD and homebrew entries share the existing `Monster` model. `EncounterMonster` references either source without duplication, and `Npc.baseMonsterId` optionally points at either source while narrative NPC fields stay independent.

Conditions, Equipment, and RuleArticle are independent global compendium records. Their schemas include stable slugs and source metadata so future legal datasets or homebrew workflows can use the same provenance boundary.

## Deliberate limits

The application has one trusted local DM and no authentication or authorization. Statblock entries and rule prose are descriptive data, not an executable rules engine. Puzzle effects remain DM notes, and encounter XP is a basic unadjusted sum. The bundled compendium is a deliberately useful SRD subset; its importer is ready for additional validated SRD entries and categories.
