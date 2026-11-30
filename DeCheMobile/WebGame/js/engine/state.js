import {
  BUILDING_META, BUILDING_ALIAS, BUILDING_TRAIN_LINES, TECH_CATALOG,
  RES_ID_TO_KEY, TEAM_HEX, CIV_INFO, AGE_NAMES
} from '../core/constants.js';
import { clamp, tileToIso, isoToTile } from '../core/math.js';
import { SpatialHash } from '../core/spatial.js';
import { Pathfinder } from '../core/pathfinder.js';
import { generateWorld } from './mapgen.js';

/**
 * Full AoE1 Rise of Rome Game State:
 *  - All 16 playable civilizations with exact empires.dat stats, architecture styles & bonuses
 *  - Diplomacy & Teams (1v1, 2v2, 3v3, 4v4, FFA, Tribute)
 *  - Building/Unit Upgrade Lines & Tech Tree prerequisites
 *  - D3KT (Đời 3 Không Thành), Deathmatch, Random Map, Scenario & Victory Conditions
 */
export class GameState {
  constructor(assets, config) {
    this.assets = assets;
    this.empires = assets.empires;
    this.config = config;

    this.time = 0;
    this.nextId = 1;
    this.ended = false;
    this.winnerTeamGroup = -1;
    this.endReason = '';
    this.maxPop = config.popCap || 200;
    this.gameMode = config.gameMode || 'rm';      // 'rm' | 'd3kt' | 'dm'
    this.victoryMode = config.victoryMode || 'standard'; // 'conquest' | 'standard' | 'time'
    this.difficulty = config.difficulty || 'normal'; // 'easy' | 'normal' | 'hard'
    this.teamMode = config.teamMode || 'ffa';     // 'ffa' | 'teams' (2 equal halves!)
    this.numPlayers = config.numPlayers || 4;

    const world = generateWorld({
      mapType: config.mapType || 'hill_country',
      scenarioId: config.scenarioId || null,
      numPlayers: this.numPlayers,
      mapSize: config.mapSize || 112,
      seed: config.seed || (Date.now() & 0xffffff),
    }, assets.scenarios);

    this.map = world.map;
    this.spatial = new SpatialHash(this.map.size, 4);
    this.pathfinder = new Pathfinder(this.map.size);
    this.fog = new Uint8Array(this.map.size * this.map.size); // 0=unexplored, 1=explored, 2=visible

    this.players = [];
    this.units = [];
    this.buildings = [];
    this.resources = [];
    this.projectiles = [];
    this.effects = [];
    this.corpses = [];
    this.victoryObjs = []; // Ruins & Artifacts
    this.entityById = new Map();

    this.selected = new Set();
    this.placing = null; // { bType, tx, ty, valid, quickBE }

    // Guardian Superman (territory defense only — invincible, 1000 dmg!)
    this.supermanEnabled = false;
    this.supermanId = null;
    this.defendTargets = new Set(); // Entity IDs of enemies that attacked player 0

    // Victory countdowns
    this.wonderTimers = new Map(); // buildingId -> { team, left }
    this.ruinsTimer = { teamGroup: -1, left: 200 };
    this.artifactsTimer = { teamGroup: -1, left: 200 };

    // Init all players (0 = human, 1..N-1 = AI)
    const startRes = this.gameMode === 'dm'
      ? { food: 20000, wood: 20000, gold: 10000, stone: 5000 }
      : { food: 200, wood: 200, gold: 0, stone: 150 };

    const allCivIds = this.empires.civs.map(c => c.id);
    for (let t = 0; t < this.numPlayers; t++) {
      let civId = t === 0 ? config.civId : 0;
      if (!civId || civId === 0) {
        civId = allCivIds[Math.floor(Math.random() * allCivIds.length)];
      }
      const civData = this.empires.civs.find(c => c.id === civId) || this.empires.civs[9];
      const teamGroup = this.teamMode === 'teams'
        ? (t < Math.ceil(this.numPlayers / 2) ? 0 : 1)
        : t;
      const pRes = { ...startRes };
      if (t > 0 && this.difficulty === 'hard' && this.gameMode !== 'dm') {
        pRes.food += 150; pRes.wood += 120;
      }
      this.players.push(this._createPlayer(t, teamGroup, civData, pRes));
    }

    // Spawn Gaia resources & wild animals
    for (const r of world.resources) {
      if (r.kind === 'gazelle' || r.kind === 'elephant' || r.kind === 'lion') {
        this.spawnWildAnimal(r.kind, r.unitId, r.tx, r.ty, r.amount);
      } else {
        this.spawnResource(r.kind, r.unitId, r.tx, r.ty, r.amount);
      }
    }

    // Spawn Ruins & Artifacts
    for (const vo of world.victoryObjs) {
      const obj = {
        id: this.nextId++,
        kind: 'victoryObj',
        subkind: vo.kind, // 'ruin' | 'artifact'
        unitId: vo.unitId,
        tx: vo.tx,
        ty: vo.ty,
        owner: -1, // -1 = Gaia
      };
      this.victoryObjs.push(obj);
      this.entityById.set(obj.id, obj);
    }

    // Spawn each player's starting Town Center + 3 Villagers
    for (let t = 0; t < this.numPlayers; t++) {
      const sp = world.spawns[t];
      const tc = this.spawnBuilding(t, 109, sp.tx, sp.ty, true);
      const startVills = 3;
      for (let v = 0; v < startVills; v++) {
        const ang = (v / startVills) * Math.PI * 1.1 + 0.3;
        const pos = this.map.findNearbyLand(sp.tx + Math.cos(ang) * 2.5, sp.ty + Math.sin(ang) * 2.5, 5);
        this.spawnUnit(t, 83, pos.tx, pos.ty);
      }
      if (t === 0 && tc) {
        this.selected.add(tc.id);
      }
    }

    this.updateFog();
  }

  _createPlayer(team, teamGroup, civData, startRes) {
    const cid = civData.id;
    // Authentic AoE1 16-Civ + Dai Viet (#17) bonus parameters
    const mods = {
      villCost: cid === 10 ? 35 : cid === 15 ? 75 : 50,
      villSpeed: (cid === 4 || cid === 11) ? 1.3 : 1.0,
      villHp: cid === 8 ? 40 : 25,
      villArmor: cid === 15 ? 1 : 0,
      gatherFood: cid === 9 ? 1.3 : cid === 15 ? 1.25 : 1.0,
      gatherWood: cid === 7 ? 1.3 : cid === 15 ? 1.25 : 1.0,
      gatherGold: cid === 1 ? 1.2 : cid === 15 ? 1.25 : 1.0,
      gatherStone: cid === 3 ? 1.3 : cid === 15 ? 1.25 : 1.0,
      carryBonus: { food: cid === 9 ? 3 : 0, wood: cid === 7 ? 3 : 0, gold: cid === 1 ? 2 : 0, stone: cid === 3 ? 3 : 0 },
      archerRate: cid === 4 ? 0.75 : 1.0,
      archerAtk: cid === 6 ? 1 : 0,
      archerRange: 0,
      compBowRange: cid === 5 ? 2 : 0,
      dvAge3BowRange: cid === 17 ? 1 : 0, // Dai Viet: +1 range to Bowman/Improved/Composite from Age III!
      chariotHp: cid === 1 ? 1.33 : 1.0,
      cavCost: cid === 11 ? 0.75 : 1.0,
      eleCost: cid === 7 ? 0.75 : cid === 17 ? 0.85 : 1.0,     // Dai Viet: -15% Elephant cost
      eleSpeed: cid === 9 ? 1.5 : cid === 17 ? 1.10 : 1.0,     // Dai Viet: +10% Elephant speed
      eleHp: cid === 14 ? 1.25 : 1.0,
      camelHp: cid === 14 ? 1.15 : 1.0,
      camelSpeed: cid === 15 ? 1.25 : 1.0,
      phalanxSpeed: cid === 2 ? 1.3 : 1.0,
      phalanxHp: cid === 14 ? 1.25 : 1.0,
      phalanxPierce: cid === 16 ? 2 : 0,
      swordHp: cid === 12 ? 80 : 0, // Applied at Long Sword / Legion
      swordRate: cid === 13 ? 0.75 : 1.0,
      siegeHp: cid === 6 ? 2.0 : 1.0,
      siegeCost: cid === 16 ? 0.5 : 1.0,
      siegeRate: cid === 8 ? 0.75 : 1.0,
      priestRange: cid === 1 ? 3 : 0,
      priestCost: cid === 12 ? 0.7 : 1.0,
      priestResist: cid === 16 ? 4.0 : 1.0,
      priestSpeed: 1.0,
      priestHpMult: 1.0,
      priestHeal: 1.0,
      convertBuildings: false,
      bldCost: cid === 13 ? 0.85 : 1.0,
      towerCost: cid === 13 ? 0.5 : 1.0,
      farmCost: cid === 17 ? 0.80 : 1.0,                       // Dai Viet: -20% Farm wood cost!
      towerRange: cid === 12 ? 2 : 0,
      wallHp: (cid === 10 || cid === 3) ? 2.0 : 1.0,
      towerHp: cid === 3 ? 2.0 : 1.0,
      farmFood: cid === 8 ? 500 : (cid === 5 || cid === 17) ? 315 : 250, // Dai Viet: +25% Farm food!
      shipCost: cid === 5 ? 0.7 : 1.0,
      shipSpeed: cid === 2 ? 1.3 : cid === 17 ? 1.15 : 1.0,    // Dai Viet: +15% Ship speed!
      shipHp: cid === 11 ? 1.3 : cid === 17 ? 1.10 : 1.0,      // Dai Viet: +10% Ship HP!
      losBonus: cid === 16 ? 2 : 0,
      // Tech cumulative upgrades
      meleeAtk: 0,
      rangedAtk: 0,
      infArmor: 0,
      archArmor: 0,
      cavArmor: 0,
      pierceArmor: 0,
      cavHpMult: 1.0,
      bldHpMult: 1.0,
      buildRate: 1.0,
      ballistics: false,
      towerTier: 1,
      wallTier: 1,
    };

    return {
      team,
      teamGroup,
      civ: civData,
      civInfo: CIV_INFO[cid] || CIV_INFO[10],
      arch: civData.arch,
      color: TEAM_HEX[team],
      alive: true,
      res: startRes,
      age: 1,
      techs: new Set(),
      disabledTechs: new Set(civData.disabledTechs || []),
      mods,
      kills: 0,
      losses: 0,
      score: 0,
      lastAlertAt: -10,
      // AI runtime fields
      ai: null,
    };
  }

  isAlly(tA, tB) {
    if (tA === tB) return true;
    const pA = this.players[tA], pB = this.players[tB];
    return !!(pA && pB && pA.teamGroup === pB.teamGroup);
  }

  isEnemy(tA, tB) {
    if (tA === tB || tA < 0 || tB < 0) return false;
    return !this.isAlly(tA, tB);
  }

  canAttackPlayer(attackerTeam, targetTeam) {
    if (!this.isEnemy(attackerTeam, targetTeam)) return false;
    // Luật Đời 3 Không Thành (D3KT): không đánh nhau trước khi bên tấn công lên Đời III!
    if (this.gameMode === 'd3kt') {
      const pA = this.players[attackerTeam];
      if (pA && pA.age < 3) return false;
    }
    return true;
  }

  isoToTile(ix, iy) {
    return isoToTile(ix, iy, this.map);
  }

  tileToIso(tx, ty) {
    return tileToIso(tx, ty, this.map.getElevSmooth(tx, ty));
  }

  isTileVisible(tx, ty) {
    const x = clamp(tx | 0, 0, this.map.size - 1);
    const y = clamp(ty | 0, 0, this.map.size - 1);
    return this.fog[y * this.map.size + x] === 2;
  }

  isTileExplored(tx, ty) {
    const x = clamp(tx | 0, 0, this.map.size - 1);
    const y = clamp(ty | 0, 0, this.map.size - 1);
    return this.fog[y * this.map.size + x] >= 1;
  }

  updateFog() {
    const S = this.map.size;
    const fog = this.fog;
    for (let i = 0; i < fog.length; i++) if (fog[i] === 2) fog[i] = 1;

    const reveal = (tx, ty, los) => {
      const cx = tx | 0, cy = ty | 0;
      const r = Math.ceil(los);
      const r2 = los * los;
      const y0 = Math.max(0, cy - r), y1 = Math.min(S - 1, cy + r);
      const x0 = Math.max(0, cx - r), x1 = Math.min(S - 1, cx + r);
      for (let y = y0; y <= y1; y++) {
        const dy = y - cy;
        const row = y * S;
        for (let x = x0; x <= x1; x++) {
          const dx = x - cx;
          if (dx * dx + dy * dy <= r2) fog[row + x] = 2;
        }
      }
    };

    for (const u of this.units) {
      if (u.hp > 0 && u.team >= 0 && this.isAlly(0, u.team)) {
        reveal(u.tx, u.ty, u.los);
      }
    }
    for (const b of this.buildings) {
      if (b.hp > 0 && this.isAlly(0, b.team)) {
        reveal(b.tx, b.ty, b.los);
      }
    }
  }

  getPop(team) {
    let cur = 0, cap = 0;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.team === team && u.hp > 0 && !u.isSuperman) cur++;
    }
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b.team === team && b.hp > 0) {
        if (b.built) cap += (BUILDING_META[b.bType]?.pop || 0);
        cur += b.queue.length;
      }
    }
    return { cur, cap: Math.min(this.maxPop, cap) };
  }

  /** Toggle Guardian Superman ON/OFF (invincible, 1000 dmg, strictly defensive!) */
  toggleSuperman() {
    if (this.supermanEnabled) {
      this.despawnSuperman();
      return false;
    }
    this.spawnSuperman();
    return true;
  }

  spawnSuperman() {
    this.despawnSuperman();
    const tc = this.buildings.find(b => b.team === 0 && b.bType === 109 && b.hp > 0)
      || this.buildings.find(b => b.team === 0 && b.hp > 0)
      || this.units.find(u => u.team === 0 && u.hp > 0);
    const hx = tc ? tc.tx + 2.2 : this.map.size * 0.5;
    const hy = tc ? tc.ty + 2.2 : this.map.size * 0.5;
    const u = this.spawnUnit(0, 291, hx, hy); // AoE1 Centurion heroic sprite with golden GPU aura
    if (!u) return null;
    u.isSuperman = true;
    u.hp = 999999;
    u.maxHp = 999999;
    u.speed = 19.0; // Instant rapid-response dash speed
    u.range = 1.25;
    u.los = 6;
    u.homeTx = hx;
    u.homeTy = hy;
    u.state = 'idle';
    u.targetId = null;
    this.supermanEnabled = true;
    this.supermanId = u.id;
    this.addEffect('ring', u.tx, u.ty, '', '#facc15', 0.75);
    this.addEffect('float', u.tx, u.ty, '⚡ SIÊU NHÂN BẢO VỆ!', '#fde047', 1.25);
    return u;
  }

  despawnSuperman() {
    if (this.supermanId !== null) {
      const u = this.entityById.get(this.supermanId);
      if (u) {
        this.addEffect('ring', u.tx, u.ty, '', '#fde047', 0.45);
        u.hp = 0;
      }
      this.selected.delete(this.supermanId);
      this.entityById.delete(this.supermanId);
      this.units = this.units.filter(x => x.id !== this.supermanId);
      this.supermanId = null;
    }
    this.supermanEnabled = false;
  }

  /** Register an attacker that struck Player 0's unit or building — dispatches Superman immediately! */
  registerThreat(attacker) {
    if (!attacker || !attacker.id || attacker.hp <= 0 || attacker.team === 0) return;
    this.defendTargets.add(attacker.id);
    if (!this.supermanEnabled || this.supermanId === null) return;
    const hero = this.entityById.get(this.supermanId);
    if (!hero || hero.hp <= 0) return;
    const curTgt = hero.targetId ? this.entityById.get(hero.targetId) : null;
    if (!curTgt || curTgt.hp <= 0) {
      hero.targetId = attacker.id;
      hero.state = 'attack';
      hero.path = null;
    }
  }

  canAfford(team, costs) {
    const r = this.players[team].res;
    return (
      (!costs.food || r.food >= costs.food) &&
      (!costs.wood || r.wood >= costs.wood) &&
      (!costs.gold || r.gold >= costs.gold) &&
      (!costs.stone || r.stone >= costs.stone)
    );
  }

  spend(team, costs) {
    const r = this.players[team].res;
    if (costs.food) r.food -= costs.food;
    if (costs.wood) r.wood -= costs.wood;
    if (costs.gold) r.gold -= costs.gold;
    if (costs.stone) r.stone -= costs.stone;
  }

  getBuildingCost(team, bType) {
    const p = this.players[team];
    const u = this.empires.units[String(bType)];
    const out = {};
    if (u && u.costs) {
      for (const [rid, amt] of u.costs) {
        const k = RES_ID_TO_KEY[rid];
        if (!k) continue;
        let mult = p.mods.bldCost;
        if (bType === 79) mult = p.mods.towerCost;
        if (bType === 50) mult = p.mods.farmCost;
        out[k] = Math.max(5, Math.round(amt * mult));
      }
    }
    return out;
  }

  getUnitCost(team, unitId) {
    const p = this.players[team];
    const u = this.empires.units[String(unitId)];
    const out = {};
    if (unitId === 83) {
      out.food = p.mods.villCost;
      return out;
    }
    if (u && u.costs) {
      for (const [rid, amt] of u.costs) {
        const k = RES_ID_TO_KEY[rid];
        if (!k) continue;
        let mult = 1.0;
        if ([37, 38, 283, 299, 39, 281].includes(unitId)) mult = p.mods.cavCost;
        else if ([46, 345, 25].includes(unitId)) mult = p.mods.eleCost;
        else if ([35, 36, 280, 11, 279].includes(unitId)) mult = p.mods.siegeCost;
        else if (unitId === 125) mult = p.mods.priestCost;
        else if ([13, 14, 15, 16, 17, 18, 19, 20, 21, 250, 277, 360].includes(unitId)) mult = p.mods.shipCost;
        out[k] = Math.max(5, Math.round(amt * mult));
      }
    }
    return out;
  }

  /** Resolve current upgraded unit ID for a training line based on researched techs */
  resolveTrainUnitId(team, lineDef) {
    const p = this.players[team];
    if (p.age < lineDef.age) return null;
    if (lineDef.reqTech && !p.techs.has(lineDef.reqTech)) return null;
    let curId = lineDef.line[0];
    if (lineDef.reqTechs) {
      for (let i = 1; i < lineDef.line.length; i++) {
        if (p.techs.has(lineDef.reqTechs[i])) curId = lineDef.line[i];
      }
    }
    // Civ-specific disables for key lines (from empires.dat)
    if (curId === 41 && p.disabledTechs.has(59)) return null; // Persian has no Cung R
    if (curId === 40 && p.disabledTechs.has(68)) return null;
    if (curId === 46 && p.disabledTechs.has(70)) return null; // Shang/Assyrian/Greek/Roman have no War Elephant
    if (curId === 25 && p.disabledTechs.has(61)) return null;
    if (curId === 39 && p.disabledTechs.has(60)) return null;
    if (curId === 338 && p.disabledTechs.has(124)) return null;
    if (curId === 11 && p.disabledTechs.has(58)) return null;
    return curId;
  }

  /** Check whether a player can currently build canonical building bType */
  canBuildType(team, bType) {
    const p = this.players[team];
    const meta = BUILDING_META[bType];
    if (!meta) return { ok: false, reason: 'Không hợp lệ' };
    if (this.gameMode === 'd3kt' && (meta.isWall || meta.isTower)) {
      return { ok: false, reason: 'Luật Đời 3 Không Thành: cấm xây Tường & Chòi!' };
    }
    if (p.age < meta.age) return { ok: false, reason: `Cần lên ${AGE_NAMES[meta.age]}` };
    if (meta.reqBld) {
      const hasReq = this.buildings.some(b => b.team === team && b.built && b.bType === meta.reqBld);
      if (!hasReq) return { ok: false, reason: `Cần xây ${BUILDING_META[meta.reqBld].vi} trước!` };
    }
    return { ok: true };
  }

  /** Count distinct military/eco buildings of required age to unlock Age Up */
  countAgeBuildings(team, curAge) {
    const age1Set = new Set([68, 103, 12, 45]);       // Granary, Storage, Barracks, Dock
    const age2Set = new Set([84, 87, 101]);           // Market, Archery, Stable
    const age3Set = new Set([0, 82, 49, 104]);        // Academy, Gov, Siege, Temple
    const checkSet = curAge === 1 ? age1Set : curAge === 2 ? age2Set : age3Set;
    const builtTypes = new Set();
    for (const b of this.buildings) {
      if (b.team === team && b.built && checkSet.has(b.bType)) builtTypes.add(b.bType);
    }
    return builtTypes.size;
  }

  /** Get active building dat ID (for visual age/tier sprite lookup!) */
  getVisualBuildingId(team, bType) {
    const p = this.players[team];
    const meta = BUILDING_META[bType];
    if (!meta) return bType;
    if (meta.isTower) {
      const arr = meta.upgrades;
      return arr[clamp(p.mods.towerTier - 1, 0, arr.length - 1)];
    }
    if (meta.isWall) {
      const arr = meta.upgrades;
      return arr[clamp(p.mods.wallTier - 1, 0, arr.length - 1)];
    }
    if (meta.ageUpIds) {
      return meta.ageUpIds[clamp(p.age - 1, 0, 3)];
    }
    return bType;
  }

  spawnBuilding(team, rawBType, tx, ty, built = false) {
    const bType = BUILDING_ALIAS[rawBType] !== undefined ? BUILDING_ALIAS[rawBType] : rawBType;
    const meta = BUILDING_META[bType];
    if (!meta) return null;
    const p = this.players[team];
    const visId = this.getVisualBuildingId(team, bType);
    const dat = this.empires.units[String(visId)] || this.empires.units[String(bType)];

    let maxHp = (dat?.hp || 350) * p.mods.bldHpMult;
    if (meta.isWall) maxHp *= p.mods.wallHp;
    if (meta.isTower) maxHp *= p.mods.towerHp;
    maxHp = Math.round(maxHp);

    const buildTime = Math.max(4, Math.min(55, (dat?.trainTime || 30) * 0.42));
    const ix = Math.round(tx), iy = Math.round(ty);
    if (!meta.isFarm) {
      this.map.markBuilding(ix, iy, meta.size, 1);
    }

    let rallyX = ix + meta.size * 0.65;
    let rallyY = iy + meta.size * 0.65;
    if (meta.isDock) {
      const w = this.map.findNearbyWater(ix, iy, 5);
      if (w) { rallyX = w.tx; rallyY = w.ty; }
    } else {
      const l = this.map.findNearbyLand(rallyX, rallyY, 4);
      rallyX = l.tx; rallyY = l.ty;
    }

    const b = {
      id: this.nextId++,
      kind: 'building',
      team,
      bType,
      visId,
      tx: ix + 0.5,
      ty: iy + 0.5,
      size: meta.size,
      hp: built ? maxHp : Math.max(15, Math.round(maxHp * 0.12)),
      maxHp,
      los: (bType === 109 ? Math.max(8.5, dat?.los || 7) : (dat?.los || 6)) + p.mods.losBonus,
      built,
      buildProgress: built ? buildTime : 0,
      buildTime,
      queue: [],          // [{ unitId, timeLeft, totalTime }]
      research: null,     // { techId, timeLeft, totalTime }
      rallyX,
      rallyY,
      foodLeft: meta.isFarm ? p.mods.farmFood : 0,
      atkCd: 0,
      hitFlash: 0,
      firePhase: Math.random() * 6,
    };

    this.buildings.push(b);
    this.entityById.set(b.id, b);
    return b;
  }

  spawnUnit(team, unitId, tx, ty) {
    const p = this.players[team];
    const dat = this.empires.units[String(unitId)];
    if (!dat) return null;

    const isNaval = [13, 14, 15, 16, 17, 18, 19, 20, 21, 250, 277, 360].includes(unitId);
    const isVill = unitId === 83;
    const isPriest = unitId === 125;
    const isArcher = [4, 5, 6, 41, 39, 281, 25, 347].includes(unitId);
    const isCav = [299, 40, 339, 37, 38, 283, 338, 39, 281, 41].includes(unitId);
    const isEle = [46, 345, 25].includes(unitId);
    const isSiege = [35, 36, 280, 11, 279].includes(unitId);
    const isPhalanx = [93, 94, 291].includes(unitId);
    const isSword = [75, 76, 77, 282].includes(unitId);

    let maxHp = dat.hp || 40;
    if (isVill) maxHp = p.mods.villHp;
    if (unitId === 40 || unitId === 41 || unitId === 339) maxHp *= p.mods.chariotHp;
    if (isCav) maxHp *= p.mods.cavHpMult;
    if (isEle) maxHp *= p.mods.eleHp;
    if (unitId === 338) maxHp *= p.mods.camelHp;
    if (isPhalanx) maxHp *= p.mods.phalanxHp;
    if (isSiege) maxHp *= p.mods.siegeHp;
    if (isNaval) maxHp *= p.mods.shipHp;
    if (isPriest) maxHp *= p.mods.priestHpMult;
    if (unitId === 77 || unitId === 282) maxHp += p.mods.swordHp;
    maxHp = Math.round(maxHp);

    // Base speed in tiles/sec (AoE1 dat speed is in tiles/sec, scaled smoothly for mobile feel!)
    let speed = (dat.speed || 1.1) * 1.45;
    if (isVill) speed *= p.mods.villSpeed;
    if (isEle) speed *= p.mods.eleSpeed;
    if (unitId === 338) speed *= p.mods.camelSpeed;
    if (isPhalanx) speed *= p.mods.phalanxSpeed;
    if (isPriest) speed *= p.mods.priestSpeed;
    if (isNaval) speed *= p.mods.shipSpeed;

    let range = dat.range || 0;
    if (isArcher) range += p.mods.archerRange;
    if (unitId === 6) range += p.mods.compBowRange;
    if (p.age >= 3 && p.mods.dvAge3BowRange && [4, 5, 6].includes(unitId)) range += p.mods.dvAge3BowRange;
    if (isPriest) range += p.mods.priestRange;

    const u = {
      id: this.nextId++,
      kind: 'unit',
      team,
      unitId,
      workUnitId: unitId, // Changes for villager tasks (118,120,122,123,124,251,259)
      uclass: dat.class,
      tx: clamp(tx, 1.5, this.map.size - 1.5),
      ty: clamp(ty, 1.5, this.map.size - 1.5),
      radius: isEle || isNaval || isSiege ? 0.55 : isCav ? 0.44 : 0.34,
      hp: maxHp,
      maxHp,
      speed,
      los: (dat.los || 5) + p.mods.losBonus,
      range,
      minRange: dat.minRange || 0,
      blast: dat.blast || (unitId === 46 || unitId === 345 || unitId === 339 ? 0.9 : 0),
      isNaval,
      isVill,
      isPriest,
      isArcher,
      isCav,
      isEle,
      isSiege,
      isPhalanx,
      isSword,
      isFisher: unitId === 13 || unitId === 14,
      state: 'idle', // idle | move | attackMove | hold | attack | gather | return | build | repair
      path: null,
      pathIdx: 0,
      goalTx: tx,
      goalTy: ty,
      targetId: null,
      resTargetId: null,
      buildTargetId: null,
      carryType: null,
      carryAmt: 0,
      gatherTimer: 0,
      workAction: 'idle', // idle | chop | mine | forage | farm | hunt | build
      atkCd: 0,
      atkAnim: 0,
      convertProg: 0,
      faith: 100,
      repathCd: 0,
      dir: 0,
      flipX: false,
      animTime: Math.random() * 5,
      hitFlash: 0,
    };

    this.units.push(u);
    this.entityById.set(u.id, u);
    return u;
  }

  spawnResource(kind, unitId, tx, ty, amount) {
    const r = {
      id: this.nextId++,
      kind: 'resource',
      resKind: kind, // 'tree' | 'berry' | 'gold' | 'stone' | 'fish'
      unitId,
      tx,
      ty,
      amount,
      maxAmount: amount,
      shake: 0,
    };
    this.resources.push(r);
    this.entityById.set(r.id, r);
    return r;
  }

  spawnWildAnimal(kind, unitId, tx, ty, foodAmt) {
    const dat = this.empires.units[String(unitId)] || {};
    const a = {
      id: this.nextId++,
      kind: 'animal',
      animalKind: kind, // 'gazelle' | 'elephant' | 'lion'
      team: -1,
      unitId,
      tx,
      ty,
      homeTx: tx,
      homeTy: ty,
      radius: kind === 'elephant' ? 0.55 : 0.35,
      hp: dat.hp || (kind === 'elephant' ? 45 : kind === 'lion' ? 20 : 8),
      maxHp: dat.hp || (kind === 'elephant' ? 45 : kind === 'lion' ? 20 : 8),
      speed: (dat.speed || 1.2) * 1.3,
      foodLeft: foodAmt,
      maxFood: foodAmt,
      dead: false,
      state: 'wander', // wander | flee | chase | dead
      targetId: null,
      goalTx: tx,
      goalTy: ty,
      wanderCd: 1 + Math.random() * 4,
      atkCd: 0,
      atkAnim: 0,
      dir: Math.floor(Math.random() * 5),
      flipX: Math.random() > 0.5,
      animTime: Math.random() * 4,
      hitFlash: 0,
    };
    this.resources.push(a);
    this.entityById.set(a.id, a);
    return a;
  }

  addEffect(type, tx, ty, text = '', color = '#fff', dur = 0.75) {
    this.effects.push({ type, tx, ty, text, color, age: 0, dur });
  }

  /** Apply a completed research technology to a player (updating all existing & future units/buildings!) */
  applyTech(team, techId) {
    const p = this.players[team];
    if (p.techs.has(techId)) return;
    p.techs.add(techId);
    const td = TECH_CATALOG.find(t => t.id === techId);
    if (!td) return;

    if (td.isAge) {
      p.age = td.isAge;
      // Visually upgrade all age-dependent buildings!
      for (const b of this.buildings) {
        if (b.team === team && b.hp > 0) {
          b.visId = this.getVisualBuildingId(team, b.bType);
        }
      }
      // Dai Viet Age III bonus: +1 range to all existing Bowman / Improved / Composite Bowman!
      if (td.isAge === 3 && p.mods.dvAge3BowRange) {
        for (const u of this.units) {
          if (u.team === team && u.hp > 0 && [4, 5, 6].includes(u.unitId)) {
            u.range += p.mods.dvAge3BowRange;
          }
        }
      }
    }

    if (td.apply) {
      const a = td.apply;
      if (a.woodCarry) p.mods.carryBonus.wood += a.woodCarry;
      if (a.archerRange) {
        p.mods.archerRange += a.archerRange;
        for (const u of this.units) if (u.team === team && u.isArcher) u.range += a.archerRange;
      }
      if (a.goldCarry) p.mods.carryBonus.gold += a.goldCarry;
      if (a.goldRate) p.mods.gatherGold += a.goldRate;
      if (a.stoneCarry) p.mods.carryBonus.stone += a.stoneCarry;
      if (a.stoneRate) p.mods.gatherStone += a.stoneRate;
      if (a.farmFood) p.mods.farmFood += a.farmFood;
      if (a.villSpeed) {
        p.mods.villSpeed += a.villSpeed;
        for (const u of this.units) if (u.team === team && u.isVill) u.speed = (this.empires.units['83'].speed || 1.1) * 1.45 * p.mods.villSpeed;
      }
      if (a.meleeAtk) p.mods.meleeAtk += a.meleeAtk;
      if (a.rangedAtk) p.mods.rangedAtk += a.rangedAtk;
      if (a.infArmor) p.mods.infArmor += a.infArmor;
      if (a.archArmor) p.mods.archArmor += a.archArmor;
      if (a.cavArmor) p.mods.cavArmor += a.cavArmor;
      if (a.pierceArmor) p.mods.pierceArmor += a.pierceArmor;
      if (a.ballistics) p.mods.ballistics = true;
      if (a.cavHpMult) {
        p.mods.cavHpMult *= a.cavHpMult;
        for (const u of this.units) if (u.team === team && u.isCav) {
          const bonus = Math.round(u.maxHp * (a.cavHpMult - 1));
          u.maxHp += bonus; u.hp += bonus;
        }
      }
      if (a.bldHpMult) {
        p.mods.bldHpMult *= a.bldHpMult;
        p.mods.buildRate += (a.buildRate || 0);
        for (const b of this.buildings) if (b.team === team && b.hp > 0) {
          const bonus = Math.round(b.maxHp * (a.bldHpMult - 1));
          b.maxHp += bonus; if (b.built) b.hp += bonus;
        }
      }
      if (a.phalanxSpeed) {
        p.mods.phalanxSpeed += a.phalanxSpeed;
        for (const u of this.units) if (u.team === team && u.isPhalanx) u.speed *= 1.25;
      }
      if (a.priestRange) {
        p.mods.priestRange += a.priestRange;
        for (const u of this.units) if (u.team === team && u.isPriest) u.range += a.priestRange;
      }
      if (a.priestHpMult) {
        p.mods.priestHpMult *= a.priestHpMult;
        for (const u of this.units) if (u.team === team && u.isPriest) { u.maxHp *= 2; u.hp *= 2; }
      }
      if (a.priestSpeed) {
        p.mods.priestSpeed += a.priestSpeed;
        for (const u of this.units) if (u.team === team && u.isPriest) u.speed *= 1.4;
      }
      if (a.priestHeal) p.mods.priestHeal = a.priestHeal;
      if (a.convertBuildings) p.mods.convertBuildings = true;
      if (a.towerTier) {
        p.mods.towerTier = Math.max(p.mods.towerTier, a.towerTier);
        for (const b of this.buildings) if (b.team === team && b.bType === 79) {
          b.visId = this.getVisualBuildingId(team, 79);
          const dat = this.empires.units[String(b.visId)];
          if (dat) { const nh = Math.round(dat.hp * p.mods.towerHp * p.mods.bldHpMult); b.hp += Math.max(0, nh - b.maxHp); b.maxHp = nh; }
        }
      }
      if (a.wallTier) {
        p.mods.wallTier = Math.max(p.mods.wallTier, a.wallTier);
        for (const b of this.buildings) if (b.team === team && b.bType === 72) {
          b.visId = this.getVisualBuildingId(team, 72);
          const dat = this.empires.units[String(b.visId)];
          if (dat) { const nh = Math.round(dat.hp * p.mods.wallHp * p.mods.bldHpMult); b.hp += Math.max(0, nh - b.maxHp); b.maxHp = nh; }
        }
      }
    }

    // Unit line upgrade: automatically upgrade all existing living units!
    if (td.upgradeUnit) {
      const [fromId, toId] = td.upgradeUnit;
      const newDat = this.empires.units[String(toId)];
      if (newDat) {
        for (const u of this.units) {
          if (u.team === team && u.hp > 0 && u.unitId === fromId) {
            const pct = u.hp / u.maxHp;
            u.unitId = toId;
            u.workUnitId = toId;
            let nh = newDat.hp;
            if (u.isCav) nh *= p.mods.cavHpMult;
            if (u.isEle) nh *= p.mods.eleHp;
            if (u.isPhalanx) nh *= p.mods.phalanxHp;
            if (u.isSiege) nh *= p.mods.siegeHp;
            if (u.isNaval) nh *= p.mods.shipHp;
            if (toId === 77 || toId === 282) nh += p.mods.swordHp;
            u.maxHp = Math.round(nh);
            u.hp = Math.max(1, Math.round(u.maxHp * pct));
            u.range = (newDat.range || 0)
              + (u.isArcher ? p.mods.archerRange : 0)
              + (toId === 6 ? p.mods.compBowRange : 0)
              + (p.age >= 3 && p.mods.dvAge3BowRange && [4, 5, 6].includes(toId) ? p.mods.dvAge3BowRange : 0);
          }
        }
      }
    }
  }

  /** Adjust a player's resource by a positive or negative delta (clamped >= 0) */
  adjustResource(team, resKey, delta) {
    const p = this.players[team];
    if (!p || !(resKey in p.res)) return 0;
    p.res[resKey] = Math.max(0, Math.round(p.res[resKey] + delta));
    return p.res[resKey];
  }

  /** Send Tribute from teamA to allied teamB */
  sendTribute(fromTeam, toTeam, resKey, amount = 100) {
    const pFrom = this.players[fromTeam], pTo = this.players[toTeam];
    if (!pFrom || !pTo || !pTo.alive || fromTeam === toTeam) return false;
    if (pFrom.res[resKey] < amount) return false;
    pFrom.res[resKey] -= amount;
    // 25% market fee unless allied & upgraded (kept at 15% for fun team play)
    const received = Math.round(amount * (this.isAlly(fromTeam, toTeam) ? 0.85 : 0.75));
    pTo.res[resKey] += received;
    return received;
  }

  computeScores() {
    for (const p of this.players) {
      if (!p.alive) continue;
      let sc = p.kills * 25 + p.age * 150 + p.techs.size * 50;
      sc += Math.floor((p.res.food + p.res.wood + p.res.gold + p.res.stone) * 0.1);
      for (const u of this.units) if (u.team === p.team && u.hp > 0) sc += 20;
      for (const b of this.buildings) if (b.team === p.team && b.hp > 0 && b.built) sc += 40;
      p.score = sc;
    }
  }
}
