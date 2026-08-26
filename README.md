# DM Forge

DM Forge is a personal web application for Dungeon Masters running D&D 5e. It organizes campaigns, adventures, chapters, scenes, NPCs, monster statblocks, encounters, and structured puzzles as a connected knowledge base. It is not a player tool, VTT, character builder, or generic story generator.

Version 0.2 adds a read-only, 2014-compatible SRD 5.1 compendium for monsters, conditions, basic equipment, and selected rules. User-created monsters remain an independent, editable homebrew library. Compendium monsters can be used directly by NPCs and encounters without copying their statblocks.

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
pnpm srd:import
pnpm dev
```

On PowerShell, use `Copy-Item .env.example .env` instead of `cp`. Open [http://localhost:3000](http://localhost:3000). The demo seed and the SRD importer are separate and idempotent: `db:seed` owns DM Forge's fictional sample, while `srd:import` owns only the read-only compendium.

The Compose service exposes PostgreSQL on `localhost:5432`. Its development-only username, password, and database are declared in `docker-compose.yml` and `.env.example`; no production secret is committed. The named Docker volume preserves data between restarts.

## Database and import workflow

`prisma/schema.prisma` is the persistence source of truth. `pnpm db:migrate` applies committed migrations in development, `pnpm db:seed` runs `prisma/seed.ts`, and `pnpm srd:import` validates the local JSON in `data/srd-5.1` before upserting it. Prisma Client is generated automatically after install.

| Command           | Purpose                                             |
| ----------------- | --------------------------------------------------- |
| `pnpm dev`        | Start the development server                        |
| `pnpm build`      | Create a production build                           |
| `pnpm lint`       | Run strict ESLint checks                            |
| `pnpm test`       | Run unit and PostgreSQL integration tests           |
| `pnpm format`     | Format the repository                               |
| `pnpm db:migrate` | Apply/create development migrations                 |
| `pnpm db:seed`    | Load the fictional demo campaign                    |
| `pnpm srd:import` | Validate and idempotently import the SRD compendium |
| `pnpm db:studio`  | Open Prisma Studio                                  |
| `pnpm db:reset`   | Reset, migrate, and reseed the development DB       |

Run tests after `docker compose up -d` and `pnpm db:migrate`. Integration tests create uniquely named records and remove them when finished; they do not delete seed or compendium data.

## Project structure

```text
data/srd-5.1/       Validated local compendium source data
prisma/             Schema, migrations, and fictional demo seed
scripts/            Reproducible SRD import entry point
src/app/            App Router pages and Server Actions
src/components/     Shared interface and statblock components
src/features/       Domain UI, compendium import, and global search
src/domain/         Framework-independent domain helpers
src/lib/            Prisma, validation, and formatting
tests/              Unit and PostgreSQL integration tests
docs/               Architecture and domain documentation
```

See [architecture](docs/architecture.md), [domain model](docs/domain-model.md), and [SRD compendium](docs/srd-compendium.md) for design details.

The `pnpm.overrides` entry pins `deepmerge-ts` to its patched 8.x line because Prisma CLI 7.10 otherwise resolves a version affected by GHSA-ggr8-5vv4-36mx.

## SRD 5.1 attribution

Some compendium data is adapted from the System Reference Document 5.1 and used under the Creative Commons Attribution 4.0 International License. The full required attribution and modification notice are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). DM Forge does not import non-SRD content from proprietary rulebooks.

## Current limits

There is no authentication, multiplayer collaboration, VTT, combat tracker, automated rules engine, encounter difficulty calculator, party builder, Run Mode, Adventure Graph, proprietary rulebook content, or AI. The bundled data is a verified SRD 5.1 subset rather than the whole document. Equipment and Rules are intentionally focused references. NPC statblock bases do not yet support overrides or duplication. Encounter XP remains an unadjusted sum of available per-monster XP.
