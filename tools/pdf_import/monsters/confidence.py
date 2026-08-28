from __future__ import annotations

from typing import Any


WEIGHTS = {
    "name": 0.08,
    "armorClass": 0.10,
    "hitPoints": 0.10,
    "hitDice": 0.07,
    "abilities": 0.18,
    "challengeRating": 0.12,
    "identity": 0.10,
    "speed": 0.07,
    "actions": 0.10,
    "structure": 0.08,
}


def score_candidate(
    monster: dict[str, Any],
    issues: list[dict[str, str]],
    detection_confidence: float,
    ocr_confidence: float | None,
) -> dict:
    abilities = all(
        isinstance(monster.get(field), int)
        for field in ("strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma")
    )
    field_scores = {
        "name": 1.0 if monster.get("name") else 0.0,
        "armorClass": 1.0 if isinstance(monster.get("armorClass"), int) else 0.0,
        "hitPoints": 1.0 if isinstance(monster.get("hitPoints"), int) else 0.0,
        "hitDice": 1.0 if monster.get("hitDice") else 0.0,
        "abilities": 1.0 if abilities else 0.25,
        "challengeRating": 1.0 if monster.get("challengeRating") else 0.0,
        "identity": 1.0 if monster.get("size") and monster.get("type") and monster.get("alignment") else 0.3,
        "speed": 1.0 if monster.get("speed") else 0.0,
        "actions": 1.0 if monster.get("actions") else 0.25,
        "structure": max(0.0, min(1.0, detection_confidence)),
    }
    overall = sum(field_scores[field] * weight for field, weight in WEIGHTS.items())
    if ocr_confidence is not None:
        overall *= 0.75 + max(0.0, min(1.0, ocr_confidence)) * 0.25
    invalid_count = sum(item["severity"] == "INVALID" for item in issues)
    warning_count = sum(item["severity"] == "WARNING" for item in issues)
    overall -= min(0.5, invalid_count * 0.12 + warning_count * 0.035)
    overall = round(max(0.0, min(1.0, overall)), 4)
    level = "HIGH" if overall >= 0.90 and invalid_count == 0 else "MEDIUM" if overall >= 0.70 else "LOW"
    return {"overall": overall, "level": level, "fields": field_scores}
