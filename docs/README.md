# Documentación de DM Forge

## Usuario

[Uso y operación](uso.md): abrir una carpeta portable ya preparada, organizar campañas, revisar importaciones y localizar datos. No necesitas herramientas de desarrollo para utilizar el distribuible.

## Maintainer / developer

Todos los procedimientos parten de la raíz del checkout salvo indicación expresa. v0.3.7 introduce Markdown como documento intermedio de la biblioteca privada; consulta [importación PDF](pdf-import.md) para generar, inspeccionar y reparsear. Los comandos de publicación son instrucciones manuales para una futura versión; estos milestones conservan la versión de aplicación 0.3.0 y el próximo empaquetado formal se reserva para v0.4.0.

| Quiero…                                    | Guía                                                   |
| ------------------------------------------ | ------------------------------------------------------ |
| Preparar un clon y arrancar componentes    | [Desarrollo](desarrollo.md)                            |
| Entender capas y procesos                  | [Arquitectura](architecture.md)                        |
| Entender relaciones y propiedad            | [Modelo de dominio](domain-model.md)                   |
| Configurar PostgreSQL o cambiar Prisma     | [Base de datos](database.md)                           |
| Diagnosticar extracción, OCR y Review      | [Importación PDF](pdf-import.md)                       |
| Ejecutar pruebas y smoke manual            | [Testing](testing.md)                                  |
| Resolver un fallo operativo                | [Troubleshooting](troubleshooting.md)                  |
| Gestionar TODOs y conservar datos          | [Mantenimiento](maintenance.md)                        |
| Crear ramas, revisar, hacer commit o merge | [Git](git-workflow.md)                                 |
| Construir y verificar el portable          | [Distribución](distribution.md)                        |
| Preparar una publicación manual            | [Release](release-process.md)                          |
| Consultar planificación e historial        | [Roadmap](../ROADMAP.md), [changelog](../CHANGELOG.md) |

Contratos específicos del compendio: [SRD](srd-compendium.md), [conjuros](spell-compendium.md), [objetos mágicos](magic-item-compendium.md), [clases](class-compendium.md), [dotes](feat-compendium.md), [especies](species-compendium.md) y [trasfondos](background-compendium.md).
