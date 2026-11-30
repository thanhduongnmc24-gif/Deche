import { BUILDING_META, TEAM_HEX, HALF_TW, HALF_TH, ELEV_H, AGE_SHORT } from './core/constants.js';
import { clamp, tileToIso, isoVecToDir } from './core/math.js';
import { WebGL2Renderer } from './render/webgl.js';
import { TerrainRenderer } from './render/terrain.js';
import { MinimapRenderer } from './render/minimap.js';
import { SoundEngine, haptic } from './audio/audio.js';
import { GameState } from './engine/state.js';
import { stepSimulation } from './engine/sim.js';
import { AoE1AI } from './engine/ai.js';
import { InputController } from './ui/input.js';
import { HUDController } from './ui/hud.js';

/**
 * Main Application Entrypoint:
 *  - Loads all AoE1 Rise of Rome JSON databases & WebP GPU Atlases
 *  - Fixed 30Hz Simulation + 60Hz WebGL2 GPU Batched Rendering + 2D Crisp Vector FX Overlay
 */
class DeCheApp {
  constructor() {
    this.glCanvas = document.getElementById('glCanvas');
    this.fxCanvas = document.getElementById('fxCanvas');
    this.fxCtx = this.fxCanvas.getContext('2d');
    this.miniCanvas = document.getElementById('minimapCanvas');

    this.webgl = new WebGL2Renderer(this.glCanvas);
    this.minimap = new MinimapRenderer(this.miniCanvas);
    this.sound = new SoundEngine();
    this.input = new InputController(this.glCanvas, this);
    this.hud = new HUDController(this);

    this.assets = null;
    this.spriteAtlases = [];
    this.terrainRenderer = null;

    this.G = null;
    this.ai = null;
    this.running = false;
    this.paused = false;
    this.gameSpeed = 1.0;

    this.viewW = window.innerWidth;
    this.viewH = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    // Fog of War offscreen fast-composite canvas
    this.fogCanvas = document.createElement('canvas');
    this.fogCtx = this.fogCanvas.getContext('2d');
    this.fogImgData = null;

    // Draw list reusable pool (avoids per-frame garbage!)
    this._drawList = [];
    this._accum = 0;
    this._lastTime = performance.now();
    this._fogTimer = 0;
    this._hudTimer = 0;
    this._fpsFrames = 0;
    this._fpsTimer = 0;

    this._bindResize();
    this._bindMinimapTouch();
  }

  _bindResize() {
    const onResize = () => {
      this.viewW = window.innerWidth;
      this.viewH = window.innerHeight;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.webgl.resize(this.viewW, this.viewH, this.dpr);
      this.fxCanvas.width = Math.floor(this.viewW * this.dpr);
      this.fxCanvas.height = Math.floor(this.viewH * this.dpr);
      this.fxCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    };
    window.addEventListener('resize', onResize);
    onResize();
  }

  _bindMinimapTouch() {
    let dragging = false;
    const panMini = (e) => {
      if (!this.G) return;
      const rect = this.miniCanvas.getBoundingClientRect();
      const mx = ((e.clientX - rect.left) / rect.width) * this.miniCanvas.width;
      const my = ((e.clientY - rect.top) / rect.height) * this.miniCanvas.height;
      const t = this.minimap.miniToTile(mx, my);
      this.input.centerOnTile(t.tx, t.ty);
    };
    this.miniCanvas.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      dragging = true;
      this.miniCanvas.setPointerCapture(e.pointerId);
      panMini(e);
    });
    this.miniCanvas.addEventListener('pointermove', (e) => {
      if (dragging) { e.stopPropagation(); panMini(e); }
    });
    this.miniCanvas.addEventListener('pointerup', () => { dragging = false; });
    this.miniCanvas.addEventListener('pointercancel', () => { dragging = false; });
  }

  async boot() {
    const bar = document.getElementById('loadBarFill');
    const txt = document.getElementById('loadTxt');
    const setProg = (p, msg) => {
      if (bar) bar.style.width = `${Math.round(p * 100)}%`;
      if (txt) txt.textContent = msg;
    };

    try {
      setProg(0.1, 'Đang nạp dữ liệu empires.dat (16 nền văn minh)...');
      const [empires, sprites, terrains, icons, sounds, aiProfiles, scenarios] = await Promise.all([
        fetch('data/empires.json').then(r => r.json()),
        fetch('data/sprites.json').then(r => r.json()),
        fetch('data/terrains.json').then(r => r.json()),
        fetch('data/icons.json').then(r => r.json()),
        fetch('data/sounds.json').then(r => r.json()),
        fetch('data/ai_profiles.json').then(r => r.json()),
        fetch('data/scenarios.json').then(r => r.json()),
      ]);

      this.assets = { empires, sprites, terrains, icons, sounds, aiProfiles, scenarios };
      this.sound.init(sounds);
      this.webgl.uploadTeamPalette(sprites.teamRamps);

      setProg(0.45, 'Đang tải GPU Texture Atlases AoE1...');
      const loadImg = (src) => new Promise((res, rej) => {
        const im = new Image();
        im.onload = () => res(im);
        im.onerror = () => rej(new Error(`Không tải được ${src}`));
        im.src = src;
      });

      const atlasImgs = await Promise.all(
        sprites.atlases.map(a => loadImg(`assets/atlases/${a.file}`))
      );
      this.spriteAtlases = atlasImgs.map(im => this.webgl.createTexture(im, false));

      setProg(0.8, 'Đang tải địa hình Isometric & biểu tượng HUD...');
      const terrainImg = await loadImg(`assets/terrain/${terrains.atlases[0].file}`);
      await loadImg(`assets/icons/${icons.atlases[0].file}`);

      this.terrainRenderer = new TerrainRenderer(this.webgl, terrainImg, terrains);

      setProg(1.0, 'Sẵn sàng!');
      this.hud.initResourceIcons();
      this.hud.initLobby();

      document.getElementById('loadOverlay').classList.add('hidden');
      document.getElementById('lobbyOverlay').classList.remove('hidden');

      requestAnimationFrame((t) => this._loop(t));
    } catch (err) {
      console.error(err);
      setProg(1.0, `Lỗi tải game: ${err.message}`);
    }
  }

  startMatch(config) {
    document.getElementById('lobbyOverlay').classList.add('hidden');
    document.getElementById('endOverlay').classList.add('hidden');
    document.getElementById('pauseOverlay').classList.add('hidden');
    document.getElementById('diploOverlay').classList.add('hidden');

    this.G = new GameState(this.assets, config);
    this.ai = new AoE1AI(this.G, this.assets.aiProfiles);

    // Build GPU Terrain Chunks & Minimap Terrain Buffer
    this.terrainRenderer.buildMap(this.G.map);
    this.minimap.buildTerrain(this.G.map);

    // Prepare fast Fog of War canvas
    this.fogCanvas.width = this.G.map.size;
    this.fogCanvas.height = this.G.map.size;
    this.fogImgData = this.fogCtx.createImageData(this.G.map.size, this.G.map.size);

    // Focus camera on Player 0 Town Center
    const tc0 = this.G.buildings.find(b => b.team === 0 && b.bType === 109);
    if (tc0) this.input.centerOnTile(tc0.tx, tc0.ty);
    this.input.cam.zoom = this.viewW < 750 ? 0.92 : 1.05;
    this.input.clampCamera();
    this.input.boxSelectMode = false;
    this.input.attackMoveMode = false;

    this.paused = false;
    this.running = true;
    this.gameSpeed = 1.0;
    document.getElementById('btnSpeed').textContent = '1x';
    this.hud.cancelPlacement();
    this.hud.refresh(true);
    this.hud.showToast(`⚔️ ${this.G.players[0].civInfo.vi} — Trận ${this.G.numPlayers} nước bắt đầu!`);
  }

  togglePause(force) {
    if (!this.G || this.G.ended) return;
    this.paused = force !== undefined ? force : !this.paused;
    document.getElementById('pauseOverlay').classList.toggle('hidden', !this.paused);
  }

  returnToLobby() {
    this.running = false;
    this.paused = false;
    document.getElementById('pauseOverlay').classList.add('hidden');
    document.getElementById('endOverlay').classList.add('hidden');
    document.getElementById('diploOverlay').classList.add('hidden');
    document.getElementById('lobbyOverlay').classList.remove('hidden');
  }

  /** Resolve a sprite frame from sprites.json (handling aliases, directions & animation frames!) */
  _getSpriteFrame(gfxId, dir = 0, animFrame = 0) {
    const spMap = this.assets.sprites.sprites;
    let entry = spMap[String(gfxId)];
    if (!entry) return null;
    if (entry.alias) entry = spMap[entry.alias];
    if (!entry || !entry.frames || entry.frames.length === 0) return null;

    const dirs = entry.dirs || 1;
    const fpd = entry.fpd || 1;
    const dIdx = clamp(dir, 0, dirs - 1);
    const fIdx = ((animFrame | 0) % fpd + fpd) % fpd;
    const idx = clamp(dIdx * fpd + fIdx, 0, entry.frames.length - 1);
    return { frame: entry.frames[idx], entry };
  }

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const rawDt = Math.min(0.05, (now - this._lastTime) / 1000);
    this._lastTime = now;

    // FPS counter
    this._fpsFrames++;
    this._fpsTimer += rawDt;
    if (this._fpsTimer >= 0.5) {
      const fps = Math.round(this._fpsFrames / this._fpsTimer);
      const el = document.getElementById('fpsTxt');
      if (el) el.textContent = `${fps} FPS`;
      this._fpsFrames = 0;
      this._fpsTimer = 0;
    }

    if (!this.running || !this.G) return;
    this.input.updateCamera(rawDt);

    const callbacks = {
      onSound: (name, vol, gap) => this.sound.play(name, vol, gap),
      onToast: (msg) => this.hud.showToast(msg),
      onHudDirty: () => this.hud.refresh(true),
      onAlert: (tx, ty, msg) => {
        this.sound.play('horn', 0.65, 4000);
        haptic('warning');
        this.minimap.addPing(tx, ty, '#ef4444');
        this.hud.showToast(msg);
      },
      onGameEnd: (won, reason) => {
        this.running = false;
        haptic(won ? 'success' : 'error');
        document.getElementById('endTitle').textContent = won ? '🏆 CHIẾN THẮNG!' : '💀 THẤT BẠI';
        document.getElementById('endSub').textContent = reason;
        const p0 = this.G.players[0];
        const mm = Math.floor(this.G.time / 60), ss = Math.floor(this.G.time % 60);
        document.getElementById('stTime').textContent = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
        document.getElementById('stKills').textContent = String(p0.kills);
        document.getElementById('stScore').textContent = String(p0.score);
        document.getElementById('stAge').textContent = AGE_SHORT[p0.age];
        document.getElementById('endOverlay').classList.remove('hidden');
      },
    };

    // Fixed 30Hz simulation step!
    if (!this.paused) {
      const FIXED_DT = 1 / 30;
      this._accum += rawDt * this.gameSpeed;
      let steps = 0;
      while (this._accum >= FIXED_DT && steps < 4) {
        stepSimulation(this.G, FIXED_DT, callbacks);
        this.ai.update(FIXED_DT, callbacks);
        this._accum -= FIXED_DT;
        steps++;
      }

      this._fogTimer += rawDt;
      if (this._fogTimer >= 0.22) {
        this._fogTimer = 0;
        this.G.updateFog();
      }
      this._hudTimer += rawDt;
      if (this._hudTimer >= 0.25) {
        this._hudTimer = 0;
        this.hud.refresh(false);
      }
    }

    this._renderFrame(rawDt);
  }

  _renderFrame(dt) {
    const G = this.G;
    const cam = this.input.cam;
    const gl = this.webgl;

    const halfW = this.viewW / (2 * cam.zoom) + 180;
    const halfH = this.viewH / (2 * cam.zoom) + 180;
    const vMinX = cam.x - halfW, vMaxX = cam.x + halfW;
    const vMinY = cam.y - halfH, vMaxY = cam.y + halfH;

    // ==================== PASS 1: WebGL2 GPU Terrain + Sprites ====================
    gl.beginFrame(cam.x, cam.y, cam.zoom);

    // 1. Cached Isometric Terrain Chunks (single digit draw calls!)
    this.terrainRenderer.drawVisible(vMinX, vMaxX, vMinY, vMaxY);

    // 2. Collect visible drawables for exact isometric painter's depth sorting
    const list = this._drawList;
    list.length = 0;

    // 2a. Ground layer: Farms & Corpses/Rubble
    for (let i = 0; i < G.corpses.length; i++) {
      const c = G.corpses[i];
      const pos = G.tileToIso(c.tx, c.ty);
      if (pos.x < vMinX || pos.x > vMaxX || pos.y < vMinY || pos.y > vMaxY) continue;
      if (!G.isTileExplored(c.tx, c.ty)) continue;
      const fIdx = Math.min(3, Math.floor((c.age / c.dur) * 4));
      const sf = this._getSpriteFrame(c.gfxId, c.dir, fIdx);
      if (sf) {
        const alpha = c.age > c.dur * 0.7 ? clamp(1 - (c.age - c.dur * 0.7) / (c.dur * 0.3), 0, 1) : 1;
        list.push({ sort: -9000 + c.tx + c.ty, frame: sf.frame, wx: pos.x, wy: pos.y + HALF_TH, team: c.team, flipX: c.flipX, r: 1, g: 1, b: 1, a: alpha });
      }
    }

    // 2b. Resources & Wild Animals
    const empUnits = this.assets.empires.units;
    for (let i = 0; i < G.resources.length; i++) {
      const r = G.resources[i];
      const pos = G.tileToIso(r.tx, r.ty);
      if (pos.x < vMinX || pos.x > vMaxX || pos.y < vMinY || pos.y > vMaxY) continue;
      const vis = G.isTileVisible(r.tx, r.ty);
      const exp = vis || G.isTileExplored(r.tx, r.ty);
      if (!exp) continue;
      if (r.kind === 'animal' && !vis) continue;

      const dat = empUnits[String(r.unitId)];
      let gid = dat?.stand ?? 601;
      let dir = 0, flipX = false, af = 0;
      if (r.kind === 'animal') {
        if (r.dead) {
          gid = r.animalKind === 'elephant' ? 147 : r.animalKind === 'lion' ? 460 : 395;
        } else if (r.atkAnim > 0 && dat?.atkGfx >= 0) {
          gid = dat.atkGfx; dir = r.dir; flipX = r.flipX; af = (1 - r.atkAnim) * 4;
        } else if (r.state === 'chase' || r.state === 'flee' || Math.hypot(r.goalTx - r.tx, r.goalTy - r.ty) > 0.35) {
          gid = dat?.walk >= 0 ? dat.walk : gid; dir = r.dir; flipX = r.flipX; af = r.animTime;
        } else {
          dir = r.dir; flipX = r.flipX;
        }
      } else if (r.resKind === 'fish') {
        af = G.time * 4 + r.id;
      }

      const sf = this._getSpriteFrame(gid, dir, af);
      if (!sf) continue;
      const shade = vis ? (r.hitFlash > 0 ? 1.7 : 1.0) : 0.55;
      const shkX = r.shake > 0 ? Math.sin(r.shake * 55) * 2.2 : 0;
      list.push({
        sort: (r.resKind === 'fish' ? -5000 : 0) + r.tx + r.ty,
        frame: sf.frame, wx: pos.x + shkX, wy: pos.y + HALF_TH, team: 0, flipX, r: shade, g: shade, b: shade, a: 1,
      });
    }

    // 2c. Ruins & Artifacts
    for (const vo of G.victoryObjs) {
      const pos = G.tileToIso(vo.tx, vo.ty);
      if (pos.x < vMinX || pos.x > vMaxX || pos.y < vMinY || pos.y > vMaxY) continue;
      if (!G.isTileExplored(vo.tx, vo.ty)) continue;
      const dat = empUnits[String(vo.unitId)];
      const sf = this._getSpriteFrame(dat?.stand ?? 8, 0, G.time * 3);
      if (sf) {
        const vis = G.isTileVisible(vo.tx, vo.ty);
        const s = vis ? 1 : 0.55;
        list.push({ sort: vo.tx + vo.ty, frame: sf.frame, wx: pos.x, wy: pos.y + HALF_TH, team: Math.max(0, vo.owner), flipX: false, r: s, g: s, b: s, a: 1 });
      }
    }

    // 2d. Buildings (5 Authentic Architecture Styles + Construction Scaffold + Damage Fire!)
    const archBlds = this.assets.empires.archBuildings;
    for (let i = 0; i < G.buildings.length; i++) {
      const b = G.buildings[i];
      if (b.hp <= 0) continue;
      const pos = G.tileToIso(b.tx, b.ty);
      if (pos.x < vMinX || pos.x > vMaxX || pos.y < vMinY || pos.y > vMaxY) continue;
      const vis = G.isAlly(0, b.team) || G.isTileVisible(b.tx, b.ty);
      const exp = vis || G.isTileExplored(b.tx, b.ty);
      if (!exp) continue;
      if (b.team > 0 && !G.isAlly(0, b.team) && !vis) continue;

      const arch = String(G.players[b.team].arch);
      const ab = archBlds[arch]?.[String(b.visId)] || archBlds[arch]?.[String(b.bType)] || archBlds['0']?.[String(b.bType)];
      const isFarm = BUILDING_META[b.bType]?.isFarm;
      let gid = ab?.stand ?? 220;
      let af = 0;
      if (!b.built && ab?.constr >= 0) {
        gid = ab.constr;
        const pct = clamp(b.buildProgress / b.buildTime, 0, 0.99);
        af = Math.floor(pct * 4);
      }

      const sf = this._getSpriteFrame(gid, 0, af);
      if (sf) {
        const shade = b.hitFlash > 0 ? 1.6 : vis ? 1.0 : 0.55;
        list.push({
          sort: (isFarm ? -4000 : 0) + b.tx + b.ty + 0.15,
          frame: sf.frame, wx: pos.x, wy: pos.y + HALF_TH, team: b.team, flipX: false, r: shade, g: shade, b: shade, a: 1,
        });
      }

      // Authentic AoE1 burning fire overlay when building HP < 55%!
      if (b.built && b.hp < b.maxHp * 0.55) {
        const fGid = b.hp < b.maxHp * 0.25 ? 133 : 131;
        const fsf = this._getSpriteFrame(fGid, 0, b.firePhase);
        if (fsf) {
          list.push({
            sort: b.tx + b.ty + 0.55,
            frame: fsf.frame, wx: pos.x, wy: pos.y, team: 0, flipX: false, r: 1, g: 1, b: 1, a: 0.92,
          });
        }
      }
    }

    // 2e. Units (8-directional multi-frame stand/walk/attack/work animations + GPU 8-team color!)
    for (let i = 0; i < G.units.length; i++) {
      const u = G.units[i];
      if (u.hp <= 0) continue;
      if (u.team !== 0 && !G.isAlly(0, u.team) && !G.isTileVisible(u.tx, u.ty)) continue;
      const pos = G.tileToIso(u.tx, u.ty);
      if (pos.x < vMinX || pos.x > vMaxX || pos.y < vMinY || pos.y > vMaxY) continue;

      const activeId = u.isVill ? u.workUnitId : u.unitId;
      const dat = empUnits[String(activeId)] || empUnits[String(u.unitId)];
      let gid = dat?.stand ?? 285;
      let af = 0;

      const isMoving = u.state === 'move' || u.state === 'attackMove' || u.state === 'return' ||
        ((u.state === 'gather' || u.state === 'build' || u.state === 'attack') && u.path && u.pathIdx < u.path.length && u.atkAnim <= 0);

      if (u.atkAnim > 0 && dat?.atkGfx >= 0) {
        gid = dat.atkGfx;
        af = (1 - u.atkAnim) * 5;
      } else if (u.atkAnim > 0 && u.isVill) {
        gid = dat?.walk >= 0 ? dat.walk : gid;
        af = u.animTime;
      } else if (isMoving && dat?.walk >= 0) {
        gid = dat.walk;
        af = u.animTime;
      } else {
        af = 0;
      }

      const sf = this._getSpriteFrame(gid, u.dir, af);
      if (sf) {
        const fl = u.hitFlash > 0 ? 1.85 : 1.0;
        const r = u.isSuperman ? 1.38 : fl;
        const g = u.isSuperman ? 1.24 : fl;
        const b = u.isSuperman ? 0.72 : fl;
        list.push({
          sort: u.tx + u.ty + 0.25,
          frame: sf.frame, wx: pos.x, wy: pos.y + HALF_TH, team: u.team, flipX: u.flipX, r, g, b, a: 1,
        });
      }
    }

    // 2f. Projectiles (Arrows, Fire Arrows, Bolts, Catapult Boulders!)
    for (let i = 0; i < G.projectiles.length; i++) {
      const pr = G.projectiles[i];
      const pos = G.tileToIso(pr.tx, pr.ty);
      if (pos.x < vMinX || pos.x > vMaxX || pos.y < vMinY || pos.y > vMaxY) continue;
      const arcY = Math.sin(clamp(pr.t, 0, 1) * Math.PI) * pr.arc;
      const pStart = G.tileToIso(pr.sx, pr.sy);
      const pEnd = G.tileToIso(pr.gx, pr.gy);
      const di = isoVecToDir(pEnd.x - pStart.x, pEnd.y - pStart.y, 8, 6);
      const sf = this._getSpriteFrame(pr.gfxId, di.dir, 0);
      if (sf) {
        list.push({
          sort: 5000 + pr.tx + pr.ty,
          frame: sf.frame, wx: pos.x, wy: pos.y + HALF_TH - 16 - arcY, team: pr.team, flipX: di.flipX, r: 1, g: 1, b: 1, a: 1,
        });
      }
    }

    // 2g. Catapult / Building Explosions (Authentic AoE1 explosion sprite 272!)
    for (let i = 0; i < G.effects.length; i++) {
      const ef = G.effects[i];
      if (ef.type !== 'explosion') continue;
      const pos = G.tileToIso(ef.tx, ef.ty);
      const af = Math.floor((ef.age / ef.dur) * 6);
      const sf = this._getSpriteFrame(272, 0, af);
      if (sf) {
        list.push({
          sort: 6000 + ef.tx + ef.ty,
          frame: sf.frame, wx: pos.x, wy: pos.y + HALF_TH, team: 0, flipX: false, r: 1, g: 1, b: 1, a: 1,
        });
      }
    }

    // 2h. Building Placement Ghost Preview
    if (G.placing) {
      const p0 = G.players[0];
      const ab = archBlds[String(p0.arch)]?.[String(G.placing.bType)] || archBlds['0']?.[String(G.placing.bType)];
      const sf = ab ? this._getSpriteFrame(ab.stand, 0, 0) : null;
      if (sf) {
        const pos = G.tileToIso(G.placing.tx + 0.5, G.placing.ty + 0.5);
        list.push({
          sort: 7000,
          frame: sf.frame, wx: pos.x, wy: pos.y + HALF_TH, team: 0, flipX: false,
          r: G.placing.valid ? 0.65 : 1.5, g: G.placing.valid ? 1.45 : 0.45, b: G.placing.valid ? 0.65 : 0.45, a: 0.78,
        });
      }
    }

    // Painter's depth sort & batch-draw through WebGL2!
    list.sort((a, b) => a.sort - b.sort);
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      const [ai, fx, fy, fw, fh, hx, hy] = it.frame;
      gl.drawSprite(this.spriteAtlases[ai], fx, fy, fw, fh, hx, hy, it.wx, it.wy, it.team, it.flipX, it.r, it.g, it.b, it.a, 1);
    }

    gl.endFrame();

    // ==================== PASS 2: Crisp 2D Vector Overlay (Selection, HP, Fog, FX) ====================
    this._renderOverlay2D(vMinX, vMaxX, vMinY, vMaxY);

    // ==================== PASS 3: Diamond Isometric Minimap ====================
    this.minimap.draw(G, cam, this.viewW, this.viewH, dt);
  }

  _renderOverlay2D(vMinX, vMaxX, vMinY, vMaxY) {
    const G = this.G;
    const cam = this.input.cam;
    const ctx = this.fxCtx;
    ctx.clearRect(0, 0, this.viewW, this.viewH);

    ctx.save();
    ctx.translate(this.viewW * 0.5, this.viewH * 0.5);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    // 1. Isometric Fog of War (Fast tile-step visible bounds only — smooth & super light!)
    const S = G.map.size;
    const cTL = G.isoToTile(vMinX, vMinY), cTR = G.isoToTile(vMaxX, vMinY);
    const cBL = G.isoToTile(vMinX, vMaxY), cBR = G.isoToTile(vMaxX, vMaxY);
    const tMinX = clamp(Math.floor(Math.min(cTL.tx, cTR.tx, cBL.tx, cBR.tx)) - 2, 0, S - 1);
    const tMaxX = clamp(Math.ceil(Math.max(cTL.tx, cTR.tx, cBL.tx, cBR.tx)) + 2, 0, S - 1);
    const tMinY = clamp(Math.floor(Math.min(cTL.ty, cTR.ty, cBL.ty, cBR.ty)) - 2, 0, S - 1);
    const tMaxY = clamp(Math.ceil(Math.max(cTL.ty, cTR.ty, cBL.ty, cBR.ty)) + 2, 0, S - 1);

    const fog = G.fog;
    for (let ty = tMinY; ty <= tMaxY; ty++) {
      const row = ty * S;
      for (let tx = tMinX; tx <= tMaxX; tx++) {
        const f = fog[row + tx];
        if (f === 2) continue;
        const elev = G.map.elev[row + tx];
        const pos = tileToIso(tx, ty, elev);
        ctx.fillStyle = f === 0 ? 'rgba(6, 8, 5, 1.0)' : 'rgba(8, 11, 6, 0.44)';
        if (f === 0) {
          // Cover both the diamond AND any cliff skirt drop underneath unexplored hills!
          const drop = elev > 0 ? ELEV_H * 2.2 : 1;
          ctx.beginPath();
          ctx.moveTo(pos.x, pos.y - 2);
          ctx.lineTo(pos.x + HALF_TW + 2, pos.y + HALF_TH);
          ctx.lineTo(pos.x + HALF_TW + 2, pos.y + HALF_TH + drop);
          ctx.lineTo(pos.x, pos.y + HALF_TH * 2 + drop);
          ctx.lineTo(pos.x - HALF_TW - 2, pos.y + HALF_TH + drop);
          ctx.lineTo(pos.x - HALF_TW - 2, pos.y + HALF_TH);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(pos.x, pos.y - 1);
          ctx.lineTo(pos.x + HALF_TW + 1, pos.y + HALF_TH);
          ctx.lineTo(pos.x, pos.y + HALF_TH * 2 + 1);
          ctx.lineTo(pos.x - HALF_TW - 1, pos.y + HALF_TH);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // 2. Building placement diamond footprint
    if (G.placing) {
      const meta = BUILDING_META[G.placing.bType];
      const pos = G.tileToIso(G.placing.tx + 0.5, G.placing.ty + 0.5);
      const rw = meta.size * HALF_TW, rh = meta.size * HALF_TH;
      ctx.fillStyle = G.placing.valid ? 'rgba(74, 222, 128, 0.25)' : 'rgba(239, 68, 68, 0.35)';
      ctx.strokeStyle = G.placing.valid ? '#4ade80' : '#f87171';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y + HALF_TH - rh);
      ctx.lineTo(pos.x + rw, pos.y + HALF_TH);
      ctx.lineTo(pos.x, pos.y + HALF_TH + rh);
      ctx.lineTo(pos.x - rw, pos.y + HALF_TH);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 3. Building Selection Diamonds, Rally Lines, HP & Training Progress Bars
    for (let i = 0; i < G.buildings.length; i++) {
      const b = G.buildings[i];
      if (b.hp <= 0) continue;
      const sel = G.selected.has(b.id);
      if (!sel && b.built && b.hp >= b.maxHp && b.queue.length === 0 && !b.research) continue;
      if (b.team !== 0 && !G.isAlly(0, b.team) && !G.isTileVisible(b.tx, b.ty)) continue;

      const pos = G.tileToIso(b.tx, b.ty);
      if (pos.x < vMinX || pos.x > vMaxX || pos.y < vMinY || pos.y > vMaxY) continue;

      if (sel) {
        const rw = b.size * HALF_TW * 0.92, rh = b.size * HALF_TH * 0.92;
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(pos.x, pos.y + HALF_TH - rh);
        ctx.lineTo(pos.x + rw, pos.y + HALF_TH);
        ctx.lineTo(pos.x, pos.y + HALF_TH + rh);
        ctx.lineTo(pos.x - rw, pos.y + HALF_TH);
        ctx.closePath();
        ctx.stroke();

        // Rally flag line
        if (b.team === 0 && b.built && !BUILDING_META[b.bType]?.isFarm && !BUILDING_META[b.bType]?.isWall) {
          const rPos = G.tileToIso(b.rallyX, b.rallyY);
          ctx.strokeStyle = 'rgba(74, 222, 128, 0.75)';
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(pos.x, pos.y + HALF_TH);
          ctx.lineTo(rPos.x, rPos.y + HALF_TH);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      const bw = Math.max(36, b.size * 20);
      const bx = pos.x - bw * 0.5, by = pos.y - b.size * 14 - 16;
      if (!b.built || b.hp < b.maxHp || sel) {
        const pct = !b.built ? clamp(b.buildProgress / b.buildTime, 0, 1) : clamp(b.hp / b.maxHp, 0, 1);
        ctx.fillStyle = 'rgba(0,0,0,0.82)';
        ctx.fillRect(bx, by, bw, 4.5);
        ctx.fillStyle = !b.built ? '#facc15' : (pct > 0.45 ? '#22c55e' : '#ef4444');
        ctx.fillRect(bx, by, bw * pct, 4.5);
      }
      if (b.team === 0 && b.built && (b.queue.length > 0 || b.research)) {
        const job = b.research || b.queue[0];
        const pct = clamp(1 - job.timeLeft / job.totalTime, 0, 1);
        ctx.fillStyle = 'rgba(0,0,0,0.82)';
        ctx.fillRect(bx, by + 6, bw, 3.8);
        ctx.fillStyle = b.research ? '#c084fc' : '#38bdf8';
        ctx.fillRect(bx, by + 6, bw * pct, 3.8);
      }
    }

    // 4. Unit Selection Ellipses, Guardian Superman Aura & HP Bars
    for (let i = 0; i < G.units.length; i++) {
      const u = G.units[i];
      if (u.hp <= 0) continue;
      const sel = G.selected.has(u.id);
      if (!sel && !u.isSuperman && u.hp >= u.maxHp) continue;
      if (u.team !== 0 && !G.isAlly(0, u.team) && !G.isTileVisible(u.tx, u.ty)) continue;

      const pos = G.tileToIso(u.tx, u.ty);
      if (pos.x < vMinX || pos.x > vMaxX || pos.y < vMinY || pos.y > vMaxY) continue;

      if (u.isSuperman) {
        const pulse = 1 + Math.sin(G.time * 6) * 0.12;
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.95)';
        ctx.fillStyle = 'rgba(250, 204, 21, 0.16)';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.ellipse(pos.x, pos.y + HALF_TH, 21 * pulse, 10.5 * pulse, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fde047';
        ctx.font = 'bold 11px -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('⚡', pos.x, pos.y - 30);
        continue;
      }

      if (sel) {
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(pos.x, pos.y + HALF_TH, 13 + u.radius * 10, (13 + u.radius * 10) * 0.5, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      const bw = 24, pct = clamp(u.hp / u.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.82)';
      ctx.fillRect(pos.x - bw * 0.5, pos.y - 26, bw, 3.5);
      ctx.fillStyle = pct > 0.45 ? '#22c55e' : '#ef4444';
      ctx.fillRect(pos.x - bw * 0.5, pos.y - 26, bw * pct, 3.5);
    }

    // 5. Floating Texts & Command Rings
    for (let i = 0; i < G.effects.length; i++) {
      const ef = G.effects[i];
      if (ef.type === 'explosion') continue;
      const pos = G.tileToIso(ef.tx, ef.ty);
      const t = clamp(ef.age / ef.dur, 0, 1);
      ctx.globalAlpha = 1 - t;
      if (ef.type === 'ring') {
        ctx.strokeStyle = ef.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(pos.x, pos.y + HALF_TH, 8 + t * 24, (8 + t * 24) * 0.5, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (ef.type === 'float') {
        ctx.fillStyle = ef.color;
        ctx.font = 'bold 13px -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(ef.text, pos.x, pos.y - 12 - t * 24);
      } else if (ef.type === 'boom') {
        ctx.fillStyle = ef.color;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y + HALF_TH, 12 + t * 28, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    ctx.restore();

    // 6. Screen-space Box-Select Marquee
    const box = this.input.dragBox;
    if (box) {
      ctx.save();
      ctx.fillStyle = 'rgba(74, 222, 128, 0.16)';
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 1.8;
      const x = Math.min(box.x0, box.x1), y = Math.min(box.y0, box.y1);
      const w = Math.abs(box.x1 - box.x0), h = Math.abs(box.y1 - box.y0);
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    }
  }
}

const app = new DeCheApp();
window.__AOE_APP = app; // Helpful for debugging/verification
app.boot();
