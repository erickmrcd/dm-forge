from __future__ import annotations

import re
from typing import Any


DICE_PATTERN = re.compile(r"^\d+d\d+(?:\s*[+-]\s*\d+)?$", re.IGNORECASE)
VALID_CHALLENGE_RATINGS = {"0", "1/8", "1/4", "1/2", *(str(value) for value in range(1, 31))}
ABILITY_FIELDS = ("strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma")


def issue(severity: str, field: str, code: str, message: str) -> dict[str, str]:
    return {"severity": severity, "field": field, "code": code, "message": message}


def validate_dice_expression(value: str) -> list[dict[str, str]]:
    if DICE_PATTERN.fullmatch(value.strip()):
        return []
    suspect = bool(re.search(r"(?:^|\W)l+d\d|d[BIl](?:\W|$)", value, re.IGNORECASE))
    return [
        issue(
            "INVALID" if not suspect else "WARNING",
            "hitDice",
            "SUSPECT_OCR_DICE" if suspect else "INVALID_DICE",
            f"The dice expression looks {'like a possible OCR error' if suspect else 'invalid'}: {value or '(missing)'}. It was not corrected automatically.",
        )
    ]


def validate_monster(monster: dict[str, Any]) -> list[dict[str, str]]:
    issues: list[dict[str, str]] = []
    for field in ("name", "size", "type", "alignment", "speed"):
        if not monster.get(field):
            issues.append(issue("INVALID", field, "REQUIRED", f"{field} is required."))

    for field in ABILITY_FIELDS:
        score = monster.get(field)
        if score is None:
            issues.append(issue("INVALID", field, "MISSING_ABILITY", f"{field} was not detected."))
        elif not isinstance(score, int) or score < 1 or score > 30:
            issues.append(
                issue("WARNING", field, "ABILITY_OUT_OF_RANGE", f"{field} is outside the expected 1-30 range; found {score}. Review it before import.")
            )

    armor_class = monster.get("armorClass")
    if not isinstance(armor_class, int) or armor_class <= 0:
        issues.append(issue("INVALID", "armorClass", "INVALID_AC", "Armor Class must be positive."))
    elif armor_class < 5 or armor_class > 30:
        issues.append(issue("WARNING", "armorClass", "UNUSUAL_AC", f"Armor Class {armor_class} is unusual."))

    hit_points = monster.get("hitPoints")
    if not isinstance(hit_points, int) or hit_points <= 0:
        issues.append(issue("INVALID", "hitPoints", "INVALID_HP", "Hit Points must be positive."))
    elif hit_points > 1000:
        issues.append(issue("WARNING", "hitPoints", "UNUSUAL_HP", f"Hit Points {hit_points} is unusual."))

    issues.extend(validate_dice_expression(str(monster.get("hitDice") or "")))

    challenge = str(monster.get("challengeRating") or "")
    if challenge not in VALID_CHALLENGE_RATINGS:
        issues.append(issue("INVALID", "challengeRating", "INVALID_CR", f"Unsupported Challenge Rating: {challenge or '(missing)'}."))

    if not monster.get("actions"):
        issues.append(issue("WARNING", "actions", "NO_ACTIONS", "No actions were detected."))

    descriptive_text = " ".join(
        entry.get("description", "")
        for field in ("traits", "actions", "bonusActions", "reactions", "legendaryActions")
        for entry in monster.get(field, [])
        if isinstance(entry, dict)
    )
    for dc in (
        int(value)
        for value in re.findall(r"\b(?:DC|CD)\s*(\d+)\b", descriptive_text, re.I)
    ):
        if dc < 5 or dc > 30:
            issues.append(issue("WARNING", "entries", "UNUSUAL_DC", f"Detected an unusual save DC: {dc}."))
    for bonus in (int(value) for value in re.findall(r"([+-]\d+)\s+to hit", descriptive_text, re.I)):
        if bonus < -5 or bonus > 20:
            issues.append(issue("WARNING", "entries", "UNUSUAL_ATTACK_BONUS", f"Detected an unusual attack bonus: {bonus:+d}."))
    return issues
