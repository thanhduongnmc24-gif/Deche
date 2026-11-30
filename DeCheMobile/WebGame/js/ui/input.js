import { BUILDING_META } from '../core/constants.js';
import { clamp, dist } from '../core/math.js';
import { haptic } from '../audio/audio.js';

/**
 * 60 FPS Mobile-First Multi-Touch + Desktop Input Controller
 *  - 1-finger inertial camera pan (Apple Maps feel!)
 *  - 2-finger pinch zoom anchored at finger midpoint
 *  - Smart context tap (Select / Double-tap all same type / Move / Attack / Gather / Build)
 *  - Box-select marquee mode + Attack-Move mode + 1-tap building placement
 */
export class InputController {
  constructor(canvas, app) {
    this.canvas = canvas;
    this.app = app;

    this.cam = { x: 0, y: 0, zoom: 1.0, vx: 0, vy: 0 };
    this.boxSelectMode = false;
    this.attackMoveMode = false;
    this.dragBox = null;

    this.pointers = new Map();
    this.panning = false;
    this.draggingBox = false;
    this.pinchStartDist = 0;
    this.pinchStartZoom = 1;
    this.downScreen = null;
    this.moved = false;
    this.lastTapTime = 0;
    this.lastTapEntityId = null;

    this.keys = new Set();
    this._bindEvents();
  }

  screenToWorld(sx, sy) {
    const w = this.app.viewW, h = this.app.viewH;
    return {
      x: (sx - w * 0.5) / this.cam.zoom + this.cam.x,
      y: (sy - h * 0.5) / this.cam.zoom + this.cam.y,
    };
  }

  worldToScreen(wx, wy) {
    const w = this.app.viewW, h = this.app.viewH;
    return {
      x: (wx - this.cam.x) * this.cam.zoom + w * 0.5,
      y: (wy - this.cam.y) * this.cam.zoom + h * 0.5,
    };
  }

  centerOnTile(tx, ty) {
    const G = this.app.G;
    if (!G) return;
    const p = G.tileToIso(tx, ty);
    this.cam.x = p.x;
    this.cam.y = p.y;
    this.cam.vx = 0;
    this.cam.vy = 0;
    this.clampCamera();
  }

  clampCamera() {
    const G = this.app.G;
    if (!G) return;
    this.cam.zoom = clamp(this.cam.zoom, 0.48, 2.2);
    const S = G.map.size;
    const maxIsoX = S * 32;
    const maxIsoY = S * 32;
    this.cam.x = clamp(this.cam.x, -maxIsoX * 0.96, maxIsoX * 0.96);
    this.cam.y = clamp(this.cam.y, -40, maxIsoY * 1.02);
  }

  updateCamera(dt) {
    if (!this.app.running) return;
    // Inertial touch pan coasting
    if (!this.panning && (Math.abs(this.cam.vx) > 2 || Math.abs(this.cam.vy) > 2)) {
      this.cam.x += this.cam.vx * dt;
      this.cam.y += this.cam.vy * dt;
      const damp = Math.pow(0.0015, dt);
      this.cam.vx *= damp;
      this.cam.vy *= damp;
      this.clampCamera();
    }
    // Keyboard pan for Windows testing
    const kSpd = 680 / this.cam.zoom;
    let kx = 0, ky = 0;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) kx -= 1;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) kx += 1;
    if (this.keys.has('ArrowUp') || this.keys.has('KeyW')) ky -= 1;
    if (this.keys.has('ArrowDown') || this.keys.has('KeyS')) ky += 1;
    if (kx || ky) {
      this.cam.x += kx * kSpd * dt;
      this.cam.y += ky * kSpd * dt;
      this.clampCamera();
    }
  }

  _bindEvents() {
    const el = this.canvas;
    el.addEventListener('contextmenu', e => e.preventDefault());

    el.addEventListener('pointerdown', (e) => {
      this.app.sound.unlock();
      if (!this.app.running || this.app.paused) return;
      el.setPointerCapture(e.pointerId);

      // Desktop right-click issues direct command
      if (e.pointerType === 'mouse' && e.button === 2) {
        const w = this.screenToWorld(e.clientX, e.clientY);
        this._issueCommandAt(w.x, w.y);
        return;
      }

      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.cam.vx = 0;
      this.cam.vy = 0;

      if (this.pointers.size === 2) {
        const pts = [...this.pointers.values()];
        this.pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        this.pinchStartZoom = this.cam.zoom;
        this.panning = false;
        this.draggingBox = false;
        this.dragBox = null;
        return;
      }

      this.downScreen = { x: e.clientX, y: e.clientY, t: performance.now() };
      this.moved = false;
      if (this.boxSelectMode || (e.pointerType === 'mouse' && e.shiftKey)) {
        this.draggingBox = true;
        this.dragBox = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY };
      } else {
        this.panning = true;
      }
    });

    el.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      const prev = this.pointers.get(e.pointerId);
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.pointers.size === 2) {
        const pts = [...this.pointers.values()];
        const curDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        const midX = (pts[0].x + pts[1].x) * 0.5;
        const midY = (pts[0].y + pts[1].y) * 0.5;
        const before = this.screenToWorld(midX, midY);
        this.cam.zoom = clamp(this.pinchStartZoom * (curDist / this.pinchStartDist), 0.48, 2.2);
        const after = this.screenToWorld(midX, midY);
        this.cam.x += before.x - after.x;
        this.cam.y += before.y - after.y;
        this.clampCamera();
        this.moved = true;
        return;
      }

      if (this.downScreen && Math.hypot(e.clientX - this.downScreen.x, e.clientY - this.downScreen.y) > 9) {
        this.moved = true;
      }

      if (this.draggingBox && this.dragBox) {
        this.dragBox.x1 = e.clientX;
        this.dragBox.y1 = e.clientY;
        return;
      }

      if (this.panning && this.moved) {
        const G = this.app.G;
        // If placing a building, dragging moves camera while keeping ghost locked to center or finger
        const wdx = -dx / this.cam.zoom;
        const wdy = -dy / this.cam.zoom;
        this.cam.x += wdx;
        this.cam.y += wdy;
        this.cam.vx = wdx * 48;
        this.cam.vy = wdy * 48;
        this.clampCamera();
        if (G?.placing) {
          const ct = G.isoToTile(this.cam.x, this.cam.y);
          G.placing.tx = Math.round(ct.tx);
          G.placing.ty = Math.round(ct.ty);
          G.placing.valid = G.map.isBuildable(G.placing.bType, G.placing.tx, G.placing.ty);
        }
      }
    });

    const endPtr = (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);

      if (this.draggingBox && this.dragBox) {
        this._finishBoxSelect(this.dragBox);
        this.dragBox = null;
        this.draggingBox = false;
        return;
      }

      if (!this.moved && this.downScreen && this.pointers.size === 0) {
        const w = this.screenToWorld(e.clientX, e.clientY);
        this._handleTap(w.x, w.y);
      }
      if (this.pointers.size === 0) {
        this.panning = false;
        this.downScreen = null;
      }
    };
    el.addEventListener('pointerup', endPtr);
    el.addEventListener('pointercancel', endPtr);

    // Mouse wheel zoom on Windows
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (!this.app.running) return;
      const before = this.screenToWorld(e.clientX, e.clientY);
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      this.cam.zoom = clamp(this.cam.zoom * factor, 0.48, 2.2);
      const after = this.screenToWorld(e.clientX, e.clientY);
      this.cam.x += before.x - after.x;
      this.cam.y += before.y - after.y;
      this.clampCamera();
    }, { passive: false });

    // Keyboard shortcuts (for Windows testing!)
    window.addEventListener('keydown', (e) => {
      if (!this.app.running) return;
      this.keys.add(e.code);
      if (e.code === 'KeyH') this.app.hud.jumpToBuilding(109);
      else if (e.code === 'Period') this.app.hud.selectIdleVillager();
      else if (e.code === 'Escape') {
        if (this.app.G?.placing) this.app.hud.cancelPlacement();
        else this.app.togglePause();
      }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
  }

  _pickEntityAt(wx, wy) {
    const G = this.app.G;
    if (!G) return null;
    const tile = G.isoToTile(wx, wy);

    // 1. Check Units (closest to tap in iso pixels within 24px)
    let bestU = null, bestUD = 28 / Math.max(0.7, this.cam.zoom);
    G.spatial.forEachInRadius(tile.tx, tile.ty, 2.5, (e) => {
      if (e.hp <= 0 && !(e.kind === 'animal' && e.foodLeft > 0)) return;
      if (e.kind === 'unit' && e.team > 0 && !G.isAlly(0, e.team) && !G.isTileVisible(e.tx, e.ty)) return;
      const pos = G.tileToIso(e.tx, e.ty);
      const d = Math.hypot(wx - pos.x, wy - (pos.y - 16));
      if (d < bestUD) { bestUD = d; bestU = e; }
    });
    if (bestU) return bestU;

    // 2. Check Buildings
    for (let i = G.buildings.length - 1; i >= 0; i--) {
      const b = G.buildings[i];
      if (b.hp <= 0) continue;
      if (b.team > 0 && !G.isAlly(0, b.team) && !G.isTileVisible(b.tx, b.ty)) continue;
      const half = b.size * 0.56;
      if (Math.abs(tile.tx - b.tx) <= half && Math.abs(tile.ty - b.ty) <= half) return b;
    }

    // 3. Check Resources (Trees, Berry, Gold, Stone, Fish, Dead Animals)
    let bestR = null, bestRD = 1.45;
    for (let i = 0; i < G.resources.length; i++) {
      const r = G.resources[i];
      const left = r.kind === 'animal' ? r.foodLeft : r.amount;
      if (left <= 0) continue;
      if (!G.isTileExplored(r.tx, r.ty)) continue;
      const d = dist(tile.tx, tile.ty, r.tx, r.ty);
      if (d < bestRD) { bestRD = d; bestR = r; }
    }
    return bestR;
  }

  _handleTap(wx, wy) {
    const G = this.app.G;
    if (!G) return;

    // 1. If placing a building -> slide preview to tapped tile (or instant-build if quickBE!)
    if (G.placing) {
      const tile = G.isoToTile(wx, wy);
      G.placing.tx = Math.round(tile.tx);
      G.placing.ty = Math.round(tile.ty);
      G.placing.valid = G.map.isBuildable(G.placing.bType, G.placing.tx, G.placing.ty);
      if (G.placing.quickBE && G.placing.valid) {
        this.app.hud.confirmPlacement();
      } else {
        haptic('light');
      }
      return;
    }

    // 2. If Attack-Move mode active -> issue Attack-Move!
    if (this.attackMoveMode) {
      this._issueCommandAt(wx, wy, true);
      this.attackMoveMode = false;
      this.app.hud.refresh(true);
      return;
    }

    const hit = this._pickEntityAt(wx, wy);
    const mySelUnits = this._getSelectedOwnUnits();
    const mySelBld = this._getSelectedOwnBuilding();

    // 3. Tapped OWN unit or OWN building
    if (hit && hit.team === 0) {
      // Special case: Villager(s) selected & tapped unfinished/damaged own building or own Farm -> Build/Repair/Farm!
      if (hit.kind === 'building' && mySelUnits.some(u => u.isVill)) {
        const isFarm = BUILDING_META[hit.bType]?.isFarm;
        if (!hit.built || hit.hp < hit.maxHp || isFarm) {
          this._issueCommandAt(wx, wy);
          return;
        }
      }

      const now = performance.now();
      const isDoubleTap = (hit.id === this.lastTapEntityId && now - this.lastTapTime < 380);
      this.lastTapTime = now;
      this.lastTapEntityId = hit.id;

      G.selected.clear();
      if (isDoubleTap && hit.kind === 'unit') {
        // Double-tap selects ALL visible own units of same unitId on screen!
        for (const u of G.units) {
          if (u.team === 0 && u.hp > 0 && u.unitId === hit.unitId) {
            const sp = this.worldToScreen(...Object.values(G.tileToIso(u.tx, u.ty)));
            if (sp.x >= -40 && sp.x <= this.app.viewW + 40 && sp.y >= -40 && sp.y <= this.app.viewH + 40) {
              G.selected.add(u.id);
            }
          }
        }
        this.app.hud.showToast(`Đã chọn ${G.selected.size} quân cùng loại`);
      } else {
        G.selected.add(hit.id);
      }
      haptic('light');
      this._playSelectSound(hit);
      this.app.hud.refresh(true);
      return;
    }

    // 4. If own units are selected -> smart command (attack/gather/move)!
    if (mySelUnits.length > 0) {
      this._issueCommandAt(wx, wy);
      return;
    }

    // 5. If own production building is selected -> set rally point!
    if (mySelBld && mySelBld.built) {
      const tile = G.isoToTile(wx, wy);
      mySelBld.rallyX = clamp(tile.tx, 2, G.map.size - 2);
      mySelBld.rallyY = clamp(tile.ty, 2, G.map.size - 2);
      G.addEffect('ring', mySelBld.rallyX, mySelBld.rallyY, '', '#4ade80', 0.45);
      this.app.sound.play('click', 0.45);
      haptic('light');
      this.app.hud.showToast('📍 Đã đặt điểm tập kết quân!');
      return;
    }

    // Otherwise clear selection
    G.selected.clear();
    this.app.hud.refresh(true);
  }

  _issueCommandAt(wx, wy, forceAttackMove = false) {
    const G = this.app.G;
    const units = this._getSelectedOwnUnits();
    if (units.length === 0) return;

    const hit = this._pickEntityAt(wx, wy);
    const tile = G.isoToTile(wx, wy);
    const tx = clamp(tile.tx, 1.5, G.map.size - 1.5);
    const ty = clamp(tile.ty, 1.5, G.map.size - 1.5);

    // A. Tapped Enemy unit/building -> Attack!
    if (!forceAttackMove && hit && hit.team >= 0 && G.isEnemy(0, hit.team)) {
      if (!G.canAttackPlayer(0, hit.team)) {
        this.app.hud.showToast('⚔️ Luật Đời 3 Không Thành: Lên Đời III mới được tấn công!');
        haptic('warning');
        return;
      }
      for (const u of units) {
        u.state = 'attack';
        u.targetId = hit.id;
        u.resTargetId = null;
        u.buildTargetId = null;
        u.path = null;
      }
      G.addEffect('ring', hit.tx, hit.ty, '', '#ef4444', 0.5);
      this.app.sound.play('attack', 0.5, 160);
      haptic('medium');
      return;
    }

    // B. Tapped Own Unfinished/Damaged Building or Farm -> Build / Repair / Farm!
    if (!forceAttackMove && hit && hit.kind === 'building' && hit.team === 0) {
      const isFarm = BUILDING_META[hit.bType]?.isFarm;
      for (const u of units) {
        if (!u.isVill) continue;
        if (isFarm && hit.built) {
          u.state = 'gather'; u.resTargetId = hit.id; u.buildTargetId = null; u.path = null;
        } else {
          u.state = 'build'; u.buildTargetId = hit.id; u.resTargetId = null; u.path = null;
        }
      }
      G.addEffect('ring', hit.tx, hit.ty, '', '#facc15', 0.45);
      this.app.sound.play('vill_ack', 0.48, 180);
      haptic('light');
      return;
    }

    // C. Tapped Resource or Wild Animal -> Gather / Hunt!
    if (!forceAttackMove && hit && (hit.kind === 'resource' || hit.kind === 'animal')) {
      let assigned = false;
      for (const u of units) {
        if (u.isVill && hit.resKind !== 'fish') {
          u.state = 'gather'; u.resTargetId = hit.id; u.buildTargetId = null; u.targetId = null; u.path = null;
          assigned = true;
        } else if (u.isFisher && hit.resKind === 'fish') {
          u.state = 'gather'; u.resTargetId = hit.id; u.path = null;
          assigned = true;
        } else if (!u.isVill && hit.kind === 'animal' && !hit.dead) {
          u.state = 'attack'; u.targetId = hit.id; u.path = null;
          assigned = true;
        }
      }
      if (assigned) {
        G.addEffect('ring', hit.tx, hit.ty, '', '#facc15', 0.45);
        this.app.sound.play('vill_ack', 0.48, 180);
        haptic('light');
        return;
      }
    }

    // D. Move / Attack-Move in crisp grid formation!
    const cols = Math.ceil(Math.sqrt(units.length));
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      const ox = (i % cols - (cols - 1) * 0.5) * 0.95;
      const oy = (Math.floor(i / cols) - (Math.ceil(units.length / cols) - 1) * 0.5) * 0.95;
      u.state = forceAttackMove ? 'attackMove' : 'move';
      u.goalTx = clamp(tx + ox, 1.5, G.map.size - 1.5);
      u.goalTy = clamp(ty + oy, 1.5, G.map.size - 1.5);
      u.targetId = null;
      u.resTargetId = null;
      u.buildTargetId = null;
      u.path = null;
    }
    G.addEffect('ring', tx, ty, '', forceAttackMove ? '#f97316' : '#4ade80', 0.45);
    this.app.sound.play(units[0].isVill ? 'vill_ack' : 'mil_ack', 0.45, 180);
    haptic('light');
  }

  _finishBoxSelect(box) {
    const G = this.app.G;
    if (!G) return;
    const x0 = Math.min(box.x0, box.x1), x1 = Math.max(box.x0, box.x1);
    const y0 = Math.min(box.y0, box.y1), y1 = Math.max(box.y0, box.y1);
    if (x1 - x0 < 10 && y1 - y0 < 10) return;

    const military = [], vills = [];
    for (const u of G.units) {
      if (u.team !== 0 || u.hp <= 0 || u.isSuperman) continue;
      const iso = G.tileToIso(u.tx, u.ty);
      const sp = this.worldToScreen(iso.x, iso.y - 12);
      if (sp.x >= x0 && sp.x <= x1 && sp.y >= y0 && sp.y <= y1) {
        if (u.isVill) vills.push(u); else military.push(u);
      }
    }
    const chosen = military.length > 0 ? military : vills;
    if (chosen.length > 0) {
      G.selected.clear();
      for (const u of chosen) G.selected.add(u.id);
      this.app.sound.play(chosen[0].isVill ? 'vill_sel' : 'mil_sel', 0.48, 160);
      haptic('medium');
      this.app.hud.showToast(`Đã khoanh chọn ${chosen.length} đơn vị`);
    }
    this.boxSelectMode = false;
    this.app.hud.refresh(true);
  }

  _getSelectedOwnUnits() {
    const G = this.app.G;
    if (!G) return [];
    const out = [];
    for (const id of G.selected) {
      const e = G.entityById.get(id);
      if (e && e.kind === 'unit' && e.team === 0 && e.hp > 0 && !e.isSuperman) out.push(e);
    }
    return out;
  }

  _getSelectedOwnBuilding() {
    const G = this.app.G;
    if (!G) return null;
    for (const id of G.selected) {
      const e = G.entityById.get(id);
      if (e && e.kind === 'building' && e.team === 0 && e.hp > 0) return e;
    }
    return null;
  }

  _playSelectSound(ent) {
    const s = this.app.sound;
    if (ent.kind === 'unit') {
      if (ent.isVill) s.play('vill_sel', 0.5, 220);
      else if (ent.isPriest) s.play('priest_sel', 0.5, 220);
      else if (ent.isEle) s.play('elephant', 0.45, 250);
      else if (ent.unitId === 338) s.play('camel', 0.45, 250);
      else s.play('mil_sel', 0.48, 220);
    } else if (ent.kind === 'building') {
      const map = { 109: 'tc_sel', 12: 'bb_sel', 87: 'ba_sel', 84: 'bm_sel', 104: 'bp_sel', 103: 'bs_sel', 45: 'bd_sel', 0: 'by_sel', 79: 'bt_sel' };
      s.play(map[ent.bType] || 'click', 0.48, 200);
    }
  }
}
