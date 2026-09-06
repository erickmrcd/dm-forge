# Verificación documental v0.3.6

Registro de la revisión del 6 de septiembre de 2026. No es una certificación de release ni de Windows limpio.

## Baseline y auditoría

El árbol inicial estaba limpio en `version/v0.3.6-maintainer-documentation`. Se creó `docs/v0.3.6-maintainer-documentation` desde ese mismo commit para cumplir el nombre solicitado; no se movió ninguna rama existente. Git necesitó `-c safe.directory=C:/Users/erick/Documents/dm-forge` por la identidad del sandbox, sin modificar configuración global.

Se inspeccionaron README, ROADMAP, CHANGELOG, package.json y sus **19 scripts**, Next/Prisma/Compose, schema y migraciones, `.env.example`, `.gitignore`, scripts de distribución/diagnóstico, launcher, paths/cola/storage/worker, requisitos Python, tests y documentos de compendio. No hay AGENTS.md encontrado en el árbol/ancestros consultados, pnpm-workspace.yaml, sistema ADR, workflow GitHub ni test/lint documental específico.

Documentos previos: uso, desarrollo, distribución, arquitectura, dominio, PDF y siete guías de compendio. Se conservaron sus responsabilidades; desarrollo sigue en `desarrollo.md`. Faltaban guías operativas independientes de DB, pruebas, diagnóstico, mantenimiento/Git y checklist de release. Se centralizaron entorno y comandos en desarrollo, publicación en release-process y TODOs en maintenance; no se creó un segundo registro TODO.

Discrepancias corregidas:

- El checkout sí puede tener `dist/` local ignorado; no indica publicación.
- Python de pdf:check/pdf:test se resuelve por PATH y no carga `.env` ni PDF_WORKER_PYTHON.
- Log del runner en `logs/pdf-worker.log`, no un worker.log por job.
- Debug puede heredarse en portable; no está restringido a desarrollo.
- Reset y seed se documentan como operaciones separadas.
- 90 segundos corresponden a espera de salud del servidor, no a todo el primer arranque.
- Rotación se realiza al construir LauncherLog, no continuamente por cada escritura.
- dist:check no es un escáner general de secretos; hashes de licencias y de todos los ejecutables no están garantizados por ese script.
- Rama estable local real: `master`, no `main`; prefijo histórico de milestones: `version/*`.

## Documentos creados y actualizados

Creados: [índice](README.md), [database](database.md), [testing](testing.md), [troubleshooting](troubleshooting.md), [maintenance](maintenance.md), [git-workflow](git-workflow.md), [release-process](release-process.md) y este registro.

Actualizados: README raíz, ROADMAP, CHANGELOG, `.env.example`, desarrollo, distribución, arquitectura, dominio, PDF y uso. Sin cambios funcionales ni de versión. La documentación cubre quick start/componentes, todos los scripts/variables, Prisma seguro, pipeline/debug/procedencia, fixtures/smoke, recuperación soportada, TODO/FIXME/HACK, Git manual, etapas internas de build y gates de publicación.

## Comandos realmente ejecutados

Todos desde la raíz salvo los ejecutables con rutas explícitas. `pnpm.cmd` es el mismo script pnpm, evitando la política de PowerShell. Además de lecturas/búsquedas (`Get-Content`, `Get-ChildItem`, `rg`), se ejecutó:

| Comando o grupo                                                                                             | Resultado / contexto                                                                            |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `git branch --show-current`, `git status --short`, `git branch --list`                                      | Auditoría local; se repitieron con safe.directory por ownership                                 |
| `git switch -c docs/v0.3.6-maintainer-documentation`                                                        | Rama documental creada desde baseline limpio                                                    |
| `git diff --stat`, `git diff --check`, `git diff --cached`, `git show HEAD:archivo`                         | Revisión y restitución de salidas automáticas/formato ajeno                                     |
| `node --version`, `pnpm.cmd --version`, `python --version`                                                  | 24.20.0, 10.34.5, 3.11.9                                                                        |
| `docker compose ps`                                                                                         | Falló: daemon no disponible en esta sesión; no se modificó Docker                               |
| `pnpm.cmd pdf:check`                                                                                        | Primer intento: falta spa; segundo con TESSDATA_PREFIX del cache existente: pasa                |
| `pnpm.cmd lint`                                                                                             | Pasa                                                                                            |
| `pnpm.cmd test`                                                                                             | Primer intento sin DB: 7 suites fallan; segundo con DB aislada: 11 archivos, 66 tests pasan     |
| `pnpm.cmd pdf:test`                                                                                         | 91 tests pasan, incluidos OCR reales; sin skips                                                 |
| `pnpm.cmd build`                                                                                            | Next producción/TypeScript/standalone pasan; no crea EXE                                        |
| `pnpm.cmd exec prisma migrate dev --help`, `migrate reset --help`, `migrate deploy --help`, `studio --help` | Sintaxis contrastada; no reset ni migración nueva                                               |
| `pnpm.cmd dev --help`                                                                                       | Confirma CLI y --port                                                                           |
| `pnpm.cmd exec prisma migrate deploy`, `migrate status`, `validate`                                         | Diez migraciones aplicadas a DB aislada; al día; schema válido                                  |
| `pnpm.cmd db:generate`, `db:seed`, `srd:import`                                                             | Cliente generado; muestra ficticia y cuatro colecciones SRD cargadas sólo en DB aislada         |
| `pnpm.cmd format:check`                                                                                     | Falla por 76 archivos previos fuera del alcance documental; no se reformatea el código          |
| `pnpm.cmd exec prettier --write` y `--check` con rutas Markdown                                             | Formato de documentación modificada                                                             |
| Validador local ad hoc de enlaces Markdown                                                                  | 24 archivos Markdown, 96 enlaces internos comprobados, cero errores; destinos y anchors sin red |

La validación usó PostgreSQL ya presente en `.runtime-cache/postgresql-17.11-1/pgsql/bin`: `initdb`, `pg_ctl start` y `createdb` crearon únicamente `.runtime-cache/docs-v036-validation/postgres`, DB `dmforge_docs_validation`, puerto loopback 55436. El sandbox bloqueó el arranque por restricted token; se inició fuera de esa restricción y se detuvo al terminar. No se modificaron bases de usuario ni `.env`.

OCR utilizó `TESSDATA_PREFIX` de `.runtime-cache/tesseract-5.4.0.20240606/tessdata`, ya existente, sin descargas ni instalación. Los overrides fueron de proceso/terminal. El sistema sigue necesitando spa o ese override para su diagnóstico habitual. La base sintética detenida queda en cache ignorado para reproducir el resultado.

Los tests informan avisos previos de configuración Vite y de concurrencia de pg; no impidieron pasar. El build cambió automáticamente next-env.d.ts: se restituyó su contenido previo para mantener el alcance documental.

## Qué no se ejecutó y límites

No se hizo instalación desde un clon nuevo ni comprobación de macOS/Linux. Se verificó el setup contra scripts, CLI, migraciones, seed, SRD, tests HTTP reales y build del checkout con dependencias existentes. No se crearon migraciones ni se reseteó DB. Los comandos Git de add/commit/merge/rebase/tag/push sólo están documentados; no se ejecutaron.

`dist:windows`, `dist:check`, `runtime:check`, `dist:smoke`, PyInstaller, dotnet publish, compresión y publicación se inspeccionaron en código, sin ejecutar ni modificar artifacts. Windows Sandbox/VM limpia, prueba manual completa de UI y certificación de distribución quedan pendientes del milestone empaquetado. No hay installer ni backup/restore soportado. Las licencias conservan los gates existentes; esta tarea no realiza una determinación legal nueva.

Roadmap distingue v0.3.x estabilización/documentación, v0.3.6 documental, v0.3.2/v0.3.3 skipped y v0.4.0 siguiente empaquetado. Changelog añade exclusivamente Documentation bajo `[Unreleased]` sin declarar release.

## Decisión

**V0.3.6 READY FOR MANUAL REVIEW.** Comprobaciones funcionales requeridas satisfechas con entorno aislado, documentación contrastada y límites de validación explícitos. Formato global previo y gates futuros de distribución siguen pendientes; no se presentan como éxitos. Cambios sin staged, sin commit y sin release.
