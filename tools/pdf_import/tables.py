from __future__ import annotations

from collections import defaultdict


def _table_cells(fragments: list[dict]) -> list[dict]:
    cells: list[dict] = []
    for fragment in fragments:
        nested = fragment.get("items")
        if isinstance(nested, list) and nested:
            cells.extend(
                {
                    **item,
                    "pageNumber": fragment["pageNumber"],
                    "readingOrder": fragment.get("readingOrder", 0),
                    "regionRole": fragment.get("regionRole", "MAIN"),
                }
                for item in nested
                if item.get("text", "").strip()
            )
        else:
            cells.append(fragment)
    return cells


def rows_by_geometry(fragments: list[dict]) -> list[tuple[int, list[dict]]]:
    """Group source fragments into stable, page-local table rows.

    Class progression and Background characteristic tables deliberately share this
    coordinate-aware primitive. Parsers remain responsible for interpreting their
    own headers and cell values.
    """

    by_page: dict[int, list[dict]] = defaultdict(list)
    for fragment in _table_cells(fragments):
        by_page[int(fragment["pageNumber"])].append(fragment)
    rows: list[tuple[int, list[dict]]] = []
    for page, items in sorted(by_page.items()):
        groups: list[list[dict]] = []
        for item in sorted(items, key=lambda value: (value.get("y", 0), value.get("x", 0))):
            tolerance = max(3.0, float(item.get("height", 0)) * 0.55)
            group = next(
                (
                    row
                    for row in reversed(groups[-3:])
                    if abs(
                        (
                            float(row[0].get("y", 0))
                            + float(row[0].get("height", 0)) / 2
                        )
                        - (float(item.get("y", 0)) + float(item.get("height", 0)) / 2)
                    )
                    <= tolerance
                ),
                None,
            )
            if group is None:
                groups.append([item])
            else:
                group.append(item)
        rows.extend(
            (page, sorted(row, key=lambda value: value.get("x", 0))) for row in groups
        )
    return rows
