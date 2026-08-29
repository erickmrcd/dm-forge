# DM Forge

DM Forge is a personal web application for Dungeon Masters running D&D 5e. It organizes campaigns, adventures, chapters, scenes, NPCs, monster statblocks, encounters, and structured puzzles as a connected knowledge base. It is not a player tool, VTT, character builder, or generic story generator.

Version 0.2 adds a read-only, 2014-compatible SRD 5.1 compendium for monsters, conditions, basic equipment, and selected rules. User-created monsters remain an independent, editable homebrew library. Compendium monsters can be used directly by NPCs and encounters without copying their statblocks.

Version 0.2.1 adds private, local monster PDF import. User-provided native, scanned, and hybrid PDFs are processed with PyMuPDF and local Tesseract OCR, persisted as reviewable candidates, and imported with explicit duplicate resolution and page-level provenance. Documents and extracted artifacts remain outside Git under private storage.

Version 0.2.1.1 hardens that importer with verified local Tesseract OCR, conservative image preprocessing, orientation and deskew correction, adaptive PSM fallback, multipage statblock reconstruction, fragment-level provenance, and recoverable database-backed jobs.

Version 0.2.2 reuses the same private document pipeline for D&D 5e spells and magic items. Imports are explicitly typed as Monsters, Spells, or Magic Items; all three use the same local extraction, OCR, layout, job, review, duplicate-resolution, and provenance infrastructure.

Version 0.2.3 adds DM-facing reference compendia for Classes, Subclasses, and Feats. The private PDF pipeline now includes a stateful class-section parser, coordinate-aware progression tables, feature/subclass hierarchy, standalone subclass parent matching, hierarchical Review, atomic approval, and granular page provenance. It remains a reference tool, not a character builder or level-up engine.

Version 0.2.4 adds ruleset-aware Species, Species Variants, and Background references. The shared private PDF pipeline recognizes both Race/Species terminology, parses inherited Variant hierarchies and standalone Variants, models 2014 and 2024 Background differences, and preserves Suggested Characteristics as structured roll/text tables. These records remain descriptive Compendium data for the DM; this release does not add a character builder.

Version 0.3.0 is building the first Windows x64 standalone runtime. It keeps the browser-based Next.js application, but adds a native launcher and private bundled Node.js, PostgreSQL, PDF-worker, and Tesseract runtimes. It is a portable folder, not an installer, and remains unreleased while this branch is under review.

The v0.3.0 runtime also hardens large private-document ingestion. PDFs are sent as a raw streaming request to a Node-only route, hashed while they are written to private temporary storage, atomically promoted, and only then represented by `SourceDocument` and `ImportJob`. The configurable `MAX_PDF_UPLOAD_MB` limit defaults to 500 MB; Server Actions retain a separate conservative 2 MB limit.

## Stack

- Node.js 24 LTS recommended (22.12+ supported)
- pnpm 10
- Next.js 16 App Router and React 19
- strict TypeScript
- PostgreSQL 17
- Prisma ORM 7
- Tailwind CSS 4
- Zod, ESLint, Prettier, and Vitest

## Development

Requirements: Docker Desktop (or Docker Engine), Node.js LTS, and pnpm via Corepack.

PDF import additionally requires Python 3.11+, Tesseract 5, and the `eng`, `spa`, and `osd` language packs. Native pages still avoid OCR, but the complete importer environment is verified as a unit by `pnpm pdf:check`. See [private PDF import](docs/pdf-import.md).

```bash
corepack enable
cp .env.example .env
docker compose up -d
pnpm install
python -m pip install -r tools/pdf_import/requirements.txt
pnpm db:migrate
pnpm db:seed
pnpm srd:import
pnpm dev
```

On PowerShell, use `Copy-Item .env.example .env` instead of `cp`. Open [http://localhost:3000](http://localhost:3000). The demo seed and the SRD importer are separate and idempotent: `db:seed` owns DM Forge's fictional sample, while `srd:import` owns only the read-only compendium.

The Compose service exposes PostgreSQL on `localhost:5432`. Its development-only username, password, and database are declared in `docker-compose.yml` and `.env.example`; no production secret is committed. The named Docker volume preserves data between restarts.

## Standalone distribution (Windows x64)

The distribution build requires the pinned build toolchain documented in [distribution.md](docs/distribution.md). It acquires verified Node.js and PostgreSQL archives at build time, packages the Python worker, stages the pinned Tesseract runtime, publishes the self-contained launcher, and validates the result.

```powershell
pnpm dist:windows
pnpm dist:check
pnpm dist:smoke
```

The result is `dist/dm-forge-win-x64/`. Copy that whole folder to a compatible Windows x64 machine and run `DMForge.exe`; the target machine does not need Node.js, pnpm, Python, PostgreSQL, Tesseract, Docker, Git, .NET, administrator rights, or an internet connection. User data defaults to `%LOCALAPPDATA%\DMForge` and therefore survives replacement of the program folder. Closing the browser tab does not stop DM Forge: return to the launcher console and press `Q` for a clean shutdown.

This release does not produce an MSI, `Setup.exe`, updater, or backup UI. See [distribution.md](docs/distribution.md) for architecture, clean-machine validation, paths, logs, and current limitations.

## Database and import workflow

`prisma/schema.prisma` is the persistence source of truth. `pnpm db:migrate` applies committed migrations in development, `pnpm db:seed` runs `prisma/seed.ts`, and `pnpm srd:import` validates the local JSON in `data/srd-5.1` before upserting it. Prisma Client is generated automatically after install.

| Command              | Purpose                                                  |
| -------------------- | -------------------------------------------------------- |
| `pnpm dev`           | Start the development server                             |
| `pnpm build`         | Create a production build                                |
| `pnpm lint`          | Run strict ESLint checks                                 |
| `pnpm test`          | Run unit and PostgreSQL integration tests                |
| `pnpm format`        | Format the repository                                    |
| `pnpm db:migrate`    | Apply/create development migrations                      |
| `pnpm db:seed`       | Load the fictional demo campaign                         |
| `pnpm srd:import`    | Validate and idempotently import the SRD compendium      |
| `pnpm pdf:check`     | Verify Python, OCR/preprocessing, languages, and storage |
| `pnpm pdf:test`      | Test native, real OCR, hybrid, layout, and parser paths  |
| `pnpm dist:windows`  | Build the Windows x64 standalone distribution            |
| `pnpm dist:check`    | Validate bundled runtimes and artifact cleanliness       |
| `pnpm runtime:check` | Run packaged component diagnostics                       |
| `pnpm dist:smoke`    | Test first/second starts, persistence, and packaged PDFs |
| `pnpm db:studio`     | Open Prisma Studio                                       |
| `pnpm db:reset`      | Reset, migrate, and reseed the development DB            |

Run tests after `docker compose up -d` and `pnpm db:migrate`. Integration tests create uniquely named records and remove them when finished; they do not delete seed or compendium data.

The HTTP upload integration suite dynamically creates an original 256 MiB PDF outside Git. It exercises the actual `/api/private-documents/upload` route, verifies the stored size and streaming SHA-256, database lifecycle, duplicate handling, size enforcement, aborted-request cleanup, hostile filenames, health, and bounded upload memory. No commercial manual is used or retained.

## Project structure

```text
data/srd-5.1/       Validated local compendium source data
prisma/             Schema, migrations, and fictional demo seed
scripts/            Reproducible SRD import entry point
src/app/            App Router pages and Server Actions
src/components/     Shared interface and statblock components
src/features/       Domain UI, compendium import, PDF import, and search
src/domain/         Framework-independent domain helpers
src/lib/            Prisma, validation, and formatting
tools/pdf_import/   Local Python extraction, OCR, layout, and parser worker
launcher/           Native self-contained Windows runtime owner
packaging/          Pinned runtime manifests and production Prisma CLI
storage/private/    Ignored local PDFs and extraction artifacts
tests/              Unit and PostgreSQL integration tests
docs/               Architecture and domain documentation
```

See [architecture](docs/architecture.md), [distribution](docs/distribution.md), [domain model](docs/domain-model.md), [SRD compendium](docs/srd-compendium.md), [private PDF import](docs/pdf-import.md), [spell compendium](docs/spell-compendium.md), [magic-item compendium](docs/magic-item-compendium.md), [class compendium](docs/class-compendium.md), [feat compendium](docs/feat-compendium.md), [Species compendium](docs/species-compendium.md), and [Background compendium](docs/background-compendium.md) for design details.

The `pnpm.overrides` entry pins `deepmerge-ts` to its patched 8.x line because Prisma CLI 7.10 otherwise resolves a version affected by GHSA-ggr8-5vv4-36mx.

## SRD 5.1 attribution

Some compendium data is adapted from the System Reference Document 5.1 and used under the Creative Commons Attribution 4.0 International License. The full required attribution and modification notice are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). DM Forge does not import non-SRD content from proprietary rulebooks.

## Current limits

There is no installer, auto-updater, backup UI, authentication, multiplayer collaboration, VTT, combat tracker, automated rules engine, encounter difficulty calculator, party/character builder, character sheets, level-up automation, Run Mode, Adventure Graph, bundled proprietary rulebook content, cloud document storage, scraping, or AI. PDF extraction is deliberately optimized for D&D 5e monsters, spells, magic items, classes/subclasses, feats, Species/Races, Variants/Subraces, and Backgrounds in common English and Spanish layouts. Extremely ornamented layouts, low-resolution scans, unusual translations, complex tables, and non-standard blocks can require Review correction. Rules prose, traits, and character options remain descriptive rather than executable. The bundled data is a verified SRD 5.1 subset rather than the whole document. Equipment remains distinct from Magic Items.
