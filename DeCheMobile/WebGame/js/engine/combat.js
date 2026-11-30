import { BUILDING_META, TEAM_HEX } from '../core/constants.js';
import { clamp, dist } from '../core/math.js';

/**
 * Authentic Age of Empires 1 Rise of Rome Combat System:
 *  - Separate Melee (class 4) vs Pierce (class 3) Armor & Attack
 *  - Class-based Attack Bonuses from empires.dat (Camel vs Cav, Slinger vs Archer, Siege vs Buildings...)
 *  - Elevation Bonus (+25% downhill, -20% uphill!)
 *  - Ballistics target leading vs pre-Ballistics dodgeable arrows
 *  - Splash damage (Catapults, War Elephants, Scythe Chariots)
 *  - Priest Conversion (WOLOLO!) with Macedonian & Chariot resistance
 */
export function computeUnitAttackDamage(G, attacker, target) {
  if (attacker && attacker.isSuperman) return 1000;
  const empUnits = G.empires.units;
  const aDat = empUnits[String(attacker.unitId)];
  const pAtk = attacker.team >= 0 ? G.players[attacker.team] : null;
  if (!aDat) return 3;

  // Determine target armor table
  let tArmors = [];
  const pDef = target.team >= 0 ? G.players[target.team] : null;
  if (target.kind === 'unit') {
    const tDat = empUnits[String(target.unitId)];
    if (tDat) tArmors = tDat.armors || [];
  } else if (target.kind === 'building') {
    const tDat = empUnits[String(target.visId || target.bType)];
    if (tDat) tArmors = tDat.armors || [];
  }

  const getArmor = (cls) => {
    let base = 0;
    for (let i = 0; i < tArmors.length; i++) {
      if (tArmors[i][0] === cls) { base = tArmors[i][1]; break; }
    }
    if (target.kind === 'unit' && pDef) {
      if (cls === 4) { // Melee armor
        if (target.isVill) base += pDef.mods.villArmor;
        else if (target.isArcher) base += pDef.mods.archArmor;
        else if (target.isCav || target.isEle) base += pDef.mods.cavArmor;
        else base += pDef.mods.infArmor;
      } else if (cls === 3) { // Pierce armor
        base += pDef.mods.pierceArmor;
        if (target.isPhalanx) base += pDef.mods.phalanxPierce;
      }
    }
    return base;
  };

  let totalDmg = 0;
  const attacks = aDat.attacks || [[4, 3]];

  for (let i = 0; i < attacks.length; i++) {
    let [cls, amt] = attacks[i];
    if (pAtk) {
      if (cls === 4 && !attacker.isVill && !attacker.isSiege) amt += pAtk.mods.meleeAtk;
      if (cls === 3 && attacker.isArcher) amt += pAtk.mods.archerAtk + pAtk.mods.rangedAtk;
      if (attacker.isSiege && (cls === 4 || cls === 3)) amt += pAtk.mods.rangedAtk * 3;
    }

    // Authentic AoE1 Class-specific bonuses!
    if (cls === 4 || cls === 3) {
      const arm = getArmor(cls);
      totalDmg += Math.max(0, amt - arm);
    } else if (cls === 8 && target.kind === 'unit' && target.isCav) {
      // Camel bonus vs Cavalry/Chariots!
      totalDmg += 8;
    } else if (cls === 1 && target.kind === 'unit' && target.isArcher) {
      // Slinger bonus vs Archers!
      totalDmg += 2;
    } else if (cls === 6 && target.kind === 'building') {
      // Siege / Catapult / Armored Elephant bonus vs Buildings!
      totalDmg += Math.max(25, Math.abs(amt));
    } else if (cls === 7 && target.kind === 'unit' && target.isPriest) {
      // Chariot bonus vs Priests!
      totalDmg += 7;
    } else if (cls === 9 && target.kind === 'unit' && !target.isCav && !target.isArcher && !target.isSiege && !target.isEle) {
      // Cavalry bonus vs Infantry!
      totalDmg += 5;
    }
  }

  // Extra building bonus for siege weapons
  if (target.kind === 'building' && attacker.isSiege) {
    totalDmg = Math.max(totalDmg, (attacker.unitId === 280 ? 85 : attacker.unitId === 36 ? 65 : 48));
  }
  // Fire Galley vs Ships
  if (attacker.unitId === 360 && target.isNaval) {
    totalDmg = Math.round(totalDmg * (pAtk?.civ.id === 14 ? 1.25 : 1.0));
  }
  // Villager hunting bonus vs wild animals (1-2 shots gazelles, realistic elephant hunt)
  if (attacker.isVill && target.kind === 'animal') {
    totalDmg = target.animalKind === 'gazelle' ? 8 : 10;
  }

  // Elevation Bonus (Dốc cao!): +25% damage downhill, -20% uphill!
  const eAtk = G.map.getElevSmooth(attacker.tx, attacker.ty);
  const eDef = G.map.getElevSmooth(target.tx, target.ty);
  if (eAtk > eDef) totalDmg = Math.round(totalDmg * 1.25);
  else if (eAtk < eDef) totalDmg = Math.round(totalDmg * 0.8);

  return Math.max(1, totalDmg);
}

export function applyDamage(G, attacker, target, rawDmg, callbacks) {
  if (!target || target.hp <= 0) return;
  if (target.isSuperman) return; // Guardian Superman is 100% invincible!

  // Notify Guardian Superman whenever ANY Player 0 unit or building is attacked!
  if (target.team === 0 && attacker && attacker.team !== 0) {
    G.registerThreat(attacker);
  }

  target.hp -= rawDmg;
  target.hitFlash = 0.14;

  // Wild elephant / lion retaliation when struck by a hunter (câu voi!)
  if (target.kind === 'animal' && !target.dead && attacker && attacker.kind === 'unit') {
    if (target.animalKind === 'elephant' || target.animalKind === 'lion') {
      target.state = 'chase';
      target.targetId = attacker.id;
    } else if (target.animalKind === 'gazelle') {
      target.state = 'flee';
      const dx = target.tx - attacker.tx, dy = target.ty - attacker.ty;
      const d = Math.hypot(dx, dy) || 1;
      target.goalTx = clamp(target.tx + (dx / d) * 6, 3, G.map.size - 3);
      target.goalTy = clamp(target.ty + (dy / d) * 6, 3, G.map.size - 3);
    }
  }

  // Under-attack alert for Human player (team 0)
  if (target.team === 0 && G.time - G.players[0].lastAlertAt > 8) {
    G.players[0].lastAlertAt = G.time;
    callbacks.onAlert?.(target.tx, target.ty, '⚠️ Căn cứ/quân đang bị tấn công!');
  }

  if (target.hp <= 0) {
    target.hp = 0;
    if (target.kind === 'animal') {
      target.dead = true;
      target.state = 'dead';
      target.targetId = null;
      return;
    }

    if (attacker && attacker.team >= 0 && G.players[attacker.team]) {
      G.players[attacker.team].kills++;
    }
    if (target.team >= 0 && G.players[target.team]) {
      G.players[target.team].losses++;
    }

    G.selected.delete(target.id);
    G.entityById.delete(target.id);

    if (target.kind === 'unit') {
      const dat = G.empires.units[String(target.unitId)];
      G.corpses.push({
        gfxId: dat?.die ?? 196,
        tx: target.tx,
        ty: target.ty,
        team: target.team,
        dir: target.dir,
        flipX: target.flipX,
        age: 0,
        dur: 3.5,
      });
      if (target.team === 0 || G.isTileVisible(target.tx, target.ty)) {
        callbacks.onSound?.(target.isCav ? 'horse_die' : 'death', 0.45);
      }
    } else if (target.kind === 'building') {
      const meta = BUILDING_META[target.bType];
      if (meta && !meta.isFarm) {
        G.map.markBuilding(target.tx | 0, target.ty | 0, target.size, 0);
      }
      G.wonderTimers.delete(target.id);
      G.corpses.push({
        gfxId: target.size >= 3 ? 24 : target.size === 2 ? 23 : 22, // Rubble
        tx: target.tx,
        ty: target.ty,
        team: target.team,
        dir: 0,
        flipX: false,
        age: 0,
        dur: 9.0,
      });
      G.addEffect('boom', target.tx, target.ty, '', '#fb923c', 0.55);
      if (target.team === 0 || G.isTileVisible(target.tx, target.ty)) {
        callbacks.onSound?.('rubble', 0.65);
      }
    }
  }
}

export function fireProjectile(G, attacker, target, dmg, callbacks) {
  const isRock = attacker.unitId === 35 || attacker.unitId === 36 || attacker.unitId === 280 || attacker.unitId === 250 || attacker.unitId === 277;
  const isBolt = attacker.unitId === 11 || attacker.unitId === 279 || (attacker.kind === 'building' && attacker.visId === 278);
  const pAtk = attacker.team >= 0 ? G.players[attacker.team] : null;
  const hasBallistics = !!(pAtk && pAtk.mods.ballistics);

  const d = dist(attacker.tx, attacker.ty, target.tx, target.ty);
  const projSpeed = isRock ? 6.5 : isBolt ? 14.0 : 12.5; // tiles/sec
  const dur = clamp(d / projSpeed, 0.14, 1.35);

  // Authentic AoE1 Ballistics: predict target velocity only if Ballistics is researched!
  let aimTx = target.tx;
  let aimTy = target.ty;
  if (hasBallistics && target.kind === 'unit' && target.path && target.pathIdx < target.path.length) {
    const wp = target.path[target.pathIdx];
    const dx = wp.tx - target.tx, dy = wp.ty - target.ty;
    const ld = Math.hypot(dx, dy) || 1;
    aimTx = clamp(target.tx + (dx / ld) * target.speed * dur * 0.72, 1, G.map.size - 1);
    aimTy = clamp(target.ty + (dy / ld) * target.speed * dur * 0.72, 1, G.map.size - 1);
  } else if (!hasBallistics && !isRock && Math.random() > 0.82) {
    // Slight natural spread pre-Ballistics
    aimTx += (Math.random() - 0.5) * 0.6;
    aimTy += (Math.random() - 0.5) * 0.6;
  }

  const isFireBolt = isBolt && attacker.unitId === 279 && pAtk?.civ.id === 17;
  G.projectiles.push({
    kind: isRock ? 'rock' : isBolt ? 'bolt' : 'arrow',
    gfxId: isRock ? 96 : isFireBolt ? 1 : isBolt ? 2 : (pAtk?.mods.rangedAtk > 0 ? 3 : 0),
    isFireBolt,
    team: attacker.team,
    attacker,
    sx: attacker.tx,
    sy: attacker.ty,
    tx: attacker.tx,
    ty: attacker.ty,
    gx: aimTx,
    gy: aimTy,
    targetId: target.id,
    t: 0,
    dur,
    arc: isRock ? 46 : 18,
    dmg,
    splash: isRock ? (attacker.unitId === 280 ? 2.1 : 1.5) : 0,
    homing: hasBallistics && !isRock,
  });

  if (attacker.team === 0 || G.isTileVisible(attacker.tx, attacker.ty)) {
    callbacks.onSound?.(isRock ? 'cata' : attacker.unitId === 347 ? 'slinger' : 'arrow', 0.42, 95);
  }
}

export function updateProjectiles(G, dt, callbacks) {
  for (let i = G.projectiles.length - 1; i >= 0; i--) {
    const pr = G.projectiles[i];
    pr.t += dt / pr.dur;
    const tgt = G.entityById.get(pr.targetId);
    if (pr.homing && tgt && tgt.hp > 0) {
      pr.gx = tgt.tx;
      pr.gy = tgt.ty;
    }
    const p = clamp(pr.t, 0, 1);
    pr.tx = pr.sx + (pr.gx - pr.sx) * p;
    pr.ty = pr.sy + (pr.gy - pr.sy) * p;

    if (pr.t >= 1) {
      if (pr.splash > 0) {
        // Catapult boulder splash!
        G.addEffect('explosion', pr.gx, pr.gy, '', '#fb923c', 0.55);
        if (pr.team === 0 || G.isTileVisible(pr.gx, pr.gy)) callbacks.onSound?.('boom', 0.55, 110);
        G.spatial.forEachInRadius(pr.gx, pr.gy, pr.splash, (e) => {
          if (e.kind === 'unit' && e.hp > 0 && G.isEnemy(pr.team, e.team)) {
            const d = dist(pr.gx, pr.gy, e.tx, e.ty);
            const falloff = clamp(1 - d / (pr.splash + 0.5), 0.35, 1);
            applyDamage(G, pr.attacker, e, Math.max(1, Math.round(pr.dmg * falloff)), callbacks);
          }
        });
        for (const b of G.buildings) {
          if (b.hp > 0 && G.isEnemy(pr.team, b.team)) {
            const d = dist(pr.gx, pr.gy, b.tx, b.ty) - b.size * 0.5;
            if (d <= pr.splash) {
              applyDamage(G, pr.attacker, b, pr.dmg, callbacks);
            }
          }
        }
      } else {
        // Single target arrow/bolt: hit if target still near impact point (enables dodging arrows pre-Ballistics!)
        if (tgt && tgt.hp > 0) {
          const hitRad = tgt.kind === 'building' ? tgt.size * 0.75 : (pr.homing ? 2.5 : 1.15);
          if (dist(pr.gx, pr.gy, tgt.tx, tgt.ty) <= hitRad) {
            applyDamage(G, pr.attacker, tgt, pr.dmg, callbacks);
          }
        }
      }
      G.projectiles.splice(i, 1);
    }
  }
}

/** Authentic AoE1 Priest WOLOLO Conversion & Healing */
export function updatePriestAction(G, u, tgt, dt, callbacks) {
  if (tgt.isSuperman) {
    u.targetId = null; u.state = 'idle'; return;
  }
  if (tgt.team === 0 && u.team !== 0) {
    G.registerThreat(u);
  }
  const p = G.players[u.team];
  if (tgt.kind === 'building' && (!p.mods.convertBuildings || tgt.bType === 109 || tgt.bType === 276)) {
    u.targetId = null; u.state = 'idle'; return;
  }
  if (tgt.kind !== 'unit' && tgt.kind !== 'building') {
    u.targetId = null; u.state = 'idle'; return;
  }

  // Convert duration scaled by target resistance (Macedonian 4x, Chariot/Scout 2x)
  const tPlayer = G.players[tgt.team];
  let resist = tPlayer ? tPlayer.mods.priestResist : 1.0;
  if (tgt.unitId === 40 || tgt.unitId === 41 || tgt.unitId === 339 || tgt.unitId === 299) resist *= 2.0;
  if (tgt.kind === 'building') resist *= 2.2;

  u.atkAnim = 0.5;
  u.animTime += dt * 7;
  if (u.convertProg === 0 && (u.team === 0 || G.isTileVisible(u.tx, u.ty))) {
    callbacks.onSound?.(Math.random() > 0.5 ? 'wololo' : 'wololo2', 0.6, 800);
  }
  u.convertProg += dt / resist;
  if (Math.random() < dt * 3.5) {
    const ringCol = G.players[u.team]?.civ.id === 17 ? '#fde047' : '#c084fc';
    G.addEffect('ring', tgt.tx, tgt.ty, '', ringCol, 0.45);
    if (G.players[u.team]?.civ.id === 17) G.addEffect('ring', u.tx, u.ty, '', '#facc15', 0.4);
  }

  if (u.convertProg >= 3.6) {
    u.convertProg = 0;
    u.faith = 0;
    tgt.team = u.team;
    tgt.targetId = null;
    if (tgt.kind === 'unit') { tgt.state = 'idle'; tgt.path = null; }
    G.addEffect('float', tgt.tx, tgt.ty, 'WOLOLO!', '#facc15', 1.1);
    G.addEffect('ring', tgt.tx, tgt.ty, '', TEAM_HEX[u.team], 0.6);
    if (u.team === 0 || G.isTileVisible(tgt.tx, tgt.ty)) {
      callbacks.onSound?.('wololo', 0.7, 300);
    }
    if (u.team === 0) callbacks.onToast?.('✨ Phù Thủy đã thu phục quân địch!');
    u.targetId = null;
    u.state = 'idle';
  }
}
