# Checklist manual de una release futura

v0.3.6 sólo documenta. No produce ejecutable, instalador, tag ni release pública. El próximo empaquetado formal se reserva para **v0.4.0**; el número actual del código sigue siendo `0.3.0`.

## Preparar

- [ ] Rama y commit aprobados; working tree limpio; cambios integrados según [Git](git-workflow.md).
- [ ] Alcance real confirmado, versión decidida por el propietario y `package.json` actualizado en la tarea de release.
- [ ] Changelog mueve únicamente cambios terminados de `[Unreleased]` a la versión publicada; roadmap refleja pendientes reales.
- [ ] Versión de UI (`src/lib/version.ts`), launcher y `VERSION` coherentes con package.json.
- [ ] Licencias y avisos revisados; resuelto el gate de PyMuPDF que ya registra [distribución](distribution.md).

## Validar código

- [ ] `pnpm pdf:check` pasa con los tres idiomas.
- [ ] `pnpm lint` y `pnpm test` pasan; PostgreSQL de prueba preparado, sin datos reales.
- [ ] `pnpm pdf:test` pasa; OCR ejecutado, sin confundir skips con éxito.
- [ ] `pnpm build` pasa; documentación y enlaces revisados.

## Construir y probar

- [ ] Herramientas exactas del manifiesto disponibles.
- [ ] `pnpm dist:windows` construye la carpeta completa siguiendo [el flujo detallado](distribution.md).
- [ ] `pnpm dist:check`, `pnpm runtime:check`, `pnpm dist:smoke` pasan.
- [ ] Inspección manual de contenido: sin `.env`, PDFs, DB, logs privados, secretos, `.git` ni storage privado.
- [ ] [Smoke manual](testing.md) completo, incluida subida grande en runtime empaquetado.
- [ ] Windows Sandbox o VM x64 limpia, sin Node/pnpm/Python/PostgreSQL/Tesseract/Docker instalados y sin red: primer/segundo arranque, OCR, persistencia y parada verificados.
- [ ] Tamaño, versión, Windows probado y resultado registrados. Decisión de firma documentada.

## Integrar y publicar manualmente

- [ ] Revisar diff/staging, hacer commit e integrar con `--no-ff` cuando corresponda; ningún cambio sin validar entra después del artifact.
- [ ] Verificar que el artifact corresponde al commit definitivo. Si cambia código/configuración, reconstruir y repetir gates.
- [ ] Crear tag anotado de la versión aprobada sobre ese commit (véase [Git](git-workflow.md)).
- [ ] Comprimir carpeta completa y obtener SHA-256 con los comandos de [distribución](distribution.md).
- [ ] Crear GitHub Release manual apuntando al mismo tag y adjuntar ZIP y checksum.
- [ ] Notas: cambios reales, requisitos, uso de `DMForge.exe`, parada con `Q`, ubicación de datos, limitaciones y resultados del gate limpio.
- [ ] Descargar adjuntos publicados, verificar hash y arranque.

No hay automatización de GitHub release en el repositorio. Una prerelease tampoco permite omitir los gates de privacidad, licencias o funcionamiento. Nunca publiques un EXE aislado: necesita los directorios acompañantes.
