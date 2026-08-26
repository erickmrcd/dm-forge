# Domain model

```text
Campaign 1 ── * Adventure 1 ── * Chapter 1 ── * Scene
    │              │                                │
    │              ├── * Encounter * ───────────────┤
    │              │       │                        │
    │              │       └── * EncounterMonster * ── 1 Monster
    │              │                                │
    │              └── * Puzzle 1 ── * PuzzleClue   │
    │                      * ────────────────────────┘
    │
    └── * Npc * ──────────────────────────────────── Scene
```

## Campaign structure

A `Campaign` is the top-level container. It owns reusable `Npc` records and contains one or more `Adventure` records. An `Adventure` has a lifecycle status and optional recommended level range. Ordered `Chapter` records contain ordered `Scene` records.

The database enforces unique order numbers within each adventure's chapters and within each chapter's scenes. The UI swaps scene positions with up/down controls.

## Reusable knowledge

An `Npc` belongs to one campaign and may appear in many scenes. The optional combat fields let a social NPC remain lightweight.

A `Monster` is global rather than campaign-owned, making its statblock reusable. Fixed numeric values are columns. Variable named entries—traits, actions, bonus actions, reactions, and legendary actions—are JSON arrays shaped as `{ name, description }`. Saves and skills are JSON maps; immunity and resistance lists use PostgreSQL string arrays.

## Encounters and puzzles

An `Encounter` belongs to an adventure and may be linked to many scenes. `EncounterMonster` is the explicit join entity holding quantity and participant notes. Its monster foreign key is restricted on delete so a referenced statblock cannot disappear accidentally.

A `Puzzle` belongs to an adventure and may be linked to many scenes. Its clues are ordered `PuzzleClue` records with optional skill/DC and an explicit visibility enum (`OBVIOUS`, `DISCOVERABLE`, or `HIDDEN`). Failure, partial-success, and success outcomes are separate fields. Narrative effects on encounters are documented in notes and intentionally not automated.

## Cascades

Deleting a parent removes records it exclusively owns: Campaign → Adventure/Npc, Adventure → Chapter/Encounter/Puzzle, Chapter → Scene, Encounter → EncounterMonster, and Puzzle → PuzzleClue. Many-to-many link rows are removed automatically without deleting the reusable linked records.
