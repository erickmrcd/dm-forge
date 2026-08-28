from __future__ import annotations

from collections import defaultdict


def rows_by_geometry(fragments: list[dict]) -> list[tuple[int, list[dict]]]:
    """Group source fragments into stable, page-local table rows.

    Class progression and Background characteristic tables deliberately share this
    coordinate-aware primitive. Parsers remain responsible for interpreting their
    own headers and cell values.
    """

    by_page: dict[int, list[dict]] = defaultdict(list)
    for fragment in fragments:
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
                    if abs(float(row[0].get("y", 0)) - float(item.get("y", 0)))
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
