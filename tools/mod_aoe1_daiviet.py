#!/usr/bin/env python3
r"""
Age of Empires 1: Rise of Rome (1.0a) — Civilization #17: Đại Việt Full Mod Installer
=====================================================================================
Safely backs up original files in D:\Du_An_VS_Code\AOE 1\_backup_goc\, then:
  1. Encodes all 47 transparent PNGs from DaiViet_AoE1_Assets.zip into authentic
     AoE1 SLP 2.0N sprites (256-color 50500.bina palette, 8-team Player Color 0x06,
     translucent 0x0B shadows, 5-direction mirrored animated frames for units &
     villager chop/mine/crouch-forage/farm/build/carry animations!) and packs them
     into D:\Du_An_VS_Code\AOE 1\data2\graphics.drs (fresh SLP IDs 900+).
  2. Appends Civilization #17 ("Dai Viet") with its own Graphic IDs & Tech Tree
     Effect #218 (Farm -20% wood/+25% food, Elephant -15% cost/+10% speed, Age III-IV
     Bowmen +1 range/+1 LOS, Warships +15% speed/+10% HP; disables Horse Archer,
     Cataphract, Heavy Catapult) into D:\Du_An_VS_Code\AOE 1\data2\empires.dat,
     keeping all 16 original civilizations 100% intact!
  3. Adds string 10243 ("Dai Viet") + 9 Vietnamese hero AI leader names (4560..4569)
     into D:\Du_An_VS_Code\AOE 1\languagex.dll via official Win32 Resource API.
  4. Applies 7 surgical, byte-verified patches to Empiresx.exe (using unused code
     cave WE_COD at VA 0x7ea500) so Dai Viet appears as a brand-new 17th playable
     civilization in Single Player, Multiplayer, Scenario Editor, Random (1..17),
     and AI matches!
  5. Creates D:\Du_An_VS_Code\AOE 1\Bat_Tat_Mod_Dai_Viet.bat to toggle cleanly
     between Original (16 civs) and Dai Viet Mod (17 civs) anytime!
"""

import ctypes
import io
import math
import os
import shutil
import stat
import struct
import sys
import zipfile
import zlib
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).parent))
import extract_aoe
import build_daiviet_atlas as dv_atlas

AOE_DIR = Path(r"D:\Du_An_VS_Code\AOE 1")
BACKUP_DIR = AOE_DIR / "_backup_goc"
MOD_CACHE_DIR = AOE_DIR / "_mod_dai_viet"

# ==================== 1. BACKUP MANAGEMENT ====================
MANAGED_REL_FILES = [
    "Empiresx.exe",
    "languagex.dll",
    r"data2\empires.dat",
    r"data2\graphics.drs",
]


def ensure_backups():
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    for rel in MANAGED_REL_FILES:
        src = AOE_DIR / rel
        bak = BACKUP_DIR / rel
        bak.parent.mkdir(parents=True, exist_ok=True)
        if not bak.exists():
            if not src.exists():
                raise FileNotFoundError(f"Missing original AoE1 file: {src}")
            shutil.copy2(src, bak)
            print(f"  [BACKUP] Saved original -> {bak}")
        else:
            print(f"  [BACKUP] Using existing pristine backup: {bak}")


# ==================== 2. PALETTE & SLP 2.0N ENCODER ====================
def build_palette_lut(palette):
    """Build a fast 32x32x32 RGB -> AoE1 50500.bina palette index LUT (skipping team ramps & magenta)."""
    forbidden = set([0, 255])
    # Skip all 8 player-color 8-entry ramps (16..23, 32..39, 48..55, 64..71, 80..87, 96..103, 112..119, 128..135)
    for base in range(16, 136, 16):
        for s in range(8):
            forbidden.add(base + s)
    valid = [(i, palette[i]) for i in range(256) if i not in forbidden]

    lut = bytearray(32 * 32 * 32)
    for r5 in range(32):
        r = (r5 << 3) | (r5 >> 2)
        for g5 in range(32):
            g = (g5 << 3) | (g5 >> 2)
            base_idx = (r5 << 10) | (g5 << 5)
            for b5 in range(32):
                b = (b5 << 3) | (b5 >> 2)
                best_i = 1
                best_d = 10**9
                for idx, (pr, pg, pb) in valid:
                    dr = r - pr
                    dg = g - pg
                    db = b - pb
                    d = dr * dr * 2 + dg * dg * 4 + db * db * 3
                    if d < best_d:
                        best_d = d
                        best_i = idx
                lut[base_idx | b5] = best_i
    return lut


def rgba_to_slp_grid(im: Image.Image, lut: bytearray):
    """
    Convert an RGBA sprite image into a 2D array of pixel codes:
      -1           : transparent
      -2           : AoE1 translucent shadow (SLP cmd 0x0B)
      1000..1007   : AoE1 Player Color shade 0..7 (SLP cmd 0x06)
      0..254       : Normal palette index in 50500.bina
    """
    w, h = im.size
    px = im.load()
    rows = []
    for y in range(h):
        row = [-1] * w
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 70:
                continue
            if a == 120 or (a < 168 and r < 70 and g < 70 and b < 70):
                row[x] = -2
            elif a >= 180 and a <= 240:
                shade = max(0, min(7, round((a - 180) / 8)))
                row[x] = 1000 + shade
            elif a >= 140:
                row[x] = lut[((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)]
        rows.append(row)
    return w, h, rows


def encode_slp_row(row, left, right):
    """Encode pixels [left..right) of a scanline into AoE1 SLP 2.0N command bytes."""
    out = bytearray()
    x = left
    while x < right:
        v = row[x]
        if v == -1:
            # Skip transparent pixels
            run = 0
            while x + run < right and row[x + run] == -1 and run < 255:
                run += 1
            if run <= 63:
                out.append((run << 2) | 0x01)
            else:
                out.append(0x01)
                out.append(run)
            x += run
        elif v == -2:
            # Shadow run (0x0B)
            run = 0
            while x + run < right and row[x + run] == -2 and run < 255:
                run += 1
            if run <= 15:
                out.append((run << 4) | 0x0B)
            else:
                out.append(0x0B)
                out.append(run)
            x += run
        elif v >= 1000:
            # Player color block copy (0x06)
            run = 0
            while x + run < right and row[x + run] >= 1000 and run < 255:
                run += 1
            if run <= 15:
                out.append((run << 4) | 0x06)
            else:
                out.append(0x06)
                out.append(run)
            for k in range(run):
                out.append(row[x + k] - 1000)
            x += run
        else:
            # Normal color block copy (0x00 lesser / 0x02 greater)
            run = 0
            while x + run < right and 0 <= row[x + run] < 256 and run < 255:
                run += 1
            if run <= 63:
                out.append((run << 2) | 0x00)
            else:
                out.append(0x02 | ((run >> 4) & 0xF0))
                out.append(run & 0xFF)
            for k in range(run):
                out.append(row[x + k])
            x += run
    out.append(0x0F)  # End of row
    return bytes(out)


def encode_slp(frames_list, lut: bytearray) -> bytes:
    """
    Encode list of (PIL.Image RGBA, hx, hy) into an authentic AoE1 SLP 2.0N file!
    """
    n = len(frames_list)
    header_size = 32 + n * 32
    frame_blobs = []
    frame_meta = []

    cursor = header_size
    for im, hx, hy in frames_list:
        w, h, rows = rgba_to_slp_grid(im, lut)
        out_off = cursor
        cmd_off = out_off + h * 4
        data_start = cmd_off + h * 4

        outlines = bytearray()
        cmd_offs = bytearray()
        row_data = bytearray()

        for y in range(h):
            row = rows[y]
            l = 0
            while l < w and row[l] == -1:
                l += 1
            if l == w:
                outlines += struct.pack("<HH", 0x8000, 0x8000)
                cmd_offs += struct.pack("<I", 0)
            else:
                r = w - 1
                while r >= l and row[r] == -1:
                    r -= 1
                right_pad = w - 1 - r
                outlines += struct.pack("<HH", l, right_pad)
                cmd_offs += struct.pack("<I", data_start + len(row_data))
                row_data += encode_slp_row(row, l, r + 1)

        blob = bytes(outlines) + bytes(cmd_offs) + bytes(row_data)
        frame_blobs.append(blob)
        frame_meta.append((cmd_off, out_off, 0, 24, w, h, hx, hy))
        cursor += len(blob)

    out = bytearray()
    out += b"2.0N"
    out += struct.pack("<i", n)
    out += b"DaiViet AoE1 Mod v1.0   "[:24].ljust(24, b"\x00")
    for cmd_off, out_off, pal_off, props, w, h, hx, hy in frame_meta:
        out += struct.pack("<IIIIiiii", cmd_off, out_off, pal_off, props, w, h, hx, hy)
    for blob in frame_blobs:
        out += blob
    return bytes(out)


# ==================== 3. PROCEDURAL ANIMATION FRAMES FOR AOE1 PC ====================
def transform_frame(im: Image.Image, hx: int, hy: int, sx=1.0, sy=1.0, rot_deg=0.0, ox=0, oy=0, tool=None):
    """
    Generate an animated sprite frame (for walk bounce, attack swing, chop axe,
    mine pickaxe, crouch-forage, build hammer, or carry bundle) preserving GPU alpha!
    """
    # Scale around hotspot
    nw = max(4, round(im.width * sx))
    nh = max(4, round(im.height * sy))
    nhx = round(hx * sx)
    nhy = round(hy * sy)
    # Use NEAREST so GPU alpha codes (120 shadow, 180+s*8 player color) NEVER blur!
    scaled = im.resize((nw, nh), Image.Resampling.NEAREST)

    pad = 24
    cw = nw + pad * 2
    ch = nh + pad * 2
    canvas = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    canvas.paste(scaled, (pad, pad))
    chx = pad + nhx
    chy = pad + nhy

    if abs(rot_deg) > 0.5:
        canvas = canvas.rotate(rot_deg, resample=Image.Resampling.NEAREST, center=(chx, chy))

    # Optional crisp pixel tool / resource bundle for Dai Viet villager PC work animations!
    if tool:
        d = ImageDraw.Draw(canvas)
        kind, phase = tool
        # Villager in AoE1 5-dir faces LEFT (negative X)!
        if kind in ("chop", "mine", "build"):
            # Swing angle in radians (facing left)
            ang = math.radians(-55 + phase * 115)
            pivot_x = chx - 4
            pivot_y = chy - int(nh * 0.48)
            tip_x = int(pivot_x - math.sin(ang) * 14)
            tip_y = int(pivot_y - math.cos(ang) * 14)
            d.line([(pivot_x, pivot_y), (tip_x, tip_y)], fill=(120, 62, 20, 255), width=2)
            if kind == "chop":
                d.polygon([(tip_x, tip_y), (tip_x - 6, tip_y - 3), (tip_x - 5, tip_y + 4)], fill=(224, 180, 72, 255))
            elif kind == "mine":
                d.line([(tip_x - 5, tip_y + 3), (tip_x + 5, tip_y - 3)], fill=(210, 220, 232, 255), width=2)
            else:
                d.rectangle([tip_x - 4, tip_y - 3, tip_x + 4, tip_y + 2], fill=(185, 115, 36, 255))
        elif kind == "forage":
            # Red berries at ground in front of crouched villager
            by = chy - 4 + int(math.sin(phase * math.pi * 2) * 2)
            d.ellipse([chx - 14, by - 2, chx - 10, by + 2], fill=(225, 45, 45, 255))
            d.ellipse([chx - 11, by + 1, chx - 7, by + 5], fill=(235, 65, 50, 255))
        elif kind.startswith("carry_"):
            col_map = {
                "carry_wood": (138, 78, 28, 255),
                "carry_gold": (245, 205, 38, 255),
                "carry_stone": (195, 204, 214, 255),
                "carry_food": (220, 60, 50, 255),
            }
            col = col_map.get(kind, (200, 160, 60, 255))
            bx = chx - 7
            by = chy - int(nh * 0.45)
            d.rectangle([bx - 4, by - 3, bx + 4, by + 3], fill=col, outline=(35, 24, 14, 255))

    bbox = canvas.getbbox()
    if not bbox:
        return im, hx, hy
    x0, y0, x1, y1 = bbox
    return canvas.crop(bbox), (chx - x0) - ox, (chy - y0) - oy


def make_5dir_frames(base_im: Image.Image, hx: int, hy: int, faces_left: bool, anim_kind: str = "stand"):
    """
    Build AoE1 5-direction mirrored SLP frame sequence (dirs 0..4: S, SW, W, NW, N).
    AoE1 mirrors SW->SE, W->E, NW->NE automatically when mirror_mode=6, n_angles=8!
    So stored directions 0..4 should face LEFT!
    """
    if faces_left:
        left_im, lhx, lhy = base_im, hx, hy
    else:
        left_im = base_im.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        lhx = base_im.width - hx
        lhy = hy

    if anim_kind == "stand":
        # 5 directions x 1 frame
        return [(left_im, lhx, lhy)] * 5, 1
    elif anim_kind == "walk":
        # 5 directions x 4 smooth walking frames
        poses = [
            (1.00, 1.00,  0.0, 0,  0),
            (0.98, 1.04,  3.5, 0, -2),
            (1.00, 0.98,  0.0, 0,  0),
            (1.02, 1.04, -3.5, 0, -2),
        ]
        unit_frames = [transform_frame(left_im, lhx, lhy, sx, sy, rot, ox, oy) for sx, sy, rot, ox, oy in poses]
        return unit_frames * 5, 4
    elif anim_kind == "attack":
        poses = [
            (0.98, 1.04, -12.0,  1, -1),
            (1.05, 0.94,  18.0, -3,  1),
            (1.03, 0.97,   9.0, -2,  0),
            (1.00, 1.00,   0.0,  0,  0),
        ]
        unit_frames = [transform_frame(left_im, lhx, lhy, sx, sy, rot, ox, oy) for sx, sy, rot, ox, oy in poses]
        return unit_frames * 5, 4
    elif anim_kind == "chop":
        poses = [
            (0.97, 1.07, -18.0,  1, -2, ("chop", 0.0)),
            (1.06, 0.93,  20.0, -3,  1, ("chop", 0.85)),
            (1.04, 0.96,  12.0, -2,  1, ("chop", 1.0)),
            (1.00, 1.01,  -6.0,  0, -1, ("chop", 0.3)),
        ]
        unit_frames = [transform_frame(left_im, lhx, lhy, sx, sy, rot, ox, oy, t) for sx, sy, rot, ox, oy, t in poses]
        return unit_frames * 5, 4
    elif anim_kind == "mine":
        poses = [
            (0.96, 1.11, -22.0,  1, -3, ("mine", 0.0)),
            (1.09, 0.85,  24.0, -3,  3, ("mine", 0.95)),
            (1.05, 0.91,  14.0, -2,  2, ("mine", 0.75)),
            (0.99, 1.02,  -8.0,  0, -1, ("mine", 0.25)),
        ]
        unit_frames = [transform_frame(left_im, lhx, lhy, sx, sy, rot, ox, oy, t) for sx, sy, rot, ox, oy, t in poses]
        return unit_frames * 5, 4
    elif anim_kind == "forage":
        # Unmistakable crouching down & plucking berries!
        poses = [
            (1.12, 0.76,  18.0, -2, 5, ("forage", 0.0)),
            (1.14, 0.72,  24.0, -3, 6, ("forage", 0.25)),
            (1.12, 0.76,  19.0, -2, 5, ("forage", 0.5)),
            (1.10, 0.80,  15.0, -1, 4, ("forage", 0.75)),
        ]
        unit_frames = [transform_frame(left_im, lhx, lhy, sx, sy, rot, ox, oy, t) for sx, sy, rot, ox, oy, t in poses]
        return unit_frames * 5, 4
    elif anim_kind == "farm":
        poses = [
            (1.06, 0.85,  14.0, -2, 3, None),
            (1.09, 0.79,  24.0, -3, 5, None),
            (1.06, 0.86,  15.0, -2, 3, None),
            (1.02, 0.94,   6.0, -1, 1, None),
        ]
        unit_frames = [transform_frame(left_im, lhx, lhy, sx, sy, rot, ox, oy, t) for sx, sy, rot, ox, oy, t in poses]
        return unit_frames * 5, 4
    elif anim_kind == "build":
        poses = [
            (0.98, 1.06, -12.0,  1, -1, ("build", 0.1)),
            (1.06, 0.91,  18.0, -2,  2, ("build", 0.9)),
            (1.02, 0.96,   8.0, -1,  1, ("build", 0.6)),
            (0.99, 1.02,  -5.0,  0,  0, ("build", 0.25)),
        ]
        unit_frames = [transform_frame(left_im, lhx, lhy, sx, sy, rot, ox, oy, t) for sx, sy, rot, ox, oy, t in poses]
        return unit_frames * 5, 4
    elif anim_kind.startswith("carry_"):
        poses = [
            (1.00, 1.00,  0.0, 0,  0, (anim_kind, 0)),
            (0.99, 1.03,  3.0, 0, -2, (anim_kind, 0)),
            (1.00, 0.98,  0.0, 0,  0, (anim_kind, 0)),
            (1.01, 1.03, -3.0, 0, -2, (anim_kind, 0)),
        ]
        unit_frames = [transform_frame(left_im, lhx, lhy, sx, sy, rot, ox, oy, t) for sx, sy, rot, ox, oy, t in poses]
        return unit_frames * 5, 4
    raise ValueError(anim_kind)


# ==================== 4. DRS ARCHIVE WRITER ====================
def write_drs(path: Path, slp_map: dict):
    """Write a valid AoE1 DRS 1.00 archive with 1 'slp' table (preserving all original IDs + new IDs)."""
    sorted_ids = sorted(slp_map.keys())
    n = len(sorted_ids)
    # Header (64 bytes) + 1 table info (12 bytes) + n file entries (12 bytes each)
    table_off = 64 + 12
    first_file_off = table_off + n * 12

    header = bytearray()
    header += b"Copyright (c) 1997 Ensemble Studios.\x1a\x00\x00\x00"[:40]
    header += b"1.00"
    header += b"tribe".ljust(12, b"\x00")
    header += struct.pack("<II", 1, first_file_off)
    # Table info: ext reversed (' pls'), table_off, n_files
    header += b" pls" + struct.pack("<II", table_off, n)

    entries = bytearray()
    payload = bytearray()
    cur_off = first_file_off
    for rid in sorted_ids:
        blob = slp_map[rid]
        entries += struct.pack("<III", rid, cur_off, len(blob))
        payload += blob
        cur_off += len(blob)

    path.write_bytes(bytes(header) + bytes(entries) + bytes(payload))


# ==================== 5. EMPIRES.DAT (VER 3.7) PATCHER ====================
def build_graphic_record(gid: int, slp_id: int, name: str, n_frames: int, n_angles: int, mirror_mode: int, layer: int = 20, frame_dur: float = 0.09) -> bytes:
    """Serialize a clean 77-byte AoE1 VER 3.7 Graphic entry (0 deltas, 0 attack sounds)."""
    nm = name.encode("latin1")[:20].ljust(21, b"\x00")
    fn = f"dv{slp_id}".encode("latin1")[:12].ljust(13, b"\x00")
    out = bytearray()
    out += nm
    out += fn
    out += struct.pack("<i", slp_id)
    # is_loaded=0, old_col=0, layer, pcol=-1 (use owner team color!), rainbow=0, replay=1
    out += struct.pack("<bbbbbb", 0, 0, layer, -1, 0, 1)
    # coords (4 shorts)
    out += struct.pack("<hhhh", 0, 0, 0, 0)
    # nd=0, snd_id=-1, atk_snd_u=0, n_frames, n_angles
    out += struct.pack("<hhBHH", 0, -1, 0, n_frames, n_angles)
    # speed_mult=0.0, frame_dur, replay_delay=0.0
    out += struct.pack("<fff", 0.0, frame_dur if n_frames > 1 else 0.0, 0.0)
    # seq_type=2 (animated) or 1, gid, mirror_mode
    out += struct.pack("<BhB", 2 if n_frames > 1 else 1, gid, mirror_mode)
    assert len(out) == 77
    return bytes(out)


def build_effect_record(name: str, cmds: list) -> bytes:
    nm = name.encode("latin1")[:30].ljust(31, b"\x00")
    out = bytearray(nm)
    out += struct.pack("<H", len(cmds))
    for ct, ca, cb, cc, cd in cmds:
        out += struct.pack("<Bhhhf", ct, ca, cb, cc, float(cd))
    return bytes(out)


def patch_civ_raw_bytes(civ_bytes: bytes, new_name: str, new_tech_tree: int, unit_gfx_overrides: dict, vill_task_overrides: dict) -> bytes:
    """
    Clone an existing AoE1 Civilization raw byte block (e.g. Shang civ 10) and surgically
    patch ONLY its civ name, techTree ID, and per-unit graphic IDs (stand, walk, atkGfx, tasks)!
    """
    buf = bytearray(civ_bytes)
    # +0: player_type (1B), +1..+21: name (20B), +21: rc (2B), +23: techTree (2B)
    buf[1:21] = new_name.encode("latin1")[:19].ljust(20, b"\x00")
    rc, _old_tt = struct.unpack_from("<hh", buf, 21)
    struct.pack_into("<h", buf, 23, new_tech_tree)

    pos = 21 + 4 + rc * 4
    buf[pos] = 3  # icon_set = 3 (East Asian)
    pos += 1
    nu = struct.unpack_from("<H", buf, pos)[0]
    pos += 2
    u_ptrs = struct.unpack_from(f"<{nu}i", buf, pos)
    pos += nu * 4

    for ui in range(nu):
        if u_ptrs[ui] == 0:
            continue
        u0 = pos
        utype, nlen, uid = struct.unpack_from("<BHh", buf, pos)
        stand_off = u0 + 11  # utype(1) + nlen(2) + uid(2) + ln(2) + ld(2) + uclass(2) = 11!
        # Verify stand_off by checking uclass/stand layout:
        # start + 5 = ln(H), +7 = ld(H), +9 = uclass(h), +11 = stand_gfx(h), +13 = die_gfx(h)
        pos = u0 + 137
        ndmg = buf[pos]
        pos += 1 + ndmg * 5 + 6 + nlen + 2

        walk_off = -1
        atk_off = -1
        task_off = -1
        nt = 0
        if utype != 90:
            if utype >= 20:
                pos += 4
            if utype >= 30:
                walk_off = pos
                pos += struct.calcsize("<hhfBhBfB")
            if utype >= 40:
                pos += struct.calcsize("<hffhhBhhB")
                nt = struct.unpack_from("<H", buf, pos)[0]
                pos += 2
                task_off = pos
                pos += nt * 59
            if utype >= 50:
                pos += 1
                na = struct.unpack_from("<H", buf, pos)[0]
                pos += 2 + na * 4
                nr = struct.unpack_from("<H", buf, pos)[0]
                pos += 2 + nr * 4
                pos += struct.calcsize("<hfffhhBh")
                atk_off = pos + struct.calcsize("<fffBf")
                pos += struct.calcsize("<fffBfhhhff")
            if utype == 60:
                pos += 9
            if utype >= 70:
                pos += 25
            if utype == 80:
                pos += 16

        if uid in unit_gfx_overrides:
            st_g, wk_g, ak_g = unit_gfx_overrides[uid]
            if st_g is not None:
                struct.pack_into("<h", buf, stand_off, st_g)
            if wk_g is not None and walk_off >= 0:
                struct.pack_into("<h", buf, walk_off, wk_g)
            if ak_g is not None and atk_off >= 0:
                cur_ak = struct.unpack_from("<h", buf, atk_off)[0]
                if cur_ak >= 0:
                    struct.pack_into("<h", buf, atk_off, ak_g)

        if uid in vill_task_overrides and task_off >= 0 and nt > 0:
            w1, w2, car = vill_task_overrides[uid]
            tp = task_off  # task[0] is always the primary work/gather task!
            if w1 is not None:
                struct.pack_into("<h", buf, tp + 49, w1)
            if w2 is not None:
                struct.pack_into("<h", buf, tp + 51, w2)
            if car is not None:
                struct.pack_into("<h", buf, tp + 53, car)

    assert pos == len(buf), f"Civ patch EOF mismatch: {pos} != {len(buf)}"
    return bytes(buf)


def patch_empires_dat(bak_dat: Path, out_dat: Path, new_gfx_specs: list, unit_gfx_overrides: dict, vill_task_overrides: dict):
    """
    Append new Graphics, Effect #218 (Dai Viet Tech Tree), and Civ #17 (Dai Viet)
    into empires.dat while keeping every existing byte of Civs 0..16 untouched!
    """
    dec = zlib.decompress(bak_dat.read_bytes(), -15)
    pos = 8

    def r(fmt):
        nonlocal pos
        sz = struct.calcsize(fmt)
        v = struct.unpack_from(fmt, dec, pos)
        pos += sz
        return v if len(v) > 1 else v[0]

    # Locate exact Graphics section boundaries
    nt_restr, nt_cnt = r("<hh")
    pos += nt_restr * 4 + nt_restr * nt_cnt * 4
    n_pcol = r("<h")
    pos += n_pcol * 36
    n_snd = r("<h")
    for _ in range(n_snd):
        _, _, ni, _ = r("<hhHi")
        pos += ni * 19

    gfx_start = pos
    n_gfx = r("<h")
    old_ptrs = list(struct.unpack_from(f"<{n_gfx}i", dec, pos))
    pos += n_gfx * 4
    gfx_raw_start = pos
    for i in range(n_gfx):
        if old_ptrs[i] == 0:
            continue
        pos += 21 + 13 + 4 + 6 + 8
        nd, _, atk_snd_u, _, n_angles = r("<hhBHH")
        pos += 12 + 4 + nd * 16 + (n_angles * 12 if atk_snd_u else 0)
    gfx_end = pos
    assert n_gfx == 941 and gfx_end == 102636, f"Unexpected graphics layout: {n_gfx}, {gfx_end}"

    # Verify Effects & Civs boundaries
    eff_start = 153996
    eff_end = 171666
    n_eff = struct.unpack_from("<i", dec, eff_start)[0]
    assert n_eff == 218

    civ_start = 171666
    civ_end = 1406659
    n_civs = struct.unpack_from("<H", dec, civ_start)[0]
    assert n_civs == 17  # Gaia + 16 civs

    # Extract Civ 10 (Shang, East Asian arch=3) raw byte range
    cpos = civ_start + 2
    civ10_range = None
    for ci in range(n_civs):
        c0 = cpos
        cpos += 21
        rc, _ = struct.unpack_from("<hh", dec, cpos)
        cpos += 4 + rc * 4 + 1
        nu = struct.unpack_from("<H", dec, cpos)[0]
        cpos += 2
        uptrs = struct.unpack_from(f"<{nu}i", dec, cpos)
        cpos += nu * 4
        for ui in range(nu):
            if uptrs[ui] == 0:
                continue
            u0 = cpos
            ut, nlen, _ = struct.unpack_from("<BHh", dec, cpos)
            cpos = u0 + 137
            nd = dec[cpos]
            cpos += 1 + nd * 5 + 6 + nlen + 2
            if ut != 90:
                if ut >= 20: cpos += 4
                if ut >= 30: cpos += struct.calcsize("<hhfBhBfB")
                if ut >= 40:
                    cpos += struct.calcsize("<hffhhBhhB")
                    nt = struct.unpack_from("<H", dec, cpos)[0]
                    cpos += 2 + nt * 59
                if ut >= 50:
                    cpos += 1
                    na = struct.unpack_from("<H", dec, cpos)[0]; cpos += 2 + na * 4
                    nr = struct.unpack_from("<H", dec, cpos)[0]; cpos += 2 + nr * 4
                    cpos += struct.calcsize("<hfffhhBh") + struct.calcsize("<fffBfhhhff")
                if ut == 60: cpos += 9
                if ut >= 70: cpos += 25
                if ut == 80: cpos += 16
        if ci == 10:
            civ10_range = (c0, cpos)
    assert cpos == civ_end and civ10_range is not None

    # 1. Build new Graphics section
    new_n_gfx = n_gfx + len(new_gfx_specs)
    new_ptrs = old_ptrs + [1] * len(new_gfx_specs)
    new_gfx_blobs = bytearray()
    for gid, slp_id, name, nf, ang, mir, lay, fdur in new_gfx_specs:
        new_gfx_blobs += build_graphic_record(gid, slp_id, name, nf, ang, mir, lay, fdur)

    # 2. Build Effect #218: Dai Viet Civ Bonuses & Balanced Tech Tree!
    dv_effect_cmds = [
        # Economy: Farm (50) -20% cost, +25% food (+62.5 food -> 312.5)
        (5, 50, -1, 100, 0.80),
        (1, 36, 1, -1, 62.5),
        # Elephants (War 46, Armored 345, Ele Archer 25): -15% cost & +10% speed
        (5, 46, -1, 100, 0.85),
        (5, 345, -1, 100, 0.85),
        (5, 25, -1, 100, 0.85),
        (5, 46, -1, 5, 1.10),
        (5, 345, -1, 5, 1.10),
        (5, 25, -1, 5, 1.10),
        # Age III-IV Archers (Improved Bowman 5, Composite Bowman 6): +1 Range & +1 LOS
        (4, 5, -1, 12, 1.0),
        (4, 5, -1, 1, 1.0),
        (4, 6, -1, 12, 1.0),
        (4, 6, -1, 1, 1.0),
        # Warships (class 22): +15% speed & +10% HP
        (5, -1, 22, 5, 1.15),
        (5, -1, 22, 0, 1.10),
        # Balanced Tech Tree Disables: no Horse Archer (60), Heavy HA (35), Cataphract (78), Heavy Catapult (37)
        (102, -1, -1, -1, 60.0),
        (102, -1, -1, -1, 35.0),
        (102, -1, -1, -1, 78.0),
        (102, -1, -1, -1, 37.0),
    ]
    dv_eff_blob = build_effect_record("Dai Viet Tech Tree", dv_effect_cmds)

    # 3. Build Civ #17 ("Dai Viet") from Shang clone with all custom Dai Viet graphic pointers!
    civ17_blob = patch_civ_raw_bytes(
        dec[civ10_range[0]:civ10_range[1]],
        "Dai Viet",
        n_eff,  # 218
        unit_gfx_overrides,
        vill_task_overrides,
    )

    # 4. Assemble final empires.dat!
    out = bytearray()
    out += dec[:gfx_start]
    out += struct.pack("<h", new_n_gfx)
    out += struct.pack(f"<{new_n_gfx}i", *new_ptrs)
    out += dec[gfx_raw_start:gfx_end]
    out += new_gfx_blobs
    out += dec[gfx_end:eff_start]
    out += struct.pack("<i", n_eff + 1)
    out += dec[eff_start + 4:eff_end]
    out += dv_eff_blob
    out += struct.pack("<H", n_civs + 1)
    out += dec[civ_start + 2:civ_end]
    out += civ17_blob
    out += dec[civ_end:]

    comp = zlib.compressobj(level=6, method=zlib.DEFLATED, wbits=-15)
    compressed = comp.compress(bytes(out)) + comp.flush()
    out_dat.write_bytes(compressed)
    print(f"  [DAT] Wrote {out_dat} ({len(compressed)/1024:.1f} KB, n_gfx={new_n_gfx}, n_eff={n_eff+1}, n_civs={n_civs+1})")


# ==================== 6. LANGUAGEX.DLL RESOURCE PATCHER ====================
def make_writable(p: Path):
    if p.exists():
        os.chmod(p, stat.S_IWRITE | stat.S_IREAD)


def patch_languagex_dll(bak_dll: Path, out_dll: Path):
    """
    Use official Win32 BeginUpdateResourceW / UpdateResourceW / EndUpdateResourceW
    to add string 10243 = "Dai Viet" and AI leader names 4560..4569 into languagex.dll!
    """
    make_writable(out_dll)
    shutil.copy2(bak_dll, out_dll)
    make_writable(out_dll)

    k32 = ctypes.windll.kernel32
    u32 = ctypes.windll.user32
    k32.LoadLibraryExW.argtypes = [ctypes.c_wchar_p, ctypes.c_void_p, ctypes.c_uint32]
    k32.LoadLibraryExW.restype = ctypes.c_void_p
    k32.FreeLibrary.argtypes = [ctypes.c_void_p]
    u32.LoadStringW.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_wchar_p, ctypes.c_int]
    k32.BeginUpdateResourceW.argtypes = [ctypes.c_wchar_p, ctypes.c_bool]
    k32.BeginUpdateResourceW.restype = ctypes.c_void_p
    k32.UpdateResourceW.argtypes = [
        ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_uint16, ctypes.c_void_p, ctypes.c_uint32
    ]
    k32.EndUpdateResourceW.argtypes = [ctypes.c_void_p, ctypes.c_bool]

    # Read existing strings in blocks we will update so nothing gets lost!
    h_read = k32.LoadLibraryExW(str(bak_dll), 0, 0x22)
    assert h_read, f"Failed to load {bak_dll}"
    buf = ctypes.create_unicode_buffer(1024)

    def read_block(block_id):
        base = (block_id - 1) * 16
        strs = []
        for i in range(16):
            n = u32.LoadStringW(h_read, base + i, buf, 1024)
            strs.append(buf.value if n > 0 else "")
        return strs

    # Block 641 holds string IDs 10240..10255 (10243 is offset 3!)
    blk_641 = read_block(641)
    # Block 286 holds string IDs 4560..4575 (4560..4569 are offsets 0..9!)
    blk_286 = read_block(286)
    k32.FreeLibrary(h_read)

    blk_641[10243 - 10240] = "Dai Viet"
    leaders = [
        "9",
        "Ngo Quyen",
        "Ly Thuong Kiet",
        "Tran Hung Dao",
        "Le Loi",
        "Nguyen Trai",
        "Hai Ba Trung",
        "Quang Trung",
        "Dinh Bo Linh",
        "Le Thanh Tong",
    ]
    for i, s in enumerate(leaders):
        blk_286[i] = s

    def pack_string_block(strs):
        b = bytearray()
        for s in strs:
            enc = s.encode("utf-16le")
            b += struct.pack("<H", len(s))
            b += enc
        return bytes(b)

    h_upd = k32.BeginUpdateResourceW(str(out_dll), False)
    assert h_upd, f"BeginUpdateResourceW failed on {out_dll}"
    RT_STRING = 6
    LANG_EN_US = 0x0409
    for bid, strs in [(641, blk_641), (286, blk_286)]:
        data = pack_string_block(strs)
        ok = k32.UpdateResourceW(h_upd, ctypes.c_void_p(RT_STRING), ctypes.c_void_p(bid), LANG_EN_US, data, len(data))
        assert ok, f"UpdateResourceW failed for block {bid}"
    ok = k32.EndUpdateResourceW(h_upd, False)
    assert ok, "EndUpdateResourceW failed"
    print(f"  [DLL] Patched {out_dll} (10243='Dai Viet', 4560..4569=9 Dai Viet leaders)")


# ==================== 7. EMPIRESX.EXE 17-CIV PATCHER ====================
def patch_empiresx_exe(bak_exe: Path, out_exe: Path):
    """
    Apply 7 byte-verified surgical patches to Empiresx.exe (Rise of Rome 1.0a) using
    the unused executable space in WE_COD (VA 0x7ea500, RA 0x172f00):
      1. Setup Civ Dropdown (0x489739): add Civ 17 ("Dai Viet", 10243) + Random=18 (10250)
      2. Scenario Editor Civ Dropdown (0x491f0b): add "Dai Viet" (10243)
      3. TRIBE_Game::get_string Civ Name (0x501c2b): civ 17 -> string 10243 ("Dai Viet")
      4. Start-Game Random Civ check & roll (0x50594d, 0x50596a): allow 1..17, random rolls 1..17!
      5. Default player civ wrap (0x500686): allow up to 17
      6. AI setupForCiv switch (0x4f5b22): civ 17 uses Carthaginian (Elephant/Naval) AI strategy
      7. reset_used_player_names (0x5086d6): clear 45 dwords (180 bytes) covering civ 17 safely!
    """
    buf = bytearray(bak_exe.read_bytes())

    def ra_text(va): return va - 0x400c00
    def ra_wecod(va): return va - 0x7ea000 + 0x172a00

    def rel32(src_va, dst_va):
        return struct.pack("<i", dst_va - (src_va + 5))

    def patch_at(va, expected_hex, new_bytes, label):
        off = ra_text(va)
        exp = bytes.fromhex(expected_hex)
        actual = bytes(buf[off:off + len(exp)])
        assert actual == exp, f"Mismatch at {label} ({hex(va)}): got {actual.hex(' ')}, expected {expected_hex}"
        assert len(new_bytes) == len(exp), f"Length mismatch at {label}"
        buf[off:off + len(new_bytes)] = new_bytes
        print(f"  [EXE] Patched {label:32s} @ {hex(va)}")

    # Verify WE_COD cave at VA 0x7ea500..0x7ea700 is 100% zero!
    cave_va = 0x7ea500
    cave_ra = ra_wecod(cave_va)
    assert all(b == 0 for b in buf[cave_ra:cave_ra + 0x200]), "WE_COD cave is not empty!"

    cave = bytearray()
    def cur_va(): return cave_va + len(cave)

    # --- STUB 1: Setup Civ Dropdown (replaces 0x489738..0x489746, 14 bytes) ---
    # Exact append_line VA from `0x489741: e8 aa 96 fd ff` -> 0x489746 + rel32
    append_line_1 = 0x489746 + struct.unpack_from("<i", buf, ra_text(0x489742))[0]
    stub1_va = cur_va()
    # mov ecx, [esi]; push 17; push 10243; call append_line
    cave += b"\x8b\x0e\x6a\x11\x68" + struct.pack("<I", 10243)
    cave += b"\xe8" + rel32(cur_va(), append_line_1)
    # mov ecx, [esi]; push 18; push 10250; call append_line
    cave += b"\x8b\x0e\x6a\x12\x68" + struct.pack("<I", 10250)
    cave += b"\xe8" + rel32(cur_va(), append_line_1)
    # jmp 0x489746
    cave += b"\xe9" + rel32(cur_va(), 0x489746)

    # --- STUB 2: Scenario Editor Civ Dropdown (replaces 0x491f0c..0x491f15, 9 bytes) ---
    # append_line_2 is called at 0x491f07 (`e8 e4 0e fd ff`), target_after_2 jumped from 0x491f10 (`e9 5c 02 00 00`)
    append_line_2 = 0x491f0c + struct.unpack_from("<i", buf, ra_text(0x491f08))[0]
    target_after_2 = 0x491f15 + struct.unpack_from("<i", buf, ra_text(0x491f11))[0]
    stub2_va = cur_va()
    # mov ecx, [edi]; push 0; push 10243; call append_line_2
    cave += b"\x8b\x0f\x6a\x00\x68" + struct.pack("<I", 10243)
    cave += b"\xe8" + rel32(cur_va(), append_line_2)
    # original: mov ecx, [edi]; push 0; jmp target_after_2
    cave += b"\x8b\x0f\x6a\x00"
    cave += b"\xe9" + rel32(cur_va(), target_after_2)

    # --- STUB 3: TRIBE_Game::get_string Civ Name (replaces 0x501c2b..0x501c3b, 16 bytes) ---
    stub3_va = cur_va()
    dv_name_block = (
        b"\x8b\x01\x57\x56\x68" + struct.pack("<I", 10243) +
        b"\xff\x50\x20\xc6\x44\x37\xff\x00\x8b\xc6\x5f\x5e\x5d\xc2\x14\x00"
    )
    cave += b"\x83\xf8\x10\x75" + bytes([len(dv_name_block)])
    cave += dv_name_block
    # .not_dv: cmp eax, 15; ja 0x501dcb; jmp dword ptr [eax*4 + 0x5024bc]
    cave += b"\x83\xf8\x0f"
    cave += b"\x0f\x87" + struct.pack("<i", 0x501dcb - (cur_va() + 6))
    cave += b"\xff\x24\x85" + struct.pack("<I", 0x5024bc)

    # --- STUB 5: TribeAI::setupForCiv (replaces 0x4f5b22..0x4f5b32, 16 bytes) ---
    stub5_va = cur_va()
    # cmp eax, 16; jne +5; mov eax, 13 (Carthage Elephant/Naval AI!)
    cave += b"\x83\xf8\x10\x75\x05\xb8\x0d\x00\x00\x00"
    # cmp eax, 15; ja 0x4f5c58; jmp dword ptr [eax*4 + 0x4f7444]
    cave += b"\x83\xf8\x0f"
    cave += b"\x0f\x87" + struct.pack("<i", 0x4f5c58 - (cur_va() + 6))
    cave += b"\xff\x24\x85" + struct.pack("<I", 0x4f7444)

    # Write cave into WE_COD!
    buf[cave_ra:cave_ra + len(cave)] = cave
    print(f"  [EXE] Wrote {len(cave)} bytes of trampoline stubs into WE_COD @ {hex(cave_va)}")

    # Apply the 8 patches in .text!
    patch_at(0x489738, "8b 0e 6a 11 68 0a 28 00 00 e8 aa 96 fd ff",
             b"\xe9" + rel32(0x489738, stub1_va) + b"\x90" * 9, "Setup Civ Dropdown (+17,Rnd=18)")
    patch_at(0x491f0c, "8b 0f 6a 00 e9 5c 02 00 00",
             b"\xe9" + rel32(0x491f0c, stub2_va) + b"\x90" * 4, "Scenario Editor Dropdown (+17)")
    patch_at(0x501c2b, "83 f8 0f 0f 87 97 01 00 00 ff 24 85 bc 24 50 00",
             b"\xe9" + rel32(0x501c2b, stub3_va) + b"\x90" * 11, "GetCivName Switch (17->Dai Viet)")
    patch_at(0x50594d, "83 f8 10", b"\x83\xf8\x11", "Allow Civ 17 (Random > 17)")
    patch_at(0x50596a, "c1 e1 04", b"\x6b\xc9\x11", "Random Civ Roll (1..17)")
    patch_at(0x500688, "83 f8 10", b"\x83\xf8\x11", "Default Player Civ Wrap (1..17)")
    patch_at(0x4f5b22, "83 f8 0f 0f 87 2d 01 00 00 ff 24 85 44 74 4f 00",
             b"\xe9" + rel32(0x4f5b22, stub5_va) + b"\x90" * 11, "AI setupForCiv (17->Elephant AI)")
    patch_at(0x5086d7, "b9 28 00 00 00", b"\xb9\x2d\x00\x00\x00", "Reset Used Leader Names (18 civs)")

    out_exe.write_bytes(bytes(buf))
    print(f"  [EXE] Wrote {out_exe} ({len(buf):,} bytes)")


# ==================== 8. MAIN INSTALLER ====================
def main():
    print("=================================================================")
    print("  AoE 1: Rise of Rome (1.0a) — CAI DAT NEN VAN MINH #17 DAI VIET ")
    print("=================================================================")

    # Step 1: Safe pristine backup
    ensure_backups()

    # Step 2: Load AoE1 50500.bina palette & build fast RGB LUT
    print("\n[1/5] Loading 50500.bina palette from Interfac.drs...")
    interfac = extract_aoe.read_drs(AOE_DIR / "data" / "Interfac.drs")
    palette = extract_aoe.load_palette(interfac["bina"][50500])
    lut = build_palette_lut(palette)

    # Step 3: Encode all 47 Dai Viet PNGs (+ animated walk/attack/villager-work SLPs!)
    print("\n[2/5] Encoding Dai Viet 47 sprites + animated SLPs (2.0N) into data2/graphics.drs...")
    zf = None
    for cand in dv_atlas.ZIP_CANDIDATES:
        if cand.exists():
            zf = zipfile.ZipFile(cand)
            break

    # Load existing SLPs from pristine backup data2/graphics.drs
    orig_drs = extract_aoe.read_drs(BACKUP_DIR / "data2" / "graphics.drs")
    slp_map = dict(orig_drs["slp"])
    print(f"  Original data2/graphics.drs has {len(slp_map)} SLPs (max_id={max(slp_map)})")

    next_slp_id = 900
    next_gid = 941
    new_gfx_specs = []  # (gid, slp_id, name, nf, ang, mir, lay, fdur)
    key_to_gids = {}    # key -> {'stand': gid, 'walk': gid, 'atk': gid, ...}

    for key, rel, mode, dim, ax, ay, is_unit, faces_left in dv_atlas.SPRITE_SPECS:
        im = dv_atlas.open_source_png(rel, zf)
        fd, _ = dv_atlas.process_sprite(im, mode, dim, ax, ay, is_unit, key)
        base_im, hx, hy = fd["img"], fd["hx"], fd["hy"]

        if not is_unit:
            # Building: 1 crisp isometric frame (Farm uses layer=10 so units walk over it!)
            layer = 10 if key == "dv_farm" else 20
            slp_bytes = encode_slp([(base_im, hx, hy)], lut)
            slp_id = next_slp_id; next_slp_id += 1
            gid = next_gid; next_gid += 1
            slp_map[slp_id] = slp_bytes
            new_gfx_specs.append((gid, slp_id, key, 1, 1, 0, layer, 0.0))
            key_to_gids[key] = {"stand": gid}
        else:
            # Mobile unit / ship: 5-dir mirrored Stand + Walk + Attack!
            entry = {}
            for akind, fdur in [("stand", 0.0), ("walk", 0.09), ("attack", 0.11)]:
                frames, fpd = make_5dir_frames(base_im, hx, hy, faces_left, akind)
                slp_bytes = encode_slp(frames, lut)
                slp_id = next_slp_id; next_slp_id += 1
                gid = next_gid; next_gid += 1
                slp_map[slp_id] = slp_bytes
                new_gfx_specs.append((gid, slp_id, f"{key}_{akind[:2]}", fpd, 8, 6, 20, fdur))
                entry[akind] = gid

            # For male Dai Viet villager, ALSO generate full animated work & carry SLPs!
            if key == "dv_vill_m":
                for wkind in ["chop", "mine", "forage", "farm", "build", "carry_wood", "carry_gold", "carry_stone", "carry_food"]:
                    frames, fpd = make_5dir_frames(base_im, hx, hy, faces_left, wkind)
                    slp_bytes = encode_slp(frames, lut)
                    slp_id = next_slp_id; next_slp_id += 1
                    gid = next_gid; next_gid += 1
                    slp_map[slp_id] = slp_bytes
                    new_gfx_specs.append((gid, slp_id, f"dv_{wkind}", fpd, 8, 6, 20, 0.10))
                    entry[wkind] = gid
            key_to_gids[key] = entry

    if zf:
        zf.close()

    out_drs = AOE_DIR / "data2" / "graphics.drs"
    write_drs(out_drs, slp_map)
    print(f"  [DRS] Wrote {out_drs} ({out_drs.stat().st_size/1024:.1f} KB, total {len(slp_map)} SLPs, added {next_slp_id - 900} Dai Viet SLPs)")

    # Step 4: Map all Dai Viet Unit & Building IDs to new Graphic IDs in empires.dat!
    print("\n[3/5] Patching data2/empires.dat (adding Civilization #17: Dai Viet)...")
    def bld_g(k):
        g = key_to_gids[k]["stand"]
        return (g, g, g)
    def unit_g(k):
        e = key_to_gids[k]
        return (e["stand"], e["walk"], e["attack"])

    vm = key_to_gids["dv_vill_m"]
    vf = key_to_gids["dv_vill_f"]
    unit_gfx_overrides = {
        # Buildings (all 28 Dai Viet building sprites mapped!)
        109: bld_g("dv_tc_1"),       # Town Center Age I-II (Van Lang)
        71:  bld_g("dv_tc_4"),       # Town Center Age III-IV (Dien Kinh Thien)
        70:  bld_g("dv_house_3"),    # House Age I-III (3 gian)
        154: bld_g("dv_house_4"),    # House Age IV (San phoi)
        68:  bld_g("dv_granary_3"),  # Granary (Kho luong)
        103: bld_g("dv_storage"),    # Storage Pit Age I-II (Xuong duc dong + trong dong)
        105: bld_g("dv_storage"),    # Storage Pit Age III-IV
        12:  bld_g("dv_barracks"),   # Barracks Age I-II
        132: bld_g("dv_barracks"),   # Barracks Age III-IV
        87:  bld_g("dv_archery"),    # Archery Range
        101: bld_g("dv_stable_3"),   # Stable Age II-III
        86:  bld_g("dv_stable_4"),   # Stable Age IV
        49:  bld_g("dv_siege"),      # Siege Workshop (BK)
        0:   bld_g("dv_academy"),    # Military Academy (BY)
        84:  bld_g("dv_market"),     # Market Age II
        116: bld_g("dv_market"),     # Market Age III-IV
        50:  bld_g("dv_farm"),       # Wet Rice Farm (Ruong lua nuoc)
        45:  bld_g("dv_dock_1"),     # Dock Age I-II
        133: bld_g("dv_dock_3"),     # Dock Age III-IV
        104: bld_g("dv_temple"),     # One-Pillar Pagoda (Chua Mot Cot)
        82:  bld_g("dv_gov"),        # Van Mieu Khue Van Cac (BC)
        276: bld_g("dv_wonder"),     # Doan Mon Thang Long (Wonder 5x5)
        79:  bld_g("dv_tower_1"),    # Watch Tower (Choi tre)
        199: bld_g("dv_tower_2"),    # Sentry Tower (Choi go)
        69:  bld_g("dv_tower_3"),    # Guard Tower (Vong lau gach do)
        278: bld_g("dv_tower_3"),    # Ballista Tower
        72:  bld_g("dv_wall_1"),     # Small Wall (Luy tre lang)
        117: bld_g("dv_wall_2"),     # Medium Wall (Thanh dat Co Loa)
        155: bld_g("dv_wall_3"),     # Fortified Wall (Thanh da Nha Ho)

        # Villagers (base + all worker role IDs!)
        83:  unit_g("dv_vill_m"),
        118: (vm["stand"], vm["walk"], vm["build"]),
        120: (vf["stand"], vf["walk"], vm["forage"]),
        122: unit_g("dv_vill_m"),
        123: (vm["stand"], vm["walk"], vm["chop"]),
        124: (vm["stand"], vm["walk"], vm["mine"]),
        251: (vm["stand"], vm["walk"], vm["mine"]),
        259: (vf["stand"], vf["walk"], vm["farm"]),

        # Infantry & Archers
        73:  unit_g("dv_axeman"),
        74:  unit_g("dv_axeman"),
        347: unit_g("dv_slinger"),
        75:  unit_g("dv_swordsman"),
        76:  unit_g("dv_swordsman"),
        77:  unit_g("dv_swordsman"),
        282: unit_g("dv_swordsman"),
        93:  unit_g("dv_hoplite"),
        94:  unit_g("dv_hoplite"),
        291: unit_g("dv_hoplite"),
        4:   unit_g("dv_crossbow"),
        5:   unit_g("dv_crossbow"),
        6:   unit_g("dv_crossbow"),

        # Cavalry, Elephants, Priest, Siege
        299: unit_g("dv_scout"),
        37:  unit_g("dv_cavalry"),
        38:  unit_g("dv_cavalry"),
        338: unit_g("dv_cavalry"),
        46:  unit_g("dv_ele_3"),
        25:  unit_g("dv_ele_3"),
        345: unit_g("dv_ele_4"),
        125: unit_g("dv_priest"),
        35:  unit_g("dv_catapult"),
        36:  unit_g("dv_catapult"),
        11:  unit_g("dv_ballista"),
        279: unit_g("dv_ballista"),

        # Naval (all 5 custom Dai Viet ship classes!)
        13:  unit_g("dv_fish_boat"),
        14:  unit_g("dv_fish_boat"),
        15:  unit_g("dv_trade_boat"),
        16:  unit_g("dv_trade_boat"),
        17:  unit_g("dv_transport"),
        18:  unit_g("dv_transport"),
        19:  unit_g("dv_ship"),
        20:  unit_g("dv_ship"),
        21:  unit_g("dv_ship"),
        250: unit_g("dv_ship"),
        277: unit_g("dv_ship"),
        360: unit_g("dv_fire_galley"),
    }
    vill_task_overrides = {
        118: (vm["build"], None, None),
        120: (vm["forage"], None, vm["carry_food"]),
        123: (vm["chop"], vm["chop"], vm["carry_wood"]),
        124: (vm["mine"], None, vm["carry_stone"]),
        251: (vm["mine"], None, vm["carry_gold"]),
        259: (vm["farm"], None, vm["carry_food"]),
    }

    patch_empires_dat(
        BACKUP_DIR / "data2" / "empires.dat",
        AOE_DIR / "data2" / "empires.dat",
        new_gfx_specs,
        unit_gfx_overrides,
        vill_task_overrides,
    )

    # Step 5: Patch languagex.dll
    print("\n[4/5] Patching languagex.dll (10243='Dai Viet' + 9 Vietnamese hero names)...")
    patch_languagex_dll(BACKUP_DIR / "languagex.dll", AOE_DIR / "languagex.dll")

    # Step 6: Patch Empiresx.exe
    print("\n[5/5] Patching Empiresx.exe for native 17th civilization (Dai Viet)...")
    patch_empiresx_exe(BACKUP_DIR / "Empiresx.exe", AOE_DIR / "Empiresx.exe")

    # Step 7: Cache modded files & write 1-click toggle .bat!
    MOD_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    for rel in MANAGED_REL_FILES:
        dst = MOD_CACHE_DIR / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(AOE_DIR / rel, dst)

    bat_path = AOE_DIR / "Bat_Tat_Mod_Dai_Viet.bat"
    bat_path.write_text(
        "@echo off\r\n"
        "chcp 65001 >nul\r\n"
        "title AoE 1 Rise of Rome — Bat / Tat Mod Dai Viet (17 Quan)\r\n"
        "echo ============================================================\r\n"
        "echo   CHUYEN DOI BAN GOC (16 QUAN) <-> MOD DAI VIET (17 QUAN)\r\n"
        "echo ============================================================\r\n"
        "echo  [1] BAT Mod Dai Viet (17 Nen Van Minh)\r\n"
        "echo  [2] KHOI PHUC Ban Goc AoE 1 (16 Nen Van Minh)\r\n"
        "echo  [3] Mo Game (Empiresx.exe)\r\n"
        "set /p ch=Chon (1/2/3): \r\n"
        "if \"%ch%\"==\"1\" (\r\n"
        "  copy /Y \"_mod_dai_viet\\Empiresx.exe\" \"Empiresx.exe\" >nul\r\n"
        "  copy /Y \"_mod_dai_viet\\languagex.dll\" \"languagex.dll\" >nul\r\n"
        "  copy /Y \"_mod_dai_viet\\data2\\empires.dat\" \"data2\\empires.dat\" >nul\r\n"
        "  copy /Y \"_mod_dai_viet\\data2\\graphics.drs\" \"data2\\graphics.drs\" >nul\r\n"
        "  echo [OK] Da BAT Mod Dai Viet (17 Quan)! Chay Empiresx.exe de choi!\r\n"
        ")\r\n"
        "if \"%ch%\"==\"2\" (\r\n"
        "  copy /Y \"_backup_goc\\Empiresx.exe\" \"Empiresx.exe\" >nul\r\n"
        "  copy /Y \"_backup_goc\\languagex.dll\" \"languagex.dll\" >nul\r\n"
        "  copy /Y \"_backup_goc\\data2\\empires.dat\" \"data2\\empires.dat\" >nul\r\n"
        "  copy /Y \"_backup_goc\\data2\\graphics.drs\" \"data2\\graphics.drs\" >nul\r\n"
        "  echo [OK] Da KHOI PHUC ban goc AoE 1 (16 Quan)!\r\n"
        ")\r\n"
        "if \"%ch%\"==\"3\" (\r\n"
        "  start \"\" \"Empiresx.exe\"\r\n"
        ")\r\n"
        "pause\r\n",
        encoding="utf-8",
    )
    print(f"\n[DONE] Created 1-click toggle script: {bat_path}")
    print("       Launch D:\\Du_An_VS_Code\\AOE 1\\Empiresx.exe to play Dai Viet (#17)!")


if __name__ == "__main__":
    main()
