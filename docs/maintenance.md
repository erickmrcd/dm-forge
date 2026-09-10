# Mantenimiento y propiedad de datos

## Trabajo pendiente

[ROADMAP](../ROADMAP.md) organiza milestones y pendientes confirmados. GitHub Issues puede usarse para trabajo rastreable cuando el propietario lo adopte; no se presupone un tracker activo ni se duplica el roadmap en `todo.md`. Los comentarios representan deuda **localizada**:

| Marcador | Uso                                                        |
| -------- | ---------------------------------------------------------- |
| TODO     | Trabajo planificado no bloqueante                          |
| FIXME    | Comportamiento conocido incorrecto, con evidencia          |
| HACK     | Workaround temporal, con motivo y condición para retirarlo |

Formato breve, sin IDs obligatorios:

```typescript
// TODO(review): añadir el filtro acordado cuando se implemente su consulta.
// FIXME(parser): reproducir la pérdida de una celda con un fixture ficticio.
// HACK(layout): conservar este fallback hasta cubrir el patrón de dos columnas.
```

Son ejemplos de escritura, no defectos nuevos confirmados. Incluye motivo, ubicación y criterio de finalización en el roadmap para trabajos que crucen módulos; enlaza Issue sólo si existe. No llenes el código con comentarios que repitan su funcionamiento.

Desde la raíz:

```powershell
rg -n 'TODO|FIXME|HACK' src tools scripts launcher --glob '!**/bin/**' --glob '!**/obj/**'
git diff --check
git diff --stat
```

`rg` devuelve 1 cuando no hay coincidencias. Antes de cerrar trabajo: reproduce, añade regresión sintética cuando corresponda, verifica, retira el marcador resuelto y actualiza documentación/changelog. Un TODO cercano no amplía el alcance automáticamente.

## Qué puede entrar en Git

| Datos                                                       | Política                                                            |
| ----------------------------------------------------------- | ------------------------------------------------------------------- |
| Código, docs, migraciones y muestras originales de DM Forge | Versionables                                                        |
| Subconjunto `data/srd-5.1`                                  | Versionable con atribución de [terceros](../THIRD_PARTY_NOTICES.md) |
| PDF privados, extracción, OCR, candidatos y debug privados  | Nunca commit ni adjuntos públicos                                   |
| Bases reales, credenciales y configuración del usuario      | Nunca commit                                                        |

`.gitignore` excluye `/storage/private/`, `/data/private/`, `.env` y `.env.*` salvo `.env.example`, `logs`, `*.log`, `.runtime-cache/`, `dist/`, `.venv/`, caches Python y salidas de launcher. **No ignora todos los PDF ni toda carpeta llamada `data`, `config`, `runtime` o `backups`.** Si cambias storage, asegúrate de situarlo fuera del checkout o de excluir su ruta antes de crear contenido. No uses `git add .` sin inspeccionar; nunca fuerces el añadido de datos privados.

DM Forge no convierte contenido privado en SRD por importarlo. `SourceBook` y las relaciones de procedencia conservan esa distinción. Borrar un documento desde la UI elimina PDF y artifacts asociados, pero conserva registros importados y auditoría en DB. No es un borrado de todos los datos privados.

## Conservación y recuperación

No existe backup/restauración soportado ni UI correspondiente. `backups/` es una carpeta reservada; WAL no protege frente a pérdida del disco. Para diseñar una copia coherente se necesitan **base PostgreSQL, storage privado y configuración** del mismo estado, con versión y migraciones compatibles. Preservar sólo PDFs pierde campañas/revisión; preservar sólo DB pierde documentos. Una copia de archivos de PostgreSQL mientras escribe no constituye un backup validado.

Desarrollo: preserva volumen o clúster local y `.env` privado, además de storage si contiene datos que quieras conservar. Portable: preserva el data root completo (`%LOCALAPPDATA%\DMForge`, o `user-data` en modo portable), especialmente `data/postgres`, `storage/private` y `config/dmforge.json`. Los logs ayudan a investigar; el programa distribuido puede reconstruirse, los datos no.

Detén correctamente la aplicación antes de operaciones sobre sus archivos. No elimines el data root para resolver una migración o un OCR ausente. No se ofrece aquí una restauración improvisada: una futura solución debe probarse en una ubicación aislada compatible. Para los procedimientos actuales de Retry, base desechable y errores de runtime consulta [troubleshooting](troubleshooting.md).
