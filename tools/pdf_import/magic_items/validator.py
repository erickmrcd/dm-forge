from __future__ import annotations


CATEGORIES = {"ARMOR", "POTION", "RING", "ROD", "SCROLL", "STAFF", "WAND", "WEAPON", "WONDROUS_ITEM", "OTHER"}
RARITIES = {"COMMON", "UNCOMMON", "RARE", "VERY_RARE", "LEGENDARY", "ARTIFACT", "VARIES", "UNKNOWN"}


def validate_magic_item(data: dict) -> list[dict]:
    issues: list[dict] = []

    def add(severity: str, field: str, code: str, message: str) -> None:
        issues.append({"severity": severity, "field": field, "code": code, "message": message})

    if not data.get("name"):
        add("INVALID", "name", "REQUIRED", "Magic item name is required.")
    if data.get("category") not in CATEGORIES:
        add("INVALID", "category", "UNKNOWN_CATEGORY", "Magic item category was not recognized.")
    elif data.get("category") == "OTHER":
        add("WARNING", "category", "GENERIC_CATEGORY", "The item category needs review.")
    if data.get("rarity") not in RARITIES:
        add("INVALID", "rarity", "INVALID_RARITY", "Magic item rarity is invalid.")
    elif data.get("rarity") == "UNKNOWN":
        add("WARNING", "rarity", "UNKNOWN_RARITY", "The rarity was not recognized.")
    if not data.get("description"):
        add("INVALID", "description", "REQUIRED", "Magic item description is required.")
    return issues

