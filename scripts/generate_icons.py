#!/usr/bin/env python3
"""Generate crisp dark-mode icons for Gemini Auto Allow using Pillow.

Produces:
- icon-128.png: 96x96 centered artwork with 16px transparent margin on all sides.
- icon-48.png, icon-32.png, icon-16.png: tighter toolbar margins for crisp legibility.
"""

from pathlib import Path
from PIL import Image, ImageDraw

OUT_DIR = Path(__file__).resolve().parent.parent / "icons"
SIZE = 512  # 4x supersample for crisp downscaling


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def lerp_color(c1, c2, t: float):
    t = max(0.0, min(1.0, t))
    return tuple(int(round(lerp(c1[i], c2[i], t))) for i in range(len(c1)))


def draw_sparkle(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float, fill):
    """Draw a 4-point Gemini-inspired sparkle star."""
    inner = r * 0.28
    pts = [
        (cx, cy - r),
        (cx + inner, cy - inner),
        (cx + r, cy),
        (cx + inner, cy + inner),
        (cx, cy + r),
        (cx - inner, cy + inner),
        (cx - r, cy),
        (cx - inner, cy - inner),
    ]
    draw.polygon(pts, fill=fill)


def build_base_icon(pad: int = 24) -> Image.Image:
    img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    inner_size = SIZE - 2 * pad
    scale = inner_size / (SIZE - 48)
    cx = SIZE * 0.5
    cy = SIZE * 0.5

    def sx(val: float) -> float:
        return cx + (val - SIZE * 0.5) * scale

    def sy(val: float) -> float:
        return cy + (val - SIZE * 0.5) * scale

    radius = int(round(112 * scale))
    mask = Image.new("L", (SIZE, SIZE), 0)
    mdraw = ImageDraw.Draw(mask)
    mdraw.rounded_rectangle([pad, pad, SIZE - pad, SIZE - pad], radius=radius, fill=255)

    # Dark obsidian background with subtle blue-emerald glow
    bg = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    px = bg.load()
    c_top = (22, 27, 38, 255)
    c_bot = (10, 14, 20, 255)
    gx, gy = SIZE * 0.5, sy(SIZE * 0.42)
    g_rad = inner_size * 0.65
    for y in range(pad, SIZE - pad):
        ty = (y - pad) / max(1, inner_size - 1)
        row_c = lerp_color(c_top, c_bot, ty)
        for x in range(pad, SIZE - pad):
            dx = (x - gx) / g_rad
            dy = (y - gy) / g_rad
            dist = (dx * dx + dy * dy) ** 0.5
            glow = max(0.0, 1.0 - dist) ** 2.0
            r = min(255, int(row_c[0] + glow * 14))
            g = min(255, int(row_c[1] + glow * 64))
            b = min(255, int(row_c[2] + glow * 62))
            px[x, y] = (r, g, b, 255)

    img.paste(bg, (0, 0), mask)

    overlay = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    odraw = ImageDraw.Draw(overlay)

    # Crisp specular rim
    rim_inset = max(1, int(round(3 * scale)))
    rim_width = max(2, int(round(6 * scale)))
    odraw.rounded_rectangle(
        [pad + rim_inset, pad + rim_inset, SIZE - pad - rim_inset, SIZE - pad - rim_inset],
        radius=max(1, radius - rim_inset),
        outline=(52, 211, 153, 88),
        width=rim_width,
    )

    # Glowing emerald-to-blue circular approval pill
    ring_r = 148 * scale
    ring_bbox = [cx - ring_r, cy + 8 * scale - ring_r, cx + ring_r, cy + 8 * scale + ring_r]
    odraw.ellipse(ring_bbox, fill=(21, 128, 61, 46))

    # Gradient disc inside circle
    disc_r = int(round(126 * scale))
    disc = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    disc_mask = Image.new("L", (SIZE, SIZE), 0)
    d_cy = cy + 8 * scale
    ImageDraw.Draw(disc_mask).ellipse(
        [cx - disc_r, d_cy - disc_r, cx + disc_r, d_cy + disc_r],
        fill=255,
    )
    dpx = disc.load()
    c_tl = (56, 189, 248, 255)   # sky/blue
    c_br = (16, 185, 129, 255)   # emerald
    x0 = max(0, int(cx - disc_r))
    x1 = min(SIZE, int(cx + disc_r) + 1)
    y0 = max(0, int(d_cy - disc_r))
    y1 = min(SIZE, int(d_cy + disc_r) + 1)
    span = max(1.0, float(disc_r * 2))
    for y in range(y0, y1):
        for x in range(x0, x1):
            t = ((x - x0) / span + (y - y0) / span) * 0.5
            dpx[x, y] = lerp_color(c_tl, c_br, t)
    overlay.paste(disc, (0, 0), disc_mask)

    # Subtle outer border on disc
    odraw.ellipse(
        [cx - disc_r, d_cy - disc_r, cx + disc_r, d_cy + disc_r],
        outline=(236, 253, 245, 95),
        width=max(2, int(round(5 * scale))),
    )

    # Bold white checkmark centered in disc
    chk_pts = [
        (sx(192), sy(268)),
        (sx(238), sy(314)),
        (sx(326), sy(218)),
    ]
    chk_w = max(8, int(round(36 * scale)))
    odraw.line(chk_pts, fill=(248, 252, 255, 255), width=chk_w, joint="curve")
    # Rounded end caps
    cap_r = chk_w / 2.0
    for px_c, py_c in chk_pts:
        odraw.ellipse([px_c - cap_r, py_c - cap_r, px_c + cap_r, py_c + cap_r], fill=(248, 252, 255, 255))

    # Small Gemini-style 4-point sparkle in upper-right corner
    draw_sparkle(odraw, sx(368), sy(132), 42 * scale, (191, 219, 254, 245))

    clipped = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    clipped.paste(overlay, (0, 0), mask)
    img = Image.alpha_composite(img, clipped)
    return img


def clean_alpha_dust(img: Image.Image, threshold: int = 2) -> Image.Image:
    px = img.load()
    w, h = img.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a <= threshold:
                px[x, y] = (0, 0, 0, 0)
    return img


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    toolbar_base = build_base_icon(pad=24)
    for sz in (16, 32, 48):
        out_path = OUT_DIR / f"icon-{sz}.png"
        resized = clean_alpha_dust(toolbar_base.resize((sz, sz), Image.Resampling.LANCZOS))
        resized.save(out_path, format="PNG", optimize=True)
        print(f"Wrote {out_path} ({sz}x{sz})")

    store_base = build_base_icon(pad=64)
    store_icon = clean_alpha_dust(store_base.resize((128, 128), Image.Resampling.LANCZOS))
    out_128 = OUT_DIR / "icon-128.png"
    store_icon.save(out_128, format="PNG", optimize=True)
    print(f"Wrote {out_128} (128x128)")


if __name__ == "__main__":
    main()
