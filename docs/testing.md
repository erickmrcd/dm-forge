# Pruebas y verificación manual

## Preparación

Usa una base de desarrollo migrada, nunca datos del usuario. Las integraciones cargan `.env` y/o leen `DATABASE_URL`, crean registros y limpian los que controlan; algunas pruebas actualizan el subconjunto SRD. Instala dependencias y prepara PostgreSQL siguiendo [desarrollo](desarrollo.md). No hay script de documentación ni un proyecto E2E separado.

Para una validación aislada, crea una base vacía o un clúster PostgreSQL temporal dedicado y configura `DATABASE_URL` en la terminal antes de ejecutar Prisma o Vitest; esta variable prevalece sobre `.env`. Usa `PRIVATE_STORAGE_PATH` en otro directorio temporal privado y aplica exclusivamente `pnpm exec prisma migrate deploy` seguido de `pnpm db:generate`. Verifica host, puerto y nombre de base: no reutilices la configuración del usuario empaquetado ni ejecutes `db:reset` para preparar las pruebas. Detén únicamente el clúster que hayas creado al finalizar. La prueba HTTP configura además su propio almacenamiento temporal.

| Categoría real                  | Ubicación / comando                                                                                                                      | Dependencias y alcance                                                                          |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Unitarias TypeScript            | `pnpm exec vitest run tests/monster-domain.test.ts tests/runtime-paths.test.ts tests/pdf-import.test.ts tests/import-validation.test.ts` | Dominio, paths, políticas, schemas y validación                                                 |
| Integración PostgreSQL          | `tests/*.integration.test.ts`, dentro de `pnpm test`                                                                                     | Jerarquías, SRD, búsqueda, candidatos, transacciones y procedencia                              |
| HTTP real                       | `pnpm exec vitest run tests/pdf-upload-http.integration.test.ts`                                                                         | Arranca Next; DB, disco temporal y worker; PDF sintético de 256 MiB                             |
| Pipeline / fixtures / regresión | `pnpm pdf:test`                                                                                                                          | `unittest` en `tools/pdf_import/tests`; PDF nativo, layout, normalización, tablas y adaptadores |
| OCR real                        | `python -m unittest tools.pdf_import.tests.test_tesseract_integration -v`                                                                | Tesseract e idiomas; puede reportar SKIPPED si faltan                                           |
| Diagnóstico PDF                 | `pnpm pdf:check`                                                                                                                         | Entorno Python del PATH; no es un test de DB ni end-to-end                                      |
| Smoke portable                  | `pnpm dist:smoke`                                                                                                                        | Artefacto existente; primer/segundo arranque, persistencia y PDF nativo/escaneado               |

`pnpm test` ejecuta Vitest, **no** la batería Python. Un resultado con OCR omitido no acredita OCR operativo. Activa el venv o invoca su Python explícito para `pdf:test`; `PDF_WORKER_PYTHON` no cambia estos scripts. La prueba HTTP crea y elimina fixtures en el directorio temporal del sistema; evita ejecutar simultáneamente `pnpm build` y esta prueba, porque ambas utilizan `.next`.

Validación de la aplicación y del pipeline v0.3.11:

```powershell
pnpm pdf:check
pnpm pdf:test
pnpm lint
pnpm test
pnpm build
```

Para formato usa `pnpm format:check` (puede señalar deuda previa fuera de los archivos modificados). ESLint usa cero avisos permitidos. `pnpm build` genera `.next/standalone`; no crea EXE, installer ni release. No ejecutes empaquetado para v0.3.7. Los checks de distribución y Windows limpio se explican en [distribución](distribution.md).

Las regresiones Markdown verifican extracción nativa y fallback OCR, documentos vacíos, páginas fallidas y multipágina; encabezados, párrafos, listas/tablas y caracteres especiales; trazabilidad; detección de uno o varios monstruos, contenido inválido/parcial; reparseo sin abrir el PDF ni ejecutar OCR; y compatibilidad de documentos antiguos sin Markdown. Para v0.3.11 cubren además raíces ATX 1–6, nombres no predefinidos, PNJ con/sin stat block, dos entidades en una región, continuidad antes de una entidad nueva, tablas de características partidas, campos encabezado→valor, secciones de acciones y spellcasting, falsos positivos de tablas/objetos/vehículos/trampas, diagnósticos debug-only y el límite de seis páginas. La reutilización de geometría también debe rechazar pistas cuyo texto ya no coincide con el documento. La metadata documental debe seguir disponible si falla después el parser.

## Política de fixtures

Nunca uses contenido comercial o privado como fixture, snapshot o seed. Reproduce el **patrón**, con nombres, prosa y valores ficticios: documento real → patrón mínimo → fixture sintético → regresión que falla → corrección → prueba que pasa. La fábrica Python vive en `tools/pdf_import/tests/fixture_factory.py`; los tests TypeScript crean datos y documentos sintéticos en sus propios módulos. No hay que crear un directorio global de fixtures duplicado.

Conserva sólo datos originales o legalmente redistribuibles. No copies `rawText`, páginas, OCR ni imágenes debug del manual al test. Registra el tipo de layout/error sin identificar contenido privado. Véase [mantenimiento](maintenance.md).

## Smoke manual

Usa una base y documentos ficticios de prueba. Registra versión, modo, resultado y error sin contenido privado.

- [ ] Arranca la aplicación; `/api/health` responde sano y el compendio abre.
- [ ] Crea campaña → aventura → capítulo → escena; cambia orden y vuelve a abrir.
- [ ] Crea PNJ, encuentro y puzle y verifica relaciones desde una escena.
- [ ] Importa SRD en desarrollo; busca y abre un registro.
- [ ] Sube PDF pequeño nativo y comprueba progreso, trabajo y candidato.
- [ ] Abre View Markdown: revisa encabezados, contenido y marcadores de página frente al PDF ficticio; confirma almacenamiento privado y estado de extracción.
- [ ] Usa un PDF ficticio con varios monstruos y comprueba que el libro completo genera candidatos con libro/páginas correctos y pasa a Review.
- [ ] Sube PDF escaneado ficticio; verifica OCR e idioma en Technical details.
- [ ] En un PDF híbrido verifica que sólo las páginas sin texto utilizable ejecutaron OCR.
- [ ] Prueba una extracción parcial con una página fallida: conserva las páginas útiles y muestra el diagnóstico; un documento sin texto útil queda fallido.
- [ ] Sube PDF grande sintético menor que el límite configurado; web y salud siguen disponibles.
- [ ] Cancela una subida y verifica ausencia de documento incompleto; rechaza un archivo inválido y uno que exceda el límite.
- [ ] Revisa candidato: nombre, habilidades, tablas, páginas y confianza frente a validación.
- [ ] Guarda una corrección, recarga y confirma que persiste; un `ERROR` bloquea aprobación.
- [ ] Importa candidato válido y comprueba procedencia; revisa duplicados del mismo ruleset.
- [ ] Prueba Retry/Reprocess en un trabajo fallido de prueba; conserva el trabajo anterior.
- [ ] Detecta de nuevo desde Markdown existente: aparece un trabajo nuevo y candidatos sin volver a extraer el PDF ni ejecutar OCR; conserva el Markdown anterior y las entidades ya importadas.
- [ ] Abre un documento antiguo sin Markdown: sigue disponible el PDF y sus importaciones; regenerar o reutilizar extracción antigua crea el documento Markdown.
- [ ] Detén correctamente, arranca y confirma campaña, correcciones y PDF.

La comprobación manual complementa las pruebas automáticas; no afirmes que pasó si sólo se ejecutó Vitest. Para el portable añade los gates de [release](release-process.md).
