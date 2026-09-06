# Diagnóstico y recuperación

Primero identifica el modo: desarrollo usa herramientas del equipo y PostgreSQL externo; portable usa launcher y runtimes incluidos. Los comandos de esta guía se ejecutan desde la raíz del checkout, salvo los logs de usuario, que usan ruta absoluta. No conviertas un fallo de entorno en un reset de datos.

## Logs

Desarrollo: Next escribe en la terminal de `pnpm dev`; PostgreSQL de Compose en `docker compose logs postgres`. El runner PDF agrega mensajes a `logs/pdf-worker.log` y conserva resultados/progreso/error en `storage/private/imports` (o storage configurado). El proceso Node de cola de desarrollo es detached con stdio ignorado: no esperes todos sus errores en la terminal Next. No hay launcher ni `server.log` de launcher en este modo.

```powershell
docker compose logs --tail 100 postgres
Get-Content -LiteralPath .\logs\pdf-worker.log -Tail 80
```

En portable, el data root predeterminado contiene `logs/launcher.log`, `server.log`, `postgres.log` y `pdf-worker.log`. Con `DMFORGE_PORTABLE=1`, cambia la raíz al `user-data` junto al EXE. Al inicializar LauncherLog se rotan los cuatro logs conocidos mayores de 5 MiB a `.1`; no es una rotación continua durante cada escritura. En desarrollo el stream PDF no pasa por ese constructor.

```powershell
$dmForgeLogs = Join-Path $env:LOCALAPPDATA 'DMForge\logs'
Get-Content -LiteralPath (Join-Path $dmForgeLogs 'launcher.log') -Tail 80
Get-Content -LiteralPath (Join-Path $dmForgeLogs 'server.log') -Tail 80
Get-Content -LiteralPath (Join-Path $dmForgeLogs 'postgres.log') -Tail 80
Get-Content -LiteralPath (Join-Path $dmForgeLogs 'pdf-worker.log') -Tail 80
```

Si no existe un log, el componente puede no haber arrancado todavía. No compartas configuración, conexión completa ni artifacts privados; redacta incluso logs antes de adjuntarlos.

## Casos conocidos

| Síntoma                             | Posible causa                                         | Diagnóstico                                                                                                             | Resolución soportada                                                                                                     |
| ----------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Prisma no conecta / salud DB falla  | PostgreSQL detenido, puerto o URL incorrectos         | `docker compose ps`; `docker compose exec postgres pg_isready -U dmforge -d dmforge`; `pnpm exec prisma migrate status` | Arrancar Docker Desktop/servicio si se usa, `docker compose up -d postgres`; corregir `.env` local y reiniciar Next      |
| Docker no encuentra `docker_engine` | Daemon no iniciado o entorno sin Docker               | `docker compose version`, `docker compose ps`                                                                           | Iniciar Docker o configurar PostgreSQL local 17; no borrar el volumen                                                    |
| Tesseract no encontrado             | PATH/configuración de ejecutable incorrectos          | `tesseract --version`; `pnpm pdf:check`                                                                                 | Instalar runtime de desarrollo o fijar `DMFORGE_TESSERACT_EXE`; portable: comprobar carpeta completa con `runtime:check` |
| Falta `spa`, `eng` u `osd`          | Datos de idioma ausentes o TESSDATA_PREFIX incorrecto | `tesseract --list-langs`; `pnpm pdf:check`                                                                              | Preparar los tres traineddata y apuntar al directorio que los contiene; no se llama `TESSERACT_PATH`                     |
| Worker falla al importar módulos    | Se ejecuta otro Python o faltan paquetes              | `python --version`; `python -m pip check`; diagnóstico PDF con el venv                                                  | Instalar requirements en el Python usado y revisar `PDF_WORKER_PYTHON`                                                   |
| Upload 413 / PDF grande rechazado   | Excede `MAX_PDF_UPLOAD_MB`                            | Tamaño y respuesta Network del navegador                                                                                | Ajustar límite con disco suficiente y reiniciar; el límite es de streaming, no el de Server Actions de 2 MB              |
| Upload 400 / PDF inválido           | Extensión, MIME, cabecera, EOF o contenido vacío      | Mensaje UI / respuesta JSON                                                                                             | Usar PDF válido; no renombrar otro formato como PDF                                                                      |
| Upload 409                          | Mismo SHA-256 ya almacenado                           | Documento existente                                                                                                     | Abrir trabajo existente y usar Retry/Reprocess según estado                                                              |
| Upload falla o se corta             | Cancelación, disco lleno o permisos                   | Mensaje UI, disco y permisos del storage                                                                                | Resolver espacio/permisos y volver a subir; los fallos manejados limpian `.part`                                         |
| `ImportJob` interrumpido            | Proceso cerrado y heartbeat vencido                   | Technical details, heartbeat, `error.json`, log PDF                                                                     | Volver a importaciones para reconciliar estados y usar Retry; crea otro trabajo auditable                                |
| Next no arranca / puerto ocupado    | Proceso en 3000 o configuración/dependencias          | Terminal Next; `Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue`                                     | Identificar y detener tu servidor previo, o `pnpm dev --port 3001`; usar URL anunciada                                   |
| Migration failure                   | SQL, drift, permisos o conexión                       | `pnpm exec prisma migrate status`, SQL y log launcher en portable                                                       | Preservar datos y resolver causa; no reset de usuario ni editar historial aplicado                                       |
| Portable no supera salud            | Archivo/runtime ausente o servicio hijo fallido       | launcher/server/postgres logs; `pnpm runtime:check` sobre artifact                                                      | Restituir carpeta completa compatible; conservar data root; el timeout web no incluye todo el arranque                   |

## When PDF import does not work

1. Ejecuta `pnpm pdf:check` en el entorno correcto: el script no carga `.env`, explicado en [PDF](pdf-import.md). No comprueba DB ni procesa una página.
2. Distingue upload (Network/HTTP y archivo) de procesamiento (ImportJob, heartbeat, etapa/página).
3. Revisa tipo de contenido e idioma seleccionados, y mensajes de validación en Review. Un candidato sin importar puede ser el resultado correcto cuando requiere revisión.
4. Usa Retry para fallo corregido; Reprocess completo si cambia extracción/OCR y reutilización de OCR sólo para cambios de parser con resultado previo reutilizable.
5. Para diagnóstico del parser activa debug temporalmente y sigue la matriz de [PDF](pdf-import.md). Desactívalo al terminar y no publiques artifacts.

Tras un cierre abrupto puede quedar un `.part` huérfano: no es un `SourceDocument` recuperable ni se debe renombrar/promover manualmente. No hay comando de limpieza global soportado. Con las subidas detenidas, identifica el temporal concreto y conserva evidencia si hace falta; vuelve a subir el original válido desde la UI. No borres `documents/` ni la DB como solución.

Una base de desarrollo rota y **desechable** puede recrearse siguiendo [database.md](database.md). Para una base real, mantén el estado para análisis; [mantenimiento](maintenance.md) explica los límites actuales de backup y recuperación.
