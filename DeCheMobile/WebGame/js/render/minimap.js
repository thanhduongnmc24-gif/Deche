import { TEAM_HEX, TERRAIN } from '../core/constants.js';
import { clamp } from '../core/math.js';

/**
 * Fast Isometric Diamond Minimap with static terrain backing buffer.
 */
export class MinimapRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.terrainBuf = document.createElement('canvas');
    this.terrainBuf.width = canvas.width;
    this.terrainBuf.height = canvas.height;
    this.tctx = this.terrainBuf.getContext('2d');
    this.mapSize = 120;
    this.pings = [];
  }

  tileToMini(tx, ty) {
    const mw = this.canvas.width, mh = this.canvas.height;
    const nx = tx / this.mapSize, ny = ty / this.mapSize;
    return {
      x: mw * 0.5 + (nx - ny) * (mw * 0.48),
      y: mh * 0.04 + (nx + ny) * (mh * 0.46),
    };
  }

  miniToTile(mx, my) {
    const mw = this.canvas.width, mh = this.canvas.height;
    const a = (mx - mw * 0.5) / (mw * 0.48);
    const b = (my - mh * 0.04) / (mh * 0.46);
    return {
      tx: clamp((a + b) * 0.5, 0, 1) * this.mapSize,
      ty: clamp((b - a) * 0.5, 0, 1) * this.mapSize,
    };
  }

  buildTerrain(map) {
    this.mapSize = map.size;
    const mw = this.canvas.width, mh = this.canvas.height;
    const ctx = this.tctx;
    ctx.clearRect(0, 0, mw, mh);

    const step = Math.max(1, Math.floor(map.size / 64));
    for (let ty = 0; ty < map.size; ty += step) {
      for (let tx = 0; tx < map.size; tx += step) {
        const t = map.getTerrain(tx, ty);
        const pt = this.tileToMini(tx, ty);
        if (t === TERRAIN.WATER) ctx.fillStyle = '#1f5e99';
        else if (t === TERRAIN.DEEP_WATER) ctx.fillStyle = '#133d6e';
        else if (t === TERRAIN.SHALLOW) ctx.fillStyle = '#5f94a8';
        else if (t === TERRAIN.DESERT) ctx.fillStyle = '#bfa065';
        else {
          const e = map.getElev(tx, ty);
          ctx.fillStyle = e >= 2 ? '#6e943a' : e === 1 ? '#5c822f' : '#4d7026';
        }
        ctx.fillRect(pt.x - 1.6, pt.y - 1.1, 3.2, 2.2);
      }
    }
  }

  addPing(tx, ty, color = '#ef4444') {
    this.pings.push({ tx, ty, color, age: 0, dur: 2.2 });
  }

  draw(G, cam, viewW, viewH, dt = 0.03) {
    const ctx = this.ctx;
    const mw = this.canvas.width, mh = this.canvas.height;
    ctx.fillStyle = '#120d08';
    ctx.fillRect(0, 0, mw, mh);

    // Clip to isometric diamond
    ctx.save();
    ctx.beginPath();
    const pT = this.tileToMini(0, 0);
    const pR = this.tileToMini(this.mapSize, 0);
    const pB = this.tileToMini(this.mapSize, this.mapSize);
    const pL = this.tileToMini(0, this.mapSize);
    ctx.moveTo(pT.x, pT.y);
    ctx.lineTo(pR.x, pR.y);
    ctx.lineTo(pB.x, pB.y);
    ctx.lineTo(pL.x, pL.y);
    ctx.closePath();
    ctx.fillStyle = '#070906';
    ctx.fill();
    ctx.clip();

    // Blit cached terrain
    ctx.drawImage(this.terrainBuf, 0, 0);

    // Fog overlay (fast coarse step)
    const S = this.mapSize;
    const step = 2;
    const fog = G.fog;
    for (let ty = 0; ty < S; ty += step) {
      for (let tx = 0; tx < S; tx += step) {
        const f = fog[ty * S + tx];
        if (f === 2) continue;
        const pt = this.tileToMini(tx + 1, ty + 1);
        ctx.fillStyle = f === 0 ? 'rgba(6,8,5,0.95)' : 'rgba(6,8,5,0.45)';
        ctx.fillRect(pt.x - 3.0, pt.y - 2.0, 6.0, 4.0);
      }
    }

    // Gold/Stone/Forest highlights on explored tiles
    for (let i = 0; i < G.resources.length; i++) {
      const r = G.resources[i];
      if (r.amount <= 0) continue;
      if (r.kind !== 'gold' && r.kind !== 'stone' && r.kind !== 'artifact' && r.kind !== 'ruin') continue;
      const fi = ((r.ty | 0) * S) + (r.tx | 0);
      if (fog[fi] === 0) continue;
      const pt = this.tileToMini(r.tx, r.ty);
      ctx.fillStyle = r.kind === 'gold' ? '#facc15' : r.kind === 'stone' ? '#cbd5e1' : '#f0abfc';
      ctx.fillRect(pt.x - 1, pt.y - 1, 2.2, 2.2);
    }

    // Buildings
    for (let i = 0; i < G.buildings.length; i++) {
      const b = G.buildings[i];
      if (b.hp <= 0) continue;
      if (b.team !== 0 && !G.isAlly(0, b.team) && !G.isTileVisible(b.tx, b.ty)) continue;
      const pt = this.tileToMini(b.tx, b.ty);
      ctx.fillStyle = TEAM_HEX[b.team];
      ctx.fillRect(pt.x - 2, pt.y - 2, 4, 3.6);
    }

    // Units
    for (let i = 0; i < G.units.length; i++) {
      const u = G.units[i];
      if (u.hp <= 0) continue;
      if (u.team !== 0 && !G.isAlly(0, u.team) && !G.isTileVisible(u.tx, u.ty)) continue;
      const pt = this.tileToMini(u.tx, u.ty);
      ctx.fillStyle = TEAM_HEX[u.team];
      ctx.fillRect(pt.x - 1.2, pt.y - 1.2, 2.4, 2.4);
    }

    // Alert pings
    for (let i = this.pings.length - 1; i >= 0; i--) {
      const p = this.pings[i];
      p.age += dt;
      if (p.age >= p.dur) { this.pings.splice(i, 1); continue; }
      const pt = this.tileToMini(p.tx, p.ty);
      const t = (p.age * 2.5) % 1;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2 + t * 14, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Camera viewport diamond
    const cTile = G.isoToTile(cam.x, cam.y);
    const cPt = this.tileToMini(cTile.tx, cTile.ty);
    const vwTiles = (viewW / cam.zoom) / 64;
    const vhTiles = (viewH / cam.zoom) / 32;
    const bw = Math.max(10, (vwTiles / S) * mw * 0.96);
    const bh = Math.max(7, (vhTiles / S) * mh * 0.92);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(cPt.x - bw / 2, cPt.y - bh / 2, bw, bh);

    ctx.restore();

    // Gold diamond border
    ctx.strokeStyle = '#b48d4c';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pT.x, pT.y);
    ctx.lineTo(pR.x, pR.y);
    ctx.lineTo(pB.x, pB.y);
    ctx.lineTo(pL.x, pL.y);
    ctx.closePath();
    ctx.stroke();
  }
}
