# DM Forge

DM Forge is a personal web application for Dungeon Masters running D&D 5e. It organizes campaigns, adventures, chapters, scenes, NPCs, monster statblocks, encounters, and structured puzzles as a connected knowledge base. It is not a player tool, VTT, character builder, or generic story generator.

The first iteration is a single-user, desktop-first modular monolith. It includes complete CRUD, scene links, basic encounter XP totals, ordered chapters/scenes/clues, a compact table-ready statblock, PostgreSQL persistence, global name search, and a fictional demonstration campaign.

## Stack

- Node.js 24 LTS recommended (22.12+ supported)
- pnpm 10
- Next.js 16 App Router and React 19
- strict TypeScript
- PostgreSQL 17
- Prisma ORM 7
- Tailwind CSS 4
- Zod, ESLint, Prettier, and Vitest

## Quick start

Requirements: Docker Desktop (or Docker Engine), Node.js LTS, and pnpm via Corepack.

```bash
corepack enable
cp .env.example .env
docker compose up -d
pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev
```

On PowerShell, use `Copy-Item .env.example .env` instead of `cp`. Open [http://localhost:3000](http://localhost:3000). The seed is idempotent for its named sample and creates `Boareskyr Chronicles` with the adventure `Mina de los Tres Juramentos`.

The Compose service exposes PostgreSQL on `localhost:5432`. Its development-only username, password, and database are all declared in `docker-compose.yml` and `.env.example`; no production secret is committed. The named Docker volume preserves data between restarts.

## Database workflow

`prisma/schema.prisma` defines the model. `pnpm db:migrate` applies committed migrations in development and prompts for a migration name when the schema changes. `pnpm db:seed` runs `prisma/seed.ts`. Prisma Client is generated automatically after install.

Useful commands:

| Command           | Purpose                                       |
| ----------------- | --------------------------------------------- |
| `pnpm dev`        | Start the development server                  |
| `pnpm build`      | Create a production build                     |
| `pnpm lint`       | Run strict ESLint checks                      |
| `pnpm test`       | Run PostgreSQL integration tests              |
| `pnpm format`     | Format the repository                         |
| `pnpm db:migrate` | Apply/create development migrations           |
| `pnpm db:seed`    | Load the fictional demo campaign              |
| `pnpm db:studio`  | Open Prisma Studio                            |
| `pnpm db:reset`   | Reset, migrate, and reseed the development DB |

Run tests after `docker compose up -d` and `pnpm db:migrate`. Tests create uniquely named records in the development database and remove them when finished; they do not delete seed data.

## Project structure

```text
prisma/               Schema, migrations, and seed
src/app/              App Router pages and Server Actions
src/components/       Shared interface and statblock components
src/features/         Concrete per-domain form configuration
src/domain/           Framework-independent domain helpers
src/lib/              Prisma, validation, and formatting
tests/                 PostgreSQL integration tests
docs/                  Architecture and domain model
docker-compose.yml     Local PostgreSQL
```

See [architecture](docs/architecture.md) and [domain model](docs/domain-model.md) for design details.

The `pnpm.overrides` entry pins `deepmerge-ts` to its patched 8.x line because Prisma CLI 7.10 otherwise resolves a version affected by GHSA-ggr8-5vv4-36mx. Prisma generation, migrations, seed, tests, and build are verified with this override.

## Current limits

There is no authentication, multiplayer collaboration, VTT, combat tracker, automated rules engine, SRD import, proprietary rulebook content, or AI. Encounter difficulty is not calculated; displayed XP is the unadjusted sum of available per-monster XP. Puzzle effects on encounters are explicit DM notes and must be applied manually.
