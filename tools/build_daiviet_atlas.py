#!/usr/bin/env python3
"""
Builds the WebGL2 GPU Sprite Atlas & HUD Icons for Civilization #17: Đại Việt
from the 3 custom isometric reference sheets.

Outputs:
  - DeCheMobile/WebGame/assets/atlases/daiviet_0.webp
  - DeCheMobile/WebGame/data/daiviet_sprites.json
  - DeCheMobile/WebGame/assets/icons/daiviet_icons.webp
  - DeCheMobile/WebGame/data/daiviet_icons.json
"""

import json
import shutil
from collections import deque
from pathlib import Path
from PIL import Image

UPLOAD_DIR = Path(r"C:\Users\duong\.gemini\antigravity\brain\933e9641-75ef-478e-acf3-079dcecee550\.user_uploaded")
SRC_DIR = Path(r"d:\Du_An_VS_Code\Deche-main\tools\daiviet_src")
OUT_DIR = Path(r"d:\Du_An_VS_Code\Deche-main\DeCheMobile\WebGame")

SRC_FILES = {
    "units": ("media_1796015697765_7b70160f.jpg", "units.jpg"),
    "blds1": ("media_1796015717978_e4f6ebe8.jpg", "buildings_1.jpg"),
    "blds2": ("media_1796015727254_36ad6ca0.jpg", "buildings_2.jpg"),
}

# Tight bounding boxes (x0, y0, x1, y1) inside 1024x571 sheets + target size & anchor ratios (ax, ay)
SPRITE_SPECS = [
    # ---- Image 1: 9 Dai Viet Units ----
    ("dv_vill_m",    "units", (  0,   0, 212, 268), "h", 48, 0.54, 0.91, True),
    ("dv_vill_f",    "units", (212,   0, 412, 268), "h", 46, 0.54, 0.91, True),
    ("dv_axeman",    "units", (412,   0, 594, 268), "h", 50, 0.54, 0.91, True),
    ("dv_swordsman", "units", (594,   0, 804, 274), "h", 56, 0.53, 0.92, True),
    ("dv_crossbow",  "units", (804,   0, 1024, 274),"h", 50, 0.52, 0.91, True),
    ("dv_elephant",  "units", (  0, 272, 312, 571), "h", 82, 0.53, 0.87, True),
    ("dv_priest",    "units", (312, 272, 462, 571), "h", 52, 0.54, 0.92, True),
    ("dv_ballista",  "units", (462, 272, 724, 571), "h", 64, 0.54, 0.86, True),
    ("dv_ship",      "units", (724, 272, 1024, 571),"h", 92, 0.52, 0.80, True),

    # ---- Image 2: 12 Dai Viet Core Buildings (3 rows x 4 cols) ----
    ("dv_tc_1",      "blds1", (  0,   0, 218, 228), "w", 142, 0.50, 0.72, False),
    ("dv_tc_2",      "blds1", (212,   0, 464, 232), "w", 178, 0.50, 0.68, False),
    ("dv_tc_3",      "blds1", (464,   0, 714, 242), "w", 192, 0.50, 0.70, False),
    ("dv_tc_4",      "blds1", (714,   0, 1024, 250),"w", 218, 0.50, 0.71, False),

    ("dv_house",     "blds1", (  0, 238, 248, 386), "w", 128, 0.50, 0.68, False),
    ("dv_barracks",  "blds1", (250, 240, 504, 400), "w", 176, 0.50, 0.69, False),
    ("dv_archery",   "blds1", (504, 240, 752, 400), "w", 174, 0.50, 0.69, False),
    ("dv_stable",    "blds1", (752, 252, 1024, 400),"w", 178, 0.50, 0.69, False),

    ("dv_granary",   "blds1", (  0, 386, 254, 571), "w", 156, 0.50, 0.68, False),
    ("dv_siege",     "blds1", (254, 400, 514, 571), "w", 176, 0.50, 0.69, False),
    ("dv_market",    "blds1", (514, 400, 764, 571), "w", 176, 0.50, 0.69, False),
    ("dv_storage",   "blds1", (764, 402, 1024, 571),"w", 168, 0.50, 0.69, False),

    # ---- Image 3: 9 Dai Viet Landmarks & Defenses ----
    ("dv_temple",    "blds2", (  0,   0, 310, 355), "w", 182, 0.50, 0.72, False),
    ("dv_wonder",    "blds2", (312,   0, 692, 384), "w", 300, 0.50, 0.74, False),
    ("dv_gov",       "blds2", (692,   0, 1024, 362),"w", 185, 0.50, 0.71, False),

    ("dv_tower_1",   "blds2", (  0, 365, 130, 571), "w",  76, 0.50, 0.85, False),
    ("dv_tower_2",   "blds2", (130, 365, 250, 571), "w",  90, 0.50, 0.84, False),
    ("dv_tower_3",   "blds2", (252, 344, 402, 571), "w", 108, 0.50, 0.84, False),
    ("dv_wall_1",    "blds2", (404, 392, 582, 571), "w",  78, 0.50, 0.72, False),
    ("dv_wall_2",    "blds2", (582, 392, 772, 571), "w",  84, 0.50, 0.72, False),
    ("dv_wall_3",    "blds2", (772, 368, 1024, 571),"w",  96, 0.50, 0.74, False),
]


def ensure_sources():
    SRC_DIR.mkdir(parents=True, exist_ok=True)
    paths = {}
    for key, (up_name, local_name) in SRC_FILES.items():
        dst = SRC_DIR / local_name
        up = UPLOAD_DIR / up_name
        if up.exists() and not dst.exists():
            shutil.copy2(up, dst)
        if not dst.exists():
            raise FileNotFoundError(f"Missing Dai Viet source image: {dst}")
        paths[key] = dst
    return paths


def keep_main_components(rgba: Image.Image):
    """Keep the largest connected component plus any small nearby components (flags/poles) within 18px of it."""
    w, h = rgba.size
    px = rgba.load()
    labels = [-1] * (w * h)
    comps = []  # list of (size, minx, miny, maxx, maxy, pixels)
    cid = 0
    for y in range(h):
        for x in range(w):
            if px[x, y][3] == 0 or labels[y * w + x] != -1:
                continue
            q = deque([(x, y)])
            labels[y * w + x] = cid
            pts = []
            x0 = x1 = x; y0 = y1 = y
            while q:
                cx, cy = q.popleft()
                pts.append((cx, cy))
                if cx < x0: x0 = cx
                if cx > x1: x1 = cx
                if cy < y0: y0 = cy
                if cy > y1: y1 = cy
                for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                    if 0 <= nx < w and 0 <= ny < h:
                        idx = ny * w + nx
                        if labels[idx] == -1 and px[nx, ny][3] > 0:
                            labels[idx] = cid
                            q.append((nx, ny))
            comps.append((len(pts), x0, y0, x1, y1, pts))
            cid += 1

    if not comps:
        return
    comps.sort(key=lambda c: -c[0])
    main_sz, mx0, my0, mx1, my1, _ = comps[0]
    # Remove disconnected edge neighbor slivers (like a neighboring building roof or shadow triangle!)
    for sz, x0, y0, x1, y1, pts in comps[1:]:
        touches_edge = (x0 <= 1 or y0 <= 1 or x1 >= w - 2 or y1 >= h - 2)
        far_from_main = (x1 < mx0 - 10 or x0 > mx1 + 10 or y1 < my0 - 10 or y0 > my1 + 10)
        if touches_edge or far_from_main or sz < main_sz * 0.015:
            for cx, cy in pts:
                px[cx, cy] = (0, 0, 0, 0)


def remove_cream_bg_and_encode(crop_img: Image.Image, sheet_bg: tuple, target_dim_mode: str, target_dim: int, ax: float, ay: float, is_unit: bool, key: str):
    rgba = crop_img.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    bg_r, bg_g, bg_b = sheet_bg

    def is_bg(r, g, b):
        dr = abs(r - bg_r); dg = abs(g - bg_g); db = abs(b - bg_b)
        return (dr + dg + db) < 68 and r > 192 and g > 184 and b > 152

    def is_exact_cream(r, g, b):
        dr = abs(r - bg_r); dg = abs(g - bg_g); db = abs(b - bg_b)
        return (dr + dg + db) < 34 and r > 224 and g > 214 and b > 182

    # 1. Edge BFS floodfill removes all exterior cream background
    visited = bytearray(w * h)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            r, g, b, _ = px[x, y]
            if is_bg(r, g, b):
                visited[y * w + x] = 1
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not visited[y * w + x]:
                r, g, b, _ = px[x, y]
                if is_bg(r, g, b):
                    visited[y * w + x] = 1
                    q.append((x, y))
    while q:
        cx, cy = q.popleft()
        px[cx, cy] = (0, 0, 0, 0)
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not visited[idx]:
                    r, g, b, _ = px[nx, ny]
                    if is_bg(r, g, b):
                        visited[idx] = 1
                        q.append((nx, ny))

    # 2. Remove enclosed pure-cream background holes (e.g. inside ballista wheels/frame, wooden stilt legs, tower struts!)
    if key in ("dv_ballista", "dv_tower_1", "dv_tc_1", "dv_vill_m", "dv_vill_f", "dv_axeman", "dv_swordsman", "dv_crossbow", "dv_priest", "dv_elephant", "dv_ship"):
        for y in range(1, h - 1):
            for x in range(1, w - 1):
                r, g, b, a = px[x, y]
                if a > 0 and is_exact_cream(r, g, b):
                    px[x, y] = (0, 0, 0, 0)

    # 3. Clean 1-px bright cream halo fringe around sprite border
    for _ in range(2):
        fringe = []
        for y in range(1, h - 1):
            for x in range(1, w - 1):
                r, g, b, a = px[x, y]
                if a == 0:
                    continue
                if px[x - 1, y][3] == 0 or px[x + 1, y][3] == 0 or px[x, y - 1][3] == 0 or px[x, y + 1][3] == 0:
                    if r > 180 and g > 170 and b > 135 and abs(r - g) < 30:
                        fringe.append((x, y))
        for x, y in fringe:
            px[x, y] = (0, 0, 0, 0)

    # 4. On unit sheets, remove hard black cast-shadow blobs extending to bottom-left!
    if is_unit:
        sh_vis = bytearray(w * h)
        sq = deque()
        for y in range(int(h * 0.42), h):
            for x in range(0, int(w * 0.56)):
                r, g, b, a = px[x, y]
                if a > 0 and r < 54 and g < 54 and b < 54 and abs(r - b) < 14:
                    if (x > 0 and px[x - 1, y][3] == 0) or (y > 0 and px[x, y - 1][3] == 0):
                        if x < w * 0.48:
                            sh_vis[y * w + x] = 1
                            sq.append((x, y))
        while sq:
            cx, cy = sq.popleft()
            px[cx, cy] = (0, 0, 0, 0)
            for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                if 0 <= nx < int(w * 0.54) and int(h * 0.40) <= ny < h:
                    idx = ny * w + nx
                    if not sh_vis[idx]:
                        r, g, b, a = px[nx, ny]
                        if a > 0 and r < 58 and g < 58 and b < 58 and abs(r - b) < 14:
                            sh_vis[idx] = 1
                            sq.append((nx, ny))

    # 5. Keep ONLY the main sprite component (purges stray edge slivers/neighbor roof tips!)
    keep_main_components(rgba)

    # Tight crop to visible sprite bounds
    bbox = rgba.getbbox()
    if not bbox:
        return None, None
    cropped = rgba.crop(bbox)
    cw, ch = cropped.size

    # Create clean 50x50 HUD icon BEFORE GPU alpha encoding!
    icon_img = Image.new("RGBA", (50, 50), (34, 24, 14, 255))
    fit = cropped.copy()
    fit.thumbnail((46, 46), Image.Resampling.LANCZOS)
    icon_img.paste(fit, ((50 - fit.width) // 2, (50 - fit.height) // 2), fit)

    # Resize sprite to crisp AoE1 isometric scale
    if target_dim_mode == "h":
        nh = target_dim
        nw = max(1, round(cw * (nh / ch)))
    else:
        nw = target_dim
        nh = max(1, round(ch * (nw / cw)))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    rpx = resized.load()

    # Encode alpha for WebGL2 GPU shader (8-team dynamic player color + crisp shadow)
    for y in range(nh):
        for x in range(nw):
            r, g, b, a = rpx[x, y]
            if a < 105:
                rpx[x, y] = (0, 0, 0, 0)
                continue
            if a < 175 and r < 85 and g < 85 and b < 85:
                rpx[x, y] = (0, 0, 0, 120)
                continue
            # Royal blue player-color cloth/flags/sails -> A = 180 + shade*8
            if b > r + 26 and b > g + 14 and b > 62:
                lum = (0.2 * r + 0.3 * g + 0.5 * b) / 255.0
                shade = max(0, min(7, int((1.0 - lum) * 7.8)))
                rpx[x, y] = (r, g, b, 180 + shade * 8)
            else:
                rpx[x, y] = (r, g, b, 255)

    hx = round(nw * ax)
    hy = round(nh * ay)
    return {"img": resized, "w": nw, "h": nh, "hx": hx, "hy": hy}, icon_img


def pack_shelf(items, max_size=2048, pad=2):
    sorted_items = sorted(items, key=lambda x: (-x[1]["h"], -x[1]["w"]))
    canvas = Image.new("RGBA", (max_size, max_size), (0, 0, 0, 0))
    shelves = []
    used_h = 0
    max_x = 0
    placements = {}

    for key, fd in sorted_items:
        w, h = fd["w"], fd["h"]
        pw, ph = w + pad, h + pad
        placed = False
        for s in shelves:
            if s["x"] + pw <= max_size and ph <= s["h"]:
                px, py = s["x"], s["y"]
                s["x"] += pw
                canvas.paste(fd["img"], (px, py))
                max_x = max(max_x, s["x"])
                placements[key] = [0, px, py, w, h, fd["hx"], fd["hy"]]
                placed = True
                break
        if not placed:
            py = used_h
            shelves.append({"x": pw, "y": py, "h": ph})
            used_h += ph
            canvas.paste(fd["img"], (0, py))
            max_x = max(max_x, pw)
            placements[key] = [0, 0, py, w, h, fd["hx"], fd["hy"]]

    cw = min(max_size, max(64, ((max_x + 15) // 16) * 16))
    ch = min(max_size, max(64, ((used_h + 15) // 16) * 16))
    return canvas.crop((0, 0, cw, ch)), placements, cw, ch


def main():
    print("=== Building Dai Viet GPU Sprite Atlas & HUD Icons ===")
    src_paths = ensure_sources()
    loaded = {k: Image.open(p) for k, p in src_paths.items()}
    sheet_bgs = {k: im.getpixel((5, 5))[:3] for k, im in loaded.items()}

    sprite_items = []
    icon_items = []
    for key, sheet, box, mode, dim, ax, ay, is_unit in SPRITE_SPECS:
        crop = loaded[sheet].crop(box)
        fd, ico = remove_cream_bg_and_encode(crop, sheet_bgs[sheet], mode, dim, ax, ay, is_unit, key)
        if fd:
            sprite_items.append((key, fd))
            icon_items.append((key, {"img": ico, "w": 50, "h": 50, "hx": 0, "hy": 0}))
            print(f"  {key:14s}: {fd['w']:3d}x{fd['h']:3d} hotspot=({fd['hx']},{fd['hy']})")

    atlas_img, placements, aw, ah = pack_shelf(sprite_items, max_size=2048, pad=2)
    atlas_path = OUT_DIR / "assets" / "atlases" / "daiviet_0.webp"
    atlas_img.save(atlas_path, format="WEBP", lossless=True, method=4)
    (OUT_DIR / "data" / "daiviet_sprites.json").write_text(json.dumps({
        "atlas": {"file": "daiviet_0.webp", "w": aw, "h": ah},
        "sprites": placements,
    }, separators=(",", ":")), encoding="utf-8")
    print(f"Saved {atlas_path.name}: {aw}x{ah} ({atlas_path.stat().st_size/1024:.1f} KB)")

    ico_img, ico_place, iw, ih = pack_shelf(icon_items, max_size=1024, pad=1)
    ico_path = OUT_DIR / "assets" / "icons" / "daiviet_icons.webp"
    ico_img.save(ico_path, format="WEBP", lossless=True, method=4)
    (OUT_DIR / "data" / "daiviet_icons.json").write_text(json.dumps({
        "atlas": {"file": "daiviet_icons.webp", "w": iw, "h": ih},
        "icons": ico_place,
    }, separators=(",", ":")), encoding="utf-8")
    print(f"Saved {ico_path.name}: {iw}x{ih} ({ico_path.stat().st_size/1024:.1f} KB)")


if __name__ == "__main__":
    main()
