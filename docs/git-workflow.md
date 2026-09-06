# Flujo Git manual

## Ramas reales y convención

El checkout auditado tiene `master` como rama estable y `devs` para integración pre-v1; **no tiene una rama local `main`**. En este repositorio usa `master` donde otros proyectos dicen main. Las ramas históricas de milestones son `version/*`. `docs/*` identifica documentación; `fix/*` puede identificar correcciones pequeñas, sin afirmar que ya exista una rama con ese prefijo.

v0.3.6 se trabaja en `docs/v0.3.6-maintainer-documentation`. El punto de partida auditado fue `version/v0.3.6-maintainer-documentation`; crear la rama documental conserva ese mismo commit. No cambia la versión `0.3.0` de `package.json` ni publica nada.

## Crear una rama futura

Desde la raíz, primero revisa que no perderás trabajo. Este ejemplo crea una rama futura; cambia el nombre por el alcance real antes de usarlo y verifica que no exista:

```powershell
git status
git branch --list
git switch devs
git pull --ff-only
git switch -c docs/maintainer-followup
```

`switch devs` selecciona la base de integración; `pull --ff-only` actualiza sin crear un merge implícito y requiere upstream/remoto configurado; `switch -c` crea una rama desde ese commit. Para publicar esa rama manualmente, comprueba el remoto y ejecuta `git push -u origin docs/maintainer-followup`. No presupongas acceso ni publiques datos privados.

## Revisar y hacer commit

Working tree son los archivos actuales; staging es lo seleccionado para el siguiente commit; commit es una instantánea local, no una publicación.

```powershell
git status
git diff
git diff --stat
git diff --check
git diff --cached
```

`git diff` omite archivos nuevos sin seguimiento: ábrelos desde la lista de `status`. `--cached` muestra staging. Después de checks y revisión, este ejemplo añade únicamente un archivo documental real; selecciona los demás explícitamente según tu cambio:

```powershell
git add docs/maintenance.md
git status
git diff --cached
git commit -m "docs: clarify maintenance workflow"
```

Revisa contenido privado y cambios ajenos antes de confirmar. No uses `reset --hard` para limpiar trabajo que no entiendes. Publicar una rama o abrir PR con base `devs` es un paso manual posterior; explica problema, cambio y validación.

## Integrar un milestone

Una vez revisado y aprobado, con working tree limpio y la rama de ejemplo ya existente:

```powershell
git switch devs
git pull --ff-only
git merge --no-ff docs/maintainer-followup
```

La política manual solicitada usa `--no-ff` para conservar la genealogía de la rama incluso si sería posible fast-forward. Si hay conflictos, inspecciona cada archivo, resuelve y repite los checks antes de completar el merge; `git merge --abort` cancela un merge pendiente. No integres automáticamente en la rama estable: la promoción de `devs` a `master` pertenece a una versión aprobada.

## Tags y GitHub Release

Un tag identifica un commit; el artifact es el ZIP construido desde ese commit; una GitHub Release añade notas y adjuntos al tag. No son equivalentes ni se crean por cambiar `package.json`.

Sólo para una futura v0.4.0 aprobada, sobre el commit exacto validado y después de confirmar que el tag no existe:

```powershell
git tag -a v0.4.0 -m "DM Forge v0.4.0"
git push origin v0.4.0
```

No crees tag para esta revisión documental, builds parciales, gates fallidos o una versión distinta de la aprobada. Sigue [release-process.md](release-process.md). Los comandos de add/commit/merge/tag/push de esta guía son para el maintainer; no se ejecutan durante v0.3.6.
