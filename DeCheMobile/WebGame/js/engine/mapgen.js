import { TERRAIN, BUILDING_META } from '../core/constants.js';
import { clamp, makeRng, isoToTile } from '../core/math.js';

/**
 * Isometric Tile Map with Elevation, Obstacle Grid, 6 AoE1 Random Map Generators,
 * and Authentic .scn / .scx Scenario Loader.
 */
export class GameMap {
  constructor(size = 120) {
    this.size = size;
    const n = size * size;
    this.terrain = new Uint8Array(n);
    this.elev = new Uint8Array(n);
    this.blocked = new Uint8Array(n); // 0=free, 1=building/wall, 2=resource(tree/mine)
    this.waterMask = new Uint8Array(n); // 1=water (not shallow)
  }

  idx(tx, ty) {
    return (ty | 0) * this.size + (tx | 0);
  }

  inBounds(tx, ty) {
    return tx >= 0 && tx < this.size && ty >= 0 && ty < this.size;
  }

  getTerrain(tx, ty) {
    if (!this.inBounds(tx, ty)) return TERRAIN.WATER;
    return this.terrain[(ty | 0) * this.size + (tx | 0)];
  }

  getElev(tx, ty) {
    if (!this.inBounds(tx, ty)) return 0;
    return this.elev[(ty | 0) * this.size + (tx | 0)];
  }

  getElevSmooth(tx, ty) {
    const x0 = clamp(tx | 0, 0, this.size - 1);
    const y0 = clamp(ty | 0, 0, this.size - 1);
    return this.elev[y0 * this.size + x0];
  }

  isWaterTile(tx, ty) {
    if (!this.inBounds(tx, ty)) return true;
    return this.waterMask[(ty | 0) * this.size + (tx | 0)] === 1;
  }

  isPassable(tx, ty, isNaval = false) {
    const x = tx | 0, y = ty | 0;
    if (x < 1 || x >= this.size - 1 || y < 1 || y >= this.size - 1) return false;
    const i = y * this.size + x;
    if (this.blocked[i] !== 0) return false;
    if (isNaval) return this.waterMask[i] === 1;
    return this.waterMask[i] === 0;
  }

  rebuildWaterMask() {
    for (let i = 0; i < this.terrain.length; i++) {
      const t = this.terrain[i];
      this.waterMask[i] = (t === TERRAIN.WATER || t === TERRAIN.DEEP_WATER) ? 1 : 0;
    }
  }

  /** Mark or clear a building footprint centered on (tx, ty) */
  markBuilding(tx, ty, size, mark) {
    const half = Math.floor(size / 2);
    const x0 = (tx | 0) - half;
    const y0 = (ty | 0) - half;
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) {
        const nx = x0 + dx, ny = y0 + dy;
        if (this.inBounds(nx, ny)) {
          this.blocked[ny * this.size + nx] = mark;
        }
      }
    }
  }

  markResource(tx, ty, mark) {
    const x = tx | 0, y = ty | 0;
    if (this.inBounds(x, y) && this.blocked[y * this.size + x] !== 1) {
      this.blocked[y * this.size + x] = mark;
    }
  }

  /** Validate whether a building of canonical ID `bType` can be placed centered at integer tile (tx, ty) */
  isBuildable(bType, tx, ty) {
    const meta = BUILDING_META[bType];
    if (!meta) return false;
    const sz = meta.size;
    const half = Math.floor(sz / 2);
    const x0 = (tx | 0) - half;
    const y0 = (ty | 0) - half;

    let hasWater = false;
    let hasLand = false;
    for (let dy = 0; dy < sz; dy++) {
      for (let dx = 0; dx < sz; dx++) {
        const nx = x0 + dx, ny = y0 + dy;
        if (nx < 2 || nx >= this.size - 2 || ny < 2 || ny >= this.size - 2) return false;
        const i = ny * this.size + nx;
        if (this.blocked[i] !== 0) return false;
        const w = this.waterMask[i] === 1;
        if (w) hasWater = true; else hasLand = true;
        if (!meta.isDock && w) return false;
      }
    }
    if (meta.isDock) {
      // Dock must straddle shoreline (at least 1 water tile & 1 land tile, or touch water around perimeter)
      if (hasWater && hasLand) return true;
      for (let dy = -1; dy <= sz; dy++) {
        for (let dx = -1; dx <= sz; dx++) {
          if (this.isWaterTile(x0 + dx, y0 + dy)) return hasLand;
        }
      }
      return false;
    }
    return true;
  }

  findNearbyWater(tx, ty, maxRad = 5) {
    const cx = tx | 0, cy = ty | 0;
    for (let r = 1; r <= maxRad; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const nx = cx + dx, ny = cy + dy;
          if (this.inBounds(nx, ny) && this.isWaterTile(nx, ny) && this.blocked[ny * this.size + nx] === 0) {
            return { tx: nx + 0.5, ty: ny + 0.5 };
          }
        }
      }
    }
    return null;
  }

  findNearbyLand(tx, ty, maxRad = 6) {
    const cx = tx | 0, cy = ty | 0;
    for (let r = 1; r <= maxRad; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const nx = cx + dx, ny = cy + dy;
          if (this.isPassable(nx, ny, false)) return { tx: nx + 0.5, ty: ny + 0.5 };
        }
      }
    }
    return { tx: cx + 0.5, ty: cy + 0.5 };
  }

  /** Smooth multi-octave value noise for natural AoE1 hills & biomes */
  static _noise2D(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const hash = (ix, iy) => {
      let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi), b = hash(xi + 1, yi);
    const c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  static fbm(x, y, seed) {
    return (
      0.55 * GameMap._noise2D(x, y, seed) +
      0.30 * GameMap._noise2D(x * 2.1, y * 2.1, seed + 17) +
      0.15 * GameMap._noise2D(x * 4.3, y * 4.3, seed + 53)
    );
  }
}

/**
 * Generate a complete AoE1 Random Map or load an authentic .scn/.scx Scenario!
 * Returns { map, spawns: [{tx, ty}], resources: [...], artifacts: [...] }
 */
export function generateWorld(opts, scenariosData) {
  const { mapType = 'hill_country', scenarioId = null, numPlayers = 4, mapSize = 112, seed = (Date.now() & 0xffffff) } = opts;

  // 1. Load authentic extracted .scn/.scx scenario if selected!
  if (scenarioId && scenariosData && scenariosData[scenarioId]) {
    return loadScenarioMap(scenariosData[scenarioId], numPlayers, seed);
  }

  const rng = makeRng(seed);
  const S = mapSize;
  const map = new GameMap(S);
  const half = S / 2;

  // Step 1: Terrain & Elevation per AoE1 Map Type
  for (let ty = 0; ty < S; ty++) {
    for (let tx = 0; tx < S; tx++) {
      const i = ty * S + tx;
      const nx = (tx - half) / half;
      const ny = (ty - half) / half;
      const r = Math.hypot(nx, ny);
      const n1 = GameMap.fbm(tx / 18, ty / 18, seed);
      const n2 = GameMap.fbm(tx / 11, ty / 11, seed + 99);

      let t = TERRAIN.GRASS;
      let e = 0;

      if (mapType === 'hill_country') {
        t = n2 > 0.72 ? TERRAIN.DESERT : TERRAIN.GRASS;
        if (n1 > 0.66) e = 3;
        else if (n1 > 0.56) e = 2;
        else if (n1 > 0.44) e = 1;
      } else if (mapType === 'inland') {
        t = n2 > 0.75 ? TERRAIN.DESERT : TERRAIN.GRASS;
        e = n1 > 0.60 ? 2 : n1 > 0.48 ? 1 : 0;
        // Small scenic lakes
        if (n1 < 0.25 && r > 0.15 && r < 0.85) { t = TERRAIN.WATER; e = 0; }
      } else if (mapType === 'highland') {
        // Winding river down diagonal with 3 shallow crossings!
        const bend = Math.sin((tx + ty) * 0.065 + seed * 0.01) * 7.5;
        const riverDist = Math.abs((tx - ty) - bend);
        if (riverDist < 4.2) {
          const along = (tx + ty) / (2 * S);
          const isFord = Math.abs(along - 0.25) < 0.045 || Math.abs(along - 0.50) < 0.048 || Math.abs(along - 0.75) < 0.045;
          t = isFord ? TERRAIN.SHALLOW : (riverDist < 1.8 ? TERRAIN.DEEP_WATER : TERRAIN.WATER);
          e = 0;
        } else {
          t = TERRAIN.GRASS;
          e = n1 > 0.62 ? 2 : n1 > 0.46 ? 1 : 0;
        }
      } else if (mapType === 'mediterranean') {
        const wobble = 1 + 0.14 * Math.sin(Math.atan2(ny, nx) * 3 + seed) + 0.08 * Math.cos(Math.atan2(ny, nx) * 5);
        const nr = r / wobble;
        if (nr < 0.34) { t = TERRAIN.DEEP_WATER; e = 0; }
        else if (nr < 0.45) { t = TERRAIN.WATER; e = 0; }
        else {
          t = nr < 0.51 ? TERRAIN.DESERT : TERRAIN.GRASS;
          e = nr > 0.60 && n1 > 0.54 ? 1 : 0;
        }
      } else if (mapType === 'oasis') {
        const nr = r + (n2 - 0.5) * 0.18;
        if (nr < 0.16) { t = TERRAIN.WATER; e = 0; }
        else if (nr < 0.34) { t = TERRAIN.GRASS; e = 0; }
        else {
          t = TERRAIN.DESERT;
          e = n1 > 0.62 ? 2 : n1 > 0.50 ? 1 : 0;
        }
      } else if (mapType === 'continental') {
        const wobble = 1 + 0.12 * Math.sin(Math.atan2(ny, nx) * 4 + seed);
        const nr = r / wobble;
        if (nr > 0.86) { t = TERRAIN.DEEP_WATER; e = 0; }
        else if (nr > 0.76) { t = TERRAIN.WATER; e = 0; }
        else {
          t = nr > 0.72 ? TERRAIN.DESERT : TERRAIN.GRASS;
          e = nr < 0.65 && n1 > 0.58 ? 2 : nr < 0.68 && n1 > 0.46 ? 1 : 0;
        }
      }

      map.terrain[i] = t;
      map.elev[i] = e;
    }
  }
  map.rebuildWaterMask();

  // Step 2: Compute balanced player spawn positions around ring (or opposite banks on Highland)
  const spawns = [];
  const spawnRad = mapType === 'continental' ? S * 0.28 : mapType === 'mediterranean' ? S * 0.36 : S * 0.34;
  const startAngle = Math.PI * 0.25 + rng() * 0.4;
  for (let p = 0; p < numPlayers; p++) {
    let ang = startAngle + (p / numPlayers) * Math.PI * 2;
    let sx = clamp(Math.round(half + Math.cos(ang) * spawnRad), 12, S - 13);
    let sy = clamp(Math.round(half + Math.sin(ang) * spawnRad), 12, S - 13);
    // Guarantee spawn is on solid land
    if (map.isWaterTile(sx, sy)) {
      const land = map.findNearbyLand(sx, sy, 14);
      sx = land.tx | 0; sy = land.ty | 0;
    }
    // Flatten & ensure dry 8-tile meadow around TC
    const baseElev = map.getElev(sx, sy);
    for (let dy = -7; dy <= 7; dy++) {
      for (let dx = -7; dx <= 7; dx++) {
        if (dx * dx + dy * dy <= 49 && map.inBounds(sx + dx, sy + dy)) {
          const ii = (sy + dy) * S + (sx + dx);
          if (map.waterMask[ii]) {
            map.terrain[ii] = mapType === 'oasis' ? TERRAIN.DESERT : TERRAIN.GRASS;
            map.waterMask[ii] = 0;
          }
          map.elev[ii] = baseElev;
        }
      }
    }
    spawns.push({ tx: sx, ty: sy });
  }

  // Helper to place Gaia resource cleanly
  const resources = [];
  const occupied = new Set();
  const nearSpawn = (tx, ty, minD = 6) => spawns.some(sp => Math.hypot(tx - sp.tx, ty - sp.ty) < minD);

  const addRes = (kind, unitId, tx, ty, amount, blocks = true) => {
    const x = tx | 0, y = ty | 0;
    if (x < 3 || x >= S - 3 || y < 3 || y >= S - 3) return false;
    const isFish = kind === 'fish';
    if (isFish !== map.isWaterTile(x, y)) return false;
    const key = y * S + x;
    if (occupied.has(key)) return false;
    occupied.add(key);
    if (blocks) map.markResource(x, y, 2);
    resources.push({ kind, unitId, tx: x + 0.5, ty: y + 0.5, amount });
    return true;
  };

  // Step 3: Classic AoE1 Fair Starter Resources per Player!
  const treeIds = mapType === 'oasis' ? [161, 134, 135] : [134, 135, 138, 140, 195, 391];
  for (let p = 0; p < numPlayers; p++) {
    const sp = spawns[p];
    const baseA = rng() * Math.PI * 2;
    const placeCluster = (angOff, rDist, count, kind, unitId, amt, blocks) => {
      const cx = sp.tx + Math.cos(baseA + angOff) * rDist;
      const cy = sp.ty + Math.sin(baseA + angOff) * rDist;
      let placed = 0;
      for (let k = 0; k < count * 3 && placed < count; k++) {
        const ox = Math.round(cx + (rng() - 0.5) * 3.2);
        const oy = Math.round(cy + (rng() - 0.5) * 3.2);
        if (!nearSpawn(ox, oy, 4.5) && addRes(kind, unitId, ox, oy, amt, blocks)) placed++;
      }
    };
    // 1 Berry patch (6 bushes x 150F)
    placeCluster(0.0, 7.5, 6, 'berry', 59, 150, true);
    // 1 Primary Gold Mine (6 tiles x 400G)
    placeCluster(1.9, 9.5, 6, 'gold', 66, 400, true);
    // 1 Primary Stone Mine (5 tiles x 250S)
    placeCluster(3.6, 10.0, 5, 'stone', 102, 250, true);
    // 1 Gazelle herd (5 x 150F, non-blocking mobile animal!)
    placeCluster(5.0, 9.0, 5, 'gazelle', 65, 150, false);
    // 2 Wild Elephants (2 x 300F, classic câu voi!)
    placeCluster(2.7, 11.5, 2, 'elephant', 48, 300, false);
    // 2 Starter Forests around base
    for (const fAng of [0.95, 4.4]) {
      const fcx = sp.tx + Math.cos(baseA + fAng) * 11.5;
      const fcy = sp.ty + Math.sin(baseA + fAng) * 11.5;
      for (let k = 0; k < 22; k++) {
        const a = rng() * Math.PI * 2, rad = rng() * 3.8;
        const tx = Math.round(fcx + Math.cos(a) * rad);
        const ty = Math.round(fcy + Math.sin(a) * rad);
        if (!nearSpawn(tx, ty, 6.5)) {
          addRes('tree', treeIds[(rng() * treeIds.length) | 0], tx, ty, 75, true);
        }
      }
    }
  }

  // Step 4: Wilderness Forests, Mines, Wild Lions, Gazelles, Elephants, Fish
  const forestCount = mapType === 'oasis' ? 28 : Math.round((S * S) / 420);
  for (let f = 0; f < forestCount; f++) {
    let fx, fy;
    if (mapType === 'oasis' && f < 18) {
      // Dense central palm ring around oasis!
      const a = (f / 18) * Math.PI * 2;
      const rad = S * (0.12 + rng() * 0.08);
      fx = half + Math.cos(a) * rad;
      fy = half + Math.sin(a) * rad;
    } else {
      fx = 6 + rng() * (S - 12);
      fy = 6 + rng() * (S - 12);
    }
    if (nearSpawn(fx, fy, 11)) continue;
    const fRad = 2.6 + rng() * 2.8;
    const cnt = Math.round(fRad * fRad * 2.2);
    for (let k = 0; k < cnt; k++) {
      const a = rng() * Math.PI * 2, rd = Math.sqrt(rng()) * fRad;
      const tx = Math.round(fx + Math.cos(a) * rd);
      const ty = Math.round(fy + Math.sin(a) * rd);
      if (!nearSpawn(tx, ty, 8.5)) {
        addRes('tree', treeIds[(rng() * treeIds.length) | 0], tx, ty, 75, true);
      }
    }
  }

  // Extra wilderness Gold & Stone mines
  const extraMines = Math.round(S / 7);
  for (let m = 0; m < extraMines; m++) {
    const mx = 8 + rng() * (S - 16), my = 8 + rng() * (S - 16);
    if (nearSpawn(mx, my, 12)) continue;
    const isGold = m % 2 === 0;
    for (let k = 0; k < (isGold ? 5 : 4); k++) {
      addRes(isGold ? 'gold' : 'stone', isGold ? 66 : 102, mx + (rng() - 0.5) * 3, my + (rng() - 0.5) * 3, isGold ? 400 : 250, true);
    }
  }

  // Wild Lions & Gazelles & Elephants in wilderness
  for (let i = 0; i < Math.round(S / 9); i++) {
    const lx = 10 + rng() * (S - 20), ly = 10 + rng() * (S - 20);
    if (!nearSpawn(lx, ly, 14)) addRes('lion', 126, lx, ly, 0, false);
  }
  for (let i = 0; i < Math.round(S / 14); i++) {
    const gx = 10 + rng() * (S - 20), gy = 10 + rng() * (S - 20);
    if (!nearSpawn(gx, gy, 13)) {
      for (let k = 0; k < 4; k++) addRes('gazelle', 65, gx + (rng() - 0.5) * 3, gy + (rng() - 0.5) * 3, 150, false);
    }
  }

  // Fish schools in water
  for (let i = 0; i < 65; i++) {
    const fx = 4 + rng() * (S - 8), fy = 4 + rng() * (S - 8);
    if (map.isWaterTile(fx, fy)) {
      addRes('fish', i % 3 === 0 ? 370 : 52, fx, fy, 300, false);
    }
  }

  // 5 Ruins & 5 Artifacts for Standard Victory mode!
  const victoryObjs = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const r = S * 0.22;
    const rx = clamp(Math.round(half + Math.cos(a) * r), 10, S - 10);
    const ry = clamp(Math.round(half + Math.sin(a) * r), 10, S - 10);
    const pos = map.isWaterTile(rx, ry) ? map.findNearbyLand(rx, ry, 14) : { tx: rx + 0.5, ty: ry + 0.5 };
    victoryObjs.push({ kind: 'ruin', unitId: 158, tx: pos.tx, ty: pos.ty });
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.9;
    const r = S * 0.14;
    const ax = clamp(Math.round(half + Math.cos(a) * r), 10, S - 10);
    const ay = clamp(Math.round(half + Math.sin(a) * r), 10, S - 10);
    const pos = map.isWaterTile(ax, ay) ? map.findNearbyLand(ax, ay, 14) : { tx: ax + 0.5, ty: ay + 0.5 };
    victoryObjs.push({ kind: 'artifact', unitId: 159, tx: pos.tx, ty: pos.ty });
  }

  return { map, spawns, resources, victoryObjs };
}

/** Decode an authentic extracted AoE1 .scn/.scx Scenario from data/scenarios.json */
function loadScenarioMap(sc, numPlayers, seed) {
  const S = sc.size;
  const map = new GameMap(S);

  // Decode RLE terrain (map AoE1 terrain IDs -> our TERRAIN enum)
  const decodeRle = (rle, target) => {
    let p = 0;
    for (let i = 0; i < rle.length; i += 2) {
      const v = rle[i], cnt = rle[i + 1];
      for (let k = 0; k < cnt && p < target.length; k++) target[p++] = v;
    }
  };
  const rawTerr = new Uint8Array(S * S);
  decodeRle(sc.terrainRle, rawTerr);
  decodeRle(sc.elevRle, map.elev);

  for (let i = 0; i < S * S; i++) {
    const t = rawTerr[i];
    if (t === 1) map.terrain[i] = TERRAIN.WATER;
    else if (t === 22 || t === 23) map.terrain[i] = TERRAIN.DEEP_WATER;
    else if (t === 4) map.terrain[i] = TERRAIN.SHALLOW;
    else if (t === 2 || t === 6 || t === 14) map.terrain[i] = TERRAIN.DESERT;
    else map.terrain[i] = TERRAIN.GRASS;
    map.elev[i] = Math.min(4, map.elev[i]);
  }
  map.rebuildWaterMask();

  // Extract player spawn positions from scenario player Town Centers (or first object)
  const spawns = [];
  for (let p = 0; p < numPlayers; p++) {
    const pObjs = sc.players[p % sc.players.length] || [];
    const tc = pObjs.find(o => o[0] === 109 || o[0] === 71) || pObjs[0];
    let sx = tc ? clamp(Math.round(tc[1]), 8, S - 9) : Math.round(S * 0.5);
    let sy = tc ? clamp(Math.round(tc[2]), 8, S - 9) : Math.round(S * 0.5);
    if (map.isWaterTile(sx, sy)) {
      const land = map.findNearbyLand(sx, sy, 12);
      sx = land.tx | 0; sy = land.ty | 0;
    }
    spawns.push({ tx: sx, ty: sy });
  }

  // Decode authentic Gaia resources & victory objects from the .scn file!
  const resources = [];
  const victoryObjs = [];
  const nearSpawn = (tx, ty) => spawns.some(sp => Math.hypot(tx - sp.tx, ty - sp.ty) < 4.2);

  for (const [utype, tx, ty] of sc.gaia) {
    const ix = clamp(tx | 0, 2, S - 3), iy = clamp(ty | 0, 2, S - 3);
    if (utype === 158 || utype === 163) {
      victoryObjs.push({ kind: 'ruin', unitId: 158, tx, ty });
    } else if (utype === 10 || utype === 159) {
      victoryObjs.push({ kind: 'artifact', unitId: 159, tx, ty });
    } else if (utype === 59) {
      if (!nearSpawn(ix, iy)) { map.markResource(ix, iy, 2); resources.push({ kind: 'berry', unitId: 59, tx, ty, amount: 150 }); }
    } else if (utype === 66) {
      if (!nearSpawn(ix, iy)) { map.markResource(ix, iy, 2); resources.push({ kind: 'gold', unitId: 66, tx, ty, amount: 400 }); }
    } else if (utype === 102) {
      if (!nearSpawn(ix, iy)) { map.markResource(ix, iy, 2); resources.push({ kind: 'stone', unitId: 102, tx, ty, amount: 250 }); }
    } else if (utype === 65) {
      resources.push({ kind: 'gazelle', unitId: 65, tx, ty, amount: 150 });
    } else if (utype === 48) {
      resources.push({ kind: 'elephant', unitId: 48, tx, ty, amount: 300 });
    } else if (utype === 126 || utype === 1) {
      resources.push({ kind: 'lion', unitId: utype, tx, ty, amount: 0 });
    } else if (utype === 52 || utype === 53 || utype === 260 || utype === 370) {
      if (map.isWaterTile(ix, iy)) resources.push({ kind: 'fish', unitId: utype === 370 ? 370 : 52, tx, ty, amount: 300 });
    } else {
      // Tree!
      if (!nearSpawn(ix, iy) && !map.isWaterTile(ix, iy)) {
        map.markResource(ix, iy, 2);
        const mappedTree = [134, 135, 138, 140, 161, 195, 391][utype % 7];
        resources.push({ kind: 'tree', unitId: mappedTree, tx, ty, amount: 75 });
      }
    }
  }

  return { map, spawns, resources, victoryObjs };
}
