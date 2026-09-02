# Guía de desarrollo

## Entorno compatible

La aplicación se desarrolla como monolito Next.js con PostgreSQL. El empaquetado tiene requisitos más estrictos y se documenta aparte en [distribution.md](distribution.md).

| Componente | Desarrollo                                                    | Evidencia del repositorio                                                      |
| ---------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Node.js    | `>=22.12`; 24 LTS recomendado                                 | `package.json`                                                                 |
| pnpm       | 10.34.5                                                       | `packageManager` en `package.json`                                             |
| PostgreSQL | 17                                                            | imagen `postgres:17-alpine` en `docker-compose.yml`                            |
| Docker     | Desktop o Engine con Compose v2                               | `docker compose` en los procedimientos existentes                              |
| Python     | 3.11 o posterior para PDF                                     | `docs/pdf-import.md`; paquetes acotados en `tools/pdf_import/requirements.txt` |
| Tesseract  | 5 con `eng`, `spa`, `osd`                                     | comprobación del worker y `.env.example`                                       |
| .NET       | no hace falta para la web; SDK 8.0.302 exacto para distribuir | `global.json` y `packaging/runtime-versions.json`                              |

El desarrollo es viable en Windows, macOS y Linux si Docker, Node, Python y Tesseract están disponibles. El artefacto portable sólo se construye para Windows x64.

## Preparar el entorno en Windows

Terminal: PowerShell 5.1 o 7. Directorio de trabajo: raíz del checkout, la carpeta que contiene `package.json`.

1. Comprueba herramientas base:

   ```powershell
   node --version
   corepack --version
   docker compose version
   python --version
   tesseract --version
   tesseract --list-langs
   ```

   Node debe ser 22.12 o posterior, Python 3.11 o posterior y Tesseract 5 debe listar `eng`, `spa` y `osd`. .NET no participa en este flujo.

2. Activa el pnpm declarado por el proyecto y prepara variables:

   ```powershell
   corepack enable
   corepack prepare pnpm@10.34.5 --activate
   Copy-Item .env.example .env
   ```

   Se espera `pnpm --version` = `10.34.5` y un `.env` local ignorado por Git. Si la política de PowerShell bloquea `pnpm.ps1`, usa `pnpm.cmd` en lugar de `pnpm`; no hace falta cambiar la política global.

3. Instala dependencias JavaScript y Python. El entorno virtual evita mezclar paquetes del sistema:

   ```powershell
   pnpm install --frozen-lockfile
   python -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r tools\pdf_import\requirements.txt
   ```

   Si usas el Python del entorno sin activarlo, cambia en `.env`:

   ```dotenv
   PDF_WORKER_PYTHON=".venv/Scripts/python.exe"
   ```

4. Arranca PostgreSQL y prepara el esquema y los datos opcionales:

   ```powershell
   docker compose up -d
   docker compose ps
   pnpm db:migrate
   pnpm db:seed
   pnpm srd:import
   pnpm pdf:check
   ```

   `docker compose ps` debe mostrar PostgreSQL sano; la migración termina sin pendientes; el seed informa de una campaña ficticia; el importador SRD valida cuatro JSON y hace upsert; `pdf:check` termina en cero sólo si Python, Tesseract, idiomas y almacenamiento son válidos.

`pnpm db:seed` elimina y recrea la muestra llamada `Boareskyr Chronicles` y los monstruos con procedencia `DM Forge sample`, pero no es el dueño del resto de datos. `pnpm srd:import` es idempotente y sólo gestiona registros SRD. No uses `pnpm db:reset` sobre una base que quieras conservar.

## Preparar el entorno en macOS o Linux

Terminal: Bash o compatible. Directorio de trabajo: raíz del checkout. Instala previamente Docker/Compose, Node, Python y Tesseract con los paquetes `eng`, `spa`, `osd` mediante el gestor del sistema.

```bash
corepack enable
corepack prepare pnpm@10.34.5 --activate
cp .env.example .env
pnpm install --frozen-lockfile
python3 -m venv .venv
.venv/bin/python -m pip install -r tools/pdf_import/requirements.txt
docker compose up -d
docker compose ps
pnpm db:migrate
pnpm db:seed
pnpm srd:import
pnpm pdf:check
```

Si no activas el entorno virtual, usa `PDF_WORKER_PYTHON=".venv/bin/python"` en `.env`. El resultado esperado es el mismo que en Windows. Este procedimiento se ha contrastado con scripts y configuración, pero no se ejecutó en macOS/Linux durante esta revisión.

## Configuración

`.env.example` es la plantilla versionada. `.env` es privado y está ignorado por Git.

| Variable                     | Valor inicial                                  | Uso                                              |
| ---------------------------- | ---------------------------------------------- | ------------------------------------------------ |
| `DATABASE_URL`               | PostgreSQL local `dmforge` en `localhost:5432` | Prisma y aplicación                              |
| `PRIVATE_STORAGE_PATH`       | `storage/private`                              | PDF y artefactos de importación                  |
| `MAX_PDF_UPLOAD_MB`          | `500`                                          | límite real recibido por streaming               |
| `PDF_WORKER_PYTHON`          | `python`                                       | ejecutable del worker en desarrollo              |
| `PDF_PAGE_TIMEOUT_SECONDS`   | `60`                                           | timeout por intento Tesseract                    |
| `PDF_JOB_TIMEOUT_MINUTES`    | `120`                                          | timeout total y base del lock                    |
| `PDF_IMPORT_MAX_CONCURRENCY` | `1`                                            | trabajos PDF pesados simultáneos                 |
| `PDF_IMPORT_STALE_MINUTES`   | `5`                                            | heartbeat vencido antes de interrumpir           |
| `PDF_IMPORT_DEBUG`           | `false`                                        | conserva imágenes/textos privados de diagnóstico |

No actives `PDF_IMPORT_DEBUG` de forma habitual. Sus artefactos pueden contener páginas y texto privado y nunca deben entrar en Git.

## Arrancar y detener

En una terminal desde la raíz:

```powershell
pnpm dev
```

Next.js debe anunciar `http://localhost:3000`. Mantén esa terminal abierta. Para detener la web, pulsa `Ctrl+C`. Para detener PostgreSQL conservando datos:

```powershell
docker compose stop
```

Para retirar contenedores y red conservando el volumen:

```powershell
docker compose down
```

**No añadas `-v`** salvo que quieras eliminar la base de desarrollo. El mismo procedimiento y comandos se usan en Bash.

## Comprobaciones habituales

Todos los comandos se ejecutan desde la raíz. En Windows se muestran con sintaxis PowerShell; en Bash son iguales.

| Comando                        | Qué hace                                | Resultado esperado                                                              |
| ------------------------------ | --------------------------------------- | ------------------------------------------------------------------------------- |
| `pnpm format:check`            | comprueba Prettier sin editar           | lista de archivos sin errores de formato                                        |
| `pnpm lint`                    | ejecuta ESLint estricto                 | cero avisos y cero errores                                                      |
| `pnpm test`                    | ejecuta Vitest, incluidas integraciones | todas pasan; PostgreSQL debe estar migrado                                      |
| `pnpm pdf:test`                | ejecuta `unittest` del worker           | rutas nativa/OCR/layout/parser pasan; OCR puede omitir casos si falta Tesseract |
| `pnpm pdf:check`               | valida el entorno PDF completo          | versiones, idiomas y escritura correctos                                        |
| `pnpm build`                   | compila Next.js standalone              | `.next/standalone/server.js` y estáticos generados                              |
| `docker compose logs postgres` | muestra el log de la base               | arranque sano o causa concreta del error                                        |
| `pnpm db:studio`               | abre el inspector Prisma                | URL local de Studio; sólo para inspección/cambios conscientes                   |

Las pruebas de integración escriben registros con nombres únicos y los limpian; aun así, usa la base de desarrollo. La prueba HTTP de subida genera temporalmente un PDF sintético de 256 MiB fuera de Git. No se exige ejecutar toda la batería para un cambio exclusivamente documental.

## Mapa breve del código

```text
src/app/                  páginas, Route Handlers y Server Actions
  actions.ts              mutaciones de campañas y creaciones
  api/                    salud, apagado y subida PDF por streaming
  compendium/import/      carga, trabajos y Review
src/components/           sidebar, formularios y statblock compartidos
src/features/             lógica agrupada por dominio
  pdf-import/             almacenamiento, cola, candidatos e importación
  compendium/             importador SRD y validación
  search/                 búsqueda global
src/domain/               helpers puros de monstruos
src/lib/                  Prisma, paths de runtime, versión y formato
prisma/schema.prisma      fuente de verdad del modelo persistente
prisma/migrations/        cambios de esquema aplicables
prisma/seed.ts            muestra ficticia
data/srd-5.1/             fuente local del compendio redistribuible
tools/pdf_import/         pipeline Python y sus pruebas
launcher/                 propietario .NET del runtime empaquetado
scripts/                  importación y build/check/smoke de distribución
tests/                    pruebas TypeScript unitarias e integración
```

Lee [architecture.md](architecture.md) antes de cruzar capas y [domain-model.md](domain-model.md) antes de cambiar persistencia. Para PDF, continúa con [pdf-import.md](pdf-import.md).

## Recorrido de un cambio pequeño

Ejemplo reproducible en Windows PowerShell; los comandos Git son iguales en Bash. Este procedimiento es una guía para una tarea futura: durante esta revisión documental no se han creado ramas, commits ni remotos.

1. Parte de `devs` limpio y actualizado:

   ```powershell
   git switch devs
   git status --short
   git pull --ff-only
   git switch -c feat/nombre-breve
   ```

   Espera un estado limpio antes de crear la rama. Si hay cambios propios, consérvalos y resuélvelos antes; no uses `reset --hard`.

2. Localiza el punto de cambio con búsqueda rápida:

   ```powershell
   rg "texto-o-símbolo" src tests docs
   rg --files src\app src\features tests
   ```

   Para una etiqueta/página empieza en `src/app`; para reglas compartidas en `src/features` o `src/domain`; para datos en `prisma`; para runtime en `launcher`/`scripts`.

3. Modifica el mínimo necesario y añade o ajusta la prueba cercana. Si cambias persistencia, actualiza `prisma/schema.prisma` y crea una migración; no edites migraciones aplicadas sin una decisión explícita del proyecto.

4. Comprueba en proporción al cambio:

   ```powershell
   pnpm format:check
   pnpm lint
   pnpm test
   pnpm build
   git diff --check
   ```

   Para documentación basta normalmente Prettier, validación de enlaces/rutas y `git diff --check`. Para un cambio de dominio o UI ejecuta la prueba relevante, lint y build; las integraciones requieren Docker y migraciones.

5. Revisa y prepara la integración en `devs`:

   ```powershell
   git status --short
   git diff
   git add <archivos-del-cambio>
   git commit -m "tipo: resumen concreto"
   git push --set-upstream origin feat/nombre-breve
   ```

   Abre una pull request con base `devs`. Describe motivo, alcance, comprobaciones ejecutadas y pendientes no comprobados. No mezcles cambios ajenos ni números de versión. La integración final se realiza tras revisión y CI/manual checks aplicables.

## TODOs y mantenimiento

La lista canónica está en [ROADMAP.md](../ROADMAP.md). No conviertas ideas en obligaciones: registra sólo una limitación reproducida, una deuda visible en código/configuración o un trabajo ya acordado en el roadmap.

Cada entrada debe contener:

- **Descripción:** resultado concreto que falta, sin prescribir una solución innecesaria.
- **Motivo/evidencia:** comportamiento observado, archivo, mensaje o documento que lo confirma.
- **Ubicación:** primer archivo, módulo o artefacto que orienta la investigación.
- **Criterio de finalización:** prueba observable que permite cerrar la tarea.
- **Estado:** pendiente, bloqueado con causa o completado con referencia.

Al resolver una entrada, enlaza el cambio/prueba, actualiza la documentación que afirmaba la limitación y mueve el elemento a completado o al changelog. No borres evidencia histórica útil y no implementes otros TODOs por proximidad.

## Evidencia de esta revisión

Ejecutado en Windows PowerShell 5.1: `node --version` (24.19.0), `python --version` (3.12.3), `docker compose version` (v2.31.0) y `docker compose config --quiet` (configuración válida, con aviso de permisos sobre la configuración personal de Docker). Revisado sin ejecutar: todos los scripts `package.json`, setup, migraciones, seed, tests, arranque/parada y flujos.

Bloqueos observados en esta máquina aislada: PowerShell impidió cargar `pnpm.ps1`; Corepack no pudo escribir en su caché de usuario; Tesseract no estaba instalado; `global.json` exigió .NET SDK 8.0.302 y sólo había 6.0.417/9.0.306. Por eso no se ejecutaron `pnpm`, la aplicación, las pruebas ni el build. Son bloqueos del entorno de revisión, no resultados fallidos del proyecto.
