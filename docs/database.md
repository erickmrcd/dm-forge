# PostgreSQL y Prisma

## Dos bases diferentes

|                  | Desarrollo                                               | Usuario empaquetado                                                    |
| ---------------- | -------------------------------------------------------- | ---------------------------------------------------------------------- |
| Servidor         | PostgreSQL 17 local o servicio `postgres` de Compose     | PostgreSQL 17.11-1 incluido                                            |
| Datos            | Volumen Compose `dm-forge-postgres`                      | `%LOCALAPPDATA%\DMForge\data\postgres`                                 |
| Conexión         | `DATABASE_URL` de `.env`; plantilla local en puerto 5432 | Launcher genera contraseña y puerto guardados en configuración privada |
| Migraciones      | Prisma CLI del checkout                                  | CLI y engine incluidos; `migrate deploy` antes del servidor            |
| Muestra ficticia | `pnpm db:seed`, opcional                                 | No se siembra; bootstrap SRD idempotente                               |

Con `DMFORGE_PORTABLE=1`, los datos empaquetados viven en `user-data` junto al EXE. La configuración `config/dmforge.json` contiene credenciales: no la publiques. No apuntes herramientas de desarrollo ni tests a esta base.

## Arrancar e inspeccionar desarrollo

Configura `.env` desde la plantilla sin sobrescribir un archivo existente. Si utilizas un PostgreSQL local equivalente, no necesitas Docker. Para Compose:

```powershell
docker compose up -d postgres
docker compose ps
docker compose exec postgres pg_isready -U dmforge -d dmforge
pnpm exec prisma migrate status
pnpm db:migrate
pnpm db:generate
pnpm db:studio
```

Studio abre un inspector que también permite modificar datos; úsalo conscientemente. `prisma/schema.prisma` define relaciones, índices y restricciones; `prisma/migrations/*/migration.sql` es el historial SQL. `prisma.config.ts` carga `.env` y define rutas y seed. `src/lib/prisma.ts` exige `DATABASE_URL`, aunque el CLI dispone de fallback local. Mantén ambos apuntando a la misma base de desarrollo.

`docker compose stop` conserva el volumen. `docker compose down` retira contenedores/red y conserva datos; añadir `-v` elimina el volumen.

## Cambiar el schema

En una rama de trabajo y con una base desechable migrada, modifica `prisma/schema.prisma`. El nombre `describe_change` del ejemplo debe sustituirse por una descripción breve del cambio real.

```powershell
pnpm exec prisma validate
pnpm db:migrate --create-only --name describe_change
git diff -- prisma/schema.prisma prisma/migrations
git status --short prisma/migrations
```

Abre el nuevo `migration.sql`: un archivo nuevo sin seguimiento no aparece en `git diff`. Revisa pérdidas de columnas/datos, valores iniciales, índices únicos y claves foráneas. No edites migraciones ya aplicadas a una base compartida. `migrate dev` puede solicitar reset ante drift: cancela y analiza si hay datos que conservar.

Tras revisar SQL:

```powershell
pnpm db:migrate
pnpm db:generate
pnpm exec prisma migrate status
pnpm test
pnpm build
```

Incluye schema y migration en el mismo cambio y actualiza modelo de dominio/documentación. La generación de cliente se ejecuta explícitamente; no dependas de efectos automáticos de migración. `pnpm install` también ejecuta `postinstall` → `prisma generate`.

Para aplicar exclusivamente migraciones existentes a una base de desarrollo o validación:

```powershell
pnpm exec prisma migrate deploy
```

En el portable lo hace el launcher usando su Node, CLI, engine y configuración, desde la carpeta `prisma`; no uses `migrate dev` allí.

## DANGER — DEVELOPMENT DATABASE ONLY

Sólo si has comprobado que `DATABASE_URL` apunta a una base desechable y aceptas perderla:

```powershell
pnpm db:reset
pnpm db:generate
pnpm db:seed
pnpm srd:import
```

Reset elimina datos y reaplica migraciones. El seed se invoca aparte: recrea la campaña ficticia `Boareskyr Chronicles` y monstruos de muestra. El importador SRD es independiente e idempotente. Ninguno es una copia de seguridad.

**Nunca ejecutes reset, eliminación de volumen ni este procedimiento contra datos reales del usuario.** Ante una migración fallida conserva datos y logs, consulta `migrate status`, revisa el SQL y corrige la causa antes de reintentar. No marques migraciones como aplicadas ni borres `_prisma_migrations` a ciegas. No existe una receta universal de reparación ni backup/restore soportado: consulta [mantenimiento](maintenance.md) y [troubleshooting](troubleshooting.md).
