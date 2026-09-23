from __future__ import annotations

import unicodedata

from tools.pdf_import.normalization import normalize_token


def plain(value: str) -> str:
    return "".join(
        character
        for character in unicodedata.normalize("NFKD", normalize_token(value).lower())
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
    "proficiencyBonus": (
        "proficiency bonus",
        "prof. bonus",
        "pb",
        "bonificador de competencia",
        "competencia",
        "bc",
    ),
    "features": ("features", "class features", "rasgos", "rasgos de clase"),
}

SUBCLASS_ANCHORS = (
    "subclass",
    "subclass option",
    "subclasses",
    "specialist",
    "specialists",
    "specialization",
    "specializations",
    "archetype",
    "path of",
    "circle of",
    "school of",
    "tradition",
    "subclase",
    "subclases",
    "especialista",
    "especialistas",
    "especializacion",
    "especializaciones",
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

SPECIES_ENTITY_ANCHORS = ("species", "especie", "race", "raza")

SPECIES_FIELD_ANCHORS = {
    "age": ("age", "edad"),
    "alignment": ("alignment", "alineamiento"),
    "size": ("size", "tamano"),
    "speed": ("speed", "velocidad"),
    "languages": ("languages", "language", "idiomas", "idioma"),
    "creatureType": ("creature type", "tipo de criatura"),
    "abilityScores": (
        "ability score increase",
        "ability score increases",
        "ability scores",
        "aumento de caracteristica",
        "aumentos de caracteristica",
        "puntuaciones de caracteristica",
    ),
    "traits": (
        "species traits",
        "racial traits",
        "race traits",
        "traits",
        "rasgos de especie",
        "rasgos raciales",
        "rasgos",
    ),
}

SPECIES_VARIANT_ANCHORS = {
    "SUBRACE": ("subrace", "subraza"),
    "VARIANT": ("variant", "variante"),
    "LINEAGE": ("lineage", "linaje"),
    "OTHER": ("heritage", "herencia"),
}

BACKGROUND_ENTITY_ANCHORS = ("background", "trasfondo")

BACKGROUND_FIELD_ANCHORS = {
    "skills": (
        "skill proficiencies",
        "skill proficiency",
        "competencias con habilidades",
        "competencia con habilidades",
    ),
    "tools": (
        "tool proficiencies",
        "tool proficiency",
        "competencias con herramientas",
        "competencia con herramientas",
    ),
    "languages": ("languages", "language", "idiomas", "idioma"),
    "equipment": ("equipment", "equipo"),
    "feature": ("feature", "features", "rasgo", "rasgos"),
    "suggestedCharacteristics": (
        "suggested characteristics",
        "caracteristicas sugeridas",
    ),
    "abilityScores": (
        "ability scores",
        "ability score options",
        "puntuaciones de caracteristica",
        "opciones de caracteristica",
    ),
    "originFeat": ("origin feat", "dote de origen"),
}

BACKGROUND_TABLE_ANCHORS = {
    "PERSONALITY_TRAIT": ("personality traits", "rasgos de personalidad"),
    "IDEAL": ("ideals", "ideal", "ideales"),
    "BOND": ("bonds", "bond", "vinculos", "vinculo"),
    "FLAW": ("flaws", "flaw", "defectos", "defecto"),
}


def starts_with_anchor(value: str, anchors: tuple[str, ...]) -> bool:
    normalized = plain(value).strip()
    return any(normalized.startswith(anchor) for anchor in anchors)

