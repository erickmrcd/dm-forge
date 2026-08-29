from __future__ import annotations

from io import BytesIO
from pathlib import Path


ASH_CAVERN_STALKER = """ASH CAVERN STALKER
Medium monstrosity, neutral evil
Armor Class 15
Hit Points 52 (8d8 + 16)
Speed 30 ft., climb 20 ft.
STR 16
DEX 14
CON 15
INT 6
WIS 12
CHA 7
Saving Throws Dex +4, Con +4
Skills Stealth +4, Perception +3
Damage Resistances fire
Senses darkvision 60 ft., passive Perception 13
Languages understands Terran but cannot speak
Challenge 3 (700 XP)
Ash Camouflage. The stalker has advantage on Dexterity (Stealth) checks in ash.
Actions
Multiattack. The stalker makes two claw attacks.
Claw. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 8 slashing damage.
Ember Spit. Ranged Weapon Attack: +4 to hit, range 30 ft., one target. Hit: 6 fire damage.
Reactions
Ashen Escape. The stalker moves 10 feet when a creature misses it.
"""


def _font(size: int = 34):
    from PIL import ImageFont

    choices = (
        Path("C:/Windows/Fonts/arial.ttf"),
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
        Path("/Library/Fonts/Arial.ttf"),
    )
    for choice in choices:
        if choice.exists():
            return ImageFont.truetype(str(choice), size=size)
    return ImageFont.load_default()


def statblock_image(text: str = ASH_CAVERN_STALKER, angle: float = 0, orientation: int = 0):
    from PIL import Image, ImageDraw

    image = Image.new("RGB", (1800, 2400), "white")
    draw = ImageDraw.Draw(image)
    font = _font()
    y = 130
    for line in text.strip().splitlines():
        draw.text((130, y), line, fill="black", font=font)
        y += 74
    if angle:
        image = image.rotate(angle, resample=Image.Resampling.BICUBIC, expand=False, fillcolor="white")
    if orientation:
        image = image.rotate(orientation, resample=Image.Resampling.BICUBIC, expand=True, fillcolor="white")
    return image


def scanned_pdf(
    path: Path,
    text: str = ASH_CAVERN_STALKER,
    angle: float = 0,
    orientation: int = 0,
) -> None:
    import pymupdf

    image = statblock_image(text, angle, orientation)
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    document = pymupdf.open()
    width, height = (612, 792) if image.height >= image.width else (792, 612)
    page = document.new_page(width=width, height=height)
    page.insert_image(page.rect, stream=buffer.getvalue())
    document.save(path)
    document.close()


def hybrid_pdf(path: Path) -> None:
    import pymupdf

    image = statblock_image()
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    document = pymupdf.open()
    page = document.new_page(width=612, height=792)
    page.insert_textbox(pymupdf.Rect(40, 40, 570, 750), ASH_CAVERN_STALKER, fontsize=10)
    page = document.new_page(width=612, height=792)
    page.insert_image(page.rect, stream=buffer.getvalue())
    document.save(path)
    document.close()


def native_text_pdf(path: Path, pages: list[str], two_columns: bool = False) -> None:
    """Create compact, wholly fictional native-text fixtures at test runtime."""
    import pymupdf

    document = pymupdf.open()
    for text in pages:
        page = document.new_page(width=612, height=792)
        if two_columns:
            sections = text.split("\n---COLUMN---\n", 1)
            page.insert_textbox(pymupdf.Rect(35, 40, 290, 750), sections[0], fontsize=10)
            if len(sections) > 1:
                page.insert_textbox(pymupdf.Rect(320, 40, 575, 750), sections[1], fontsize=10)
        else:
            page.insert_textbox(pymupdf.Rect(40, 40, 570, 750), text, fontsize=10)
    document.save(path)
    document.close()


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Generate fictional PDF-import integration fixtures.")
    parser.add_argument("output", type=Path)
    parser.add_argument("--mode", choices=("native", "scanned", "hybrid"), default="scanned")
    parser.add_argument("--angle", type=float, default=0)
    parser.add_argument("--orientation", type=int, choices=(0, 90, 180, 270), default=0)
    arguments = parser.parse_args()
    arguments.output.parent.mkdir(parents=True, exist_ok=True)
    if arguments.mode == "native":
        native_text_pdf(arguments.output, [ASH_CAVERN_STALKER])
    elif arguments.mode == "hybrid":
        hybrid_pdf(arguments.output)
    else:
        scanned_pdf(arguments.output, angle=arguments.angle, orientation=arguments.orientation)
