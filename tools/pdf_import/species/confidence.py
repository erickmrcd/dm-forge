from __future__ import annotations


def score_species(data: dict, issues: list[dict], detection_confidence: float, ocr_confidence: float | None) -> dict:
    if data.get("candidateKind") == "VARIANT":
        variant = data.get("variant") or {}
        fields = {
            "name": 1.0 if variant.get("name") else 0.0,
            "parentSpeciesName": 0.96 if data.get("parentSpeciesName") else 0.25,
            "traits": 0.92 if variant.get("traits") else 0.25,
        }
    else:
        fields = {
            "name": 1.0 if data.get("name") else 0.0,
            "size": 0.95 if data.get("size") or data.get("sizeOptions") else 0.35,
            "speed": 0.96 if data.get("speed") else 0.3,
            "languages": 0.9 if data.get("languages") or data.get("languageChoiceCount") else 0.4,
            "traits": 0.94 if data.get("traits") else 0.25,
            "variants": 0.92 if data.get("variants") else 0.75,
        }
    overall = sum(fields.values()) / len(fields)
    overall = overall * 0.72 + detection_confidence * 0.18 + (ocr_confidence if ocr_confidence is not None else 1.0) * 0.10
    if any(issue["severity"] == "INVALID" for issue in issues):
        overall = min(overall, 0.69)
    elif issues:
        overall = min(overall, 0.89)
    overall = round(max(0.0, min(1.0, overall)), 4)
    return {"fields": fields, "overall": overall, "level": "HIGH" if overall >= 0.9 else "MEDIUM" if overall >= 0.72 else "LOW"}
