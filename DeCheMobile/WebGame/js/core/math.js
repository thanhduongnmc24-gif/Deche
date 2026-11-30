import { HALF_TW, HALF_TH, ELEV_H } from './constants.js';

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const dist2 = (ax, ay, bx, by) => {
  const dx = ax - bx, dy = ay - by;
  return dx * dx + dy * dy;
};
export const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

/** Deterministic fast PRNG (Mulberry32) */
export function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Tile coordinates (tx, ty, elev) -> Isometric World Pixel coordinates (ix, iy)
 * In AoE1: +tx goes South-East, +ty goes South-West.
 */
export function tileToIso(tx, ty, elev = 0) {
  return {
    x: (tx - ty) * HALF_TW,
    y: (tx + ty) * HALF_TH - elev * ELEV_H,
  };
}

/**
 * Isometric World Pixel (ix, iy) -> Tile coordinates (tx, ty)
 * Iteratively refines using map elevation so tapping hills hits the exact tile!
 */
export function isoToTile(ix, iy, map = null) {
  let yAdj = iy;
  let tx = (ix / HALF_TW + yAdj / HALF_TH) * 0.5;
  let ty = (yAdj / HALF_TH - ix / HALF_TW) * 0.5;
  if (map) {
    // 2 iterations accurately account for elevation height shift
    for (let iter = 0; iter < 2; iter++) {
      const e = map.getElevSmooth(tx, ty);
      yAdj = iy + e * ELEV_H;
      tx = (ix / HALF_TW + yAdj / HALF_TH) * 0.5;
      ty = (yAdj / HALF_TH - ix / HALF_TW) * 0.5;
    }
  }
  return { tx, ty };
}

/**
 * Convert a tile-space movement vector (dtx, dty) into AoE1 screen-space direction
 * Returns { dir: 0..storedDirs-1, flipX: boolean } matching AoE1 5-dir mirrored SLPs:
 *   Screen-space angle:
 *     0 = South (down, +y)
 *     1 = SW (down-left) / flipped = SE (down-right)
 *     2 = West (left, -x) / flipped = East (right, +x)
 *     3 = NW (up-left) / flipped = NE (up-right)
 *     4 = North (up, -y)
 */
export function tileVecToDir(dtx, dty, storedDirs = 5, mirrorMode = 6) {
  if (storedDirs <= 1) return { dir: 0, flipX: false };
  // Screen-space delta from tile delta
  const sx = (dtx - dty) * HALF_TW;
  const sy = (dtx + dty) * HALF_TH;
  // Angle in [-PI, PI] where 0 = East, +PI/2 = South, PI = West, -PI/2 = North
  const ang = Math.atan2(sy, sx);
  // Map to 8-sector compass starting at South (0=S, 1=SW, 2=W, 3=NW, 4=N, 5=NE, 6=E, 7=SE)
  let oct = Math.round(((ang - Math.PI / 2) / (Math.PI * 2)) * 8);
  oct = ((oct % 8) + 8) % 8;

  if (mirrorMode > 0 && storedDirs === 5) {
    if (oct <= 4) return { dir: oct, flipX: false };
    return { dir: 8 - oct, flipX: true };
  }
  if (storedDirs >= 8) {
    return { dir: Math.floor((oct / 8) * storedDirs) % storedDirs, flipX: false };
  }
  // General fallback for any storedDirs
  if (mirrorMode > 0) {
    const half = storedDirs - 1;
    const norm = oct <= 4 ? oct / 4 : (8 - oct) / 4;
    return { dir: clamp(Math.round(norm * half), 0, half), flipX: oct > 4 };
  }
  return { dir: clamp(Math.round((oct / 8) * (storedDirs - 1)), 0, storedDirs - 1), flipX: false };
}

/**
 * Convert an isometric screen-space velocity (vx, vy) for projectiles into sprite angle
 */
export function isoVecToDir(vx, vy, storedDirs = 8, mirrorMode = 6) {
  if (storedDirs <= 1) return { dir: 0, flipX: false };
  const ang = Math.atan2(vy, vx);
  let t = ((ang - Math.PI / 2) / (Math.PI * 2));
  t = t - Math.floor(t); // [0, 1): 0=S, 0.25=W, 0.5=N, 0.75=E
  if (mirrorMode > 0) {
    const flipX = t > 0.5;
    const u = flipX ? (1.0 - t) * 2.0 : t * 2.0; // 0=S .. 1=N
    return { dir: clamp(Math.round(u * (storedDirs - 1)), 0, storedDirs - 1), flipX };
  }
  return { dir: Math.floor(t * storedDirs) % storedDirs, flipX: false };
}
