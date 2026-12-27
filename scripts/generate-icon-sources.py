"""Derive the icon source set from public/strawberry.svg.

Outputs (into src-tauri/icons/source/):
  strawberry.svg        copy of the master art (default icon)
  strawberry-bg.svg     gradient + veils only, square full-bleed (Android adaptive background)
  strawberry-fg.svg     speech bubble + seeds only, transparent (Android adaptive foreground)
  strawberry-mono.svg   bubble silhouette with seed holes, cropped (Android themed monochrome)
  manifest.json         input manifest for `pnpm tauri icon src-tauri/icons/source/manifest.json`

The slicing keys off the Penpot-exported shape ids in strawberry.svg:
  ...48a  rounded-square gradient background
  ...48b-48e blurred veil ellipses
  ...48f, ...490 inner/outer stroke rects
  ...491 speech-bubble group (493 = bubble path, 494-49a = seeds)
"""

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src-tauri" / "icons" / "source"
SUFFIX = ""  # Penpot ids share this prefix
P = "shape-b2805b2b-c229-80a5-8009-23f350f2f"


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    svg = (ROOT / "public" / "strawberry.svg").read_text(encoding="utf-8")

    s_stroke = svg.index(f'<g id="{P}48f"')
    s_bubble = svg.index(f'<g id="{P}491"')
    tail_start = svg.rindex("</g></g></g></g></g></g></g></g></g></svg>")
    bubble_end = tail_start + len("</g></g></g>")  # closes fills, last seed group, bubble group
    bubble = svg[s_bubble:bubble_end]
    tail = svg[bubble_end:]  # remaining ancestor closes + </svg>

    # --- default: untouched copy of the master art ---------------------------
    (OUT / "strawberry.svg").write_text(svg, encoding="utf-8")

    # --- android background: gradient + veils, square (no bubble/strokes) ----
    bg = svg[:s_stroke] + tail
    bg = bg.replace('rx="14.31"', 'rx="0"').replace('ry="14.31"', 'ry="0"')
    (OUT / "strawberry-bg.svg").write_text(bg, encoding="utf-8")

    # --- android foreground: bubble + seeds on transparency ------------------
    fg = (
        '<svg width="54" height="54" viewBox="0 0 54 54" '
        'xmlns="http://www.w3.org/2000/svg" fill="none" version="1.1">'
        + bubble
        + "</svg>"
    )
    (OUT / "strawberry-fg.svg").write_text(fg, encoding="utf-8")

    # --- android monochrome: bubble silhouette with seed holes ----------------
    # Kept at its native 52x52 framing: the bubble already sits inside the
    # adaptive-icon safe zone, and cropping it larger overflows OEM masks.
    mono = (ROOT / "public" / "strawberry_mono.svg").read_text(encoding="utf-8")
    (OUT / "strawberry-mono.svg").write_text(mono, encoding="utf-8")

    # --- tauri-icon manifest --------------------------------------------------
    (OUT / "manifest.json").write_text(
        '{\n'
        '  "default": "strawberry.svg",\n'
        '  "bg_color": "#FF2D55",\n'
        '  "android_bg": "strawberry-bg.svg",\n'
        '  "android_fg": "strawberry-fg.svg",\n'
        '  "android_fg_scale": 85,\n'
        '  "android_monochrome": "strawberry-mono.svg"\n'
        "}\n",
        encoding="utf-8",
    )
    print(f"wrote icon sources to {OUT}")


if __name__ == "__main__":
    main()
