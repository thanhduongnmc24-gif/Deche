import { BUILDING_META, DAI_VIET_BUILDING_NAMES, AGE_NAMES, TEAM_NAMES } from '../core/constants.js';
import { clamp, dist, tileVecToDir } from '../core/math.js';
import { computeUnitAttackDamage, applyDamage, fireProjectile, updateProjectiles, updatePriestAction } from './combat.js';

/**
 * Fixed-Timestep 30Hz Simulation Engine for AoE1 Rise of Rome:
 *  - Rebuilds O(N) SpatialHash every tick
 *  - Pathfinding A* with per-tick cap (zero frame stutters on iPhone!)
 *  - Authentic Villager gathering, building, repairing, hunting (deer push & elephant lure!)
 *  - Wild Lion / Elephant / Gazelle AI
 *  - Building queues, Research queues, Towers, Victory Conditions (Conquest, Wonder, Ruins, Artifacts, Time)
 */
export function stepSimulation(G, dt, callbacks) {
  if (G.ended) return;
  G.time += dt;

  // 1. Rebuild Spatial Hash (O(N))
  G.spatial.clear();
  for (let i = 0; i < G.units.length; i++) {
    if (G.units[i].hp > 0) G.spatial.insert(G.units[i]);
  }
  for (let i = 0; i < G.resources.length; i++) {
    const r = G.resources[i];
    if (r.kind === 'animal' && !r.dead) G.spatial.insert(r);
  }

  let astarBudget = 8; // Cap A* calls per tick to guarantee <2ms sim time!

  // 2. Update Units
  for (let i = 0; i < G.units.length; i++) {
    const u = G.units[i];
    if (u.hp <= 0) continue;
    const p = G.players[u.team];

    if (u.atkCd > 0) u.atkCd -= dt;
    if (u.hitFlash > 0) u.hitFlash -= dt;
    if (u.atkAnim > 0) u.atkAnim = Math.max(0, u.atkAnim - dt * 2.4);
    if (u.repathCd > 0) u.repathCd -= dt;
    if (u.isPriest && u.faith < 100) u.faith = Math.min(100, u.faith + dt * (p.civ.id === 3 ? 13 : 10));

    // Default villager work action & sprite back to idle when not actively working
    if (u.isVill) {
      u.workAction = 'idle';
      if (u.state === 'idle' || u.state === 'move') u.workUnitId = 83;
    }

    // Helper: follow A* path toward (goalTx, goalTy)
    const moveToward = (gx, gy, stopDist = 0.35) => {
      const dGoal = dist(u.tx, u.ty, gx, gy);
      if (dGoal <= stopDist) { u.path = null; return false; }

      const needPath = !u.path || u.pathIdx >= u.path.length || dist(u.goalTx, u.goalTy, gx, gy) > 1.2;
      if (needPath && u.repathCd <= 0 && astarBudget > 0) {
        u.goalTx = gx; u.goalTy = gy;
        u.path = G.pathfinder.findPath(G.map, u.tx, u.ty, gx, gy, u.isNaval, 650);
        u.pathIdx = 0;
        u.repathCd = 0.45;
        astarBudget--;
      }

      let wx = gx, wy = gy;
      if (u.path && u.pathIdx < u.path.length) {
        wx = u.path[u.pathIdx].tx;
        wy = u.path[u.pathIdx].ty;
        if (dist(u.tx, u.ty, wx, wy) < 0.35) {
          u.pathIdx++;
          if (u.pathIdx < u.path.length) {
            wx = u.path[u.pathIdx].tx;
            wy = u.path[u.pathIdx].ty;
          }
        }
      }

      const dx = wx - u.tx, dy = wy - u.ty;
      const d = Math.hypot(dx, dy);
      if (d < 0.02) return false;
      const step = Math.min(d, u.speed * dt);
      const nx = clamp(u.tx + (dx / d) * step, 1.2, G.map.size - 1.2);
      const ny = clamp(u.ty + (dy / d) * step, 1.2, G.map.size - 1.2);

      // Verify tile passability (allow sliding on X or Y axis if corner blocked)
      if (G.map.isPassable(nx, ny, u.isNaval)) {
        u.tx = nx; u.ty = ny;
      } else if (G.map.isPassable(nx, u.ty, u.isNaval)) {
        u.tx = nx;
      } else if (G.map.isPassable(u.tx, ny, u.isNaval)) {
        u.ty = ny;
      } else if (u.repathCd <= 0 && astarBudget > 0) {
        u.path = G.pathfinder.findPath(G.map, u.tx, u.ty, gx, gy, u.isNaval, 500);
        u.pathIdx = 0;
        u.repathCd = 0.6;
        astarBudget--;
      }

      const dirInfo = tileVecToDir(dx, dy);
      u.dir = dirInfo.dir;
      u.flipX = dirInfo.flipX;
      u.animTime += dt * (u.speed * 4.2);
      return true;
    };

    // Priest idle auto-heal nearby wounded allies
    if (u.isPriest && u.state === 'idle') {
      let wounded = null, bestD = u.range + 1;
      G.spatial.forEachInRadius(u.tx, u.ty, bestD, (e) => {
        if (e.kind === 'unit' && e.id !== u.id && e.hp > 0 && e.hp < e.maxHp && G.isAlly(u.team, e.team)) {
          const d = dist(u.tx, u.ty, e.tx, e.ty);
          if (d < bestD) { bestD = d; wounded = e; }
        }
      });
      if (wounded) {
        wounded.hp = Math.min(wounded.maxHp, wounded.hp + 4.5 * p.mods.priestHeal * dt);
        u.animTime += dt * 6;
        if (Math.random() < dt * 1.8) {
          G.addEffect('float', wounded.tx, wounded.ty, '+', '#4ade80', 0.6);
          if (u.team === 0) callbacks.onSound?.('heal', 0.25, 900);
        }
      }
    }

    // ---- GUARDIAN SUPERMAN (STRICTLY DEFENSIVE — NEVER HUNTS ON HIS OWN!) ----
    if (u.isSuperman) {
      u.hp = u.maxHp; // Always invincible
      // Update guard anchor to current Town Center if alive
      const tc0 = G.buildings.find(b => b.team === 0 && b.bType === 109 && b.hp > 0)
        || G.buildings.find(b => b.team === 0 && b.hp > 0);
      if (tc0) { u.homeTx = tc0.tx + 2.2; u.homeTy = tc0.ty + 2.2; }

      // Validate current defender target (must be in defendTargets & alive!)
      let tgt = u.targetId ? G.entityById.get(u.targetId) : null;
      if (!tgt || tgt.hp <= 0 || tgt.dead || tgt.team === 0) {
        if (u.targetId) G.defendTargets.delete(u.targetId);
        tgt = null;
        u.targetId = null;
        // Pick nearest living attacker that attacked Player 0
        let bestD = Infinity;
        for (const tid of [...G.defendTargets]) {
          const e = G.entityById.get(tid);
          if (!e || e.hp <= 0 || e.dead || e.team === 0) {
            G.defendTargets.delete(tid);
            continue;
          }
          const d = dist(u.tx, u.ty, e.tx, e.ty);
          if (d < bestD) { bestD = d; tgt = e; }
        }
        if (tgt) {
          u.targetId = tgt.id;
          u.state = 'attack';
        }
      }

      if (tgt) {
        const tgtRad = tgt.kind === 'building' ? tgt.size * 0.56 : (tgt.radius || 0.4);
        const d = dist(u.tx, u.ty, tgt.tx, tgt.ty) - tgtRad;
        const di = tileVecToDir(tgt.tx - u.tx, tgt.ty - u.ty);
        u.dir = di.dir; u.flipX = di.flipX;

        if (d > u.range) {
          // Hyper-fast flying dash straight to the attacker (never blocked by trees/water/walls!)
          const dx = tgt.tx - u.tx, dy = tgt.ty - u.ty;
          const ld = Math.hypot(dx, dy) || 1;
          const step = Math.min(ld - tgtRad, u.speed * dt);
          u.tx = clamp(u.tx + (dx / ld) * step, 1.2, G.map.size - 1.2);
          u.ty = clamp(u.ty + (dy / ld) * step, 1.2, G.map.size - 1.2);
          u.animTime += dt * 16;
          if (Math.random() < dt * 14) {
            G.addEffect('ring', u.tx, u.ty, '', '#facc15', 0.25);
          }
        } else if (u.atkCd <= 0) {
          u.atkCd = 0.25;
          u.atkAnim = 1.0;
          applyDamage(G, u, tgt, 1000, callbacks);
          G.addEffect('ring', tgt.tx, tgt.ty, '', '#fde047', 0.45);
          G.addEffect('float', tgt.tx, tgt.ty, '-1000 ⚡', '#fde047', 0.75);
          callbacks.onSound?.('sword', 0.55, 80);
          if (tgt.hp <= 0) {
            G.defendTargets.delete(tgt.id);
            u.targetId = null;
          }
        }
      } else {
        // No threats -> return calmly to guard beside Town Center and stay idle!
        const dh = dist(u.tx, u.ty, u.homeTx, u.homeTy);
        if (dh > 0.7) {
          const dx = u.homeTx - u.tx, dy = u.homeTy - u.ty;
          const step = Math.min(dh, 12.0 * dt);
          u.tx = clamp(u.tx + (dx / dh) * step, 1.2, G.map.size - 1.2);
          u.ty = clamp(u.ty + (dy / dh) * step, 1.2, G.map.size - 1.2);
          const di = tileVecToDir(dx, dy);
          u.dir = di.dir; u.flipX = di.flipX;
          u.animTime += dt * 10;
          u.state = 'move';
        } else {
          u.state = 'idle';
        }
      }
      continue;
    }

    // Military auto-acquire nearby enemies when idle / attackMove / hold
    if (!u.isVill && !u.isFisher && (u.state === 'idle' || u.state === 'attackMove' || u.state === 'hold')) {
      const searchR = u.state === 'hold' ? Math.max(1.2, u.range + 0.5) : Math.max(u.los, u.range + 2);
      const enemy = findNearestEnemy(G, u, searchR);
      if (enemy) {
        u.targetId = enemy.id;
        if (u.state !== 'hold') u.state = 'attack';
      }
    }

    // ---- STATE MACHINE ----
    if (u.state === 'move' || u.state === 'attackMove') {
      if (!moveToward(u.goalTx, u.goalTy, 0.45)) {
        u.state = 'idle';
        u.path = null;
      }
    } else if (u.state === 'build' && u.isVill) {
      const b = G.entityById.get(u.buildTargetId);
      if (!b || b.hp <= 0 || (b.built && b.hp >= b.maxHp)) {
        if (b && b.built && BUILDING_META[b.bType]?.isFarm && b.foodLeft > 0) {
          u.state = 'gather'; u.resTargetId = b.id;
        } else {
          u.state = 'idle';
        }
        u.buildTargetId = null;
        u.workUnitId = 83;
      } else {
        const reach = b.size * 0.62 + 0.85;
        if (dist(u.tx, u.ty, b.tx, b.ty) > reach) {
          u.workUnitId = 118;
          moveToward(b.tx, b.ty, reach * 0.9);
        } else {
          const di = tileVecToDir(b.tx - u.tx, b.ty - u.ty);
          u.dir = di.dir; u.flipX = di.flipX;
          u.workUnitId = 118;
          u.workAction = 'build';
          u.atkAnim = 0.5;
          u.animTime += dt * 9.0;
          if (Math.random() < dt * 3.2) {
            G.addEffect('spark', b.tx + (Math.random() - 0.5) * 0.7, b.ty + (Math.random() - 0.5) * 0.7, '', '#fde047', 0.35);
          }
          const rate = p.mods.buildRate;
          if (!b.built) {
            b.buildProgress += dt * rate;
            b.hp = Math.min(b.maxHp, b.hp + (b.maxHp / b.buildTime) * dt * rate * 0.92);
            if (b.buildProgress >= b.buildTime) {
              b.built = true;
              b.hp = b.maxHp;
              if (b.bType === 276) { // Wonder completed!
                G.wonderTimers.set(b.id, { team: b.team, left: 200 });
                callbacks.onSound?.('wonder', 0.8);
                callbacks.onToast?.(`🏛️ ${p.civInfo.short} (${TEAM_NAMES[b.team]}) đã xây xong KỲ QUAN! Còn 200 giây!`);
              } else if (b.team === 0) {
                callbacks.onSound?.('build', 0.55);
                const bName = p.civ.id === 17 && DAI_VIET_BUILDING_NAMES[b.bType]
                  ? DAI_VIET_BUILDING_NAMES[b.bType]
                  : BUILDING_META[b.bType].vi;
                callbacks.onToast?.(`✅ Xây xong ${bName}!`);
                callbacks.onHudDirty?.();
              }
            }
          } else {
            // Repairing damaged building
            b.hp = Math.min(b.maxHp, b.hp + 18 * dt);
          }
          if (u.team === 0 && Math.random() < dt * 1.4) callbacks.onSound?.('hammer', 0.25, 350);
        }
      }
    } else if (u.state === 'gather' && (u.isVill || u.isFisher)) {
      let res = G.entityById.get(u.resTargetId);
      const isFarm = res && res.kind === 'building' && BUILDING_META[res.bType]?.isFarm;
      const isAnimal = res && res.kind === 'animal';
      const left = !res ? 0 : isFarm ? res.foodLeft : isAnimal ? res.foodLeft : res.amount;

      if (!res || left <= 0 || (isFarm && res.hp <= 0)) {
        // Auto-find nearest resource of same kind within 14 tiles
        const wantKind = u.isFisher ? 'fish' : (res?.resKind || (u.carryType === 'wood' ? 'tree' : u.carryType === 'gold' ? 'gold' : u.carryType === 'stone' ? 'stone' : 'berry'));
        const nextR = findNearestResource(G, u.tx, u.ty, wantKind, 14);
        if (nextR) {
          u.resTargetId = nextR.id;
          res = nextR;
        } else {
          u.state = u.carryAmt > 0 ? 'return' : 'idle';
          u.resTargetId = null;
          u.workUnitId = 83;
        }
      }

      if (res && u.state === 'gather') {
        // If animal is still alive -> Hunt it with spear/bow! (triggers deer flee / elephant lure!)
        if (isAnimal && !res.dead) {
          u.workUnitId = 122;
          const huntRange = 3.2;
          if (dist(u.tx, u.ty, res.tx, res.ty) > huntRange) {
            moveToward(res.tx, res.ty, huntRange * 0.85);
          } else {
            const di = tileVecToDir(res.tx - u.tx, res.ty - u.ty);
            u.dir = di.dir; u.flipX = di.flipX;
            u.workAction = 'hunt';
            u.animTime += dt * 8.0;
            if (u.atkCd <= 0) {
              u.atkCd = 1.1;
              u.atkAnim = 1.0;
              const dmg = computeUnitAttackDamage(G, u, res);
              fireProjectile(G, u, res, dmg, callbacks);
            }
          }
        } else {
          const reach = isFarm ? 1.4 : 1.15;
          if (dist(u.tx, u.ty, res.tx, res.ty) > reach) {
            moveToward(res.tx, res.ty, reach * 0.85);
          } else {
            const di = tileVecToDir(res.tx - u.tx, res.ty - u.ty);
            u.dir = di.dir; u.flipX = di.flipX;
            const rType = isFarm || isAnimal || res.resKind === 'berry' || res.resKind === 'fish'
              ? 'food'
              : res.resKind === 'tree' ? 'wood' : res.resKind;
            if (u.isVill) {
              u.workUnitId = rType === 'wood' ? 123 : rType === 'gold' ? 251 : rType === 'stone' ? 124 : isFarm ? 259 : isAnimal ? 122 : 120;
              u.workAction = rType === 'wood' ? 'chop'
                : (rType === 'gold' || rType === 'stone') ? 'mine'
                : isFarm ? 'farm'
                : isAnimal ? 'butcher'
                : 'forage';
              u.carryFromFarm = !!isFarm;
            }
            if (u.carryType && u.carryType !== rType) u.carryAmt = 0;
            u.carryType = rType;
            u.atkAnim = 0.5;
            u.animTime += dt * 9.5;
            if (!isFarm && !isAnimal && Math.sin(u.animTime * 1.6) > 0.88) {
              res.shake = Math.max(res.shake || 0, 0.14);
            }
            if (u.isVill && Math.random() < dt * 4.2) {
              const spCol = rType === 'gold' ? '#fde047'
                : rType === 'stone' ? '#cbd5e1'
                : rType === 'wood' ? '#d97706'
                : isFarm ? '#eab308'
                : isAnimal ? '#f87171'
                : '#ef4444';
              G.addEffect('spark', res.tx + (Math.random() - 0.5) * 0.35, res.ty + (Math.random() - 0.5) * 0.35, '', spCol, 0.38);
            }

            const rateMult = rType === 'food' ? p.mods.gatherFood : rType === 'wood' ? p.mods.gatherWood : rType === 'gold' ? p.mods.gatherGold : p.mods.gatherStone;
            const baseRate = isAnimal ? 1.45 : isFarm ? 1.05 : rType === 'food' ? 1.0 : 0.95;
            u.gatherTimer += dt * rateMult * baseRate;
            if (u.gatherTimer >= 0.72) {
              u.gatherTimer = 0;
              const take = Math.min(2, left);
              if (isFarm || isAnimal) res.foodLeft -= take;
              else {
                res.amount -= take;
                res.shake = 0.25;
                if (res.amount <= 0) {
                  // Free map tile when tree/mine/berry depletes!
                  if (res.resKind !== 'fish') G.map.markResource(res.tx | 0, res.ty | 0, 0);
                  if (res.resKind === 'tree') {
                    G.corpses.push({ gfxId: 600, tx: res.tx, ty: res.ty, team: 0, dir: 0, flipX: false, age: 0, dur: 12 });
                  }
                }
              }
              u.carryAmt += take;
              if (u.team === 0 && Math.random() < 0.35) {
                callbacks.onSound?.(rType === 'wood' ? 'chop' : rType === 'gold' || rType === 'stone' ? 'mine' : isFarm ? 'farm' : 'forage', 0.22, 320);
              }
              const maxCarry = 10 + (p.mods.carryBonus[rType] || 0) + (u.isFisher ? 5 : 0);
              const remAfter = isFarm || isAnimal ? res.foodLeft : res.amount;
              if (u.carryAmt >= maxCarry || remAfter <= 0) {
                u.state = 'return';
                u.path = null;
              }
            }
          }
        }
      }
    } else if (u.state === 'return' && (u.isVill || u.isFisher)) {
      if (u.isVill && u.carryAmt > 0) u.workAction = 'return';
      const drop = findNearestDropoff(G, u.team, u.tx, u.ty, u.carryType, u.isFisher);
      if (!drop) {
        u.state = 'idle';
      } else {
        const reach = drop.size * 0.65 + 0.9;
        if (dist(u.tx, u.ty, drop.tx, drop.ty) > reach) {
          moveToward(drop.tx, drop.ty, reach * 0.85);
        } else {
          if (u.carryType && u.carryAmt > 0) {
            p.res[u.carryType] += u.carryAmt;
            if (u.team === 0) {
              const col = u.carryType === 'gold' ? '#fde047' : u.carryType === 'wood' ? '#a3e635' : u.carryType === 'stone' ? '#e2e8f0' : '#fca5a5';
              G.addEffect('float', drop.tx, drop.ty, `+${u.carryAmt}`, col, 0.85);
            }
            u.carryAmt = 0;
          }
          u.state = u.resTargetId ? 'gather' : 'idle';
          u.path = null;
        }
      }
    } else if (u.state === 'attack' || (u.state === 'hold' && u.targetId)) {
      const tgt = G.entityById.get(u.targetId);
      if (!tgt || tgt.hp <= 0 || (tgt.team >= 0 && !G.canAttackPlayer(u.team, tgt.team))) {
        u.targetId = null;
        u.convertProg = 0;
        if (u.state === 'attack') u.state = 'idle';
      } else {
        const tgtRad = tgt.kind === 'building' ? tgt.size * 0.56 : (tgt.radius || 0.4);
        const effRange = Math.max(0.75, u.range);
        const d = dist(u.tx, u.ty, tgt.tx, tgt.ty) - tgtRad;
        if (d > effRange) {
          if (u.state === 'hold') {
            u.targetId = null;
          } else {
            moveToward(tgt.tx, tgt.ty, Math.max(0.4, effRange * 0.85));
          }
        } else if (u.minRange > 0 && d < u.minRange) {
          // Catapults have minimum range: step back slightly
          const dx = u.tx - tgt.tx, dy = u.ty - tgt.ty;
          const ld = Math.hypot(dx, dy) || 1;
          moveToward(clamp(u.tx + (dx / ld) * 2, 2, G.map.size - 2), clamp(u.ty + (dy / ld) * 2, 2, G.map.size - 2), 0.3);
        } else {
          u.path = null;
          const di = tileVecToDir(tgt.tx - u.tx, tgt.ty - u.ty);
          u.dir = di.dir; u.flipX = di.flipX;

          if (u.isPriest) {
            if (u.faith >= 99 || u.convertProg > 0) {
              updatePriestAction(G, u, tgt, dt, callbacks);
            }
          } else if (u.atkCd <= 0) {
            const dat = G.empires.units[String(u.unitId)];
            let reload = dat?.reload || 1.4;
            if (u.isArcher) reload *= p.mods.archerRate;
            if (u.isSword) reload *= p.mods.swordRate;
            if (u.isSiege) reload *= p.mods.siegeRate;
            u.atkCd = Math.max(0.45, reload * 0.85);
            u.atkAnim = 1.0;

            const dmg = computeUnitAttackDamage(G, u, tgt);
            if (u.range >= 2.0) {
              fireProjectile(G, u, tgt, dmg, callbacks);
            } else {
              applyDamage(G, u, tgt, dmg, callbacks);
              // Melee splash (War Elephant, Armored Elephant, Scythe Chariot!)
              if (u.blast > 0) {
                G.spatial.forEachInRadius(tgt.tx, tgt.ty, u.blast, (o) => {
                  if (o.kind === 'unit' && o.id !== tgt.id && o.hp > 0 && G.canAttackPlayer(u.team, o.team)) {
                    applyDamage(G, u, o, Math.max(1, Math.round(dmg * 0.55)), callbacks);
                  }
                });
              }
              if (u.team === 0 || G.isTileVisible(u.tx, u.ty)) {
                const snd = u.isEle ? 'ele_hit' : u.unitId === 73 ? 'club' : u.unitId === 360 ? 'fire' : 'sword';
                callbacks.onSound?.(snd, 0.36, 95);
              }
            }
          }
        }
      }
    }
  }

  // 3. Fast O(N) Unit Separation via SpatialHash
  for (let i = 0; i < G.units.length; i++) {
    const a = G.units[i];
    if (a.hp <= 0 || a.isSuperman) continue;
    G.spatial.forEachInRadius(a.tx, a.ty, 1.05, (b) => {
      if (b.kind !== 'unit' || b.id <= a.id || b.hp <= 0 || b.isSuperman || a.isNaval !== b.isNaval) return;
      const dx = b.tx - a.tx, dy = b.ty - a.ty;
      const minD = a.radius + b.radius;
      const d2 = dx * dx + dy * dy;
      if (d2 > 0.0001 && d2 < minD * minD) {
        const d = Math.sqrt(d2);
        const push = (minD - d) * 0.28;
        const nx = (dx / d) * push, ny = (dy / d) * push;
        if (G.map.isPassable(a.tx - nx, a.ty - ny, a.isNaval)) { a.tx -= nx; a.ty -= ny; }
        if (G.map.isPassable(b.tx + nx, b.ty + ny, b.isNaval)) { b.tx += nx; b.ty += ny; }
      }
    });
  }

  // 4. Update Wild Animals (Gazelle flee, Elephant lure chase, Lion aggro!)
  updateAnimals(G, dt, callbacks);

  // 5. Update Buildings (Training, Tech Research, Towers, Exhausted Farms)
  updateBuildings(G, dt, callbacks);

  // 6. Update Projectiles, Effects, Corpses
  updateProjectiles(G, dt, callbacks);
  for (let i = G.effects.length - 1; i >= 0; i--) {
    G.effects[i].age += dt;
    if (G.effects[i].age >= G.effects[i].dur) G.effects.splice(i, 1);
  }
  for (let i = G.corpses.length - 1; i >= 0; i--) {
    G.corpses[i].age += dt;
    if (G.corpses[i].age >= G.corpses[i].dur) G.corpses.splice(i, 1);
  }

  // 7. Prune dead units, buildings, depleted resources
  G.units = G.units.filter(u => u.hp > 0);
  G.buildings = G.buildings.filter(b => b.hp > 0);
  G.resources = G.resources.filter(r => r.kind === 'animal' ? (r.foodLeft > 0 || !r.dead) : r.amount > 0);

  // 8. Check Ruins / Artifacts capture & Victory Conditions
  updateVictory(G, dt, callbacks);
}

function updateAnimals(G, dt, callbacks) {
  for (let i = 0; i < G.resources.length; i++) {
    const a = G.resources[i];
    if (a.kind !== 'animal') {
      if (a.shake > 0) a.shake = Math.max(0, a.shake - dt);
      continue;
    }
    if (a.hitFlash > 0) a.hitFlash -= dt;
    if (a.atkAnim > 0) a.atkAnim = Math.max(0, a.atkAnim - dt * 2.5);
    if (a.atkCd > 0) a.atkCd -= dt;
    if (a.dead) continue;

    // Wild Lion actively aggros nearby villagers/units within 4.5 tiles!
    if (a.animalKind === 'lion' && a.state !== 'chase') {
      let victim = null, bestD = 4.5;
      G.spatial.forEachInRadius(a.tx, a.ty, bestD, (u) => {
        if (u.kind === 'unit' && u.hp > 0 && !u.isNaval) {
          const d = dist(a.tx, a.ty, u.tx, u.ty);
          if (d < bestD) { bestD = d; victim = u; }
        }
      });
      if (victim) {
        a.state = 'chase';
        a.targetId = victim.id;
        if (G.isTileVisible(a.tx, a.ty)) callbacks.onSound?.('lion', 0.4, 2000);
      }
    }

    // Gazelle flees from nearby villagers (classic AoE1 lùa hươu!)
    if (a.animalKind === 'gazelle' && a.state === 'wander') {
      let scarer = null;
      G.spatial.forEachInRadius(a.tx, a.ty, 3.0, (u) => {
        if (u.kind === 'unit' && u.hp > 0 && !u.isNaval) { scarer = u; return false; }
      });
      if (scarer) {
        a.state = 'flee';
        const dx = a.tx - scarer.tx, dy = a.ty - scarer.ty;
        const d = Math.hypot(dx, dy) || 1;
        a.goalTx = clamp(a.tx + (dx / d) * 5.2, 3, G.map.size - 3);
        a.goalTy = clamp(a.ty + (dy / d) * 5.2, 3, G.map.size - 3);
      }
    }

    if (a.state === 'chase') {
      const tgt = G.entityById.get(a.targetId);
      if (!tgt || tgt.hp <= 0 || dist(a.tx, a.ty, tgt.tx, tgt.ty) > 13) {
        a.state = 'wander'; a.targetId = null;
      } else {
        const d = dist(a.tx, a.ty, tgt.tx, tgt.ty);
        if (d > 1.0) {
          const dx = tgt.tx - a.tx, dy = tgt.ty - a.ty;
          const step = a.speed * dt;
          const nx = a.tx + (dx / d) * step, ny = a.ty + (dy / d) * step;
          if (G.map.isPassable(nx, ny, false)) { a.tx = nx; a.ty = ny; }
          const di = tileVecToDir(dx, dy);
          a.dir = di.dir; a.flipX = di.flipX;
          a.animTime += dt * 7;
        } else if (a.atkCd <= 0) {
          a.atkCd = 1.4;
          a.atkAnim = 1.0;
          applyDamage(G, a, tgt, a.animalKind === 'elephant' ? 10 : 4, callbacks);
          if (G.isTileVisible(a.tx, a.ty)) {
            callbacks.onSound?.(a.animalKind === 'elephant' ? 'elephant' : 'lion', 0.45, 700);
          }
        }
      }
    } else if (a.state === 'flee' || a.state === 'wander') {
      const d = dist(a.tx, a.ty, a.goalTx, a.goalTy);
      if (d > 0.3) {
        const dx = a.goalTx - a.tx, dy = a.goalTy - a.ty;
        const spd = a.state === 'flee' ? a.speed * 1.4 : a.speed * 0.45;
        const nx = a.tx + (dx / d) * spd * dt, ny = a.ty + (dy / d) * spd * dt;
        if (G.map.isPassable(nx, ny, false)) {
          a.tx = nx; a.ty = ny;
          const di = tileVecToDir(dx, dy);
          a.dir = di.dir; a.flipX = di.flipX;
          a.animTime += dt * (a.state === 'flee' ? 8 : 3.5);
        } else {
          a.goalTx = a.tx; a.goalTy = a.ty;
          a.state = 'wander';
        }
      } else {
        a.state = 'wander';
        a.wanderCd -= dt;
        if (a.wanderCd <= 0) {
          a.wanderCd = 3 + Math.random() * 5;
          a.goalTx = clamp(a.homeTx + (Math.random() - 0.5) * 6, 3, G.map.size - 3);
          a.goalTy = clamp(a.homeTy + (Math.random() - 0.5) * 6, 3, G.map.size - 3);
        }
      }
    }
  }
}

function updateBuildings(G, dt, callbacks) {
  for (let i = 0; i < G.buildings.length; i++) {
    const b = G.buildings[i];
    if (b.hp <= 0) continue;
    if (b.hitFlash > 0) b.hitFlash -= dt;
    b.firePhase += dt * 7;
    if (!b.built) continue;

    const meta = BUILDING_META[b.bType];

    // Exhausted Farm disappears cleanly
    if (meta?.isFarm && b.foodLeft <= 0) {
      b.hp = 0;
      G.selected.delete(b.id);
      G.entityById.delete(b.id);
      if (b.team === 0) callbacks.onToast?.('🌾 Ruộng lúa đã cạn!');
      continue;
    }

    // Active Technology / Age Research
    if (b.research) {
      b.research.timeLeft -= dt;
      if (b.research.timeLeft <= 0) {
        const tid = b.research.techId;
        const tName = b.research.name;
        const isAge = b.research.isAge;
        b.research = null;
        G.applyTech(b.team, tid);
        if (b.team === 0) {
          callbacks.onSound?.(isAge ? 'age_up' : 'research', 0.7);
          callbacks.onToast?.(isAge ? `🎉 Đã lên ${AGE_NAMES[isAge]}!` : `🔬 Hoàn tất: ${tName}`);
          callbacks.onHudDirty?.();
        } else if (isAge) {
          callbacks.onToast?.(`📣 ${G.players[b.team].civInfo.short} (${TEAM_NAMES[b.team]}) đã lên ${AGE_NAMES[isAge]}!`);
        }
      }
    }

    // Active Unit Training Queue
    if (b.queue.length > 0) {
      const job = b.queue[0];
      job.timeLeft -= dt;
      if (job.timeLeft <= 0) {
        b.queue.shift();
        const isNaval = [13, 14, 15, 16, 17, 18, 19, 20, 21, 250, 277, 360].includes(job.unitId);
        const sp = isNaval
          ? (G.map.findNearbyWater(b.tx, b.ty, 5) || { tx: b.tx, ty: b.ty })
          : G.map.findNearbyLand(b.tx + (b.rallyX >= b.tx ? 1.8 : -1.8), b.ty + (b.rallyY >= b.ty ? 1.8 : -1.8), 5);
        const u = G.spawnUnit(b.team, job.unitId, sp.tx, sp.ty);
        if (u) {
          if (u.isFisher) {
            const fish = findNearestResource(G, u.tx, u.ty, 'fish', 28);
            if (fish) { u.state = 'gather'; u.resTargetId = fish.id; }
          } else if (dist(u.tx, u.ty, b.rallyX, b.rallyY) > 1.2) {
            u.state = 'move';
            u.goalTx = b.rallyX + (Math.random() - 0.5) * 1.4;
            u.goalTy = b.rallyY + (Math.random() - 0.5) * 1.4;
          }
        }
        if (b.team === 0) {
          callbacks.onSound?.(job.unitId === 83 ? 'birth' : 'ready', 0.5, 180);
          callbacks.onHudDirty?.();
        }
      }
    }

    // Watch / Sentry / Guard / Ballista Tower auto-attack!
    if (meta?.isTower) {
      if (b.atkCd > 0) b.atkCd -= dt;
      if (b.atkCd <= 0) {
        const p = G.players[b.team];
        const tier = p.mods.towerTier;
        const rng = (tier >= 4 ? 8 : tier === 3 ? 7 : tier === 2 ? 6 : 5) + p.mods.towerRange;
        const dmg = tier >= 4 ? 20 : tier === 3 ? 6 : tier === 2 ? 4 : 3;
        let best = null, bestD = rng;
        G.spatial.forEachInRadius(b.tx, b.ty, rng, (e) => {
          if (e.kind === 'unit' && e.hp > 0 && G.canAttackPlayer(b.team, e.team)) {
            const d = dist(b.tx, b.ty, e.tx, e.ty);
            if (d < bestD) { bestD = d; best = e; }
          }
        });
        if (best) {
          b.atkCd = tier >= 4 ? 1.8 : 1.35;
          fireProjectile(G, b, best, dmg + p.mods.rangedAtk, callbacks);
        }
      }
    }
  }
}

function updateVictory(G, dt, callbacks) {
  // 1. Ruins & Artifacts Ownership check
  if (G.victoryMode === 'standard') {
    for (const vo of G.victoryObjs) {
      let capTeam = -1;
      G.spatial.forEachInRadius(vo.tx, vo.ty, 2.2, (u) => {
        if (u.kind === 'unit' && u.hp > 0 && u.team >= 0) {
          if (capTeam === -1) capTeam = u.team;
          else if (!G.isAlly(capTeam, u.team)) capTeam = -2; // contested!
        }
      });
      if (capTeam >= 0 && vo.owner !== capTeam) {
        vo.owner = capTeam;
        G.addEffect('ring', vo.tx, vo.ty, '', G.players[capTeam].color, 0.7);
      }
    }

    // Check if one teamGroup holds ALL Ruins or ALL Artifacts
    const checkAll = (subkind, timerObj, label) => {
      const list = G.victoryObjs.filter(v => v.subkind === subkind);
      if (list.length === 0) return;
      const g0 = list[0].owner >= 0 ? G.players[list[0].owner].teamGroup : -1;
      if (g0 >= 0 && list.every(v => v.owner >= 0 && G.players[v.owner].teamGroup === g0)) {
        if (timerObj.teamGroup !== g0) {
          timerObj.teamGroup = g0;
          timerObj.left = 200;
          callbacks.onToast?.(`🏺 Phe ${g0 === G.players[0].teamGroup ? 'Bạn' : 'Địch'} đã chiếm toàn bộ ${label}! Còn 200s!`);
        } else {
          timerObj.left -= dt;
          if (timerObj.left <= 0) {
            finishGame(G, g0, `Chiến thắng bằng toàn bộ ${label}!`, callbacks);
          }
        }
      } else {
        timerObj.teamGroup = -1;
        timerObj.left = 200;
      }
    };
    checkAll('ruin', G.ruinsTimer, 'Di Tích (Ruins)');
    checkAll('artifact', G.artifactsTimer, 'Cổ Vật (Artifacts)');

    // Check Wonder countdowns
    for (const [bid, wt] of G.wonderTimers.entries()) {
      wt.left -= dt;
      if (wt.left <= 0) {
        finishGame(G, G.players[wt.team].teamGroup, `Chiến thắng Kỳ Quan (Wonder)!`, callbacks);
        return;
      }
    }
  }

  // 2. Time Limit (15 min = 900s)
  if (G.victoryMode === 'time' && G.time >= 900) {
    G.computeScores();
    const groupScores = new Map();
    for (const p of G.players) {
      if (p.alive) groupScores.set(p.teamGroup, (groupScores.get(p.teamGroup) || 0) + p.score);
    }
    let bestG = 0, bestS = -1;
    for (const [g, s] of groupScores) if (s > bestS) { bestS = s; bestG = g; }
    finishGame(G, bestG, `Hết 15 phút — Thắng theo Điểm số (${bestS} điểm)!`, callbacks);
    return;
  }

  // 3. Conquest check (every ~0.5s)
  if (((G.time * 30) | 0) % 15 !== 0) return;
  const aliveGroups = new Set();
  for (const p of G.players) {
    if (!p.alive) continue;
    const hasCore =
      G.buildings.some(b => b.team === p.team && b.hp > 0 && !BUILDING_META[b.bType]?.isFarm && !BUILDING_META[b.bType]?.isWall) ||
      G.units.some(u => u.team === p.team && u.hp > 0 && !u.isSuperman);
    if (!hasCore) {
      p.alive = false;
      if (p.team > 0) callbacks.onToast?.(`💀 ${p.civInfo.short} (${TEAM_NAMES[p.team]}) đã bị tiêu diệt!`);
    } else {
      aliveGroups.add(p.teamGroup);
    }
  }

  if (!G.players[0].alive) {
    finishGame(G, -99, 'Toàn bộ đế chế của bạn đã bị tiêu diệt!', callbacks);
  } else if (aliveGroups.size <= 1) {
    finishGame(G, G.players[0].teamGroup, 'Bạn đã chinh phục hoàn toàn bản đồ!', callbacks);
  }
}

function finishGame(G, winGroup, reason, callbacks) {
  if (G.ended) return;
  G.ended = true;
  G.winnerTeamGroup = winGroup;
  G.endReason = reason;
  G.computeScores();
  const won = winGroup === G.players[0].teamGroup;
  callbacks.onSound?.(won ? 'win' : 'lose', 0.8);
  callbacks.onGameEnd?.(won, reason);
}

export function findNearestEnemy(G, unit, maxDist) {
  let best = null, bestD = maxDist;
  G.spatial.forEachInRadius(unit.tx, unit.ty, maxDist, (e) => {
    if (e.kind !== 'unit' || e.hp <= 0) return;
    if (!G.canAttackPlayer(unit.team, e.team)) return;
    if (unit.isNaval && e.kind === 'unit' && !e.isNaval && unit.range < 2) return;
    const d = dist(unit.tx, unit.ty, e.tx, e.ty);
    if (d < bestD) { bestD = d; best = e; }
  });
  if (!best && !unit.isPriest) {
    for (let i = 0; i < G.buildings.length; i++) {
      const b = G.buildings[i];
      if (b.hp <= 0 || !G.canAttackPlayer(unit.team, b.team)) continue;
      const d = dist(unit.tx, unit.ty, b.tx, b.ty) - b.size * 0.5;
      if (d < bestD) { bestD = d; best = b; }
    }
  }
  return best;
}

export function findNearestResource(G, tx, ty, resKind, maxDist = 20) {
  let best = null, bestD = maxDist;
  for (let i = 0; i < G.resources.length; i++) {
    const r = G.resources[i];
    if (r.kind === 'animal') {
      if (resKind !== 'berry' && resKind !== 'animal' && resKind !== 'food') continue;
      if (r.animalKind === 'lion' || r.foodLeft <= 0) continue;
    } else {
      if (r.amount <= 0) continue;
      if (resKind === 'food') {
        if (r.resKind !== 'berry') continue;
      } else if (r.resKind !== resKind) continue;
    }
    const d = dist(tx, ty, r.tx, r.ty);
    if (d < bestD) { bestD = d; best = r; }
  }
  return best;
}

export function findNearestDropoff(G, team, tx, ty, carryType, isFisher = false) {
  let best = null, bestD = 9999;
  for (let i = 0; i < G.buildings.length; i++) {
    const b = G.buildings[i];
    if (b.team !== team || !b.built || b.hp <= 0) continue;
    const meta = BUILDING_META[b.bType];
    if (!meta || !meta.dropoff || meta.dropoff.length === 0) continue;
    if (isFisher && !meta.isDock) continue;
    if (!isFisher && meta.isDock) continue;
    if (carryType && !meta.dropoff.includes(carryType)) continue;
    const d = dist(tx, ty, b.tx, b.ty);
    if (d < bestD) { bestD = d; best = b; }
  }
  return best;
}
