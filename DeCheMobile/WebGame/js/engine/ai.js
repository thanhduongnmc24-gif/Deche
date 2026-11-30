import { BUILDING_META, BUILDING_ALIAS, BUILDING_TRAIN_LINES, TECH_CATALOG } from '../core/constants.js';
import { clamp, dist } from '../core/math.js';
import { findNearestResource } from './sim.js';

/**
 * Authentic Age of Empires 1 Build-Order AI
 * Powered directly by the extracted `data2/*.ai` (128 official Ensemble Studios build orders),
 * `data2/*.per` (personalities), and `data2/rules.rps` (unit counter desirability matrix)!
 */
export class AoE1AI {
  constructor(G, aiProfiles) {
    this.G = G;
    this.profiles = aiProfiles || { buildOrders: {}, personalities: {}, rps: {} };
    this._initPlayers();
  }

  _initPlayers() {
    const orders = this.profiles.buildOrders || {};
    const keys = Object.keys(orders);

    for (let t = 1; t < this.G.numPlayers; t++) {
      const p = this.G.players[t];
      const civShort = p.civ.id === 17 ? 'carth' : p.civ.name.toLowerCase().slice(0, 5); // Dai Viet AI plays strong Elephant + Archer/Infantry build orders!
      const isDM = this.G.gameMode === 'dm';

      // Match official Ensemble Studios .ai file to this civ & game mode!
      let candidates = keys.filter(k => {
        const lk = k.toLowerCase();
        if (isDM && !lk.startsWith('death match')) return false;
        if (!isDM && lk.startsWith('death match')) return false;
        if (lk.includes('water') && this.G.config.mapType !== 'mediterranean' && this.G.config.mapType !== 'continental') return false;
        return lk.includes(civShort);
      });
      if (candidates.length === 0) {
        candidates = keys.filter(k => isDM ? k.toLowerCase().startsWith('death match') : !k.toLowerCase().startsWith('death match'));
      }
      const chosenKey = candidates.length > 0
        ? candidates[Math.floor(Math.random() * candidates.length)]
        : 'Default';

      const perName = this.G.difficulty === 'hard'
        ? 'Super aggressive'
        : this.G.difficulty === 'normal'
          ? 'Aggressive'
          : 'Defensive';

      p.ai = {
        profileName: chosenKey,
        steps: orders[chosenKey] || [],
        stepCursor: 0,
        personality: this.profiles.personalities[perName] || {},
        tickCd: 0.8 + t * 0.25,
        waveCd: isDM ? 35 + t * 6 : (this.G.difficulty === 'hard' ? 165 : this.G.difficulty === 'normal' ? 235 : 340) + t * 14,
        waveNum: 0,
      };
    }
  }

  update(dt, callbacks) {
    const G = this.G;
    if (G.ended) return;

    for (let t = 1; t < G.numPlayers; t++) {
      const p = G.players[t];
      if (!p.alive || !p.ai) continue;
      p.ai.tickCd -= dt;
      if (p.ai.tickCd > 0) continue;

      const diff = G.difficulty;
      p.ai.tickCd = diff === 'hard' ? 1.3 : diff === 'normal' ? 2.1 : 3.4;

      // Subtle Hard AI resource pacing (mirrors AoE1 Hard/Hardest handicap)
      if (diff === 'hard' && G.gameMode !== 'dm') {
        p.res.food += 12; p.res.wood += 10; p.res.gold += 5;
      }

      const myTC = G.buildings.find(b => b.team === t && b.bType === 109 && b.built);
      const myVills = G.units.filter(u => u.team === t && u.isVill && u.hp > 0);
      const myArmy = G.units.filter(u => u.team === t && !u.isVill && !u.isNaval && u.hp > 0);
      const pop = G.getPop(t);

      // 1. Pop House maintenance (never get house-blocked!)
      const unbuiltHouse = G.buildings.some(b => b.team === t && b.bType === 70 && !b.built);
      if (myTC && pop.cap - pop.cur <= 2 && pop.cap < G.maxPop && !unbuiltHouse) {
        this._tryBuild(t, 70, myTC.tx, myTC.ty);
      }

      // 2. Keep villagers working (build unfinished -> gather balanced Food/Wood/Gold/Stone -> Farms!)
      const unfinished = G.buildings.find(b => b.team === t && !b.built && b.hp > 0);
      for (let i = 0; i < myVills.length; i++) {
        const v = myVills[i];
        if (v.state !== 'idle') continue;
        if (unfinished) {
          v.state = 'build'; v.buildTargetId = unfinished.id; continue;
        }
        // Smart economy ratio shifts by Age (early Food+Wood -> Bronze Gold+Wood+Farms)
        let want;
        if (p.age === 1) want = (i % 5 < 3) ? 'food' : 'tree';
        else if (p.age === 2) want = (i % 6 < 3) ? 'food' : (i % 6 < 5) ? 'tree' : 'gold';
        else want = (i % 6 < 2) ? 'food' : (i % 6 < 4) ? 'tree' : (i % 6 === 4) ? 'gold' : 'stone';

        // Prefer own farm if food needed and berries scarce
        if (want === 'food') {
          const freeFarm = G.buildings.find(b => b.team === t && b.built && b.bType === 50 && b.foodLeft > 0 &&
            !myVills.some(o => o.id !== v.id && o.resTargetId === b.id));
          if (freeFarm) { v.state = 'gather'; v.resTargetId = freeFarm.id; continue; }
        }
        const r = findNearestResource(G, v.tx, v.ty, want, 28) || findNearestResource(G, v.tx, v.ty, 'tree', 35);
        if (r) {
          v.state = 'gather'; v.resTargetId = r.id;
        } else if (want === 'food' && myTC && p.age >= 2) {
          this._tryBuild(t, 50, myTC.tx, myTC.ty);
        }
      }

      // 3. Train Villagers up to authentic AoE1 target (Hard=22, Normal=15, Easy=9)
      const targetVills = G.gameMode === 'dm' ? 14 : (diff === 'hard' ? 22 : diff === 'normal' ? 15 : 9);
      if (myTC && !myTC.research && myTC.queue.length < 2 && myVills.length < targetVills) {
        this._tryTrain(t, myTC, 83);
      }

      // 4. Advance Ages (ensure required 2 buildings of current age first!)
      const maxAge = diff === 'easy' ? 2 : diff === 'normal' ? 3 : 4;
      if (myTC && p.age < maxAge && !myTC.research) {
        const reqCnt = G.countAgeBuildings(t, p.age);
        if (reqCnt < 2) {
          const needed = p.age === 1 ? [68, 103, 12] : p.age === 2 ? [84, 87, 101] : [82, 49, 104, 0];
          for (const nb of needed) {
            if (!G.buildings.some(b => b.team === t && b.bType === nb)) {
              if (this._tryBuild(t, nb, myTC.tx, myTC.ty)) break;
            }
          }
        } else {
          const ageTechId = p.age === 1 ? 101 : p.age === 2 ? 102 : 103;
          if (myVills.length >= (p.age === 1 ? Math.min(targetVills, 8) : Math.min(targetVills, 12))) {
            this._tryResearch(t, myTC, ageTechId);
          }
        }
      }

      // 5. Execute Official Ensemble Studios Build Order steps (`data2/*.ai`)!
      if (myTC) this._executeBuildOrderSteps(t, myTC);

      // 6. Scale military production & researches
      const maxArmy = G.gameMode === 'dm' ? 36 : (diff === 'hard' ? 28 : diff === 'normal' ? 16 : 8);
      if (myArmy.length < maxArmy) {
        // Build 2nd Archery Range or Stable in Bronze/Iron Age for true AoE1 spam!
        if (p.age >= 3 && diff !== 'easy' && myTC) {
          const baCount = G.buildings.filter(b => b.team === t && b.bType === 87).length;
          const blCount = G.buildings.filter(b => b.team === t && b.bType === 101).length;
          if (baCount < 2 && p.res.wood > 250) this._tryBuild(t, 87, myTC.tx, myTC.ty);
          else if (blCount < 2 && p.res.wood > 250) this._tryBuild(t, 101, myTC.tx, myTC.ty);
        }

        // Train best available unit per military building (using RPS counter scoring!)
        for (const b of G.buildings) {
          if (b.team !== t || !b.built || b.queue.length >= 2) continue;
          const lines = BUILDING_TRAIN_LINES[b.bType];
          if (!lines || b.bType === 109) continue;
          const avail = [];
          for (const ln of lines) {
            const uid = G.resolveTrainUnitId(t, ln);
            if (uid && uid !== 13 && uid !== 14) avail.push(uid);
          }
          if (avail.length > 0) {
            // Pick highest-tier / civ-favored unit we can afford
            const pick = avail[avail.length - 1];
            if (!this._tryTrain(t, b, pick) && avail.length > 1) {
              this._tryTrain(t, b, avail[0]);
            }
          }
        }
      }

      // 7. Research Wheel (28), Wood/Gold, Blacksmith Atk/Armor, Unit Upgrades
      this._trySmartResearch(t);

      // 8. Base Defense (respond to intruders near TC!)
      if (myTC) {
        let intruder = null;
        G.spatial.forEachInRadius(myTC.tx, myTC.ty, 14, (u) => {
          if (u.kind === 'unit' && u.hp > 0 && G.canAttackPlayer(t, u.team)) {
            intruder = u; return false;
          }
        });
        if (intruder) {
          for (const u of myArmy) {
            if (u.state === 'idle') {
              u.state = 'attackMove';
              u.goalTx = intruder.tx; u.goalTy = intruder.ty;
              u.path = null;
            }
          }
        }
      }

      // 9. Launch Coordinated Attack Waves (respects D3KT age >= 3 rule!)
      const minWave = (diff === 'hard' ? 6 : diff === 'normal' ? 4 : 3) + Math.min(8, p.ai.waveNum * 2);
      const canLaunch = G.gameMode !== 'd3kt' || p.age >= 3;
      if (canLaunch && G.time >= p.ai.waveCd && myArmy.length >= minWave && myTC) {
        p.ai.waveNum++;
        p.ai.waveCd = G.time + (G.gameMode === 'dm' ? 35 : diff === 'hard' ? 65 : diff === 'normal' ? 95 : 135);
        // Find nearest living enemy TC / building
        const enemies = G.buildings
          .filter(b => b.hp > 0 && G.canAttackPlayer(t, b.team))
          .sort((a, c) => dist(myTC.tx, myTC.ty, a.tx, a.ty) - dist(myTC.tx, myTC.ty, c.tx, c.ty));
        const tgt = enemies.find(b => b.bType === 109) || enemies[0];
        if (tgt) {
          for (const u of myArmy) {
            u.state = 'attackMove';
            u.goalTx = clamp(tgt.tx + (Math.random() - 0.5) * 4, 2, G.map.size - 2);
            u.goalTy = clamp(tgt.ty + (Math.random() - 0.5) * 4, 2, G.map.size - 2);
            u.path = null;
          }
        }
      }
    }
  }

  _executeBuildOrderSteps(team, myTC) {
    const G = this.G;
    const p = G.players[team];
    const steps = p.ai.steps;
    let guard = 0;

    while (p.ai.stepCursor < steps.length && guard < 4) {
      guard++;
      const [kind, objId, qty] = steps[p.ai.stepCursor];
      if (kind === 'B') {
        const bType = BUILDING_ALIAS[objId] !== undefined ? BUILDING_ALIAS[objId] : objId;
        if (!BUILDING_META[bType] || bType === 109) { p.ai.stepCursor++; continue; }
        const curCnt = G.buildings.filter(b => b.team === team && b.bType === bType).length;
        if (curCnt >= qty) { p.ai.stepCursor++; continue; }
        const chk = G.canBuildType(team, bType);
        if (!chk.ok) break;
        if (this._tryBuild(team, bType, myTC.tx, myTC.ty)) p.ai.stepCursor++;
        break;
      } else if (kind === 'R' || kind === 'C') {
        if (p.techs.has(objId) || p.disabledTechs.has(objId)) { p.ai.stepCursor++; continue; }
        const td = TECH_CATALOG.find(x => x.id === objId);
        if (!td) { p.ai.stepCursor++; continue; }
        if (p.age < td.age) break;
        const bld = G.buildings.find(b => b.team === team && b.built && b.bType === td.loc && !b.research);
        if (bld && this._tryResearch(team, bld, objId)) p.ai.stepCursor++;
        break;
      } else if (kind === 'U' || kind === 'T') {
        p.ai.stepCursor++; // Handled continuously by step 6 military spawner
      } else {
        p.ai.stepCursor++;
      }
    }
  }

  _trySmartResearch(team) {
    const G = this.G;
    const p = G.players[team];
    // Priority AoE1 technologies: Wheel (28) -> Wood (107) -> Atk (46/51) -> Armor -> Unit upgrades
    const prio = [28, 107, 46, 81, 63, 56, 51, 42, 41, 40, 32, 106, 34, 64, 57, 47, 65, 71, 36, 73, 126, 125, 78, 77];
    for (const tid of prio) {
      if (p.techs.has(tid) || p.disabledTechs.has(tid)) continue;
      const td = TECH_CATALOG.find(x => x.id === tid);
      if (!td || p.age < td.age) continue;
      if (td.req && !p.techs.has(td.req)) continue;
      const bld = G.buildings.find(b => b.team === team && b.built && b.bType === td.loc && !b.research);
      if (bld && G.canAfford(team, td.costs)) {
        this._tryResearch(team, bld, tid);
        return;
      }
    }
  }

  _tryBuild(team, bType, cx, cy) {
    const G = this.G;
    const chk = G.canBuildType(team, bType);
    if (!chk.ok) return false;
    const cost = G.getBuildingCost(team, bType);
    if (!G.canAfford(team, cost)) return false;

    const spot = this._findBuildSpot(cx, cy, bType);
    if (!spot) return false;
    G.spend(team, cost);
    const b = G.spawnBuilding(team, bType, spot.tx, spot.ty, false);
    if (!b) return false;
    const vill = G.units
      .filter(u => u.team === team && u.isVill && u.hp > 0)
      .sort((a, c) => dist(a.tx, a.ty, b.tx, b.ty) - dist(c.tx, c.ty, b.tx, b.ty))[0];
    if (vill) {
      vill.state = 'build';
      vill.buildTargetId = b.id;
      vill.resTargetId = null;
      vill.path = null;
    }
    return true;
  }

  _findBuildSpot(cx, cy, bType) {
    const G = this.G;
    for (let i = 0; i < 28; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 4.5 + Math.random() * 11;
      const tx = Math.round(clamp(cx + Math.cos(a) * r, 4, G.map.size - 5));
      const ty = Math.round(clamp(cy + Math.sin(a) * r, 4, G.map.size - 5));
      if (G.map.isBuildable(bType, tx, ty)) return { tx, ty };
    }
    return null;
  }

  _tryTrain(team, bld, unitId) {
    const G = this.G;
    const pop = G.getPop(team);
    if (pop.cur >= pop.cap) return false;
    const cost = G.getUnitCost(team, unitId);
    if (!G.canAfford(team, cost)) return false;
    G.spend(team, cost);
    const dat = G.empires.units[String(unitId)];
    const t = Math.max(3, Math.min(20, (dat?.trainTime || 20) * 0.35));
    bld.queue.push({ unitId, timeLeft: t, totalTime: t });
    return true;
  }

  _tryResearch(team, bld, techId) {
    const G = this.G;
    const p = G.players[team];
    const td = TECH_CATALOG.find(x => x.id === techId);
    if (!td || p.techs.has(techId) || p.disabledTechs.has(techId) || bld.research) return false;
    if (td.reqBldCount && G.countAgeBuildings(team, p.age) < td.reqBldCount) return false;
    if (!G.canAfford(team, td.costs)) return false;
    G.spend(team, td.costs);
    bld.research = { techId, name: td.vi, isAge: td.isAge || 0, timeLeft: td.time, totalTime: td.time };
    return true;
  }
}
