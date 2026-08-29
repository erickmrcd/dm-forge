# Roadmap

DM Forge follows small, reviewable version families. Dates are intentionally not promised here.

## v0.2.x — completed

- v0.2.0: SRD 5.1 Compendium foundation.
- v0.2.1–v0.2.1.1: private local monster PDF/OCR import and recovery hardening.
- v0.2.2: spell and magic-item document imports.
- v0.2.3: classes, subclasses, and feats.
- v0.2.4: ruleset-aware Species, Variants, and Backgrounds.

## v0.3.x — distribution foundation

- **v0.3.0 Standalone Runtime — in progress.** Portable Windows x64 folder with native launcher, production Next.js, private PostgreSQL, Node.js, PDF worker, Tesseract, lifecycle management, diagnostics, offline smoke tests, and bounded streaming upload hardening for large private manuals. External clean-machine sign-off remains a release gate.
- **v0.3.1 Windows Installer.** Installer/uninstaller, shortcuts, signing, and installed-app lifecycle built on the proven standalone runtime.
- **v0.3.2 First Run & Diagnostics.** Guided first-run experience, clearer component recovery, and support-oriented diagnostic export with privacy controls.
- **v0.3.3 Backup & Upgrade Foundations.** Supported backup/restore boundary, pre-upgrade safety, schema/runtime upgrade policy, and user-data portability guarantees.

macOS, Linux, ARM, auto-update, and a desktop-shell migration are not part of the v0.3.0 scope.
