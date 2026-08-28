from __future__ import annotations


def score_character_option(data: dict, issues: list[dict], detection_confidence: float, ocr_confidence: float | None) -> dict:
    if data.get("candidateKind") == "SUBCLASS":
        subclass = data.get("subclass") or {}
        fields = {
            "name": 1.0 if subclass.get("name") else 0.0,
            "parentClassName": 0.96 if data.get("parentClassName") else 0.3,
            "features": 0.9 if subclass.get("features") else 0.25,
        }
    else:
        fields = {
            "name": 1.0 if data.get("name") else 0.0,
            "hitDie": 0.99 if data.get("hitDie") in (6, 8, 10, 12) else 0.0,
            "savingThrows": 0.95 if data.get("savingThrowProficiencies") else 0.4,
            "proficiencies": 0.9 if any(data.get(key) for key in ("armorProficiencies", "weaponProficiencies", "toolProficiencies")) else 0.35,
            "progression": 0.95 if data.get("progression") else 0.25,
            "features": 0.9 if data.get("features") else 0.3,
        }
    overall = sum(fields.values()) / len(fields)
    overall = overall * 0.72 + detection_confidence * 0.18 + (ocr_confidence if ocr_confidence is not None else 1.0) * 0.10
    if any(issue["severity"] == "INVALID" for issue in issues):
        overall = min(overall, 0.69)
    elif issues:
        overall = min(overall, 0.89)
    overall = round(max(0.0, min(1.0, overall)), 4)
    return {"fields": fields, "overall": overall, "level": "HIGH" if overall >= 0.9 else "MEDIUM" if overall >= 0.72 else "LOW"}
