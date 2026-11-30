#!/usr/bin/env python3
"""
Builds the complete 47-sprite WebGL2 GPU Sprite Atlas & HUD Icons for
Civilization #17: Đại Việt from the 47 transparent PNG assets in DaiViet_AoE1_Assets.zip.

Outputs:
  - DeCheMobile/WebGame/assets/atlases/daiviet_0.webp
  - DeCheMobile/WebGame/data/daiviet_sprites.json
  - DeCheMobile/WebGame/assets/icons/daiviet_icons.webp
  - DeCheMobile/WebGame/data/daiviet_icons.json
"""

import io
import json
import zipfile
from collections import deque
from pathlib import Path
from PIL import Image

ZIP_CANDIDATES = [
    Path(r"C:\Users\duong\.gemini\antigravity\brain\933e9641-75ef-478e-acf3-079dcecee550\.user_uploaded\media_1796017248413_feede4f8.zip"),
    Path(r"d:\Du_An_VS_Code\Deche-main\tools\daiviet_src\DaiViet_AoE1_Assets.zip"),
]
EXTRACTED_DIR = Path(r"C:\Users\duong\.gemini\antigravity\brain\933e9641-75ef-478e-acf3-079dcecee550\scratch\daiviet_zip\sprites_le_nen_trong_suot")
OUT_DIR = Path(r"d:\Du_An_VS_Code\Deche-main\DeCheMobile\WebGame")

# Complete 47-sprite catalog:
# (key, rel_path_in_sprites, dim_mode 'h'|'w', target_px, anchor_x, anchor_y, is_unit, faces_left)
SPRITE_SPECS = [
    # ---- 14 Land Units ----
    ("dv_vill_m",      "nhan_vat_quan_linh/nong_dan_nam_doi1_4.png",          "h",  46, 0.54, 0.91, True,  False),
    ("dv_vill_f",      "nhan_vat_quan_linh/nong_dan_nu_doi1_4.png",           "h",  45, 0.54, 0.91, True,  False),
    ("dv_axeman",      "nhan_vat_quan_linh/linh_riu_dong_son_doi2.png",       "h",  48, 0.54, 0.91, True,  False),
    ("dv_slinger",     "nhan_vat_quan_linh/linh_quay_da_slinger_doi2.png",    "h",  48, 0.54, 0.91, True,  False),
    ("dv_swordsman",   "nhan_vat_quan_linh/cam_quan_thiet_dot_doi4.png",      "h",  54, 0.53, 0.92, True,  False),
    ("dv_hoplite",     "nhan_vat_quan_linh/linh_giao_hoplite_doi3_4.png",     "h",  54, 0.54, 0.92, True,  False),
    ("dv_crossbow",    "nhan_vat_quan_linh/xa_thu_no_lien_chau_doi3_4.png",   "h",  49, 0.52, 0.91, True,  False),
    ("dv_scout",       "nhan_vat_quan_linh/ngua_do_scout_doi2.png",           "h",  56, 0.52, 0.89, True,  False),
    ("dv_cavalry",     "nhan_vat_quan_linh/ky_binh_dai_viet_doi3_4.png",      "h",  64, 0.53, 0.89, True,  False),
    ("dv_ele_3",       "nhan_vat_quan_linh/voi_chien_doi3.png",               "h",  78, 0.53, 0.87, True,  False),
    ("dv_ele_4",       "nhan_vat_quan_linh/tuong_binh_giap_dong_doi4.png",    "h",  84, 0.53, 0.87, True,  False),
    ("dv_priest",      "nhan_vat_quan_linh/thien_su_phu_thuy_doi3_4.png",     "h",  50, 0.54, 0.92, True,  False),
    ("dv_catapult",    "nhan_vat_quan_linh/may_ban_da_catapult_doi3_4.png",   "h",  66, 0.53, 0.85, True,  False),
    ("dv_ballista",    "nhan_vat_quan_linh/no_than_co_loa_ballista_doi4.png", "h",  64, 0.53, 0.86, True,  False),

    # ---- 5 Naval Units ----
    ("dv_fish_boat",   "thuy_quan/thuyen_danh_ca_doi1_4.png",                 "h",  50, 0.50, 0.72, True,  True),
    ("dv_trade_boat",  "thuy_quan/thuyen_buon_doi2_4.png",                    "h",  74, 0.50, 0.78, True,  True),
    ("dv_transport",   "thuy_quan/thuyen_cho_quan_doi2_4.png",                "h",  82, 0.50, 0.78, True,  True),
    ("dv_ship",        "thuy_quan/chien_thuyen_mong_dong_doi4.png",           "h",  92, 0.52, 0.80, True,  True),
    ("dv_fire_galley", "thuy_quan/thuyen_lua_fire_galley_doi4.png",           "h",  88, 0.52, 0.80, True,  True),

    # ---- 28 Buildings across Ages I-IV & Tiers ----
    ("dv_tc_1",        "cong_trinh/nha_chinh_BN_doi1_van_lang.png",           "w", 146, 0.50, 0.72, False, False),
    ("dv_tc_2",        "cong_trinh/nha_chinh_BN_doi2_au_lac.png",             "w", 178, 0.50, 0.68, False, False),
    ("dv_tc_3",        "cong_trinh/nha_chinh_BN_doi3_thoi_ly.png",            "w", 194, 0.50, 0.70, False, False),
    ("dv_tc_4",        "cong_trinh/nha_chinh_BN_doi4_dien_kinh_thien.png",    "w", 216, 0.50, 0.71, False, False),

    ("dv_house_3",     "cong_trinh/nha_dan_BE_doi3_3gian.png",                "w", 128, 0.50, 0.68, False, False),
    ("dv_house_4",     "cong_trinh/nha_dan_BE_doi4_san_phoi.png",             "w", 134, 0.50, 0.68, False, False),

    ("dv_granary_1",   "cong_trinh/kho_luong_choi_thoc_BG_doi1_2.png",        "w", 148, 0.50, 0.69, False, False),
    ("dv_granary_3",   "cong_trinh/kho_luong_BG_doi3_4.png",                  "w", 162, 0.50, 0.69, False, False),
    ("dv_storage",     "cong_trinh/xuong_duc_dong_BS_doi3_4.png",             "w", 170, 0.50, 0.69, False, False),

    ("dv_barracks",    "cong_trinh/nha_linh_BB_doi3_4.png",                   "w", 178, 0.50, 0.69, False, False),
    ("dv_archery",     "cong_trinh/truong_ban_BA_doi3_4.png",                 "w", 176, 0.50, 0.69, False, False),
    ("dv_stable_3",    "cong_trinh/chuong_ngua_voi_BL_doi3.png",              "w", 176, 0.50, 0.69, False, False),
    ("dv_stable_4",    "cong_trinh/chuong_ngua_voi_BL_doi4.png",              "w", 182, 0.50, 0.69, False, False),
    ("dv_siege",       "cong_trinh/xuong_phao_BK_doi3_4.png",                 "w", 184, 0.50, 0.69, False, False),
    ("dv_academy",     "cong_trinh/hoc_vien_quan_su_BY_doi3_4.png",           "w", 190, 0.50, 0.70, False, False),

    ("dv_market",      "cong_trinh/cho_que_BM_doi3_4.png",                    "w", 180, 0.50, 0.69, False, False),
    ("dv_farm",        "cong_trinh/ruong_lua_nuoc_farm_doi1_4.png",           "w", 188, 0.50, 0.56, False, False),
    ("dv_dock_1",      "cong_trinh/ben_cang_dock_doi1_2.png",                 "w", 164, 0.50, 0.67, False, False),
    ("dv_dock_3",      "cong_trinh/ben_cang_dock_doi3_4.png",                 "w", 180, 0.50, 0.68, False, False),

    ("dv_temple",      "cong_trinh/chua_mot_cot_BP_doi3_4.png",               "w", 186, 0.50, 0.72, False, False),
    ("dv_gov",         "cong_trinh/van_mieu_khue_van_cac_BC_doi3_4.png",      "w", 188, 0.50, 0.71, False, False),
    ("dv_wonder",      "cong_trinh/ky_quan_doan_mon_hoang_thanh_doi4.png",    "w", 304, 0.50, 0.74, False, False),

    ("dv_tower_1",     "cong_trinh/choi_canh_tre_doi2.png",                   "w",  76, 0.50, 0.85, False, False),
    ("dv_tower_2",     "cong_trinh/choi_canh_go_doi3.png",                    "w",  90, 0.50, 0.84, False, False),
    ("dv_tower_3",     "cong_trinh/vong_lau_gach_do_doi4.png",                "w", 108, 0.50, 0.84, False, False),
    ("dv_wall_1",      "cong_trinh/luy_tre_lang_doi2.png",                    "w",  80, 0.50, 0.72, False, False),
    ("dv_wall_2",      "cong_trinh/thanh_dat_co_loa_doi3.png",                "w",  84, 0.50, 0.72, False, False),
    ("dv_wall_3",      "cong_trinh/thanh_da_cong_vom_doi4.png",               "w",  96, 0.50, 0.74, False, False),
]


def open_source_png(rel_path: str, zf=None) -> Image.Image:
    p = EXTRACTED_DIR / rel_path
    if p.exists():
        return Image.open(p).convert("RGBA")
    if zf is not None:
        raw = zf.read(f"sprites_le_nen_trong_suot/{rel_path}")
        return Image.open(io.BytesIO(raw)).convert("RGBA")
    raise FileNotFoundError(f"Missing Dai Viet sprite PNG: {rel_path}")


def is_player_color(r: int, g: int, b: int) -> bool:
    """Detect saturated royal-blue team cloth/flags/sails while preserving cyan water & lotus ponds."""
    return b > 52 and (b - r) > 26 and (b - g) > 16 and g < b * 0.67 and r < b * 0.56


def convert_unit_ground_shadow(rgba: Image.Image, key: str):
    """
    On land unit sheets, convert the hard pitch-black cast shadow extending to bottom-left
    into clean AoE1 translucent shadow pixels (A=120) instead of heavy black ink blobs!
    """
    if key in ("dv_fish_boat", "dv_trade_boat", "dv_transport", "dv_ship", "dv_fire_galley"):
        return
    w, h = rgba.size
    px = rgba.load()
    vis = bytearray(w * h)
    q = deque()
    y_start = int(h * 0.45)
    x_lim = int(w * 0.56)
    for y in range(y_start, h):
        for x in range(0, int(w * 0.48)):
            r, g, b, a = px[x, y]
            if a > 120 and r < 52 and g < 52 and b < 52 and abs(r - b) < 14:
                if (x > 0 and px[x - 1, y][3] < 40) or (y > 0 and px[x, y - 1][3] < 40):
                    vis[y * w + x] = 1
                    q.append((x, y))
    while q:
        cx, cy = q.popleft()
        px[cx, cy] = (0, 0, 0, 120)
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < x_lim and y_start <= ny < h:
                idx = ny * w + nx
                if not vis[idx]:
                    r, g, b, a = px[nx, ny]
                    if a > 100 and r < 56 and g < 56 and b < 56 and abs(r - b) < 14:
                        vis[idx] = 1
                        q.append((nx, ny))


def process_sprite(im: Image.Image, mode: str, target_dim: int, ax: float, ay: float, is_unit: bool, key: str):
    rgba = im.convert("RGBA")
    # Clean faint near-transparent fringe & enclosed sheet-cream (247,242,220) background pockets!
    w, h = rgba.size
    px = rgba.load()
    strip_cream_holes = key not in ("dv_trade_boat", "dv_granary_3", "dv_market")
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 28:
                px[x, y] = (0, 0, 0, 0)
            elif strip_cream_holes and (abs(r - 247) + abs(g - 242) + abs(b - 220)) < 26:
                px[x, y] = (0, 0, 0, 0)

    if is_unit:
        convert_unit_ground_shadow(rgba, key)

    bbox = rgba.getbbox()
    if not bbox:
        return None, None
    cropped = rgba.crop(bbox)
    cw, ch = cropped.size

    # Create clean 50x50 HUD icon BEFORE GPU player-color alpha encoding
    icon_img = Image.new("RGBA", (50, 50), (34, 24, 14, 255))
    fit = cropped.copy()
    # Replace translucent shadow (a==120) with transparent in HUD icon for crisp thumbnail
    fpx = fit.load()
    for yy in range(fit.height):
        for xx in range(fit.width):
            if fpx[xx, yy][3] <= 125:
                fpx[xx, yy] = (0, 0, 0, 0)
    fb = fit.getbbox()
    if fb:
        fit = fit.crop(fb)
    fit.thumbnail((46, 46), Image.Resampling.LANCZOS)
    icon_img.paste(fit, ((50 - fit.width) // 2, (50 - fit.height) // 2), fit)

    # Resize to authentic AoE1 isometric scale
    if mode == "h":
        nh = target_dim
        nw = max(1, round(cw * (nh / ch)))
    else:
        nw = target_dim
        nh = max(1, round(ch * (nw / cw)))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    rpx = resized.load()

    # Encode alpha for WebGL2 GPU shader (0=transparent, 120=shadow, 180+shade*8=8-team color, 255=opaque)
    for y in range(nh):
        for x in range(nw):
            r, g, b, a = rpx[x, y]
            if a < 70:
                rpx[x, y] = (0, 0, 0, 0)
            elif a < 168 and r < 70 and g < 70 and b < 70:
                rpx[x, y] = (0, 0, 0, 120)
            elif a < 140:
                rpx[x, y] = (0, 0, 0, 0)
            elif is_player_color(r, g, b):
                lum = (0.2 * r + 0.3 * g + 0.5 * b) / 255.0
                shade = max(0, min(7, int((1.0 - lum) * 7.8)))
                rpx[x, y] = (r, g, b, 180 + shade * 8)
            else:
                rpx[x, y] = (r, g, b, 255)

    # Measure hotspot relative to non-shadow solid core for land units so feet stand accurately on tile!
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
    print("=== Building Full 47-Sprite Dai Viet GPU Atlas & HUD Icons ===")
    zf = None
    for cand in ZIP_CANDIDATES:
        if cand.exists():
            zf = zipfile.ZipFile(cand)
            break

    sprite_items = []
    icon_items = []
    for key, rel, mode, dim, ax, ay, is_unit, _faces_left in SPRITE_SPECS:
        im = open_source_png(rel, zf)
        fd, ico = process_sprite(im, mode, dim, ax, ay, is_unit, key)
        if fd:
            sprite_items.append((key, fd))
            icon_items.append((key, {"img": ico, "w": 50, "h": 50, "hx": 0, "hy": 0}))
            print(f"  {key:15s}: {fd['w']:3d}x{fd['h']:3d} hotspot=({fd['hx']},{fd['hy']})")

    atlas_img, placements, aw, ah = pack_shelf(sprite_items, max_size=2048, pad=2)
    atlas_path = OUT_DIR / "assets" / "atlases" / "daiviet_0.webp"
    atlas_img.save(atlas_path, format="WEBP", lossless=True, method=4)
    (OUT_DIR / "data" / "daiviet_sprites.json").write_text(json.dumps({
        "atlas": {"file": "daiviet_0.webp", "w": aw, "h": ah},
        "sprites": placements,
    }, separators=(",", ":")), encoding="utf-8")
    print(f"Saved {atlas_path.name}: {aw}x{ah} ({atlas_path.stat().st_size/1024:.1f} KB, {len(placements)} sprites)")

    ico_img, ico_place, iw, ih = pack_shelf(icon_items, max_size=1024, pad=1)
    ico_path = OUT_DIR / "assets" / "icons" / "daiviet_icons.webp"
    ico_img.save(ico_path, format="WEBP", lossless=True, method=4)
    (OUT_DIR / "data" / "daiviet_icons.json").write_text(json.dumps({
        "atlas": {"file": "daiviet_icons.webp", "w": iw, "h": ih},
        "icons": ico_place,
    }, separators=(",", ":")), encoding="utf-8")
    print(f"Saved {ico_path.name}: {iw}x{ih} ({ico_path.stat().st_size/1024:.1f} KB, {len(ico_place)} icons)")
    if zf:
        zf.close()


if __name__ == "__main__":
    main()
