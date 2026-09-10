from __future__ import annotations

from tools.pdf_import.anchors import plain


ABILITY_FIELDS = (
    "strength",
    "dexterity",
    "constitution",
    "intelligence",
    "wisdom",
    "charisma",
)

# Canonical aliases live in one place for the detector, geometry parser, text
# fallback, diagnostics, and tests.
MONSTER_ABILITY_LABELS = {
    "strength": ("str", "fue"),
    "dexterity": ("dex", "des"),
    "constitution": ("con",),
    "intelligence": ("int",),
    "wisdom": ("wis", "sab"),
    "charisma": ("cha", "car"),
}

ABILITY_SEQUENCES = {
    "ENGLISH": ("str", "dex", "con", "int", "wis", "cha"),
    "SPANISH": ("fue", "des", "con", "int", "sab", "car"),
}

MONSTER_FIELD_ANCHORS = {
    "armorClass": ("armor class", "clase de armadura"),
    "hitPoints": ("hit points", "puntos de golpe"),
    "speed": ("speed", "velocidad"),
    "savingThrows": ("saving throws", "tiradas de salvacion"),
    "skills": ("skills", "habilidades"),
    "damageVulnerabilities": (
        "damage vulnerability",
        "damage vulnerabilities",
        "vulnerabilidad a dano",
        "vulnerabilidades a dano",
        "vulnerabilidad al dano",
        "vulnerabilidades al dano",
    ),
    "damageResistances": (
        "damage resistance",
        "damage resistances",
        "resistencia a dano",
        "resistencias a dano",
        "resistencia al dano",
        "resistencias al dano",
    ),
    "damageImmunities": (
        "damage immunity",
        "damage immunities",
        "inmunidad a dano",
        "inmunidades a dano",
        "inmunidad al dano",
        "inmunidades al dano",
    ),
    "conditionImmunities": (
        "condition immunity",
        "condition immunities",
        "inmunidad a estados",
        "inmunidades a estados",
    ),
    "senses": ("senses", "sentidos"),
    "languages": ("languages", "idiomas"),
    "challengeRating": ("challenge", "desafio"),
    "proficiencyBonus": ("proficiency bonus", "bonificador por competencia"),
}

UNKNOWN_CHARACTER = "\ufffd"

MONSTER_SECTION_ANCHORS = {
    "actions": ("actions", "acciones"),
    "bonusActions": ("bonus actions", "acciones adicionales", "acciones bonus"),
    "reactions": ("reactions", "reacciones"),
    "legendaryActions": ("legendary actions", "acciones legendarias"),
    "lairActions": ("lair actions", "acciones de guarida", "acciones en guarida"),
    "regionalEffects": ("regional effects", "efectos regionales"),
}

SIZE_MAP = {
    "tiny": "Tiny",
    "small": "Small",
    "medium": "Medium",
    "large": "Large",
    "huge": "Huge",
    "gargantuan": "Gargantuan",
    "diminuto": "Tiny",
    "diminuta": "Tiny",
    "pequeno": "Small",
    "pequena": "Small",
    "mediano": "Medium",
    "mediana": "Medium",
    "grande": "Large",
    "enorme": "Huge",
    "gigantesco": "Gargantuan",
    "gigantesca": "Gargantuan",
}


def normalized_prefix_matches(value: str, anchor: str) -> bool:
    normalized = plain(value).strip()
    if len(normalized) < len(anchor):
        return False
    return all(
        left == right or left == UNKNOWN_CHARACTER for left, right in zip(normalized, anchor)
    )


def normalized_contains(value: str, anchor: str) -> bool:
    normalized = plain(value)
    return any(
        all(
            left == right or left == UNKNOWN_CHARACTER
            for left, right in zip(normalized[start:], anchor)
        )
        for start in range(max(0, len(normalized) - len(anchor) + 1))
    )


def normalized_equals(value: str, anchor: str) -> bool:
    normalized = plain(value).strip(" :")
    return len(normalized) == len(anchor) and all(
        left == right or left == UNKNOWN_CHARACTER for left, right in zip(normalized, anchor)
    )


def canonical_size_key(value: str) -> str | None:
    normalized = plain(value).strip(".,;:()")
    return next(
        (
            key
            for key in SIZE_MAP
            if len(normalized) == len(key)
            and all(
                left == right or left == UNKNOWN_CHARACTER
                for left, right in zip(normalized, key)
            )
        ),
        None,
    )


def is_identity_line(value: str) -> bool:
    """Recognize English size-first and Spanish type-first classifications."""

    before_comma, separator, _alignment = plain(value).partition(",")
    if not separator or not before_comma.strip():
        return False
    words = [word.strip(".,;:()") for word in before_comma.split()]
    return (
        bool(words)
        and len(words) <= 10
        and len(before_comma) <= 100
        and any(canonical_size_key(word) is not None for word in words)
    )


def starts_with_field(value: str, field: str) -> bool:
    return any(normalized_prefix_matches(value, anchor) for anchor in MONSTER_FIELD_ANCHORS[field])


def matching_field_anchor(value: str, field: str) -> str | None:
    return next(
        (
            anchor
            for anchor in MONSTER_FIELD_ANCHORS[field]
            if normalized_prefix_matches(value, anchor)
        ),
        None,
    )
