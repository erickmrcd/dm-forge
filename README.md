# DM Forge

DM Forge es una aplicación web local para Dungeon Masters de D&D 5e. Organiza campañas, aventuras, capítulos, escenas, PNJ, encuentros, puzles y monstruos propios, y ofrece un compendio de consulta con contenido SRD 5.1 e importaciones privadas revisables desde PDF.

La versión de desarrollo declarada es **v0.3.11**. La importación de monstruos y PNJ con stat block, clases y especies aprovecha señales estructurales y la jerarquía relativa de encabezados Markdown para separar entidades, conservar entradas multipágina y explicar aceptaciones, descartes y límites sin listas cerradas de nombres. El próximo empaquetado formal se reserva para **v0.4.0**: este repositorio contiene el proceso para crear una carpeta portable para Windows x64, pero no incluye un ejecutable ni un instalador ya generado.

## Qué se puede hacer hoy

- Crear y editar la jerarquía campaña → aventura → capítulo → escena, y reordenar escenas.
- Mantener PNJ por campaña y relacionarlos con escenas y monstruos base.
- Preparar encuentros con monstruos SRD, importados o propios; el total mostrado es XP base sin ajuste de dificultad.
- Preparar puzles con pistas, CD y resultados narrativos; sus efectos se aplican manualmente.
- Consultar y buscar monstruos, conjuros, objetos mágicos, clases, subclases, dotes, especies, trasfondos, condiciones, equipo y reglas.
- Importar PDF privados de D&D 5e en inglés o español mediante extracción local y OCR, revisar candidatos y resolver duplicados.

No es un VTT, un constructor de personajes, un gestor de iniciativa ni un motor automático de reglas. Tampoco tiene autenticación, colaboración, instalador, actualizador o copia/restauración integrada. Consulta la lista completa y el estado de los pendientes en [ROADMAP.md](ROADMAP.md).

## Elegir una guía

[Índice documental](docs/README.md): usuario y maintainer/developer, con guías de DB, pruebas, diagnóstico, mantenimiento, Git y release.

- [Guía de uso](docs/uso.md): instalar o arrancar, recorrer los flujos disponibles, localizar datos y logs, conservar datos y resolver errores habituales.
- [Guía de desarrollo](docs/desarrollo.md): preparar Windows, macOS o Linux, configurar el entorno, ejecutar comprobaciones y abordar un cambio pequeño desde `devs`.
- [Distribución manual para Windows x64](docs/distribution.md): compilar, validar, probar en limpio y preparar los artefactos de una release de GitHub.
- [Importación privada de PDF](docs/pdf-import.md): diseño técnico, configuración, privacidad, ciclo de trabajos y límites del parser.
- [Arquitectura](docs/architecture.md) y [modelo de dominio](docs/domain-model.md): límites del código y de los datos.

Las guías específicas del compendio son: [SRD](docs/srd-compendium.md), [conjuros](docs/spell-compendium.md), [objetos mágicos](docs/magic-item-compendium.md), [clases](docs/class-compendium.md), [dotes](docs/feat-compendium.md), [especies](docs/species-compendium.md) y [trasfondos](docs/background-compendium.md).

## Arranque rápido para desarrollo

Requisitos base: Node.js 22.12 o posterior (24 LTS recomendado), pnpm 10.34.5 mediante Corepack, Docker Desktop/Engine con Compose y PostgreSQL 17 proporcionado por `docker-compose.yml`. La importación PDF añade Python 3.11 o posterior, Tesseract 5 y los datos `eng`, `spa` y `osd`.

Desde la raíz del repositorio, en PowerShell:

```powershell
corepack enable
if (-not (Test-Path -LiteralPath .env)) { Copy-Item .env.example .env }
docker compose up -d
pnpm install --frozen-lockfile
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r tools/pdf_import/requirements.txt
$env:PATH = (Join-Path (Get-Location) '.venv\Scripts') + ';' + $env:PATH
pnpm db:migrate
pnpm db:generate
pnpm pdf:check
pnpm dev
```

Configura `PDF_WORKER_PYTHON=".venv/Scripts/python.exe"` en `.env` antes de importar PDF; el PATH anterior sólo dura esta terminal. Abre <http://localhost:3000>. `pnpm db:seed` carga una campaña ficticia y `pnpm srd:import` carga el subconjunto SRD local; ambos procesos son independientes. Si PowerShell bloquea `pnpm.ps1`, usa `pnpm.cmd` en los comandos escritos como `pnpm`. La preparación completa, las variantes Bash y la parada limpia están en la [guía de desarrollo](docs/desarrollo.md).

## Comandos principales

Todos se ejecutan desde la raíz del repositorio.

| Comando              | Resultado esperado                                                 |
| -------------------- | ------------------------------------------------------------------ |
| `pnpm dev`           | Servidor de desarrollo en `http://localhost:3000`                  |
| `pnpm build`         | Build de producción de Next.js en `.next/`                         |
| `pnpm lint`          | ESLint termina sin avisos ni errores                               |
| `pnpm test`          | Pruebas Vitest; las de integración necesitan PostgreSQL preparado  |
| `pnpm format:check`  | Comprueba el formato sin modificar archivos                        |
| `pnpm db:migrate`    | Aplica o crea migraciones de desarrollo                            |
| `pnpm db:seed`       | Recrea únicamente la muestra ficticia de DM Forge                  |
| `pnpm srd:import`    | Valida e importa idempotentemente el compendio SRD local           |
| `pnpm pdf:check`     | Comprueba Python, OCR, idiomas y almacenamiento privado            |
| `pnpm pdf:test`      | Prueba extracción nativa, OCR, layout y parsers PDF                |
| `pnpm dist:windows`  | Genera la carpeta portable Windows x64                             |
| `pnpm dist:check`    | Valida estructura, runtimes, licencias y limpieza del artefacto    |
| `pnpm runtime:check` | Ejecuta diagnósticos de los componentes empaquetados               |
| `pnpm dist:smoke`    | Prueba dos arranques, persistencia y PDF empaquetado               |
| `pnpm db:studio`     | Abre Prisma Studio para inspección manual                          |
| `pnpm db:reset`      | **Destructivo:** borra datos y reaplica migraciones; seed separado |

## Estructura del proyecto

```text
data/srd-5.1/       datos SRD versionados y validados
prisma/             esquema, migraciones y seed ficticio
scripts/            importación SRD y construcción/comprobación del distribuible
src/app/            rutas App Router, páginas y Server Actions
src/components/     componentes de interfaz compartidos
src/features/       comportamiento de dominio, búsqueda e importación
src/domain/         utilidades de dominio independientes del framework
src/lib/            Prisma, rutas de runtime, validación y formato
tools/pdf_import/   worker Python local de extracción, OCR y parsing
launcher/           lanzador nativo del runtime Windows
packaging/          versiones fijadas y Prisma CLI de producción
storage/private/    PDF y artefactos locales ignorados por Git
tests/              pruebas unitarias y de integración
docs/               guías de uso, desarrollo, distribución y diseño
```

## Licencias y datos

Parte del compendio se adapta del SRD 5.1 bajo CC BY 4.0. Las atribuciones y el inventario de terceros están en [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Los PDF, datos extraídos, bases y artifacts privados nunca deben entrar en Git; consulta [propiedad de datos](docs/maintenance.md). Antes de distribuir binarios se debe resolver el bloqueo de licencia de PyMuPDF descrito en la [guía de distribución](docs/distribution.md).
