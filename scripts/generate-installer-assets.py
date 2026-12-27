"""Generate branded installer artwork from the Strawberry aurora palette.

Palette (src/index.css --accent-berry / .aurora, mirrored by public/strawberry.svg):
  aurora stops: #FF2D55 #FF3A66 #FF5A86 #FF8FB2 #FFC7DB #FFF2EF #FFA9C9 #FF7C9F #FFE3DA
  veils: coral rgb(255,122,89) .58 | pink rgb(244,114,182) .5
         cream rgb(255,246,242) .85 | gold rgb(255,184,107) .36
  seed/berry dark: #BF1E46   canvas (light): #FBF7F4

Outputs committed under src-tauri/installer/ (referenced from tauri.conf.json bundle):
  nsis-header.bmp   150x57    NSIS header strip (top-right of installer pages)
  nsis-sidebar.bmp  164x314   NSIS welcome/finish sidebar
  (NSIS MUI only accepts BMP here — PNG triggers "Unsupported format" warnings
  5040 at build time and the default artwork is used instead.)
  wix-banner.png    493x58    WiX banner (top of all but first page)
  wix-dialog.png    493x312   WiX welcome/completion dialog background
  dmg-background.png 1320x800 macOS DMG window background (@2x for a 660x400 window)

Design rule (no native Geist font in installer dialogs): gradient + veils + the
app mark only, no text baked into the artwork. For the DMG the mark is NOT pasted:
Finder draws the real app icon at appPosition over the background.
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src-tauri" / "installer"
ICON = ROOT / "src-tauri" / "icons" / "icon.png"

STOPS = [
    (0.00, (255, 45, 85)),
    (0.12, (255, 58, 102)),
    (0.28, (255, 90, 134)),
    (0.44, (255, 143, 178)),
    (0.58, (255, 199, 219)),
    (0.68, (255, 242, 239)),
    (0.80, (255, 169, 201)),
    (0.92, (255, 124, 159)),
    (1.00, (255, 227, 218)),
]

# (cx, cy, rx, ry as fractions of width/height, rgb, alpha) — mirrors the SVG veils.
VEILS = [
    (0.98, 0.51, 0.43, 1.10, (255, 122, 89), 0.58),
    (1.05, 0.49, 0.32, 0.90, (244, 114, 182), 0.50),
    (0.79, 0.53, 0.36, 0.58, (255, 246, 242), 0.85),
    (1.03, 0.50, 0.19, 0.75, (255, 184, 107), 0.36),
]

BERRY_DARK = (191, 30, 70)
CANVAS_LIGHT = (251, 247, 244)


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def gradient_at(t):
    for (t0, c0), (t1, c1) in zip(STOPS, STOPS[1:]):
        if t0 <= t <= t1:
            return lerp(c0, c1, (t - t0) / (t1 - t0) if t1 > t0 else 0)
    return STOPS[-1][1]


def aurora(w, h):
    """Diagonal aurora gradient with blurred veils, at the given size."""
    base = Image.new("RGB", (w, h))
    px = base.load()
    for y in range(h):
        for x in range(w):
            px[x, y] = gradient_at(((x / w) + (y / h)) / 2)

    veil = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(veil)
    for cx, cy, rx, ry, rgb, alpha in VEILS:
        d.ellipse(
            [(cx - rx) * w, (cy - ry) * h, (cx + rx) * w, (cy + ry) * h],
            fill=rgb + (round(alpha * 255),),
        )
    veil = veil.filter(ImageFilter.GaussianBlur(radius=max(w, h) * 0.18))
    return Image.alpha_composite(base.convert("RGBA"), veil).convert("RGB")


def paste_mark(canvas, size, cx=0.5, cy=0.5):
    mark = Image.open(ICON).convert("RGBA").resize((size, size), Image.LANCZOS)
    x = round(cx * canvas.width - size / 2)
    y = round(cy * canvas.height - size / 2)
    canvas.paste(mark, (x, y), mark)
    return canvas


def save(img, name):
    OUT.mkdir(parents=True, exist_ok=True)
    img.save(OUT / name)
    print(f"{name}: {img.width}x{img.height}")


def main():
    # NSIS header strip: mark right-aligned (it sits in the top-right corner).
    header = aurora(150, 57).convert("RGBA")
    paste_mark(header, 44, cx=0.78, cy=0.5)
    save(header.convert("RGB"), "nsis-header.bmp")

    # NSIS sidebar (welcome/finish): gradient + centered mark.
    sidebar = aurora(164, 314).convert("RGBA")
    paste_mark(sidebar, 104, cx=0.5, cy=0.38)
    save(sidebar.convert("RGB"), "nsis-sidebar.bmp")

    # WiX banner: mark at the right end, clear of the page title on the left.
    banner = aurora(493, 58).convert("RGBA")
    paste_mark(banner, 44, cx=0.93, cy=0.5)
    save(banner, "wix-banner.png")

    # WiX dialog: full-bleed gradient, mark centered (kept modest so WiX text stays readable).
    dialog = aurora(493, 312).convert("RGBA")
    paste_mark(dialog, 112, cx=0.5, cy=0.5)
    save(dialog, "wix-dialog.png")

    # DMG background @2x (660x400 pt window): light canvas, aurora blob up top,
    # berry arrow from the app icon position to the Applications folder position.
    # Positions (pt): app (180, 200), Applications (480, 200) — kept in sync
    # with bundle.macOS.dmg in tauri.conf.json.
    scale = 2
    w, h = 660 * scale, 400 * scale
    dmg = Image.new("RGB", (w, h), CANVAS_LIGHT).convert("RGBA")
    # Soft aurora blob behind the icons row.
    blob_w, blob_h = int(w * 0.92), int(h * 0.72)
    blob = aurora(blob_w, blob_h).convert("RGBA")
    mask = Image.new("L", blob.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, blob_w, blob_h], radius=int(blob_h * 0.18), fill=170
    )
    dmg.paste(blob, ((w - blob_w) // 2, int(h * 0.16)), mask)
    # Arrow between icon positions.
    d = ImageDraw.Draw(dmg)
    y = 200 * scale
    x0, x1 = 262 * scale, 398 * scale  # 262pt -> 398pt at @2x
    lw = 7 * scale
    d.line([(x0, y), (x1 - 26 * scale // 2, y)], fill=BERRY_DARK + (255,), width=lw)
    ah, aw = 22 * scale, 30 * scale
    d.polygon(
        [(x1, y), (x1 - aw, y - ah // 2), (x1 - aw, y + ah // 2)],
        fill=BERRY_DARK + (255,),
    )
    save(dmg, "dmg-background.png")


if __name__ == "__main__":
    main()
