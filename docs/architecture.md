# Architecture

DM Forge is a modular monolith built with the Next.js App Router. It is intentionally a single application and a single PostgreSQL database.

## Layers

- `src/app` contains routes, Server Components, and Server Actions. Pages query Prisma directly when a separate service would add no useful boundary.
- `src/components` contains reusable interface components such as the sidebar, validated entity form, and monster statblock.
- `src/features/<domain>` contains domain-specific UI configuration. It only exists where there is concrete behavior to share.
- `src/domain` contains framework-independent domain types and helpers for structured statblock entries.
- `src/lib` contains the Prisma singleton, Zod input schemas, and small formatting/parsing helpers.
- `prisma` is the source of truth for persistence, migrations, and the fictional demonstration seed.

## Request and mutation flow

Server Components read through the generated Prisma client. Mutating forms call Server Actions. Each main entity action validates untrusted `FormData` with Zod before Prisma receives it. Successful mutations revalidate affected routes and redirect to the saved record; validation and database errors are returned to the form or shown on the relevant detail page.

There is no separate REST API. The application does not need one for a single Next.js client, and omitting it keeps the MVP small.

## Rendering

Pages and data components are Server Components by default. Only the sidebar (active-route state) and reusable entity form (`useActionState`) are Client Components.

## Data ownership

Campaign owns Adventures and NPCs. Adventure owns Chapters, Encounters, and Puzzles. Chapter owns Scenes. Deletes cascade down this ownership tree. Monsters are global knowledge records and use restricted deletion while referenced by an encounter.

Scene links to NPC, Encounter, and Puzzle are many-to-many. Linking reuses the original record rather than copying it.

## Deliberate limits

The MVP has one trusted local DM and no authentication or authorization. Puzzle effects on encounters remain prose for the DM; there is no rules engine. Encounter XP is a basic unadjusted sum. Search is case-insensitive PostgreSQL substring matching by name/title.
