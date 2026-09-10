# Third-party notices

This file is an inventory, not a substitute for the license texts. The standalone distribution copies the license material supplied by each runtime/package into `licenses/` during `pnpm dist:windows`.

## System Reference Document 5.1

This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available from the [official D&D SRD page](https://dnd.wizards.com/resources/systems-reference-document). The SRD 5.1 is licensed under the [Creative Commons Attribution 4.0 International License](https://creativecommons.org/licenses/by/4.0/legalcode).

DM Forge's local JSON dataset restructures the source material into application records. Some equipment and rules descriptions have been normalized or condensed, and formatting has been changed. Those adaptations are provided under the same Creative Commons Attribution 4.0 International License. The bundle contains no Monster Manual, Player's Handbook, Dungeon Master's Guide, commercial supplement, user PDF, or extracted private content.

## Bundled application runtimes

| Component                          | Bundled version/source                                          | License material                                                                        |
| ---------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Node.js                            | 24.20.0 official Windows x64 archive                            | Node.js license and its bundled third-party notices, copied as `Node.js-LICENSE.txt`    |
| PostgreSQL                         | 17.11-1 Windows x64 binaries                                    | PostgreSQL License, copied from `server_license.txt`                                    |
| Tesseract OCR                      | 5.4.0.20240606 UB Mannheim Windows x64 build of Tesseract 5.4.0 | Apache License 2.0, copied as `Tesseract-LICENSE.txt`                                   |
| Tesseract `eng`, `spa`, `osd` data | `tessdata_fast` 4.1.0                                           | Apache License 2.0, copied as `Tesseract-language-data-LICENSE.txt`                     |
| Python                             | CPython 3.11.9 embedded by PyInstaller                          | Python Software Foundation License and included notices, copied as `Python-LICENSE.txt` |
| .NET runtime                       | .NET 8.0.6 embedded in the self-contained launcher              | MIT License, copied as `dotnet-runtime-LICENSE.txt`                                     |

Runtime acquisition URLs and SHA-256 values are recorded in `packaging/runtime-versions.json`. Node.js's supplied license file includes the notices for components distributed inside Node itself. The exact PostgreSQL, Tesseract, Python, and .NET texts are likewise retained rather than reproduced or paraphrased here.

## Packaged PDF/OCR worker

The worker executable is produced with the versions pinned in `tools/pdf_import/requirements-build.txt`. License files from installed wheel metadata are copied to `licenses/pdf-worker/`.

| Component                       | Version   | Declared license                                                                                                     |
| ------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------- |
| PyMuPDF                         | 1.28.2    | GNU Affero General Public License 3.0 or Artifex commercial license                                                  |
| Pillow                          | 10.1.0    | HPND                                                                                                                 |
| pytesseract                     | 0.3.13    | Apache License 2.0                                                                                                   |
| NumPy                           | 1.26.4    | BSD-3-Clause (supplied NumPy license includes bundled notices)                                                       |
| opencv-python-headless / OpenCV | 4.11.0.86 | Apache License 2.0 plus supplied third-party notices                                                                 |
| PyInstaller                     | 6.22.2    | GPL-2.0-or-later with the special exception stated in its supplied `COPYING.txt` for distributing generated programs |
| packaging                       | 26.3      | Apache-2.0 OR BSD-2-Clause                                                                                           |
| altgraph                        | 0.17.5    | MIT                                                                                                                  |
| pefile                          | 2024.8.26 | MIT                                                                                                                  |
| pyinstaller-hooks-contrib       | 2026.7    | Supplied project license file (Apache/GPL licensing is declared in package metadata)                                 |
| pywin32-ctypes                  | 0.2.3     | BSD-3-Clause                                                                                                         |

PyMuPDF's licensing is a release consideration, not merely an attribution detail. Anyone distributing DM Forge must ensure the whole distribution complies with AGPL-3.0 or obtain the applicable Artifex commercial license. No statement in this notice grants an additional PyMuPDF license.

## JavaScript application and migration runtime

The artifact contains the dependency subset traced by Next.js standalone plus a production-only Prisma migration CLI and its pinned Windows schema engine. This includes Next.js, React, Prisma, `pg`, Zod, and their transitive runtime dependencies at the exact versions resolved by the committed pnpm lockfiles. Their supplied `LICENSE`, `LICENCE`, `COPYING`, `NOTICE`, and copyright files are copied without modification to:

```text
licenses/javascript/
```

Consult those copied files for the authoritative terms and bundled third-party notices. Development-only packages are not intentionally distributed with the application runtime.
