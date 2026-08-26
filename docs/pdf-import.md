# Private monster PDF import

Version 0.2.1 adds a local, deterministic `PDF → MonsterImportCandidate → Monster` workflow. It accepts only files supplied by the user and does not download, scrape, publish, or send documents to a cloud service. It does not use an LLM.

## Architecture

```text
Next.js upload action
  → private PDF storage + SHA-256 duplicate check
  → PostgreSQL ImportJob (QUEUED)
  → detached local TypeScript runner
  → Python document worker
      → page-level native extraction or Tesseract OCR
      → coordinate-preserving layout normalization
      → statblock detection
      → deterministic parsing
      → validation and confidence scoring
  → result.json contract
  → persisted MonsterImportCandidate rows
  → human review and duplicate resolution
  → Monster + MonsterSource provenance
```

The long-running worker is not held inside an HTTP request. The job row is the durable queue record, the worker writes atomic progress files, and the runner periodically copies progress into PostgreSQL. The UI polls with a Server Component refresh every two seconds. No Redis, WebSockets, microservice, external OCR API, or distributed queue is used.

The stable process boundary is JSON. The runner invokes:

```bash
python tools/pdf_import/process.py \
  --document <private-storage-path> \
  --job <job-id> \
  --output storage/private/imports/<job-id> \
  --language AUTO
```

`result.json`, `progress.json`, `error.json`, rendered OCR pages, and the worker log are stored under that job directory. Stdout is diagnostic only.

## Privacy and storage

The default layout is:

```text
storage/private/
├── documents/       uploaded PDFs with generated UUID filenames
├── imports/         per-job JSON, page renders, and logs
└── pages/           reserved private page artifacts
```

`/storage/private/` and `/data/private/` are ignored by Git. Never move a user PDF, extracted result, page image, seed, snapshot, or fixture containing private text into a tracked directory. Tests generate original DM Forge fiction at runtime.

`PRIVATE_STORAGE_PATH` may point at a different local directory. Every stored path is relative to that root and is resolved by a containment check. Browser access uses a `SourceDocument.id`; neither a filename nor a path supplied by the browser is trusted. Responses are private, non-cacheable, inline PDF responses with content sniffing disabled.

Deleting a source document removes its PDF and private per-job files (rendered pages, JSON, and logs), then marks the document unavailable. Imported monsters and database candidate audit data remain. Their `MonsterSource` provenance remains, but the Open source action is hidden because the page can no longer be served.

## Upload security and limits

The upload action validates all of the following before persistence:

- `.pdf` extension;
- `application/pdf` or upload-safe `application/octet-stream` MIME;
- `%PDF-` magic bytes;
- non-empty content;
- `MAX_PDF_UPLOAD_MB` (50 MB by default).

The original filename is retained only as sanitized metadata. The stored filename is a generated UUID. SHA-256 is calculated before storage; an identical existing `SourceDocument` returns `This document has already been imported.` instead of writing a duplicate.

`PDF_PAGE_TIMEOUT_SECONDS` limits an individual Tesseract call. `PDF_JOB_TIMEOUT_MINUTES` limits the child process. An OCR failure is recorded per page and other pages continue. An unrecoverable worker or contract error sets the job and document to `FAILED`. Normal logs include document, job, page, and stage identifiers, but not extracted text.

## Native extraction and OCR selection

PyMuPDF extracts native words with bounding boxes. A page is considered usable native text when it contains at least 80 alphanumeric characters and 12 word items. This intentionally simple `NativeTextPolicy` is isolated from parsing and can be tuned as fixtures grow.

Pages below that threshold are rendered at 2× scale and passed to the `OcrEngine` abstraction. The first implementation is `TesseractOcrEngine`, which uses `pytesseract.image_to_data` so every OCR word retains coordinates and confidence. Native pages are not OCRed unnecessarily, so one document can contain any mix of `NATIVE` and `OCR` pages.

Language selections map to Tesseract data as follows:

| UI selection      | Tesseract language                                     |
| ----------------- | ------------------------------------------------------ |
| Auto              | `eng+spa` when both exist, otherwise the installed one |
| English           | `eng`                                                  |
| Spanish           | `spa`                                                  |
| English + Spanish | `eng+spa`                                              |

A missing requested language pack produces a page-level, understandable error. If Tesseract is missing, native-text pages still work and OCR pages report: `OCR is unavailable because Tesseract is not installed or is not on PATH. Native-text PDFs can still be processed.`

## Installing the document worker

Install Python 3.11 or later, then install the local worker packages:

```bash
python -m pip install -r tools/pdf_import/requirements.txt
```

Install Tesseract separately through the operating system:

- Windows: install Tesseract OCR and add its install directory to `PATH`;
- macOS with Homebrew: `brew install tesseract tesseract-lang`;
- Debian/Ubuntu: `sudo apt install tesseract-ocr tesseract-ocr-eng tesseract-ocr-spa`.

Package names can differ by OS distribution. Verify the effective installation from the repository root:

```bash
pnpm pdf:check
```

The JSON report includes Python, PyMuPDF, Tesseract, installed language packs, and actionable errors. The command succeeds when native extraction is available even if optional OCR is not, because native PDFs can still be processed.

## Layout strategy

The worker never flattens a page directly into one string. `DocumentTextItem` retains text, `x`, `y`, `width`, `height`, optional OCR confidence, block, and line identifiers. `DocumentPageLayout` adds page dimensions, page number, extraction method, items, normalized regions, and an optional page error.

Layout reconstruction:

1. uses extractor block/line identifiers when available and a vertical-center fallback otherwise;
2. orders words left-to-right inside each line;
3. detects lines spanning the page midpoint;
4. separates left and right columns when both have enough lines;
5. orders each region top-to-bottom;
6. removes repeated top/bottom margin text after normalizing page numbers.

This is deliberately maintainable rather than academic. Irregular sidebars, tables, decorative backgrounds, and statblocks split across pages remain areas for iteration.

## Detection, parsing, and validation

`MonsterBlockDetector` receives normalized page regions and only decides whether a region resembles a monster. It combines identity-line recognition with AC, HP, speed, six abilities, and challenge signals in English and Spanish. Four or more structural signals are required. Identity lines also split multiple statblocks in one region.

`MonsterStatBlockParser` runs only on detected blocks. It deterministically extracts identity, AC/HP/dice, speeds, abilities, saves, skills, defenses, senses, languages, CR/XP/proficiency, and descriptive entries for traits, actions, bonus actions, reactions, legendary/lair actions, regional effects, and spellcasting. Descriptive entries remain `{ name, description }`; they are not executable combat rules. `rawText` is always retained beside `parsedData`.

Validation distinguishes invalid data from warnings:

- all six ability scores must be present and within 1–30;
- CR supports `0`, `1/8`, `1/4`, `1/2`, and 1–30 while retaining label and numeric value;
- dice syntax accepts forms such as `2d8 + 4` and marks likely OCR forms such as `2dB + 4` without correcting them;
- AC and HP must be positive, with warnings for unusual but possible values;
- action text is scanned for unusual DC and attack bonuses;
- missing actions are a warning rather than an invalid result.

## Confidence and review

Confidence is a deterministic weighted score covering name, identity, AC, HP, dice, abilities, speed, CR, actions, detector structure, OCR confidence, and validation penalties. The worker stores overall and per-field scores and classifies candidates as `HIGH`, `MEDIUM`, or `LOW`. Low confidence, invalid data, and warnings require review.

The review route shows the original PDF page and editable parsed data side by side. It also exposes extracted source text for diagnostics. Approval validates the edited values again before writing a Monster. Bulk import is limited to parsed, high-confidence candidates with no duplicate match. Rejected candidates remain auditable.

## Duplicates and provenance

Potential duplicates match `normalizedName + ruleset`; 2014 and 2024 data are never combined automatically. A duplicate is persisted as `NEEDS_REVIEW` and cannot be overwritten without an explicit selection:

- **Add source** keeps the existing statblock and adds provenance;
- **Keep separate** creates a uniquely slugged Monster;
- **Replace existing** updates an explicitly selected non-SRD Monster;
- **Skip** rejects the candidate.

SRD records cannot be replaced. Every newly imported monster gets a `MonsterSource` containing source book, optional source document, page range, ruleset, and native/OCR/hybrid import method. The Compendium displays the book and page and can open the private source while it exists.

## Tests

Run deterministic worker tests:

```bash
pnpm pdf:test
```

The suite generates original fictional native, scanned, hybrid, two-column, and two-monster PDFs/pages in temporary directories. It verifies page-level OCR selection, layout, detection, parsing, CR fractions, dice warnings, validation, confidence, and the JSON worker contract.

`pnpm test` additionally verifies private path containment and, with PostgreSQL running and migrations applied, candidate-first persistence, approval/import, provenance, and non-destructive duplicate handling. The existing SRD and encounter integration tests remain unchanged.

## Current limitations and troubleshooting

- Detection is page/region based; a single statblock split across pages may need manual recovery in a future parser version.
- Layout uses a two-column heuristic and may struggle with three columns, rotated text, ornate borders, or unusual reading orders.
- OCR accuracy depends on scan quality, deskew, language data, font, and contrast. There is no image preprocessing pipeline yet.
- Tesseract `--psm 3` is the only configured segmentation mode.
- The local queue launches one detached process per requested job; there is no global concurrency scheduler.
- PDF serving does not implement a custom advanced reader or annotations; it relies on the browser's inline PDF viewer and page fragment.
- Only monster statblocks are detected. Spells, items, classes, species, rules, encounters, and other document content are intentionally ignored.

For a failed job, inspect its error message first, then the private `worker.log` and `error.json` under `storage/private/imports/<job-id>/`. Do not attach those private artifacts to public bug reports without reviewing their content.
