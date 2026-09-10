# Guía de uso y operación

Esta guía describe la aplicación que existe en el repositorio, no las funciones previstas. La interfaz está actualmente en inglés aunque esta documentación esté en español.

## Dos formas de usar DM Forge

### Carpeta portable para Windows x64

Es la opción destinada al usuario final. No necesita Docker, Node.js, pnpm, Python, PostgreSQL, Tesseract, Git, .NET, permisos de administrador ni conexión a Internet: esos runtimes viajan dentro de la carpeta.

Limitación actual: la versión 0.3.0 figura como no publicada en `CHANGELOG.md`, los artefactos locales bajo `dist/` están ignorados por Git y no equivalen a una release publicada. Primero hay que generar y validar el artefacto siguiendo [Distribución manual](distribution.md).

Requisitos finales confirmados por el código:

- Windows x64 compatible; la versión mínima exacta de Windows sigue pendiente de la prueba externa en limpio.
- Un navegador predeterminado y espacio de escritura en `%LOCALAPPDATA%`.
- Espacio libre suficiente para la carpeta de programa, PostgreSQL y los PDF. El build genera `SIZE_REPORT.txt`; no se ha fijado una cifra universal.
- Una única persona de confianza en la sesión local: no hay autenticación ni autorización multiusuario.

Para instalar un ZIP ya construido, abre PowerShell en la carpeta donde lo descargaste:

```powershell
Expand-Archive -LiteralPath .\dm-forge-win-x64-v0.3.0.zip -DestinationPath .\DMForge
Set-Location .\DMForge\dm-forge-win-x64
.\DMForge.exe
```

El primer comando extrae el ZIP sin instalar servicios; el segundo entra en la carpeta que contiene `DMForge.exe`; el tercero inicia el lanzador. Si el nombre o la estructura del ZIP son distintos, entra manualmente en la carpeta donde esté `DMForge.exe`. El resultado esperado es una consola abierta y, tras superar las comprobaciones de salud, el navegador en una dirección local `http://127.0.0.1:<puerto>`.

En el primer arranque se crea una base PostgreSQL privada, se aplican migraciones, se carga el subconjunto SRD y se inicia Next.js. La espera de salud del servidor tiene un límite de 90 segundos, además del tiempo de inicialización de DB y migraciones. En arranques posteriores se reutilizan la base y los puertos si siguen disponibles.

No muevas sólo `DMForge.exe`: conserva junta toda la carpeta, incluidos `app/`, `prisma/`, `prisma-cli/`, `runtime/` y `licenses/`.

### Desde el código fuente

Esta opción es para desarrollo y sí exige Node.js, pnpm, Docker y, para PDF, Python/Tesseract. Sigue la [guía de desarrollo](desarrollo.md). No es el objetivo de instalación del usuario final.

## Arrancar, volver a abrir y detener

Procedimiento de la carpeta portable, en Windows:

1. Ejecuta `DMForge.exe` con doble clic o desde PowerShell.
2. Espera el mensaje `DM Forge is ready at ...`; el navegador se abre después de que la aplicación, la base, el almacenamiento y el worker PDF estén sanos.
3. Si cerraste la pestaña, vuelve a la consola y pulsa `O` para abrirla otra vez.
4. Para terminar, pulsa `Q` o `Ctrl+C` en la consola. Espera a que se detengan Next.js y PostgreSQL antes de cerrar la ventana o apagar el equipo.

Cerrar la pestaña no detiene DM Forge. Una segunda ejecución no crea otra base: detecta la instancia sana y abre su URL. Un cierre abrupto usa la recuperación WAL normal de PostgreSQL en el siguiente arranque, pero eso no sustituye una copia de seguridad.

## Recorrido principal

### Preparar una campaña

1. En `Campaigns`, pulsa `New campaign` y guarda nombre y descripción.
2. Abre la campaña y usa `Add adventure`. La aventura admite descripción, estado y niveles recomendados.
3. Dentro de la aventura, añade capítulos con `Add chapter`.
4. Abre cada capítulo, añade escenas con `Add scene` y ordénalas con las flechas.
5. En cada escena, registra texto para leer, notas del DM y relaciones con PNJ, encuentros y puzles ya creados.

Los borrados de campaña, aventura y capítulo se propagan a sus contenidos exclusivos. Revisa el alcance antes de confirmar; la aplicación no ofrece papelera ni deshacer.

### PNJ, monstruos, encuentros y puzles

- Crea PNJ desde `NPCs` o desde una campaña. El PNJ pertenece a una campaña y puede enlazarse a escenas; opcionalmente usa un monstruo como bloque base sin mezclar sus campos narrativos.
- Crea monstruos propios desde `Monsters`. Los registros SRD son de sólo lectura; los propios son editables.
- Crea un encuentro dentro de una aventura, añade criaturas y cantidades, y enlázalo desde las escenas. El total es XP base: no calcula dificultad, iniciativa, vida durante el combate ni ajustes por grupo.
- Crea un puzle dentro de una aventura, añade pistas con visibilidad, habilidad y CD, y enlázalo desde escenas. Los efectos y resultados son notas que el DM aplica manualmente.

Un monstruo usado por un encuentro no puede borrarse hasta retirar esas referencias. Si un monstruo base de PNJ se borra, el PNJ se conserva sin esa referencia.

### Consultar el compendio y buscar

La barra lateral separa monstruos, conjuros, objetos mágicos, clases, subclases, dotes, especies, trasfondos, condiciones, equipo y reglas. Las listas ofrecen filtros propios. `Search` busca en paralelo campañas, creaciones y categorías del compendio; introduce un nombre o término y abre el resultado.

El contenido SRD incluido es un subconjunto validado, no todo el SRD 5.1. El texto de reglas y opciones es descriptivo: no ejecuta reglas, progresión de personajes ni efectos.

### Importar un PDF privado

1. Ve a `Compendium` → `Import`.
2. Selecciona un PDF, el tipo exacto de contenido, título, ruleset e idioma OCR. El límite predeterminado es 500 MB.
3. Pulsa `Analyze`. La subida termina antes de encolar el análisis; se puede cancelar mientras aún se está subiendo.
4. Abre el trabajo reciente. Mientras esté activo se muestran etapa y páginas; `Cancel` solicita una cancelación segura entre páginas.
5. Cuando termine, abre `Review candidates`. Corrige datos editables, revisa avisos y resuelve cada posible duplicado (`Add source`, `Keep separate`, `Replace` o `Skip`, según el tipo).
6. Usa `Approve and import`, `Reject` o la importación masiva sólo para candidatos válidos, de confianza alta y sin duplicado.

Un trabajo `FAILED`, `INTERRUPTED` o `CANCELLED` ofrece `Retry`. Un trabajo terminado puede reprocesar todo o, si hay extracción persistida, usar `Reuse OCR, rerun parser`. Reintentar y reprocesar crea un trabajo nuevo y conserva el anterior para auditoría.

`Delete private PDF` elimina el archivo fuente y los artefactos por trabajo, pero conserva candidatos en base de datos, entradas ya importadas y procedencia sin enlace de página. No se puede recuperar el PDF desde DM Forge después de borrarlo.

El procesamiento es local: no descarga manuales, no usa OCR en la nube ni un LLM. El usuario sigue siendo responsable de tener derecho a utilizar el documento.

## Dónde están los datos y logs

### Carpeta portable normal

El programa permanece donde se extrajo. Los datos mutables están separados en:

```text
%LOCALAPPDATA%\DMForge\
|-- data\postgres\              base PostgreSQL privada
|-- storage\private\documents\ PDF gestionados
|-- storage\private\imports\   resultados y diagnósticos por trabajo
|-- storage\private\pages\     artefactos de página reservados
|-- logs\launcher.log
|-- logs\server.log
|-- logs\postgres.log
|-- logs\pdf-worker.log
|-- config\dmforge.json         puertos, credencial generada y estado
|-- runtime\                    estado temporal y PID
`-- backups\                    carpeta creada, sin función de backup implementada
```

Pega `%LOCALAPPDATA%\DMForge` en la barra de Explorer para abrirla. Al inicializar el logger del launcher se rotan los logs mayores de 5 MiB a `.1`; no es rotación continua durante cada escritura. No compartas `config/dmforge.json`, PDF, textos extraídos ni artefactos de depuración.

La variable `DMFORGE_PORTABLE=1` mueve los datos a `user-data` junto al ejecutable. Es una base técnica, no una interfaz de usuario: debe estar definida en cada arranque y mezclar arranques con y sin ella hace que parezca que los datos han desaparecido porque se consultan dos ubicaciones distintas.

### Desarrollo

- Base: volumen Docker `dm-forge-postgres` (nombre efectivo prefijado por el proyecto Compose).
- PDF y resultados: `storage/private/` salvo que `.env` cambie `PRIVATE_STORAGE_PATH`.
- Worker PDF: `logs/pdf-worker.log` y `storage/private/imports/<id>/error.json`, `progress.json` o `result.json`.
- Next.js: la terminal donde se ejecutó `pnpm dev`.
- PostgreSQL: `docker compose logs postgres`.

## Conservación y recuperación

Mecanismos existentes y revisados en el código:

- Reemplazar la carpeta del programa portable no toca `%LOCALAPPDATA%\DMForge`; copia siempre el nuevo programa completo y conserva esa carpeta de usuario.
- En desarrollo, `docker compose stop` y `docker compose down` conservan el volumen. **No uses `docker compose down -v`** si quieres conservar la base.
- El arranque posterior a un cierre abrupto deja la recuperación a PostgreSQL WAL.
- Los trabajos PDF interrumpidos conservan diagnóstico y permiten `Retry`; un resultado extraído puede permitir reprocesar sólo el parser.
- Borrar un PDF desde la interfaz conserva las entradas importadas, aunque no permite recuperar el archivo fuente.

Pendiente confirmado: no hay comando ni interfaz soportada para exportar, copiar, verificar y restaurar una copia completa. La carpeta `backups/` está vacía por diseño. Como salvaguarda manual no verificada, se puede cerrar con `Q` y copiar íntegramente `%LOCALAPPDATA%\DMForge`; no se debe presentar esa copia como restaurable hasta probar el procedimiento con la misma versión. El criterio para cerrar este pendiente está en [ROADMAP.md](../ROADMAP.md).

## Errores habituales

| Síntoma                                   | Comprobación y acción                                                                                                                                                                                          |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SmartScreen o antivirus avisa             | Los binarios actuales no están firmados. Comprueba que el ZIP y su SHA-256 proceden de la release esperada. Si confías en el artefacto, usa la confirmación normal de Windows; no añadas exclusiones globales. |
| `The DM Forge runtime is incomplete`      | Se movió sólo el EXE o faltan archivos. Vuelve a extraer/copiar la carpeta completa.                                                                                                                           |
| No se abre el navegador                   | Mira la URL en la consola o `logs/launcher.log` y ábrela manualmente. Pulsa `O` si el runtime ya está listo.                                                                                                   |
| Falla antes de estar listo o supera 90 s  | Revisa primero `launcher.log`, luego `server.log` y `postgres.log`. Comprueba espacio y permisos de escritura en `%LOCALAPPDATA%\DMForge`.                                                                     |
| Ya se está iniciando o ejecutando         | Espera hasta 90 s. Una segunda instancia sólo puede abrir la existente; revisa `launcher.log` si nunca queda sana.                                                                                             |
| El PDF se rechaza al subir                | Debe ser no vacío, terminar en `.pdf`, tener cabecera/tráiler PDF válidos y no superar `MAX_PDF_UPLOAD_MB`. Un SHA-256 repetido abre el trabajo existente en lugar de duplicar el documento.                   |
| Trabajo PDF `INTERRUPTED` o `FAILED`      | Abre el trabajo, lee el mensaje y `pdf-worker.log`/`error.json`, y usa `Retry`. Para errores OCR, confirma que el artefacto completo contiene Tesseract y `eng`, `spa`, `osd`.                                 |
| OCR o tabla incorrectos                   | Revisa manualmente el candidato. Layouts ornamentados, escaneos pobres, tablas complejas y traducciones no habituales son límites conocidos; no apruebes datos dudosos en masa.                                |
| Tras actualizar parece faltar información | Confirma que no activaste/desactivaste `DMFORGE_PORTABLE`. La ruta normal y `user-data` son almacenes distintos. No borres ninguno mientras investigas.                                                        |

Si un fallo técnico persiste, conserva versión, hora, mensaje exacto y logs relevantes, pero elimina credenciales y revisa cualquier contenido privado antes de adjuntarlo.

## Límites actuales

No existen instalador, actualización automática, firma de código, telemetría, backup/restauración, autenticación, colaboración, acceso remoto soportado, VTT, seguimiento de combate, cálculo de dificultad, personajes, hojas, subida a nube, scraping o IA. El runtime distribuible sólo está planteado para Windows x64; macOS, Linux y ARM no forman parte de v0.3.x. La validación en una máquina Windows limpia y la licencia de distribución de PyMuPDF siguen bloqueando una release pública.

## Estado de verificación de esta guía

Revisado en código y configuración: rutas, primer/segundo arranque, parada, mutex, salud, persistencia, flujo de UI, PDF, recuperación de trabajos y límites. Ejecutado durante la revisión: detección de Windows PowerShell 5.1, Node.js, Docker Compose y validación sintáctica de `docker-compose.yml`. No ejecutado: servidor de desarrollo, migraciones, seed, flujos del navegador, build, ejecutable, smoke test ni máquina limpia; no había artefacto y faltaban prerrequisitos exactos de empaquetado.
