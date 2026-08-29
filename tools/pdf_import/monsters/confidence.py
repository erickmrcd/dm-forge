from __future__ import annotations

from typing import Any


WEIGHTS = {
    "Name": 0.08,
    "Classification": 0.10,
    "AC": 0.09,
    "HP": 0.11,
    "Speed": 0.07,
    "Ability Grid": 0.22,
    "CR": 0.11,
    "Traits": 0.06,
    "Actions": 0.09,
    "Structure": 0.07,
}


def score_candidate(
    monster: dict[str, Any],
    issues: list[dict[str, str]],
    detection_confidence: float,
    ocr_confidence: float | None,
) -> dict:
    diagnostics = monster.get("_parserDiagnostics", {})
    name_diagnostics = diagnostics.get("name", {}) if isinstance(diagnostics, dict) else {}
    ability_diagnostics = (
        diagnostics.get("abilityGrid", {}) if isinstance(diagnostics, dict) else {}
    )
    abilities_complete = all(
        isinstance(monster.get(field), int)
        for field in (
            "strength",
            "dexterity",
            "constitution",
            "intelligence",
            "wisdom",
            "charisma",
        )
    )
    hp_score = 0.0
    if isinstance(monster.get("hitPoints"), int):
        hp_score += 0.6
    if monster.get("hitDice"):
        hp_score += 0.4
    ability_score = (
        float(ability_diagnostics.get("confidence", 0))
        if isinstance(ability_diagnostics, dict) and ability_diagnostics
        else (0.82 if abilities_complete else 0.15)
    )
    field_scores = {
        "Name": float(name_diagnostics.get("confidence", 0))
        if isinstance(name_diagnostics, dict) and name_diagnostics
        else (0.65 if monster.get("name") else 0.0),
        "Classification": 1.0
        if monster.get("size") and monster.get("type") and monster.get("alignment")
        else 0.3,
        "AC": 1.0 if isinstance(monster.get("armorClass"), int) else 0.0,
        "HP": hp_score,
        "Speed": 1.0 if monster.get("speed") else 0.0,
        "Ability Grid": max(0.0, min(1.0, ability_score)),
        "CR": 1.0 if monster.get("challengeRating") else 0.0,
        "Traits": 1.0 if monster.get("traits") else 0.4,
        "Actions": 1.0 if monster.get("actions") else 0.25,
        "Structure": max(0.0, min(1.0, detection_confidence)),
    }
    overall = sum(field_scores[field] * weight for field, weight in WEIGHTS.items())
    if ocr_confidence is not None:
        overall *= 0.75 + max(0.0, min(1.0, ocr_confidence)) * 0.25
    invalid_count = sum(item["severity"] == "INVALID" for item in issues)
    warning_count = sum(item["severity"] == "WARNING" for item in issues)
    overall -= min(0.5, invalid_count * 0.12 + warning_count * 0.035)
    overall = round(max(0.0, min(1.0, overall)), 4)
    level = (
        "HIGH"
        if overall >= 0.90 and invalid_count == 0
        else "MEDIUM"
        if overall >= 0.70
        else "LOW"
    )
    return {"overall": overall, "level": level, "fields": field_scores}
