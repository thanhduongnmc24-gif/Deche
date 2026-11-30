#!/usr/bin/env python3
r"""
Age of Empires 1 + Rise of Rome (1.0a) Complete Asset & Data Extractor
Reads binary archives from D:\Du_An_VS_Code\AOE 1 and outputs GPU-ready
WebGL2 Texture Atlases (lossless WebP), authentic WAV SFX, and JSON databases
into DeCheMobile/WebGame/.
"""

import os
import re
import json
import zlib
import struct
import glob
from pathlib import Path
from PIL import Image

AOE_DIR = Path(r"D:\Du_An_VS_Code\AOE 1")
OUT_DIR = Path(r"d:\Du_An_VS_Code\Deche-main\DeCheMobile\WebGame")

# ==================== DRS ARCHIVE READER ====================
def read_drs(path: Path) -> dict:
    out = {}
    if not path.exists():
        return out
    data = path.read_bytes()
    nt, _ = struct.unpack_from("<ii", data, 56)
    pos = 64
    tables = []
    for _ in range(nt):
        ext = data[pos:pos+4][::-1].decode("latin1").strip("\x00 ")
        off, cnt = struct.unpack_from("<ii", data, pos+4)
        pos += 12
        tables.append((ext, off, cnt))
    for ext, off, cnt in tables:
        entries = {}
        for i in range(cnt):
            rid, roff, rsz = struct.unpack_from("<iii", data, off + i*12)
            entries[rid] = data[roff:roff+rsz]
        out[ext] = entries
    return out


def load_palette(bina_bytes: bytes) -> list:
    lines = [ln.strip() for ln in bina_bytes.decode("latin1").splitlines() if ln.strip()]
    # JASC-PAL / 0100 / 256 / R G B ...
    idx = 0
    if lines and lines[0].upper().startswith("JASC"):
        idx = 2  # skip 'JASC-PAL' and '0100'
    count = int(lines[idx])
    idx += 1
    pal = []
    for i in range(count):
        if idx + i < len(lines):
            parts = lines[idx + i].split()
            if len(parts) >= 3:
                pal.append((int(parts[0]), int(parts[1]), int(parts[2])))
                continue
        pal.append((0, 0, 0))
    while len(pal) < 256:
        pal.append((0, 0, 0))
    return pal


# ==================== SLP 2.0N DECODER ====================
# Alpha encoding for WebGL2 GPU Shader:
#   A = 0              -> Transparent
#   A = 120            -> Shadow pixel (black ~45% opacity)
#   A = 180 + shade*8  -> Player Color pixel (shade 0..7, RGB stores Player 0 Blue as preview)
#   A = 255            -> Normal opaque pixel
def decode_slp(slp_bytes: bytes, palette: list, max_frames=None, encode_player_color=True):
    if len(slp_bytes) < 32:
        return []
    n_frames = struct.unpack_from("<i", slp_bytes, 4)[0]
    if n_frames <= 0 or n_frames > 2000:
        return []

    frame_headers = []
    for i in range(n_frames):
        off = 32 + i * 32
        cmd_off, out_off, pal_off, props, w, h, hx, hy = struct.unpack_from("<IIIIiiii", slp_bytes, off)
        frame_headers.append((cmd_off, out_off, w, h, hx, hy))

    indices = list(range(n_frames))
    if max_frames is not None and n_frames > max_frames:
        indices = [round(i * (n_frames - 1) / (max_frames - 1)) for i in range(max_frames)]

    # Base player 0 blue ramp (indices 16..23 in 50500.bina)
    p0_ramp = [palette[16 + s] for s in range(8)]

    decoded = []
    for fi in indices:
        cmd_off, out_off, w, h, hx, hy = frame_headers[fi]
        if w <= 0 or h <= 0 or w > 2048 or h > 2048:
            decoded.append(None)
            continue
        buf = bytearray(w * h * 4)
        for row in range(h):
            left, right = struct.unpack_from("<HH", slp_bytes, out_off + row * 4)
            if left == 0x8000 or right == 0x8000:
                continue
            row_cmd_off = struct.unpack_from("<I", slp_bytes, cmd_off + row * 4)[0]
            x = left
            p = row_cmd_off
            row_base = row * w * 4
            while p < len(slp_bytes):
                cmd = slp_bytes[p]
                p += 1
                low = cmd & 0x0F
                if low == 0x0F:
                    break
                if (cmd & 0x03) == 0x00:
                    # Lesser block copy
                    cnt = cmd >> 2
                    for _ in range(cnt):
                        if p >= len(slp_bytes): break
                        ci = slp_bytes[p]; p += 1
                        if 0 <= x < w:
                            r, g, b = palette[ci]
                            o = row_base + x * 4
                            buf[o] = r; buf[o+1] = g; buf[o+2] = b; buf[o+3] = 255
                        x += 1
                elif (cmd & 0x03) == 0x01:
                    # Lesser skip
                    cnt = cmd >> 2
                    if cnt == 0:
                        if p < len(slp_bytes):
                            cnt = slp_bytes[p]; p += 1
                    x += cnt
                elif low == 0x02:
                    # Greater block copy
                    if p >= len(slp_bytes): break
                    cnt = ((cmd & 0xF0) << 4) + slp_bytes[p]; p += 1
                    for _ in range(cnt):
                        if p >= len(slp_bytes): break
                        ci = slp_bytes[p]; p += 1
                        if 0 <= x < w:
                            r, g, b = palette[ci]
                            o = row_base + x * 4
                            buf[o] = r; buf[o+1] = g; buf[o+2] = b; buf[o+3] = 255
                        x += 1
                elif low == 0x03:
                    # Greater skip
                    if p >= len(slp_bytes): break
                    cnt = ((cmd & 0xF0) << 4) + slp_bytes[p]; p += 1
                    x += cnt
                elif low == 0x06:
                    # Player color block copy
                    cnt = cmd >> 4
                    if cnt == 0:
                        if p >= len(slp_bytes): break
                        cnt = slp_bytes[p]; p += 1
                    for _ in range(cnt):
                        if p >= len(slp_bytes): break
                        shade = slp_bytes[p] & 7; p += 1
                        if 0 <= x < w:
                            r, g, b = p0_ramp[shade]
                            o = row_base + x * 4
                            buf[o] = r; buf[o+1] = g; buf[o+2] = b
                            buf[o+3] = (180 + shade * 8) if encode_player_color else 255
                        x += 1
                elif low == 0x07:
                    # Fill color run
                    cnt = cmd >> 4
                    if cnt == 0:
                        if p >= len(slp_bytes): break
                        cnt = slp_bytes[p]; p += 1
                    if p >= len(slp_bytes): break
                    ci = slp_bytes[p]; p += 1
                    r, g, b = palette[ci]
                    for _ in range(cnt):
                        if 0 <= x < w:
                            o = row_base + x * 4
                            buf[o] = r; buf[o+1] = g; buf[o+2] = b; buf[o+3] = 255
                        x += 1
                elif low == 0x0A:
                    # Player color fill run
                    cnt = cmd >> 4
                    if cnt == 0:
                        if p >= len(slp_bytes): break
                        cnt = slp_bytes[p]; p += 1
                    if p >= len(slp_bytes): break
                    shade = slp_bytes[p] & 7; p += 1
                    r, g, b = p0_ramp[shade]
                    a_val = (180 + shade * 8) if encode_player_color else 255
                    for _ in range(cnt):
                        if 0 <= x < w:
                            o = row_base + x * 4
                            buf[o] = r; buf[o+1] = g; buf[o+2] = b; buf[o+3] = a_val
                        x += 1
                elif low == 0x0B:
                    # Shadow run
                    cnt = cmd >> 4
                    if cnt == 0:
                        if p >= len(slp_bytes): break
                        cnt = slp_bytes[p]; p += 1
                    for _ in range(cnt):
                        if 0 <= x < w:
                            o = row_base + x * 4
                            buf[o] = 0; buf[o+1] = 0; buf[o+2] = 0; buf[o+3] = 120
                        x += 1
                elif low == 0x0E:
                    # Extended command
                    sub = cmd >> 4
                    if sub in (0x4, 0x6):
                        x += 1
                    elif sub in (0x5, 0x7):
                        if p < len(slp_bytes):
                            cnt = slp_bytes[p]; p += 1
                            x += cnt
                else:
                    break

        img = Image.frombytes("RGBA", (w, h), bytes(buf))
        # Tight-crop transparent border while adjusting hotspot!
        bbox = img.getbbox()
        if bbox is None:
            decoded.append({"img": Image.new("RGBA", (1, 1), (0, 0, 0, 0)), "w": 1, "h": 1, "hx": 0, "hy": 0, "fi": fi})
        else:
            x0, y0, x1, y1 = bbox
            cropped = img.crop(bbox)
            decoded.append({
                "img": cropped,
                "w": x1 - x0,
                "h": y1 - y0,
                "hx": hx - x0,
                "hy": hy - y0,
                "fi": fi
            })
    return decoded


# ==================== TEXTURE ATLAS PACKER ====================
class ShelfAtlasPacker:
    """Packs cropped RGBA sprite frames tightly into 2048x2048 WebP atlases."""
    def __init__(self, max_size=2048, pad=1):
        self.max_size = max_size
        self.pad = pad
        self.items = []  # (key, frame_idx, w, h, hx, hy, img)

    def add(self, key, frame_idx, frame_dict):
        self.items.append((key, frame_idx, frame_dict["w"], frame_dict["h"], frame_dict["hx"], frame_dict["hy"], frame_dict["img"]))

    def pack(self, out_dir: Path, prefix="atlas"):
        out_dir.mkdir(parents=True, exist_ok=True)
        # Sort by height descending for tight shelf packing
        sorted_items = sorted(self.items, key=lambda it: (-it[3], -it[2]))
        atlases = []  # list of (Image, shelves)
        placements = {}  # key -> {frame_idx: [atlas_idx, x, y, w, h, hx, hy]}

        def new_atlas():
            return {"img": Image.new("RGBA", (self.max_size, self.max_size), (0, 0, 0, 0)), "shelves": [], "used_h": 0, "max_x": 0}

        for key, fidx, w, h, hx, hy, im in sorted_items:
            placed = False
            pw = w + self.pad
            ph = h + self.pad
            for ai, at in enumerate(atlases):
                # Find best fitting shelf
                best_s = None
                best_waste = 999999
                for s in at["shelves"]:
                    if s["x"] + pw <= self.max_size and ph <= s["h"]:
                        waste = s["h"] - ph
                        if waste < best_waste:
                            best_waste = waste
                            best_s = s
                if best_s is not None and best_waste <= 24:
                    px, py = best_s["x"], best_s["y"]
                    best_s["x"] += pw
                    at["img"].paste(im, (px, py))
                    at["max_x"] = max(at["max_x"], best_s["x"])
                    placements.setdefault(key, {})[fidx] = [ai, px, py, w, h, hx, hy]
                    placed = True
                    break
                # Or open a new shelf in this atlas
                if at["used_h"] + ph <= self.max_size:
                    py = at["used_h"]
                    at["shelves"].append({"x": pw, "y": py, "h": ph})
                    at["used_h"] += ph
                    at["img"].paste(im, (0, py))
                    at["max_x"] = max(at["max_x"], pw)
                    placements.setdefault(key, {})[fidx] = [ai, 0, py, w, h, hx, hy]
                    placed = True
                    break
            if not placed:
                at = new_atlas()
                ai = len(atlases)
                atlases.append(at)
                at["shelves"].append({"x": pw, "y": 0, "h": ph})
                at["used_h"] = ph
                at["max_x"] = pw
                at["img"].paste(im, (0, 0))
                placements.setdefault(key, {})[fidx] = [ai, 0, 0, w, h, hx, hy]

        atlas_files = []
        for ai, at in enumerate(atlases):
            # Crop unused bottom/right space to power-of-2 or tight multiple of 16
            cw = min(self.max_size, max(64, ((at["max_x"] + 15) // 16) * 16))
            ch = min(self.max_size, max(64, ((at["used_h"] + 15) // 16) * 16))
            cropped = at["img"].crop((0, 0, cw, ch))
            fname = f"{prefix}_{ai}.webp"
            fpath = out_dir / fname
            cropped.save(fpath, format="WEBP", lossless=True, method=4)
            atlas_files.append({"file": fname, "w": cw, "h": ch, "bytes": fpath.stat().st_size})
        return atlas_files, placements


# ==================== EMPIRES.DAT (VER 3.7) PARSER ====================
def parse_empires_dat(dat_path: Path):
    dec = zlib.decompress(dat_path.read_bytes(), -15)
    pos = 8  # skip 'VER 3.7\x00'

    def r(fmt):
        nonlocal pos
        sz = struct.calcsize(fmt)
        v = struct.unpack_from(fmt, dec, pos)
        pos += sz
        return v if len(v) > 1 else v[0]

    def rb(n):
        nonlocal pos
        b = dec[pos:pos+n]; pos += n; return b

    # 1. Terrain restrictions
    nt_restr, nt_cnt = r("<hh")
    pos += nt_restr * 4 + nt_restr * nt_cnt * 4

    # 2. Player colors
    n_pcol = r("<h")
    player_colors = []
    for _ in range(n_pcol):
        cname = rb(30).split(b"\x00")[0].decode("latin1", errors="replace")
        pid, mcol, ctype = r("<iBB")
        player_colors.append({"id": pid, "name": cname, "minimap": mcol, "type": ctype})

    # 3. Sounds
    n_snd = r("<h")
    sounds = {}
    for _ in range(n_snd):
        sid, delay, ni, cache = r("<hhHi")
        items = []
        for _ in range(ni):
            fn = rb(13).split(b"\x00")[0].decode("latin1", errors="replace")
            rid, prob = r("<ih")
            items.append({"file": fn, "rid": rid, "prob": prob})
        sounds[sid] = items

    # 4. Graphics
    n_gfx = r("<h")
    ptrs = [r("<i") for _ in range(n_gfx)]
    graphics = {}
    for i in range(n_gfx):
        if ptrs[i] == 0:
            continue
        name = rb(21).split(b"\x00")[0].decode("latin1", errors="replace")
        fname = rb(13).split(b"\x00")[0].decode("latin1", errors="replace")
        slp_id = r("<i")
        is_loaded, old_col, layer, pcol, rainbow, replay = r("<bbbbbb")
        coords = r("<hhhh")
        nd, snd_id, atk_snd_u, n_frames, n_angles = r("<hhBHH")
        spd_m, frame_dur, replay_delay = r("<fff")
        seq_t, gid, mirror_mode = r("<BhB")
        deltas = []
        for _ in range(nd):
            dgid, p1, p2, p3, ox, oy, da, p4 = (r("<h"), r("<h"), r("<i"), r("<h"), r("<h"), r("<h"), r("<h"), 0)
            deltas.append({"gid": dgid, "ox": ox, "oy": oy})
        if atk_snd_u:
            pos += n_angles * 12
        graphics[gid] = {
            "id": gid, "name": name, "fname": fname, "slp": slp_id,
            "frames": n_frames, "angles": n_angles, "dur": round(frame_dur, 4),
            "mirror": mirror_mode, "sound": snd_id, "layer": layer, "deltas": deltas
        }

    # 5. Tech Effects (verified exact start=153996, end=171666)
    pos = 153996
    n_eff = r("<i")
    effects = []
    for ei in range(n_eff):
        ename = rb(31).split(b"\x00")[0].decode("latin1", errors="replace")
        nc = r("<H")
        cmds = []
        for _ in range(nc):
            ct, ca, cb, cc, cd = r("<Bhhhf")
            cmds.append([ct, ca, cb, cc, round(cd, 4)])
        effects.append({"id": ei, "name": ename, "cmds": cmds})

    assert pos == 171666, f"TechEffects end mismatch: {pos}"

    # 6. Civilizations & Units
    def parse_unit_at():
        nonlocal pos
        start = pos
        utype = r("<B")
        nlen = r("<H")
        uid = r("<h")
        ln, ld, uclass, stand_gfx, die_gfx = r("<HHhhh")
        ugfx, umode = r("<hB")
        hp = r("<h")
        los = r("<f")
        garr = r("<B")
        rx, ry, rz = r("<fff")
        tsnd, dead_id = r("<hh")
        pmode, amode = r("<BB")
        icon_id = r("<h")
        pos = start + 137
        ndmg = r("<B")
        dmg_gfx = []
        for _ in range(ndmg):
            dg, dp, d1, d2 = r("<hBBB")
            dmg_gfx.append([dg, dp])
        sel_snd, die_snd, atk_react, conv_t = r("<hhBB")
        uname = rb(nlen).split(b"\x00")[0].decode("latin1", errors="replace")
        id2 = r("<h")
        speed = 0.0; walk_gfx = -1; atk_gfx = -1; constr_gfx = -1
        attacks = []; armors = []
        max_range = 0.0; min_range = 0.0; blast_w = 0.0; reload_t = 0.0; proj_id = -1; acc = 100
        costs = []; train_time = 0; train_loc = -1; btn_id = 0; atk_snd = -1; mov_snd = -1
        if utype != 90:
            if utype >= 20:
                speed = r("<f")
            if utype >= 30:
                walk_gfx, _, _, _, _, _, _, _ = r("<hhfBhBfB")
            if utype >= 40:
                _, _, _, _, _, _, atk_snd, mov_snd, _ = r("<hffhhBhhB")
                nt = r("<H")
                pos += nt * 59
            if utype >= 50:
                _ = r("<B")
                na = r("<H")
                attacks = [list(r("<hh")) for _ in range(na)]
                nr = r("<H")
                armors = [list(r("<hh")) for _ in range(nr)]
                _, max_range, blast_w, reload_t, proj_id, acc, _, _ = r("<hfffhhBh")
                _, _, _, _, min_range, atk_gfx, _, _, _, _ = r("<fffBfhhhff")
            if utype == 60:
                pos += 9
            if utype >= 70:
                for _ in range(3):
                    ct, ca, cp = r("<hhH")
                    if cp and ct >= 0:
                        costs.append([ct, ca])
                train_time, train_loc, btn_id = r("<hhB")
                pos += 2
            if utype == 80:
                constr_gfx = r("<h")
                pos += 14
        return {
            "id": uid, "type": utype, "name": uname, "class": uclass,
            "hp": hp, "los": round(los, 2), "speed": round(speed, 2),
            "rx": round(rx, 2), "ry": round(ry, 2),
            "stand": stand_gfx, "walk": walk_gfx, "atkGfx": atk_gfx,
            "die": die_gfx, "constr": constr_gfx, "icon": icon_id,
            "attacks": attacks, "armors": armors,
            "range": round(max_range, 2), "minRange": round(min_range, 2),
            "blast": round(blast_w, 2), "reload": round(reload_t, 2),
            "proj": proj_id, "acc": acc,
            "costs": costs, "trainTime": train_time, "trainLoc": train_loc, "btn": btn_id,
            "selSnd": sel_snd, "atkSnd": atk_snd, "movSnd": mov_snd, "dieSnd": die_snd
        }

    n_civs = r("<H")
    civs = []
    for ci in range(n_civs):
        pt = r("<B")
        cname = rb(20).split(b"\x00")[0].decode("latin1", errors="replace")
        rc, tt = r("<hh")
        res = list(r(f"<{rc}f"))
        icon_set = r("<B")
        nu = r("<H")
        u_ptrs = r(f"<{nu}i")
        units = {}
        for ui in range(nu):
            if u_ptrs[ui] != 0:
                u = parse_unit_at()
                units[u["id"]] = u
        civs.append({"id": ci, "name": cname, "arch": icon_set, "techTree": tt, "units": units})

    assert pos == 1406659, f"Civs end mismatch: {pos}"

    # 7. Researches
    n_res = r("<H")
    researches = []
    for ri in range(n_res):
        req = [x for x in r("<4h") if x >= 0]
        costs = []
        for _ in range(3):
            rt, ra, rp = r("<hhB")
            if rp and rt >= 0:
                costs.append([rt, ra])
        nreq, rloc, ln, ld, rtime, eff, rtype, icon, btn, lh, ltt, htk, nlen = r("<hhhhhhh hBiiiH".replace(" ", ""))
        rname = rb(nlen).split(b"\x00")[0].decode("latin1", errors="replace")
        researches.append({
            "id": ri, "name": rname, "req": req, "nreq": nreq,
            "loc": rloc, "time": rtime, "eff": eff, "icon": icon, "btn": btn, "costs": costs
        })

    assert pos == len(dec), f"EOF mismatch: {pos} != {len(dec)}"
    return {
        "playerColors": player_colors,
        "sounds": sounds,
        "graphics": graphics,
        "effects": effects,
        "civs": civs,
        "researches": researches
    }


# ==================== AI FILES (.ai / .per / rules.rps) PARSER ====================
def parse_ai_files():
    data2 = AOE_DIR / "data2"
    profiles = {"buildOrders": {}, "personalities": {}, "rps": {}}

    # 1. Build Orders (*.ai)
    for ai_file in sorted(data2.glob("*.ai")):
        key = ai_file.stem
        steps = []
        for line in ai_file.read_text("latin1", errors="replace").splitlines():
            line = line.split("//")[0].strip()
            if not line:
                continue
            parts = line.split()
            if len(parts) >= 4 and parts[0][0] in ("B", "U", "R", "C", "T") and parts[0][1:].isdigit():
                kind = parts[0][0]
                obj_id = int(parts[0][1:])
                name = parts[1]
                try:
                    qty = int(parts[2])
                    parent = int(parts[3])
                except ValueError:
                    continue
                steps.append([kind, obj_id, qty, parent])
        if steps:
            profiles["buildOrders"][key] = steps

    # 2. Personalities (*.per)
    for per_file in sorted(data2.glob("*.per")):
        vals = {}
        for line in per_file.read_text("latin1", errors="replace").splitlines():
            line = line.split("//")[0].strip()
            parts = line.split()
            if len(parts) >= 2 and parts[0].lstrip("-").isdigit() and parts[1].lstrip("-").isdigit():
                vals[int(parts[0])] = int(parts[1])
        if vals:
            profiles["personalities"][per_file.stem] = vals

    # 3. Rock-Paper-Scissors Counter Table (rules.rps)
    rps_path = data2 / "rules.rps"
    if rps_path.exists():
        for line in rps_path.read_text("latin1", errors="replace").splitlines():
            line = line.split("//")[0].strip()
            parts = line.split()
            if len(parts) >= 3 and all(p.isdigit() for p in parts[:3]):
                ref_u, vs_u, score = int(parts[0]), int(parts[1]), int(parts[2])
                profiles["rps"].setdefault(str(ref_u), {})[str(vs_u)] = score

    return profiles


# ==================== SCENARIO (.scn / .scx) PARSER ====================
def parse_scenarios():
    scen_dir = AOE_DIR / "scenario"
    targets = [
        ("hill_country", "Hill Country (8P)", "Multiplayer Hill Country (8-Player maximum).scn"),
        ("gold_rush", "Gold Rush (8P)", "Multiplayer Gold Rush (8-Player maximum).scn"),
        ("oasis", "Oasis (8P)", "Multiplayer Oasis (8-Player only).scn"),
        ("crossroads", "Crossroads (8P)", "Multiplayer Crossroads (8-Player only).scn"),
        ("border_patrol", "Border Patrol (8P)", "Multiplayer Border Patrol (8-Player only).scn"),
        ("4v4_classic", "4V4 Kinh Điển", "4V4地图.scx"),
    ]
    # Keep Gaia resources & player starting objects of playable types
    keep_gaia_types = {
        59, 66, 102, 65, 48, 126, 1, 52, 53, 260, 370, 10, 158, 159, 163,
        56, 113, 114, 121, 129, 134, 135, 136, 137, 138, 139, 140, 141, 142,
        143, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153, 161, 192, 193,
        194, 195, 197, 198, 203, 226, 365, 366, 367, 391, 392, 393
    }
    scenarios = {}
    for sid, label, fname in targets:
        fpath = scen_dir / fname
        if not fpath.exists():
            continue
        raw = fpath.read_bytes()
        hlen = struct.unpack_from("<i", raw, 4)[0]
        try:
            body = zlib.decompress(raw[8+hlen:], -15)
        except Exception:
            continue

        # Locate tile grid (w == h, followed by w*h 3-byte tiles)
        found = None
        for off in range(0, len(body) - 100):
            w, h = struct.unpack_from("<ii", body, off)
            if w == h and 60 <= w <= 255 and off + 8 + w * h * 3 + 132 < len(body):
                sample = body[off+8:off+8+90]
                if all(sample[k] <= 25 and sample[k+1] <= 7 and sample[k+2] == 0 for k in range(0, 90, 3)):
                    # Verify n_players right after tiles == 9
                    n_pl = struct.unpack_from("<i", body, off + 8 + w * h * 3)[0]
                    if n_pl == 9:
                        found = (off, w, h)
                        break
        if not found:
            continue

        off, w, h = found
        tiles_raw = body[off+8:off+8+w*h*3]

        # Downsample large 200x200 maps cleanly to 120x120 for ultra-fast iPhone 60fps performance
        target_sz = min(w, 120)
        scale = w / target_sz
        terr_rle = []
        elev_rle = []
        t_flat = []
        e_flat = []
        for ty in range(target_sz):
            sy = min(h - 1, int(ty * scale))
            for tx in range(target_sz):
                sx = min(w - 1, int(tx * scale))
                idx = (sy * w + sx) * 3
                t_flat.append(tiles_raw[idx])
                e_flat.append(tiles_raw[idx + 1])

        def rle_encode(arr):
            out = []
            if not arr: return out
            cur = arr[0]; cnt = 1
            for v in arr[1:]:
                if v == cur:
                    cnt += 1
                else:
                    out.append(cur); out.append(cnt)
                    cur = v; cnt = 1
            out.append(cur); out.append(cnt)
            return out

        # Parse players & Gaia objects
        p = off + 8 + w * h * 3 + 4 + 8 * 16
        gaia_objs = []
        player_starts = []
        for pl in range(9):
            uc = struct.unpack_from("<i", body, p)[0]; p += 4
            p_objs = []
            for k in range(uc):
                x, y, z, uid, utype, st, rot = struct.unpack_from("<fffihBf", body, p)
                p += 23
                sx = round(x / scale, 1)
                sy = round(y / scale, 1)
                if pl == 0:
                    if utype in keep_gaia_types:
                        # Thin out dense forest slightly when downscaling so trees don't overlap
                        gaia_objs.append([utype, sx, sy])
                else:
                    p_objs.append([utype, sx, sy])
            if pl > 0 and p_objs:
                player_starts.append(p_objs)

        # Deduplicate overlapping trees on same integer tile after downscaling
        seen_tree = set()
        clean_gaia = []
        for ut, sx, sy in gaia_objs:
            if ut in (59, 66, 102, 65, 48, 126, 1, 52, 53, 260, 370, 10, 158, 159, 163):
                clean_gaia.append([ut, sx, sy])
            else:
                cell = (int(sx), int(sy))
                if cell not in seen_tree:
                    seen_tree.add(cell)
                    clean_gaia.append([ut, sx, sy])

        scenarios[sid] = {
            "id": sid,
            "name": label,
            "size": target_sz,
            "origSize": w,
            "terrainRle": rle_encode(t_flat),
            "elevRle": rle_encode(e_flat),
            "gaia": clean_gaia,
            "players": player_starts
        }
        print(f"  Scenario '{label}': {w}x{h} -> {target_sz}x{target_sz}, {len(clean_gaia)} gaia objs, {len(player_starts)} players")
    return scenarios


# ==================== MAIN EXTRACTION PIPELINE ====================
def main():
    print("=== Age of Empires 1 ROR Complete Asset Extractor ===")
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    data_out = OUT_DIR / "data"
    atlas_out = OUT_DIR / "assets" / "atlases"
    terr_out = OUT_DIR / "assets" / "terrain"
    icon_out = OUT_DIR / "assets" / "icons"
    snd_out = OUT_DIR / "assets" / "sounds"
    for d in [data_out, atlas_out, terr_out, icon_out, snd_out]:
        d.mkdir(parents=True, exist_ok=True)

    # 1. Load DRS Archives (data2 overrides data!)
    print("[1/7] Reading DRS archives...")
    gfx_drs = {**read_drs(AOE_DIR / "data" / "graphics.drs").get("slp", {}),
               **read_drs(AOE_DIR / "data2" / "graphics.drs").get("slp", {})}
    terr_drs = read_drs(AOE_DIR / "data" / "Terrain.drs").get("slp", {})
    inter1 = read_drs(AOE_DIR / "data" / "Interfac.drs")
    inter2 = read_drs(AOE_DIR / "data2" / "Interfac.drs")
    inter_bina = {**inter1.get("bina", {}), **inter2.get("bina", {})}
    inter_slp = {**inter1.get("slp", {}), **inter2.get("slp", {})}
    inter_wav = {**inter1.get("wav", {}), **inter2.get("wav", {})}
    snd_wav = {**read_drs(AOE_DIR / "data" / "sounds.drs").get("wav", {}),
               **read_drs(AOE_DIR / "data2" / "sounds.drs").get("wav", {}),
               **inter_wav}

    palette = load_palette(inter_bina[50500])
    # Extract exact 8 player color ramps (each 8 RGB shades!) from 50500.bina
    # AoE1 player color palette slots:
    # 0=Blue(16..23), 1=Red(32..39), 2=Yellow(48..55), 3=Brown(64..71),
    # 4=Orange(80..87), 5=Green(96..103), 6=Grey/White(112..119), 7=Aqua(128..135)
    team_ramps = []
    for base in [16, 32, 48, 64, 80, 96, 112, 128]:
        team_ramps.append([list(palette[base + s]) for s in range(8)])

    # 2. Parse empires.dat
    print("[2/7] Parsing data2/empires.dat (VER 3.7)...")
    emp = parse_empires_dat(AOE_DIR / "data2" / "empires.dat")
    graphics_meta = emp["graphics"]

    # Determine canonical playable IDs
    building_ids = [0, 12, 45, 49, 50, 68, 69, 70, 71, 72, 79, 82, 84, 86, 87, 101, 103, 104, 105, 109, 116, 117, 132, 133, 154, 155, 199, 276, 278]
    unit_ids = [
        83, 118, 120, 122, 123, 124, 251, 259,  # Villager + task workers
        73, 74, 75, 76, 77, 282, 347,           # Infantry + Slinger
        4, 5, 6, 41, 39, 281, 25,               # Archery + Cung R + Cav/Ele Archer
        299, 40, 339, 37, 38, 283, 338, 46, 345,# Stable: Scout, Chariot, Cav, Camel, Elephant
        93, 94, 291,                            # Academy: Hoplite, Phalanx, Centurion
        35, 36, 280, 11, 279,                   # Siege: Catapult, Ballista, Helepolis
        125,                                    # Priest
        13, 14, 15, 16, 17, 18, 19, 20, 21, 250, 277, 360  # Naval
    ]
    nature_ids = [
        59, 66, 102, 52, 260, 370,              # Berry, Gold, Stone, Fish
        134, 135, 138, 140, 161, 195, 391, 115, 343, # Trees + Stump
        65, 48, 126, 1, 262, 335, 369,          # Gazelle, Elephant, Lion, Alligator + carcasses
        10, 158, 159, 163,                      # Artifacts & Ruins
        9, 34, 204, 206, 22, 23, 24, 330        # Projectiles, Rubble, Flag
    ]

    # Collect all graphic IDs needed across all 5 architecture styles!
    # Pick 1 representative civ per arch style: 1(Egypt=0), 2(Greek=1), 3(Babylon=2), 10(Shang=3), 13(Roman=4)
    arch_rep_civs = {0: 1, 1: 2, 2: 3, 3: 10, 4: 13}
    needed_gids = set()
    # Add damage fire/smoke, impact explosions & ALL authentic AoE1 Villager work/carry animations!
    # 466=Build, 467=Chop, 468=Farm, 470=Forage(crouch!), 471=Hunt, 472=Butcher, 473=Lumber, 474=MineOre
    # 90=CarryForage, 91=CarryGold, 92=CarryHunt, 93=CarryLumber, 94=CarryStone, 829=CarryFarm
    needed_gids.update([
        131, 132, 133, 272, 814, 82, 79, 77, 86, 85, 707,
        466, 467, 468, 470, 471, 472, 473, 474,
        90, 91, 92, 93, 94, 829
    ])

    # Collect per-architecture building standing graphics
    arch_buildings = {}
    for arch, ci in arch_rep_civs.items():
        arch_buildings[str(arch)] = {}
        cunits = emp["civs"][ci]["units"]
        for bid in building_ids:
            if bid in cunits:
                u = cunits[bid]
                arch_buildings[str(arch)][str(bid)] = {
                    "stand": u["stand"], "constr": u["constr"], "die": u["die"], "icon": u["icon"]
                }
                for g in (u["stand"], u["constr"]):
                    if g >= 0: needed_gids.add(g)

    # Collect unit graphics (stand, walk, attack, die) from Civ 1
    civ1_units = emp["civs"][1]["units"]
    gaia_units = emp["civs"][0]["units"]
    for uid in unit_ids:
        u = civ1_units.get(uid)
        if not u: continue
        for g in (u["stand"], u["walk"], u["atkGfx"], u["die"]):
            if g >= 0: needed_gids.add(g)
    for nid in nature_ids:
        u = gaia_units.get(nid) or civ1_units.get(nid)
        if not u: continue
        for g in (u["stand"], u["walk"], u["atkGfx"], u["die"]):
            if g >= 0: needed_gids.add(g)

    # 3. Decode SLPs & Pack GPU Texture Atlases!
    # Resolve compound delta-only graphics (e.g. House Smoke -> House, Watch Twr Fire -> Watch Twr, Wall Small -> Wall Smallb)
    def resolve_slp_graphic(gid):
        gmeta = graphics_meta.get(gid)
        if not gmeta: return None
        if gmeta["slp"] in gfx_drs:
            return gmeta
        # Search deltas for the primary visible body graphic (prefer non-shadow/non-flame)
        cands = []
        for d in gmeta.get("deltas", []):
            dg = graphics_meta.get(d["gid"])
            if dg and dg["slp"] in gfx_drs:
                cands.append(dg)
        if not cands:
            return None
        for dg in cands:
            nm = dg["name"].lower()
            if not nm.endswith("s") and not nm.endswith("c") and "flame" not in nm and "smoke" not in nm:
                return dg
        return cands[0]

    print(f"[3/7] Decoding {len(needed_gids)} graphics SLPs and packing lossless WebP atlases...")
    packer = ShelfAtlasPacker(max_size=2048, pad=1)
    sprites_meta = {}
    slp_cache = {}  # slp_id -> sprite_key (deduplicate identical SLPs!)

    for gid in sorted(needed_gids):
        gmeta = resolve_slp_graphic(gid)
        if not gmeta: continue
        slp_id = gmeta["slp"]
        if slp_id not in gfx_drs: continue

        # Reuse already-decoded SLP if multiple graphic IDs point to same SLP
        if slp_id in slp_cache:
            sprites_meta[str(gid)] = {"alias": slp_cache[slp_id], "dur": gmeta["dur"]}
            continue

        n_frames_per_dir = max(1, gmeta["frames"])
        n_angles = max(1, gmeta["angles"])
        mirror_mode = gmeta["mirror"]
        # Calculate how many unique directions are stored in the SLP
        slp_bytes = gfx_drs[slp_id]
        total_slp_frames = struct.unpack_from("<i", slp_bytes, 4)[0]
        if total_slp_frames <= 0:
            continue

        # Effective stored directions in SLP
        if n_angles > 1 and total_slp_frames >= n_frames_per_dir:
            stored_dirs = max(1, total_slp_frames // n_frames_per_dir)
        else:
            stored_dirs = 1
            n_frames_per_dir = total_slp_frames

        # Subsample frames per direction for animated sprites to stay super light on iPhone VRAM!
        # Keep up to 5 frames/dir for walk/attack, 4 for die, up to 16 angles for projectiles
        is_proj = gid in (0, 1, 2, 3, 96, 97, 513)
        if is_proj:
            # Projectiles have 1 frame x 18..72 angles -> subsample to 8 stored directions!
            step_dirs = max(1, stored_dirs // 8)
            wanted_indices = list(range(0, stored_dirs, step_dirs))[:9]
            stored_dirs_out = len(wanted_indices)
            fpd_out = 1
        elif stored_dirs > 1:
            # Units: cap frames per direction to 5 (keeps fluid 10-12fps classic AoE1 motion!)
            max_fpd = 4 if "death" in gmeta["name"].lower() or gmeta["name"].lower().startswith("d_") else 5
            if n_frames_per_dir > max_fpd:
                sub = [round(k * (n_frames_per_dir - 1) / (max_fpd - 1)) for k in range(max_fpd)]
            else:
                sub = list(range(n_frames_per_dir))
            wanted_indices = []
            for d in range(stored_dirs):
                for f in sub:
                    idx = d * n_frames_per_dir + f
                    if idx < total_slp_frames:
                        wanted_indices.append(idx)
            stored_dirs_out = stored_dirs
            fpd_out = len(sub)
        else:
            # Static buildings / trees / mines / fire
            max_static = 6 if gid in (131, 132, 133, 272) else min(total_slp_frames, 4)
            if total_slp_frames > max_static:
                wanted_indices = [round(k * (total_slp_frames - 1) / (max_static - 1)) for k in range(max_static)]
            else:
                wanted_indices = list(range(total_slp_frames))
            stored_dirs_out = 1
            fpd_out = len(wanted_indices)

        all_decoded = decode_slp(slp_bytes, palette, encode_player_color=True)
        selected_frames = [all_decoded[i] for i in wanted_indices if i < len(all_decoded) and all_decoded[i] is not None]
        if not selected_frames:
            continue

        skey = str(gid)
        slp_cache[slp_id] = skey
        for out_i, fd in enumerate(selected_frames):
            packer.add(skey, out_i, fd)
        sprites_meta[skey] = {
            "slp": slp_id,
            "dirs": stored_dirs_out,
            "angles": n_angles,
            "mirror": mirror_mode,
            "fpd": fpd_out,
            "dur": gmeta["dur"] or 0.1
        }

    atlas_files, placements = packer.pack(atlas_out, prefix="sprites")
    for skey, meta in sprites_meta.items():
        if "alias" in meta:
            continue
        fdict = placements.get(skey, {})
        meta["frames"] = [fdict[i] for i in sorted(fdict.keys())]

    total_atlas_kb = sum(a["bytes"] for a in atlas_files) / 1024
    print(f"  Packed {len(atlas_files)} sprite atlases ({total_atlas_kb:.1f} KB total):")
    for a in atlas_files:
        print(f"    {a['file']}: {a['w']}x{a['h']} ({a['bytes']/1024:.1f} KB)")

    (data_out / "sprites.json").write_text(json.dumps({
        "atlases": atlas_files,
        "teamRamps": team_ramps,
        "sprites": sprites_meta
    }, separators=(",", ":")), encoding="utf-8")

    # 4. Extract Terrain Isometric Tiles (Terrain.drs: 15000=Desert, 15001=Grass, 15002=Water, 15003=DeepWater)
    print("[4/7] Extracting Terrain Isometric tiles...")
    tpacker = ShelfAtlasPacker(max_size=1024, pad=1)
    terr_meta = {}
    for tid, tname in [(15000, "desert"), (15001, "grass"), (15002, "water"), (15003, "deep_water")]:
        if tid not in terr_drs: continue
        frames = decode_slp(terr_drs[tid], palette, encode_player_color=False)
        for fi, fd in enumerate(frames):
            if fd:
                tpacker.add(tname, fi, fd)
        terr_meta[tname] = {"slp": tid, "count": len(frames)}
    t_atlases, t_place = tpacker.pack(terr_out, prefix="terrain")
    for tname in terr_meta:
        fdict = t_place.get(tname, {})
        terr_meta[tname]["frames"] = [fdict[i] for i in sorted(fdict.keys())]
    (data_out / "terrains.json").write_text(json.dumps({
        "atlases": t_atlases,
        "terrains": terr_meta
    }, separators=(",", ":")), encoding="utf-8")
    print(f"  Terrain atlas: {t_atlases[0]['w']}x{t_atlases[0]['h']} ({t_atlases[0]['bytes']/1024:.1f} KB)")

    # 5. Extract Authentic HUD Icons from Interfac.drs!
    print("[5/7] Extracting HUD icons (units, buildings x5 arch, techs, resources)...")
    ipacker = ShelfAtlasPacker(max_size=2048, pad=1)
    icon_groups = {
        "units": 50730,
        "b_arch0": 50704,
        "b_arch1": 50705,
        "b_arch2": 50706,
        "b_arch3": 50707,
        "b_arch4": 53005,
        "techs": 50729,
        "res": 50731,
        "cmds": 50601
    }
    icons_meta = {}
    for gname, slp_id in icon_groups.items():
        if slp_id not in inter_slp: continue
        frames = decode_slp(inter_slp[slp_id], palette, encode_player_color=False)
        valid_map = {}
        for fi, fd in enumerate(frames):
            if fd and fd["w"] >= 8 and fd["h"] >= 8:
                ipacker.add(gname, fi, fd)
                valid_map[fi] = True
        icons_meta[gname] = {"slp": slp_id, "indices": sorted(valid_map.keys())}
    i_atlases, i_place = ipacker.pack(icon_out, prefix="icons")
    for gname in icons_meta:
        fdict = i_place.get(gname, {})
        icons_meta[gname]["frames"] = {str(fi): fdict[fi] for fi in sorted(fdict.keys())}
    (data_out / "icons.json").write_text(json.dumps({
        "atlases": i_atlases,
        "icons": icons_meta
    }, separators=(",", ":")), encoding="utf-8")
    print(f"  Icons atlases: {len(i_atlases)} ({sum(a['bytes'] for a in i_atlases)/1024:.1f} KB)")

    # 6. Extract Authentic AoE1 WAV Sounds
    print("[6/7] Extracting authentic AoE1 SFX from sounds.drs...")
    sound_pick = {
        "click": 5035,
        "horn": 5110,
        "attack": 5014,
        "birth": 5026,
        "ready": 5166,
        "build": 5032,
        "hammer": 5107,
        "chop": 5048,
        "mine": 5145,
        "forage": 5085,
        "farm": 5080,
        "arrow": 5009,
        "sword": 5191,
        "sword_hit": 5194,
        "club": 5049,
        "slinger": 5263,
        "cata": 5038,
        "boom": 5077,
        "rubble": 5172,
        "wololo": 5050,
        "wololo2": 5051,
        "heal": 5109,
        "research": 5169,
        "splash": 5182,
        "fire": 5248,
        "death": 5055,
        "horse_die": 5108,
        "ele_hit": 5070,
        "elephant": 5071,
        "lion": 5132,
        "camel": 5242,
        "vill_sel": 5171,      # "Roggan?"
        "vill_ack": 5118,      # "Homus!"
        "mil_sel": 5004,       # "Afrane"
        "mil_ack": 5157,       # "Okamala"
        "priest_sel": 5165,
        "horse_sel": 5119,
        "tc_sel": 5044,
        "bb_sel": 5022,
        "ba_sel": 5008,
        "bm_sel": 5142,
        "bp_sel": 5196,
        "bs_sel": 5186,
        "bd_sel": 5030,
        "by_sel": 5002,
        "bt_sel": 5201,
        "age_up": 5169,
        "tribute": 5202,
        "wonder": 5148,
        "win": 50308 if 50308 in snd_wav else 5169,
        "lose": 50309 if 50309 in snd_wav else 5172,
    }
    snd_map = {}
    snd_bytes = 0
    for sname, rid in sound_pick.items():
        if rid in snd_wav:
            fname = f"{sname}.wav"
            (snd_out / fname).write_bytes(snd_wav[rid])
            snd_map[sname] = f"assets/sounds/{fname}"
            snd_bytes += len(snd_wav[rid])
    (data_out / "sounds.json").write_text(json.dumps(snd_map, separators=(",", ":")), encoding="utf-8")
    print(f"  Extracted {len(snd_map)} authentic WAV sounds ({snd_bytes/1024:.1f} KB)")

    # 7. Export empires.json, ai_profiles.json, scenarios.json
    print("[7/7] Exporting empires.json, ai_profiles.json, and scenarios.json...")
    # Build clean empires.json with all 16 playable civs, units, buildings, researches, effects
    civs_out = []
    for ci in range(1, 17):
        c = emp["civs"][ci]
        eff_cmds = emp["effects"][c["techTree"]]["cmds"] if 0 <= c["techTree"] < len(emp["effects"]) else []
        disabled_techs = [int(cmd[4]) for cmd in eff_cmds if cmd[0] == 102]
        civs_out.append({
            "id": ci,
            "name": c["name"],
            "arch": c["arch"],
            "techTree": c["techTree"],
            "disabledTechs": sorted(set(disabled_techs)),
            "bonuses": [cmd for cmd in eff_cmds if cmd[0] != 102]
        })

    units_out = {}
    for uid in unit_ids + building_ids:
        u = civ1_units.get(uid)
        if u:
            units_out[str(uid)] = u
    for nid in nature_ids:
        u = gaia_units.get(nid) or civ1_units.get(nid)
        if u and str(nid) not in units_out:
            units_out[str(nid)] = u

    (data_out / "empires.json").write_text(json.dumps({
        "civs": civs_out,
        "archBuildings": arch_buildings,
        "units": units_out,
        "researches": emp["researches"],
        "effects": emp["effects"]
    }, separators=(",", ":")), encoding="utf-8")

    ai_profiles = parse_ai_files()
    (data_out / "ai_profiles.json").write_text(json.dumps(ai_profiles, separators=(",", ":")), encoding="utf-8")
    print(f"  AI Profiles: {len(ai_profiles['buildOrders'])} build orders, {len(ai_profiles['personalities'])} personalities, {len(ai_profiles['rps'])} RPS classes")

    scenarios = parse_scenarios()
    (data_out / "scenarios.json").write_text(json.dumps(scenarios, separators=(",", ":")), encoding="utf-8")

    # Total size summary
    total_size = sum(p.stat().st_size for p in OUT_DIR.rglob("*") if p.is_file() and ("assets\\atlases" in str(p) or "assets\\terrain" in str(p) or "assets\\icons" in str(p) or "assets\\sounds" in str(p) or "\\data\\" in str(p)))
    print(f"\n=== EXTRACTION COMPLETE! Total extracted AoE1 assets + data = {total_size / (1024*1024):.2f} MB ===")


if __name__ == "__main__":
    main()
