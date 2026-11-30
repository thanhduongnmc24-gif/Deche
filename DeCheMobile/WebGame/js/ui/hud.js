import {
  BUILDING_META, BUILDING_TRAIN_LINES, TECH_CATALOG, UNIT_NAMES_VI,
  DAI_VIET_UNIT_NAMES, DAI_VIET_BUILDING_NAMES,
  getDaiVietBuildingSprite, getDaiVietUnitSprite,
  AGE_SHORT, AGE_NAMES, TEAM_HEX, TEAM_NAMES, CIV_INFO, MAP_TYPES, GAME_MODES, VICTORY_MODES
} from '../core/constants.js';
import { dist } from '../core/math.js';
import { haptic } from '../audio/audio.js';

/**
 * Mobile-First AoE1 HUD Controller using REAL extracted AoE1 icons (`assets/icons/icons_0.webp`)
 * + custom Dai Viet isometric icons (`assets/icons/daiviet_icons.webp`)!
 */
export class HUDController {
  constructor(app) {
    this.app = app;
    this.trainBatch = 1;
    this.cmdCollapsed = false;
    this.lastCmdSig = '';
    this.toastTimer = null;
    this.jumpIdx = {};

    // Lobby choices (default to brand-new Dai Viet civ #17!)
    this.lobby = {
      civId: 17,
      mapKey: 'rm:hill_country',
      gameMode: 'rm',
      victoryMode: 'standard',
      numPlayers: 4,
      teamMode: 'ffa',
      difficulty: 'normal',
      popCap: 200,
    };
  }

  /** Create an authentic AoE1 icon <div> sliced directly from icons_0.webp! */
  makeIconEl(group, index, size = 34) {
    const div = document.createElement('div');
    div.className = 'aoe-ico';
    div.style.width = `${size}px`;
    div.style.height = `${size}px`;
    const grp = this.app.assets.icons.icons[group];
    const frame = grp?.frames?.[String(index)];
    const atlas = this.app.assets.icons.atlases[0];
    if (frame && atlas) {
      const [, fx, fy, fw, fh] = frame;
      const sx = size / fw, sy = size / fh;
      div.style.backgroundImage = `url(assets/icons/${atlas.file})`;
      div.style.backgroundSize = `${Math.round(atlas.w * sx)}px ${Math.round(atlas.h * sy)}px`;
      div.style.backgroundPosition = `${-Math.round(fx * sx)}px ${-Math.round(fy * sy)}px`;
    }
    return div;
  }

  /** Create a custom Dai Viet icon <div> sliced from daiviet_icons.webp! */
  makeDaiVietIconEl(dvKey, size = 34) {
    const div = document.createElement('div');
    div.className = 'aoe-ico';
    div.style.width = `${size}px`;
    div.style.height = `${size}px`;
    div.style.imageRendering = 'auto';
    const dvIcons = this.app.assets.dvIcons;
    const frame = dvIcons?.icons?.[dvKey];
    const atlas = dvIcons?.atlas;
    if (frame && atlas) {
      const [, fx, fy, fw, fh] = frame;
      const sx = size / fw, sy = size / fh;
      div.style.backgroundImage = `url(assets/icons/${atlas.file})`;
      div.style.backgroundSize = `${Math.round(atlas.w * sx)}px ${Math.round(atlas.h * sy)}px`;
      div.style.backgroundPosition = `${-Math.round(fx * sx)}px ${-Math.round(fy * sy)}px`;
    }
    return div;
  }

  getBuildingName(team, bType) {
    const p = this.app.G?.players?.[team];
    if (p?.civ?.id === 17 && DAI_VIET_BUILDING_NAMES[bType]) return DAI_VIET_BUILDING_NAMES[bType];
    return BUILDING_META[bType]?.vi || 'Công trình';
  }

  getUnitName(team, unitId) {
    const p = this.app.G?.players?.[team];
    if (p?.civ?.id === 17 && DAI_VIET_UNIT_NAMES[unitId]) return DAI_VIET_UNIT_NAMES[unitId];
    return UNIT_NAMES_VI[unitId] || 'Quân';
  }

  initResourceIcons() {
    const slots = [
      ['icoFood', 2],
      ['icoWood', 0],
      ['icoGold', 3],
      ['icoStone', 1],
      ['icoPop', 4],
    ];
    for (const [id, idx] of slots) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.innerHTML = '';
      const ic = this.makeIconEl('res', idx, 18);
      ic.style.width = '20px';
      ic.style.height = '14px';
      el.appendChild(ic);
    }
  }

  initLobby() {
    // 1. Civilizations dropdown (Random + Dai Viet #17 featured at top + all 16 AoE1 ROR Civs!)
    const selCiv = document.getElementById('selCiv');
    selCiv.innerHTML = '<option value="0">🎲 Ngẫu Nhiên (Random 17 Quân)</option>';
    const orderedCivs = [
      ...this.app.assets.empires.civs.filter(c => c.id === 17),
      ...this.app.assets.empires.civs.filter(c => c.id !== 17),
    ];
    for (const c of orderedCivs) {
      const info = CIV_INFO[c.id];
      const opt = document.createElement('option');
      opt.value = String(c.id);
      opt.textContent = info ? info.vi : c.name;
      if (c.id === this.lobby.civId) opt.selected = true;
      selCiv.appendChild(opt);
    }
    const updateCivDesc = () => {
      const id = parseInt(selCiv.value, 10);
      this.lobby.civId = id;
      document.getElementById('civBonusTxt').textContent = id === 0
        ? 'Chọn ngẫu nhiên 1 trong 17 nền văn minh (16 quân chuẩn AoE1 + 🇻🇳 Đại Việt)!'
        : (CIV_INFO[id]?.bonus || '');
    };
    selCiv.addEventListener('change', updateCivDesc);
    updateCivDesc();

    // 2. Maps + Real Extracted Scenarios dropdown!
    const selMap = document.getElementById('selMap');
    selMap.innerHTML = '';
    const grpRM = document.createElement('optgroup');
    grpRM.label = 'Bản đồ Random Map (Chuẩn AoE1)';
    for (const m of MAP_TYPES) {
      const opt = document.createElement('option');
      opt.value = `rm:${m.id}`;
      opt.textContent = m.name;
      grpRM.appendChild(opt);
    }
    selMap.appendChild(grpRM);

    const scens = this.app.assets.scenarios || {};
    if (Object.keys(scens).length > 0) {
      const grpSc = document.createElement('optgroup');
      grpSc.label = 'Bản đồ gốc AoE1 (.scn / .scx)';
      for (const sc of Object.values(scens)) {
        const opt = document.createElement('option');
        opt.value = `scn:${sc.id}`;
        opt.textContent = `🗺️ ${sc.name}`;
        grpSc.appendChild(opt);
      }
      selMap.appendChild(grpSc);
    }
    selMap.value = this.lobby.mapKey;
    selMap.addEventListener('change', () => { this.lobby.mapKey = selMap.value; });

    // 3. Game Modes
    const selMode = document.getElementById('selMode');
    selMode.innerHTML = '';
    for (const gm of GAME_MODES) {
      const opt = document.createElement('option');
      opt.value = gm.id;
      opt.textContent = gm.name;
      selMode.appendChild(opt);
    }
    selMode.addEventListener('change', () => { this.lobby.gameMode = selMode.value; });

    // 4. Victory Modes
    const selVic = document.getElementById('selVic');
    selVic.innerHTML = '';
    for (const vm of VICTORY_MODES) {
      const opt = document.createElement('option');
      opt.value = vm.id;
      opt.textContent = vm.name;
      selVic.appendChild(opt);
    }
    selVic.value = this.lobby.victoryMode;
    selVic.addEventListener('change', () => { this.lobby.victoryMode = selVic.value; });

    // 5. Pill selectors (Players, Teams, Difficulty, Pop)
    this._bindPills('grpPlayers', v => { this.lobby.numPlayers = parseInt(v, 10); });
    this._bindPills('grpTeams', v => { this.lobby.teamMode = v; });
    this._bindPills('grpDiff', v => { this.lobby.difficulty = v; });
    this._bindPills('grpPop', v => { this.lobby.popCap = parseInt(v, 10); });

    document.getElementById('btnStartGame').addEventListener('click', () => {
      this.app.sound.unlock();
      this.app.sound.play('click', 0.6);
      haptic('medium');
      const [kind, id] = this.lobby.mapKey.split(':');
      this.app.startMatch({
        civId: this.lobby.civId,
        mapType: kind === 'rm' ? id : 'hill_country',
        scenarioId: kind === 'scn' ? id : null,
        gameMode: this.lobby.gameMode,
        victoryMode: this.lobby.victoryMode,
        numPlayers: this.lobby.numPlayers,
        teamMode: this.lobby.teamMode,
        difficulty: this.lobby.difficulty,
        popCap: this.lobby.popCap,
        mapSize: this.lobby.numPlayers >= 6 ? 120 : 104,
      });
    });

    // Bind in-game toolbar buttons
    this._bindGameButtons();
  }

  _bindPills(containerId, onChange) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.querySelectorAll('.pill').forEach(btn => {
      btn.addEventListener('click', () => {
        el.querySelectorAll('.pill').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        onChange(btn.dataset.val);
        haptic('light');
      });
    });
  }

  _bindGameButtons() {
    document.getElementById('btnIdleVill').addEventListener('click', () => this.selectIdleVillager());
    document.getElementById('btnAllArmy').addEventListener('click', () => this.selectAllArmy());
    document.getElementById('btnBox').addEventListener('click', () => {
      this.app.input.boxSelectMode = !this.app.input.boxSelectMode;
      this.app.input.attackMoveMode = false;
      this.refresh(true);
      haptic('light');
      if (this.app.input.boxSelectMode) this.showToast('🟩 Kéo ngón tay khoanh chọn quân!');
    });
    document.getElementById('btnSuperman').addEventListener('click', () => {
      const G = this.app.G;
      if (!G) return;
      const on = G.toggleSuperman();
      this.app.sound.play(on ? 'age_up' : 'click', 0.6);
      haptic(on ? 'success' : 'light');
      this.showToast(on
        ? '🦸 BẬT Siêu Nhân Bảo Vệ (Bất tử • Công 1000 • Tự bảo vệ lãnh thổ!)'
        : '🦸 Đã TẮT Siêu Nhân Bảo Vệ');
      this.refresh(true);
    });
    document.getElementById('btnSpeed').addEventListener('click', () => {
      this.app.gameSpeed = this.app.gameSpeed === 1 ? 1.5 : this.app.gameSpeed === 1.5 ? 2.0 : 1.0;
      document.getElementById('btnSpeed').textContent = `${this.app.gameSpeed}x`;
      haptic('light');
    });
    document.getElementById('btnDiplo').addEventListener('click', () => {
      const modal = document.getElementById('diploOverlay');
      modal.classList.toggle('hidden');
      if (!modal.classList.contains('hidden')) this.renderDiplomacy();
      haptic('light');
    });
    document.getElementById('btnCloseDiplo').addEventListener('click', () => {
      document.getElementById('diploOverlay').classList.add('hidden');
    });
    document.getElementById('btnPause').addEventListener('click', () => this.app.togglePause());
    document.getElementById('btnResume').addEventListener('click', () => this.app.togglePause(false));
    document.getElementById('btnMute').addEventListener('click', () => {
      this.app.sound.muted = !this.app.sound.muted;
      document.getElementById('btnMute').textContent = this.app.sound.muted ? '🔇 Âm thanh: TẮT' : '🔊 Âm thanh: BẬT';
    });
    document.getElementById('btnQuit').addEventListener('click', () => this.app.returnToLobby());
    document.getElementById('btnPlayAgain').addEventListener('click', () => this.app.returnToLobby());

    // Quick-Jump Thumb Dock (Left edge)
    document.getElementById('qjTC').addEventListener('click', () => this.jumpToBuilding(109));
    document.getElementById('qjBB').addEventListener('click', () => this.jumpToBuilding(12));
    document.getElementById('qjBA').addEventListener('click', () => this.jumpToBuilding(87));
    document.getElementById('qjBL').addEventListener('click', () => this.jumpToBuilding(101));
    document.getElementById('qjQuickBE').addEventListener('click', () => this.beginPlacement(70, true));

    // Placement confirm/cancel bar
    document.getElementById('btnPlaceOk').addEventListener('click', () => this.confirmPlacement());
    document.getElementById('btnPlaceCancel').addEventListener('click', () => this.cancelPlacement());

    // Collapse command panel
    document.getElementById('btnToggleCmd').addEventListener('click', () => {
      this.cmdCollapsed = !this.cmdCollapsed;
      document.getElementById('cmdPanel').classList.toggle('collapsed', this.cmdCollapsed);
      document.getElementById('btnToggleCmd').textContent = this.cmdCollapsed ? '▲' : '▼';
    });

    // Resource +/- Adjuster Popover
    const resPop = document.getElementById('resAdjustPop');
    const btnResAdj = document.getElementById('btnResAdj');
    const toggleResPop = (force) => {
      if (!resPop || !btnResAdj) return;
      const show = force !== undefined ? force : resPop.classList.contains('hidden');
      resPop.classList.toggle('hidden', !show);
      btnResAdj.classList.toggle('active', show);
      if (show) this.refresh(false);
    };
    btnResAdj?.addEventListener('click', (e) => {
      e.stopPropagation();
      haptic('light');
      toggleResPop();
    });
    document.getElementById('btnCloseResAdj')?.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleResPop(false);
    });
    resPop?.querySelectorAll('.radj-b').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const G = this.app.G;
        if (!G) return;
        const rk = btn.dataset.res;
        const delta = parseInt(btn.dataset.delta, 10);
        if (rk === 'all') {
          for (const k of ['food', 'wood', 'gold', 'stone']) G.adjustResource(0, k, delta);
          this.showToast(`${delta > 0 ? '+' : ''}${delta} tất cả tài nguyên!`);
        } else {
          const val = G.adjustResource(0, rk, delta);
          const lblMap = { food: 'Thực', wood: 'Gỗ', gold: 'Vàng', stone: 'Đá' };
          this.showToast(`${lblMap[rk]}: ${delta > 0 ? '+' : ''}${delta} (còn ${val})`);
        }
        this.app.sound.play(delta > 0 ? 'tribute' : 'click', 0.4, 80);
        haptic('light');
        this.refresh(true);
      });
    });
  }

  showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove('show'), 2500);
  }

  selectIdleVillager() {
    const G = this.app.G;
    if (!G) return;
    const idles = G.units.filter(u => u.team === 0 && u.isVill && u.hp > 0 && u.state === 'idle');
    if (idles.length === 0) { this.showToast('Tất cả nông dân đều đang làm việc!'); return; }
    const idx = ((this.jumpIdx.idle || 0) % idles.length);
    this.jumpIdx.idle = idx + 1;
    const v = idles[idx];
    G.selected.clear();
    G.selected.add(v.id);
    this.app.input.centerOnTile(v.tx, v.ty);
    this.app.sound.play('vill_sel', 0.5);
    haptic('light');
    this.refresh(true);
  }

  selectAllArmy() {
    const G = this.app.G;
    if (!G) return;
    const army = G.units.filter(u => u.team === 0 && !u.isVill && !u.isFisher && !u.isSuperman && u.hp > 0);
    if (army.length === 0) { this.showToast('Chưa có quân chiến đấu!'); return; }
    G.selected.clear();
    let cx = 0, cy = 0;
    for (const u of army) { G.selected.add(u.id); cx += u.tx; cy += u.ty; }
    this.app.input.centerOnTile(cx / army.length, cy / army.length);
    this.app.sound.play('mil_sel', 0.5);
    haptic('medium');
    this.showToast(`⚔️ Đã chọn toàn quân (${army.length} đơn vị)!`);
    this.refresh(true);
  }

  jumpToBuilding(bType) {
    const G = this.app.G;
    if (!G) return;
    const list = G.buildings.filter(b => b.team === 0 && b.bType === bType && b.hp > 0);
    if (list.length === 0) {
      this.showToast(`Chưa xây ${this.getBuildingName(0, bType)}!`);
      return;
    }
    const idx = (this.jumpIdx[bType] || 0) % list.length;
    this.jumpIdx[bType] = idx + 1;
    const b = list[idx];
    G.selected.clear();
    G.selected.add(b.id);
    this.app.input.centerOnTile(b.tx, b.ty);
    this.app.sound.play('click', 0.45);
    haptic('light');
    this.refresh(true);
  }

  beginPlacement(bType, quickBE = false) {
    const G = this.app.G;
    if (!G) return;
    const chk = G.canBuildType(0, bType);
    if (!chk.ok) { this.showToast(`⚠️ ${chk.reason}`); haptic('error'); return; }
    const cost = G.getBuildingCost(0, bType);
    if (!G.canAfford(0, cost)) { this.showToast('Không đủ tài nguyên để xây!'); haptic('error'); return; }

    const ct = G.isoToTile(this.app.input.cam.x, this.app.input.cam.y);
    const tx = Math.round(ct.tx), ty = Math.round(ct.ty);
    G.placing = { bType, tx, ty, valid: G.map.isBuildable(bType, tx, ty), quickBE };

    const meta = BUILDING_META[bType];
    const bName = this.getBuildingName(0, bType);
    document.getElementById('placeLabel').textContent = quickBE
      ? '🏠 Vẩy BE 1 chạm: Chạm đất xanh để xây ngay!'
      : (meta.isDock ? '⚓ Đặt Bến BD sát mép nước → bấm Xây' : `🔨 Đặt ${bName} → bấm Xây`);
    document.getElementById('placeBar').classList.add('show');
    this.app.sound.play('click', 0.45);
    haptic('light');
  }

  confirmPlacement() {
    const G = this.app.G;
    if (!G || !G.placing) return;
    const { bType, tx, ty, quickBE } = G.placing;
    if (!G.map.isBuildable(bType, tx, ty)) {
      this.showToast('Không thể đặt ở đây (vướng nước/rừng/nhà)!');
      haptic('error');
      return;
    }
    const cost = G.getBuildingCost(0, bType);
    if (!G.canAfford(0, cost)) { this.showToast('Không đủ tài nguyên!'); this.cancelPlacement(); return; }
    G.spend(0, cost);
    const b = G.spawnBuilding(0, bType, tx, ty, false);
    if (!b) return;

    // Assign selected villagers (or nearest idle/any villager) to construct!
    let builders = [];
    for (const id of G.selected) {
      const e = G.entityById.get(id);
      if (e && e.kind === 'unit' && e.team === 0 && e.isVill && e.hp > 0) builders.push(e);
    }
    if (builders.length === 0) {
      const nearest = G.units
        .filter(u => u.team === 0 && u.isVill && u.hp > 0)
        .sort((a, c) => (a.state === 'idle' ? -50 : 0) + dist(a.tx, a.ty, b.tx, b.ty) - ((c.state === 'idle' ? -50 : 0) + dist(c.tx, c.ty, b.tx, b.ty)))[0];
      if (nearest) builders = [nearest];
    }
    for (const v of builders) {
      v.state = 'build'; v.buildTargetId = b.id; v.resTargetId = null; v.targetId = null; v.path = null;
    }

    this.app.sound.play('vill_ack', 0.48);
    haptic('medium');
    this.showToast(`🔨 Đang xây ${this.getBuildingName(0, bType)}...`);
    // If quickBE and still afford another House, stay in quickBE mode for rapid vẩy BE!
    if (quickBE && G.canAfford(0, G.getBuildingCost(0, 70))) {
      G.placing.valid = false;
    } else {
      this.cancelPlacement();
    }
    this.refresh(true);
  }

  cancelPlacement() {
    if (this.app.G) this.app.G.placing = null;
    document.getElementById('placeBar').classList.remove('show');
  }

  queueUnit(bld, unitId) {
    const G = this.app.G;
    let added = 0;
    for (let k = 0; k < this.trainBatch; k++) {
      const pop = G.getPop(0);
      if (pop.cur >= pop.cap) {
        if (added === 0) { this.showToast('⚠️ Hết dân số! Hãy xây thêm Nhà BE!'); haptic('warning'); }
        break;
      }
      if (bld.queue.length >= 12) break;
      const cost = G.getUnitCost(0, unitId);
      if (!G.canAfford(0, cost)) {
        if (added === 0) { this.showToast('Không đủ tài nguyên xin quân!'); haptic('error'); }
        break;
      }
      G.spend(0, cost);
      const dat = G.empires.units[String(unitId)];
      const t = Math.max(3, Math.min(20, (dat?.trainTime || 20) * 0.35));
      bld.queue.push({ unitId, timeLeft: t, totalTime: t });
      added++;
    }
    if (added > 0) {
      this.app.sound.play('click', 0.45);
      haptic('light');
      this.refresh(true);
    }
  }

  startResearch(bld, td) {
    const G = this.app.G;
    const p = G.players[0];
    if (bld.research) { this.showToast('Nhà này đang nghiên cứu công nghệ khác!'); return; }
    if (td.reqBldCount && G.countAgeBuildings(0, p.age) < td.reqBldCount) {
      this.showToast(`⚠️ Cần xây ít nhất 2 công trình ${AGE_SHORT[p.age]} để lên đời!`);
      haptic('warning');
      return;
    }
    if (!G.canAfford(0, td.costs)) { this.showToast('Không đủ tài nguyên nghiên cứu!'); haptic('error'); return; }
    G.spend(0, td.costs);
    bld.research = { techId: td.id, name: td.vi, isAge: td.isAge || 0, timeLeft: td.time, totalTime: td.time };
    this.app.sound.play('click', 0.55);
    haptic('medium');
    this.showToast(`🔬 Đang nghiên cứu: ${td.vi}...`);
    this.refresh(true);
  }

  refresh(forceRebuild = false) {
    const G = this.app.G;
    if (!G) return;
    const p0 = G.players[0];
    const pop = G.getPop(0);

    document.getElementById('rFood').textContent = Math.floor(p0.res.food);
    document.getElementById('rWood').textContent = Math.floor(p0.res.wood);
    document.getElementById('rGold').textContent = Math.floor(p0.res.gold);
    document.getElementById('rStone').textContent = Math.floor(p0.res.stone);
    const resPop = document.getElementById('resAdjustPop');
    if (resPop && !resPop.classList.contains('hidden')) {
      document.getElementById('adjFood').textContent = Math.floor(p0.res.food);
      document.getElementById('adjWood').textContent = Math.floor(p0.res.wood);
      document.getElementById('adjGold').textContent = Math.floor(p0.res.gold);
      document.getElementById('adjStone').textContent = Math.floor(p0.res.stone);
    }
    document.getElementById('rPop').textContent = `${pop.cur}/${pop.cap}`;
    document.getElementById('rPop').style.color = pop.cur >= pop.cap ? '#f87171' : '#f8eed6';
    document.getElementById('agePill').textContent = this.app.viewW < 780
      ? `Đ${p0.age}`
      : `Đ${p0.age} • ${p0.civInfo.short}`;

    const mm = Math.floor(G.time / 60), ss = Math.floor(G.time % 60);
    document.getElementById('clockTxt').textContent = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;

    const idleCnt = G.units.filter(u => u.team === 0 && u.isVill && u.hp > 0 && u.state === 'idle').length;
    const idleBadge = document.getElementById('idleBadge');
    idleBadge.textContent = String(idleCnt);
    idleBadge.style.display = idleCnt > 0 ? 'inline-block' : 'none';

    const armyCnt = G.units.filter(u => u.team === 0 && !u.isVill && !u.isFisher && !u.isSuperman && u.hp > 0).length;
    document.getElementById('armyBadge').textContent = String(armyCnt);
    document.getElementById('btnBox').classList.toggle('active', this.app.input.boxSelectMode);
    document.getElementById('btnSuperman').classList.toggle('active', !!G.supermanEnabled);

    // Victory countdown banner (Wonder / Ruins / Artifacts)
    const vicBanner = document.getElementById('vicBanner');
    let bannerTxt = '';
    for (const [, wt] of G.wonderTimers) {
      bannerTxt = `🏛️ Kỳ Quan (${TEAM_NAMES[wt.team]}): ${Math.ceil(wt.left)}s`;
    }
    if (!bannerTxt && G.ruinsTimer.teamGroup >= 0) bannerTxt = `🏺 Toàn bộ Di Tích: ${Math.ceil(G.ruinsTimer.left)}s`;
    if (!bannerTxt && G.artifactsTimer.teamGroup >= 0) bannerTxt = `✨ Toàn bộ Cổ Vật: ${Math.ceil(G.artifactsTimer.left)}s`;
    if (bannerTxt) { vicBanner.textContent = bannerTxt; vicBanner.classList.add('show'); }
    else vicBanner.classList.remove('show');

    // Selection summary & command panel rebuild only when signature changes!
    const selList = [...G.selected].map(id => G.entityById.get(id)).filter(e => e && e.hp > 0);
    // Keep live status text (HP / workAction / carry / research timer) fresh without rebuilding DOM!
    if (selList.length === 1) {
      const first = selList[0];
      if (first.kind === 'building') {
        const meta = BUILDING_META[first.bType];
        let extra = `HP ${Math.ceil(first.hp)}/${first.maxHp}`;
        if (meta?.isFarm) extra += ` • Lúa ${Math.ceil(first.foodLeft)}`;
        if (first.research) extra += ` • 🔬 ${Math.ceil(first.research.timeLeft)}s`;
        if (first.queue.length > 0) extra += ` • Hàng chờ: ${first.queue.length}`;
        document.getElementById('selStats').textContent = extra;
      } else if (first.kind === 'unit' && !first.isSuperman) {
        const actMap = { chop: ' • 🪓 Đang chặt gỗ', mine: ' • ⛏️ Đang đào mỏ', forage: ' • 🍒 Đang hái quả', farm: ' • 🌾 Làm ruộng', build: ' • 🔨 Đang xây', return: ' • 📦 Đem về kho' };
        document.getElementById('selStats').textContent = `HP ${Math.ceil(first.hp)}/${first.maxHp}` +
          (first.isVill && actMap[first.workAction] ? actMap[first.workAction] : '') +
          (first.isVill && first.carryAmt > 0 ? ` (${first.carryAmt})` : '');
      }
    }
    const sig = selList.map(e => `${e.id}:${e.built ?? 1}:${e.queue?.length ?? 0}:${e.research?.techId ?? 0}`).join(',') +
      `|a${p0.age}|t${p0.techs.size}|b${this.trainBatch}|am${this.app.input.attackMoveMode}`;

    if (!forceRebuild && sig === this.lastCmdSig) return;
    this.lastCmdSig = sig;

    const selInfo = document.getElementById('selInfo');
    const cmdPanel = document.getElementById('cmdPanel');
    cmdPanel.innerHTML = '';

    if (selList.length === 0) {
      selInfo.classList.remove('show');
      return;
    }

    selInfo.classList.add('show');
    const first = selList[0];

    if (selList.length === 1 && first.kind === 'building') {
      const meta = BUILDING_META[first.bType];
      document.getElementById('selName').textContent = this.getBuildingName(first.team, first.bType);
      let extra = `HP ${Math.ceil(first.hp)}/${first.maxHp}`;
      if (meta?.isFarm) extra += ` • Lúa ${Math.ceil(first.foodLeft)}`;
      if (first.research) extra += ` • 🔬 ${Math.ceil(first.research.timeLeft)}s`;
      if (first.queue.length > 0) extra += ` • Hàng chờ: ${first.queue.length}`;
      document.getElementById('selStats').textContent = extra;

      if (first.built && first.team === 0) {
        this._populateBuildingCommands(cmdPanel, first);
      }
    } else if (selList.every(e => e.kind === 'unit')) {
      const hasVill = selList.some(u => u.isVill);
      if (selList.length === 1 && first.isSuperman) {
        document.getElementById('selName').textContent = '🦸 Siêu Nhân Bảo Vệ';
        document.getElementById('selStats').textContent = 'Bất tử • Sát thương 1000 • Chỉ bảo vệ lãnh thổ';
        return;
      }
      if (selList.length === 1) {
        document.getElementById('selName').textContent = this.getUnitName(first.team, first.unitId);
        const actMap = { chop: ' • 🪓 Đang chặt gỗ', mine: ' • ⛏️ Đang đào mỏ', forage: ' • 🍒 Đang hái quả', farm: ' • 🌾 Làm ruộng', build: ' • 🔨 Đang xây', return: ' • 📦 Đem về kho' };
        document.getElementById('selStats').textContent = `HP ${Math.ceil(first.hp)}/${first.maxHp}` +
          (first.isVill && actMap[first.workAction] ? actMap[first.workAction] : '') +
          (first.isVill && first.carryAmt > 0 ? ` (${first.carryAmt})` : '');
      } else {
        document.getElementById('selName').textContent = `Đã chọn ${selList.length} đơn vị`;
        document.getElementById('selStats').textContent = hasVill ? 'Chạm đất xây / chạm tài nguyên khai thác' : 'Chạm đất di chuyển / chạm địch tấn công';
      }

      if (hasVill) {
        this._populateVillagerBuildCommands(cmdPanel);
      } else {
        this._populateMilitaryCommands(cmdPanel, selList);
      }
    }
  }

  _populateVillagerBuildCommands(panel) {
    const G = this.app.G;
    const p0 = G.players[0];
    const isDV = p0.civ.id === 17;
    const archGrp = `b_arch${Math.min(4, p0.arch)}`;
    const order = [70, 103, 68, 12, 84, 50, 87, 101, 45, 79, 72, 0, 82, 49, 104, 109, 276];
    for (const bType of order) {
      const meta = BUILDING_META[bType];
      if (!meta) continue;
      if (G.gameMode === 'd3kt' && (meta.isWall || meta.isTower)) continue;
      if (p0.age < meta.age) continue;
      const chk = G.canBuildType(0, bType);
      const cost = G.getBuildingCost(0, bType);
      const btn = document.createElement('button');
      btn.className = 'cmd-btn' + (!chk.ok || !G.canAfford(0, cost) ? ' dim' : '');
      const dvKey = isDV ? getDaiVietBuildingSprite(bType, p0.age, p0.mods.towerTier, p0.mods.wallTier) : null;
      btn.appendChild(dvKey ? this.makeDaiVietIconEl(dvKey, 32) : this.makeIconEl(archGrp, meta.iconSlot, 32));
      const lbl = document.createElement('div');
      lbl.className = 'cmd-lbl';
      lbl.textContent = meta.code;
      const cst = document.createElement('div');
      cst.className = 'cmd-cost';
      cst.textContent = this._fmtCost(cost);
      btn.append(lbl, cst);
      btn.addEventListener('click', () => this.beginPlacement(bType, false));
      panel.appendChild(btn);
    }
  }

  _populateBuildingCommands(panel, bld) {
    const G = this.app.G;
    const p0 = G.players[0];
    const isDV = p0.civ.id === 17;

    // 1. Batch toggle (x1 / x5) for unit training buildings
    const lines = BUILDING_TRAIN_LINES[bld.bType];
    if (lines && lines.length > 0) {
      const bBtn = document.createElement('button');
      bBtn.className = 'cmd-btn batch' + (this.trainBatch === 5 ? ' active' : '');
      bBtn.innerHTML = `<div class="cmd-big">x${this.trainBatch}</div><div class="cmd-lbl">Xin nhanh</div>`;
      bBtn.addEventListener('click', () => {
        this.trainBatch = this.trainBatch === 1 ? 5 : 1;
        this.refresh(true);
      });
      panel.appendChild(bBtn);

      for (const ln of lines) {
        const uid = G.resolveTrainUnitId(0, ln);
        if (!uid) continue;
        const dat = G.empires.units[String(uid)];
        const cost = G.getUnitCost(0, uid);
        const btn = document.createElement('button');
        btn.className = 'cmd-btn' + (!G.canAfford(0, cost) ? ' dim' : '');
        const dvKey = isDV ? getDaiVietUnitSprite(uid, 0) : null;
        btn.appendChild(dvKey ? this.makeDaiVietIconEl(dvKey, 32) : this.makeIconEl('units', dat?.icon ?? 0, 32));
        const lbl = document.createElement('div');
        lbl.className = 'cmd-lbl';
        lbl.textContent = (this.getUnitName(0, uid) || dat?.name || '').split('(')[0].trim();
        const cst = document.createElement('div');
        cst.className = 'cmd-cost';
        cst.textContent = this._fmtCost(cost);
        btn.append(lbl, cst);
        btn.addEventListener('click', () => this.queueUnit(bld, uid));
        panel.appendChild(btn);
      }
    }

    // 2. Research / Age-Up buttons at this building!
    for (const td of TECH_CATALOG) {
      if (td.loc !== bld.bType) continue;
      if (p0.techs.has(td.id) || p0.disabledTechs.has(td.id)) continue;
      if (td.isAge && p0.age !== td.age) continue;
      if (!td.isAge && p0.age < td.age) continue;
      if (td.req && !p0.techs.has(td.req)) continue;
      if (G.gameMode === 'd3kt' && (td.apply?.towerTier || td.apply?.wallTier)) continue;

      const btn = document.createElement('button');
      const isBusy = bld.research?.techId === td.id;
      const afford = G.canAfford(0, td.costs);
      btn.className = 'cmd-btn tech' + (isBusy ? ' active' : !afford ? ' dim' : '');
      btn.appendChild(this.makeIconEl('techs', td.icon, 32));
      const lbl = document.createElement('div');
      lbl.className = 'cmd-lbl';
      lbl.textContent = td.vi.split('(')[0].trim();
      const cst = document.createElement('div');
      cst.className = 'cmd-cost';
      cst.textContent = isBusy ? `${Math.ceil(bld.research.timeLeft)}s` : this._fmtCost(td.costs);
      btn.append(lbl, cst);
      btn.addEventListener('click', () => this.startResearch(bld, td));
      panel.appendChild(btn);
    }

    // 3. Cancel queue button if units queued
    if (bld.queue.length > 0) {
      const cBtn = document.createElement('button');
      cBtn.className = 'cmd-btn danger';
      cBtn.innerHTML = `<div class="cmd-big">✕</div><div class="cmd-lbl">Hủy (${bld.queue.length})</div>`;
      cBtn.addEventListener('click', () => {
        const job = bld.queue.pop();
        if (job) {
          const refund = G.getUnitCost(0, job.unitId);
          for (const k in refund) p0.res[k] += refund[k];
          this.refresh(true);
        }
      });
      panel.appendChild(cBtn);
    }
  }

  _populateMilitaryCommands(panel, units) {
    const actions = [
      { ico: '⚔️', lbl: 'Đánh chặn', active: this.app.input.attackMoveMode, fn: () => {
        this.app.input.attackMoveMode = !this.app.input.attackMoveMode;
        if (this.app.input.attackMoveMode) this.showToast('⚔️ Chạm vị trí để quân vừa đi vừa đánh!');
        this.refresh(true);
      }},
      { ico: '🛡️', lbl: 'Giữ vị trí', fn: () => {
        for (const u of units) { u.state = 'hold'; u.path = null; }
        this.showToast('🛡️ Quân đang giữ nguyên vị trí!');
      }},
      { ico: '✋', lbl: 'Dừng lại', fn: () => {
        for (const u of units) { u.state = 'idle'; u.targetId = null; u.path = null; }
      }},
      { ico: '💀', lbl: 'Giải tán', danger: true, fn: () => {
        for (const u of units) { u.hp = 0; this.app.G.selected.delete(u.id); }
        this.refresh(true);
      }},
    ];
    for (const act of actions) {
      const btn = document.createElement('button');
      btn.className = 'cmd-btn' + (act.active ? ' active' : '') + (act.danger ? ' danger' : '');
      btn.innerHTML = `<div class="cmd-big">${act.ico}</div><div class="cmd-lbl">${act.lbl}</div>`;
      btn.addEventListener('click', () => { haptic('light'); act.fn(); });
      panel.appendChild(btn);
    }
  }

  renderDiplomacy() {
    const G = this.app.G;
    if (!G) return;
    G.computeScores();
    const list = document.getElementById('diploList');
    list.innerHTML = '';

    const hasMarket = G.buildings.some(b => b.team === 0 && b.bType === 84 && b.built);
    for (const p of G.players) {
      const row = document.createElement('div');
      row.className = 'diplo-row' + (!p.alive ? ' dead' : '');
      const rel = p.team === 0 ? 'BẠN' : G.isAlly(0, p.team) ? 'ĐỒNG MINH' : 'KẺ THÙ';
      const relCls = p.team === 0 ? 'me' : G.isAlly(0, p.team) ? 'ally' : 'enemy';

      row.innerHTML = `
        <div class="diplo-left">
          <span class="swatch" style="background:${p.color}"></span>
          <div>
            <div class="diplo-name">${p.civInfo.short} <span class="rel-tag ${relCls}">${rel}</span></div>
            <div class="diplo-sub">${AGE_SHORT[p.age]} • Diệt ${p.kills} • Điểm ${p.score}</div>
          </div>
        </div>
        <div class="diplo-actions"></div>
      `;

      const actBox = row.querySelector('.diplo-actions');
      if (p.team > 0 && p.alive && hasMarket) {
        for (const [rk, icon] of [['food', '🥩'], ['wood', '🪵'], ['gold', '🪙']]) {
          const tb = document.createElement('button');
          tb.className = 'trib-btn';
          tb.textContent = `+100${icon}`;
          tb.addEventListener('click', () => {
            const got = G.sendTribute(0, p.team, rk, 100);
            if (got) {
              this.app.sound.play('tribute', 0.55);
              this.showToast(`💰 Đã bơm ${got} ${rk} cho ${p.civInfo.short}!`);
              this.refresh(true);
            } else {
              this.showToast('Không đủ 100 tài nguyên để bơm!');
            }
          });
          actBox.appendChild(tb);
        }
      }
      list.appendChild(row);
    }
    document.getElementById('diploHint').textContent = hasMarket
      ? 'Đã có Nhà Chợ (BM): Bạn có thể bơm tài nguyên cho đồng minh!'
      : 'Xây Nhà Chợ (BM) để mở khóa bơm tài nguyên (Tribute) cho đồng minh.';
  }

  _fmtCost(c) {
    const p = [];
    if (c.food) p.push(`${c.food}T`);
    if (c.wood) p.push(`${c.wood}G`);
    if (c.gold) p.push(`${c.gold}V`);
    if (c.stone) p.push(`${c.stone}Đ`);
    return p.join(' ');
  }
}
