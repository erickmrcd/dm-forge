# Roadmap y mantenimiento

DM Forge trabaja en familias de versiones pequeñas y revisables. Este archivo separa lo completado, los pendientes confirmados y la dirección futura; no promete fechas ni convierte ideas en requisitos.

## Completado

- **v0.2.0:** base del compendio SRD 5.1.
- **v0.2.1–v0.2.1.1:** importación local privada de monstruos por PDF/OCR y recuperación de trabajos.
- **v0.2.2:** importación de conjuros y objetos mágicos.
- **v0.2.3:** clases, subclases y dotes.
- **v0.2.4:** especies, variantes y trasfondos conscientes del ruleset.
- **v0.3.0 en código:** base portable Windows x64, launcher nativo, runtimes privados, diagnóstico, smoke tests y subida PDF por streaming. La release sigue pendiente por los gates siguientes.

## Milestones v0.3.x — estabilización y documentación

- **v0.3.1:** correcciones del parser de monstruos; rama histórica existente.
- **v0.3.2 / v0.3.3:** skipped; sin funcionalidades atribuidas retroactivamente.
- **v0.3.4:** estabilidad de importación; revisión manual pendiente indicada abajo.
- **v0.3.5:** validación y Review; cambios recogidos en `[Unreleased]`.
- **v0.3.6 — Maintainer & Developer Documentation:** guías operativas y auditoría documental pendientes de revisión manual. Sin funciones nuevas, binarios ni release.
- **v0.3.7:** documento Markdown canónico y reutilizable entre la extracción y los adaptadores tipados.
- **v0.3.8:** semántica de encabezados Markdown preservada en páginas y fragmentos candidatos, y diagnóstico estructurado de descartes para clases y especies. No cambia sus criterios de detección ni genera binarios.
- **v0.3.9:** detección de especies basada en estructura Markdown, segmentación multipágina y de entradas consecutivas, asociación jerárquica de rasgos y variantes, rechazo observable de contenido no jugable y procedencia íntegra hasta Review.
- **v0.3.10:** detección de clases sin whitelist mediante señales estructurales combinadas, límites relativos de encabezados, continuidad multipágina conservadora, tablas partidas, campos encabezado→valor, subclases genéricas anidadas o independientes y diagnósticos observables.
- **v0.3.11:** detección y segmentación de monstruos y PNJ con stat block sin whitelist, continuidad multipágina acotada, tablas de características partidas, secciones completas, rechazo observable de narrativa/tablas/bloques no criatura y procedencia íntegra hasta Review.
- **v0.4.0:** próximo milestone empaquetado y siguiente fase funcional; alcance por acordar, sujeto a gates de distribución.

## Pendientes confirmados

### DIST-001 — Resolver la licencia de distribución de PyMuPDF

- **Descripción:** decidir y documentar si el distribuible se publica cumpliendo AGPL-3.0 o mediante licencia comercial de Artifex.
- **Motivo/evidencia:** `THIRD_PARTY_NOTICES.md`, `CHANGELOG.md` y `docs/distribution.md` bloquean expresamente la distribución hasta resolverlo.
- **Ubicación:** `tools/pdf_import/requirements-build.txt`, `THIRD_PARTY_NOTICES.md` y revisión legal de la release.
- **Criterio de finalización:** decisión aprobada y reflejada en licencias/notas; artefacto auditado conforme a esa vía.
- **Estado:** pendiente; no es una tarea de implementación técnica.

### DIST-002 — Validar el artefacto en Windows x64 limpio y sin red

- **Descripción:** ejecutar el gate externo con el ZIP exacto que se pretenda publicar.
- **Motivo/evidencia:** `CHANGELOG.md` lo declara gate de release y el repositorio no puede demostrar por sí mismo que no depende de software preinstalado.
- **Ubicación:** procedimiento de máquina limpia en `docs/distribution.md`.
- **Criterio de finalización:** primer/segundo arranque, persistencia, SRD, PDF nativo/escaneado, reemplazo de programa y parada sin procesos residuales documentados junto al SHA-256.
- **Estado:** pendiente.

### DIST-003 — Firma de los binarios

- **Descripción:** firmar `DMForge.exe` y el worker empaquetado o mantener explícitamente una release no firmada con su riesgo documentado.
- **Motivo/evidencia:** `CHANGELOG.md` y `docs/distribution.md` confirman avisos posibles de SmartScreen/Defender.
- **Ubicación:** salida de `scripts/dist-windows.ps1` y proceso externo de release.
- **Criterio de finalización:** firmas válidas verificadas en el ZIP publicado, o decisión de publicación sin firma aprobada y avisos conservados.
- **Estado:** pendiente; no hay infraestructura de firma en el repositorio.

### DATA-001 — Backup y restauración soportados

- **Descripción:** proporcionar y verificar un procedimiento o interfaz que copie y restaure de forma coherente base, documentos, configuración y procedencia.
- **Motivo/evidencia:** el launcher crea `%LOCALAPPDATA%\DMForge\backups`, pero no escribe backups; `CHANGELOG.md` confirma que no existe UI de backup/restore. La recuperación WAL y la persistencia al reemplazar programa no cubren corrupción o pérdida física.
- **Ubicación:** `launcher/RuntimePaths.cs`, `src/lib/app-paths.ts` y futura documentación/implementación de mantenimiento.
- **Criterio de finalización:** backup consistente con DM Forge detenido, restauración probada en un data root vacío y compatible, validación de campaña/PDF/procedencia y procedimiento documentado.
- **Estado:** pendiente. La carpeta reservada no debe presentarse como una función existente.

### IMPORT-001 — Cerrar la revisión manual de estabilidad v0.3.4

- **Descripción:** completar la revisión manual ya anunciada de parsers/adaptadores después del endurecimiento de normalización, tablas, continuaciones, confianza, duplicados, contadores y errores.
- **Motivo/evidencia:** la entrada v0.3.4 existente indicaba “manual review pending”; `CHANGELOG.md` recoge los fixes pero no un sign-off manual.
- **Ubicación:** `tools/pdf_import/`, `src/features/pdf-import/`, pantallas Review y pruebas PDF.
- **Criterio de finalización:** matriz de casos acordada ejecutada con resultados registrados, defectos encontrados tratados como tareas separadas y estado manual cerrado sin incluir contenido privado.
- **Estado:** pendiente; no implica generar un artefacto v0.3.4.

### DIST-004 — Instalación y actualización para usuario final

- **Descripción:** decidir e implementar, en una versión futura, un instalador y/o actualizador sin perder la separación entre programa y datos.
- **Motivo/evidencia:** README, changelog y guía de distribución confirman que hoy sólo existe una carpeta portable y no hay updater.
- **Ubicación:** proceso de packaging y launcher; todavía no hay proyecto de instalador.
- **Criterio de finalización:** instalación/actualización/desinstalación probadas como usuario normal, con datos preservados y rollback documentado.
- **Estado:** pendiente futuro; no bloquea el uso manual del ZIP, salvo que la política de publicación decida lo contrario.

## Dirección ya documentada, no comprometida

- v0.3.x continúa centrada en estabilización del runtime, correcciones verificadas y documentación; no cada parche produce binario.
- v0.4.0 se planteó como siguiente release empaquetada y base de worldbuilding, pero su alcance concreto todavía no es requisito de mantenimiento.
- macOS, Linux, ARM, migración a shell de escritorio y acceso multiusuario no forman parte del alcance v0.3.x.

## Cómo registrar o cerrar una tarea

Añade una entrada sólo con evidencia confirmada y los campos **Descripción**, **Motivo/evidencia**, **Ubicación**, **Criterio de finalización** y **Estado**. Si surge una idea sin defecto, decisión o alcance aprobado, colócala como dirección no comprometida o déjala fuera.

Al resolverla, enlaza el cambio o informe verificable, actualiza las guías que mencionan la limitación y muévela a completado o a `CHANGELOG.md`. No amplíes el alcance para resolver TODOs cercanos ni borres una limitación sólo porque el código cambió: aplica primero su criterio de finalización.
