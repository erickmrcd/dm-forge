from __future__ import annotations

import unicodedata


def plain(value: str) -> str:
    return "".join(
        character
        for character in unicodedata.normalize("NFKD", value.lower())
        if not unicodedata.combining(character)
    )


SPELL_FIELD_ANCHORS = {
    "castingTime": ("casting time", "tiempo de lanzamiento", "tiempo de lanzado"),
    "range": ("range", "alcance"),
    "components": ("components", "componentes"),
    "duration": ("duration", "duracion"),
    "higherLevels": (
        "at higher levels",
        "at higher level",
        "a niveles superiores",
        "a nivel superior",
        "en niveles superiores",
    ),
    "classes": ("classes", "class", "clases", "clase"),
}

SPELL_SCHOOLS = {
    "abjuration": "ABJURATION",
    "abjuracion": "ABJURATION",
    "conjuration": "CONJURATION",
    "conjuracion": "CONJURATION",
    "divination": "DIVINATION",
    "adivinacion": "DIVINATION",
    "enchantment": "ENCHANTMENT",
    "encantamiento": "ENCHANTMENT",
    "evocation": "EVOCATION",
    "evocacion": "EVOCATION",
    "illusion": "ILLUSION",
    "ilusion": "ILLUSION",
    "necromancy": "NECROMANCY",
    "nigromancia": "NECROMANCY",
    "transmutation": "TRANSMUTATION",
    "transmutacion": "TRANSMUTATION",
}

MAGIC_ITEM_CATEGORIES = {
    "armor": "ARMOR",
    "armadura": "ARMOR",
    "potion": "POTION",
    "pocion": "POTION",
    "ring": "RING",
    "anillo": "RING",
    "rod": "ROD",
    "vara": "ROD",
    "scroll": "SCROLL",
    "pergamino": "SCROLL",
    "staff": "STAFF",
    "baston": "STAFF",
    "wand": "WAND",
    "varita": "WAND",
    "weapon": "WEAPON",
    "arma": "WEAPON",
    "wondrous item": "WONDROUS_ITEM",
    "objeto maravilloso": "WONDROUS_ITEM",
    "objeto prodigioso": "WONDROUS_ITEM",
}

MAGIC_ITEM_RARITIES = {
    "common": "COMMON",
    "comun": "COMMON",
    "uncommon": "UNCOMMON",
    "poco comun": "UNCOMMON",
    "rare": "RARE",
    "raro": "RARE",
    "rara": "RARE",
    "very rare": "VERY_RARE",
    "muy raro": "VERY_RARE",
    "muy rara": "VERY_RARE",
    "legendary": "LEGENDARY",
    "legendario": "LEGENDARY",
    "legendaria": "LEGENDARY",
    "artifact": "ARTIFACT",
    "artefacto": "ARTIFACT",
    "varies": "VARIES",
    "variable": "VARIES",
    "varia": "VARIES",
}

ATTUNEMENT_ANCHORS = (
    "requires attunement",
    "require attunement",
    "requiere vinculacion",
    "requiere sintonizacion",
    "requiere armonizacion",
)

# Character-option vocabulary is centralized here so detectors and parsers use the
# same English/Spanish normalization rules.
CLASS_SECTION_ANCHORS = {
    "hitPoints": ("hit points", "puntos de golpe"),
    "hitDice": ("hit dice", "hit die", "dados de golpe", "dado de golpe"),
    "proficiencies": ("proficiencies", "proficiency", "competencias", "competencia"),
    "equipment": ("equipment", "starting equipment", "equipo", "equipo inicial"),
    "features": ("class features", "features", "rasgos de clase", "rasgos"),
    "primaryAbility": ("primary ability", "primary abilities", "aptitud principal", "caracteristica principal"),
    "savingThrows": ("saving throws", "saving throw proficiencies", "tiradas de salvacion", "salvaciones"),
    "armor": ("armor", "armour", "armadura", "armaduras"),
    "weapons": ("weapons", "weapon", "armas", "arma"),
    "tools": ("tools", "tool", "herramientas", "herramienta"),
    "skills": ("skills", "skill", "habilidades", "habilidad"),
}

CLASS_TABLE_ANCHORS = {
    "level": ("level", "lvl", "nivel"),
    "proficiencyBonus": ("proficiency bonus", "prof. bonus", "pb", "bonificador de competencia", "bc"),
    "features": ("features", "class features", "rasgos", "rasgos de clase"),
}

SUBCLASS_ANCHORS = (
    "subclass",
    "subclass option",
    "archetype",
    "path of",
    "circle of",
    "school of",
    "tradition",
    "subclase",
    "opcion de subclase",
    "arquetipo",
    "senda de",
    "circulo de",
    "tradicion",
)

FEAT_FIELD_ANCHORS = {
    "prerequisite": ("prerequisite", "prerequisites", "prerrequisito", "prerrequisitos"),
    "repeatable": ("repeatable", "repeatable feat", "repetible", "dote repetible"),
}


def starts_with_anchor(value: str, anchors: tuple[str, ...]) -> bool:
    normalized = plain(value).strip()
    return any(normalized.startswith(anchor) for anchor in anchors)

