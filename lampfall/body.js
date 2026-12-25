// The body: six parts that are hurt and treated separately. No graphics in here.
(function (root) {
  'use strict';
  const PARTS = ['head', 'chest', 'armL', 'armR', 'legL', 'legR'];
  const NAMES = { head: 'Head', chest: 'Chest', armL: 'Left arm', armR: 'Right arm', legL: 'Left leg', legR: 'Right leg' };
  const LIMBS = ['armL', 'armR', 'legL', 'legR'];
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // part: treatment needs a body part. time: seconds of standing still.
  const ITEMS = {
    bandage: { name: 'Bandage', part: true, time: 2, does: 'Stops bleeding' },
    splint: { name: 'Splint', part: true, time: 3, does: 'Steadies a broken limb' },
    cleaner: { name: 'Cleaner', part: true, time: 1.5, does: 'Clears infection. Stings, and you yelp' },
    pills: { name: 'Painkiller', time: 0.8, does: 'Dulls pain for a minute' },
    tin: { name: 'Tinned food', time: 1.5, does: 'Fills you up' },
    oil: { name: 'Lamp oil', time: 1.2, does: 'Refills the lamp' },
  };

  function create(gear) {
    gear = gear || {};
    const parts = {};
    for (const p of PARTS) parts[p] = { hurt: 0, cut: 0, broken: false, splinted: false, bandaged: false, infection: 0 };
    return {
      parts, blood: 100, warmth: 100, food: 100, oil: gear.flask ? 140 : 100, oilMax: gear.flask ? 140 : 100,
      numb: 0, sting: 0, wet: 0, strain: 0, faint: 0, faintClock: 8, dead: null, lastHit: null,
      coat: !!gear.coat, helmet: !!gear.helmet, gloves: !!gear.gloves,
    };
  }

  function hurt(b, part, amount, o) {
    o = o || {};
    const p = b.parts[part];
    if (part === 'head' && b.helmet) amount *= 0.45;
    p.hurt = clamp(p.hurt + amount, 0, 100);
    if (o.cut) { p.cut = Math.min(3, p.cut + o.cut); p.bandaged = false; p.clot = 0; }
    if (o.broken && LIMBS.includes(part)) { p.broken = true; p.splinted = false; }
    if (o.why) b.lastHit = o.why;
    if ((part === 'head' || part === 'chest') && p.hurt >= 100) b.dead = b.dead || o.why || 'your injuries';
  }

  // h is how many tiles the player fell.
  function fall(b, h, rnd) {
    if (h < 4.6) return 0;
    const over = h - 4.6, a = rnd() < 0.5 ? 'legL' : 'legR', c = a === 'legL' ? 'legR' : 'legL';
    const why = 'a long fall';
    hurt(b, a, 10 + over * 13, { broken: h > 6.6, why });
    hurt(b, c, over * 9, { broken: h > 9.4, why });
    if (h > 8) hurt(b, 'chest', (h - 8) * 14, { why });
    if (h > 11) hurt(b, 'head', (h - 11) * 30, { why });
    return over;
  }

  const legWork = p => 1 - 0.3 * p.hurt / 100 - (p.broken ? (p.splinted ? 0.14 : 0.42) : 0);
  function legs(b) { return clamp((legWork(b.parts.legL) + legWork(b.parts.legR)) / 2, 0.3, 1); }
  function arms(b) { return clamp((legWork(b.parts.armL) + legWork(b.parts.armR)) / 2, 0.3, 1) * (b.gloves ? 1.25 : 1); }

  function pain(b) {
    let s = b.sting;
    for (const k of PARTS) {
      const p = b.parts[k];
      s += p.hurt * 0.22 + (p.broken ? (p.splinted ? 7 : 26) : 0) + p.infection * 0.18 + p.cut * 2;
    }
    return clamp(s * (b.numb > 0 ? 0.35 : 1), 0, 100);
  }
  function bleeding(b) {
    let s = 0;
    for (const k of PARTS) if (!b.parts[k].bandaged) s += b.parts[k].cut * 0.15;
    return s;
  }
  const infected = b => PARTS.some(k => b.parts[k].infection > 50);

  // env: { cold: warmth lost a second, fire, light: 'bright'|'dim'|'off', water, still }
  function tick(b, dt, env, rnd) {
    if (b.dead) return;
    b.numb = Math.max(0, b.numb - dt);
    b.sting = Math.max(0, b.sting - dt * 9);
    b.wet = env.water ? 20 : Math.max(0, b.wet - dt * (env.fire ? 4 : 1));
    b.strain = Math.max(0, b.strain - dt * (env.fire ? 14 : 4));
    b.food = Math.max(0, b.food - dt * 0.14);
    b.oil = Math.max(0, b.oil - dt * (env.light === 'bright' ? 0.3 : env.light === 'dim' ? 0.07 : 0));
    let cold = env.cold * (b.wet > 0 ? 2.6 : 1) * (b.coat ? 0.6 : 1) * (infected(b) ? 1.3 : 1);
    if (env.light === 'bright') cold *= 0.85;
    b.warmth = clamp(b.warmth + dt * (env.fire ? 7 : -cold), 0, 100);

    const bl = bleeding(b);
    b.blood -= bl * dt;
    if (bl === 0 && b.food > 15 && b.warmth > 0 && !infected(b)) b.blood = Math.min(100, b.blood + dt * (env.fire ? 1.6 : 0.15));
    for (const k of PARTS) {
      const p = b.parts[k];
      if (p.cut > 0 && !p.bandaged) {
        p.infection = Math.min(100, p.infection + dt * (env.water ? 2.5 : 0.35));
        p.clot = p.cut > 1 ? 0 : (p.clot || 0) + dt; // only small cuts close by themselves
        if (p.clot > 32) { p.cut--; p.clot = 0; }
      } else if (p.infection > 0 && p.infection < 50) p.infection = Math.max(0, p.infection - dt * 0.2);
      if (p.cut > 0 && p.bandaged) { p.mend = (p.mend || 0) + dt; if (p.mend > 45) { p.cut--; p.mend = 0; } }
      if (p.infection > 50) b.blood -= dt * 0.12;
      if (p.hurt > 0 && p.hurt < 45 && b.food > 15) p.hurt = Math.max(0, p.hurt - dt * (env.fire ? 0.9 : 0.12));
    }
    if (b.warmth <= 0) hurt(b, 'chest', dt * 1.3, { why: 'the cold' });
    if (b.food <= 0) hurt(b, 'chest', dt * 0.7, { why: 'hunger' });
    if (b.blood <= 0) { b.blood = 0; b.dead = b.dead || (infected(b) && bl === 0 ? 'an infected wound' : 'blood loss'); }

    b.faint = Math.max(0, b.faint - dt);
    if (pain(b) > 76 && b.faint === 0) {
      b.faintClock -= dt;
      if (b.faintClock <= 0) { b.faint = 2; b.faintClock = 11 + rnd() * 9; }
    }
  }

  // Why a treatment cannot be used now, or null when it can.
  function refuse(b, item, part) {
    const p = part && b.parts[part];
    switch (item) {
      case 'bandage': return !p ? 'Pick a body part' : p.cut === 0 ? 'Not bleeding' : p.bandaged ? 'Already bandaged' : null;
      case 'splint': return !p ? 'Pick a body part' : !p.broken ? 'Not broken' : p.splinted ? 'Already splinted' : null;
      case 'cleaner': return !p ? 'Pick a body part' : p.infection < 5 ? 'Already clean' : null;
      case 'pills': return b.numb > 20 ? 'Still working' : pain(b) < 5 && b.numb === 0 ? 'No pain' : null;
      case 'tin': return b.food > 85 ? 'Not hungry' : null;
      case 'oil': return b.oil > b.oilMax - 15 ? 'Lamp is full' : null;
    }
    return 'Cannot use that';
  }
  function treat(b, item, part) {
    if (refuse(b, item, part)) return false;
    const p = part && b.parts[part];
    if (item === 'bandage') { p.bandaged = true; p.mend = 0; }
    if (item === 'splint') p.splinted = true;
    if (item === 'cleaner') { p.infection = 0; b.sting = 35; }
    if (item === 'pills') b.numb = 60;
    if (item === 'tin') b.food = Math.min(100, b.food + 45);
    if (item === 'oil') b.oil = Math.min(b.oilMax, b.oil + 50);
    return true;
  }

  // How bad a part is, 0 to 1, for colouring and for picking what to show first.
  function severity(b, k) {
    const p = b.parts[k];
    return clamp(p.hurt / 100 + (p.cut && !p.bandaged ? 0.25 + p.cut * 0.12 : 0) + (p.broken ? (p.splinted ? 0.15 : 0.5) : 0) + p.infection / 160, 0, 1);
  }
  function describe(b, k) {
    const p = b.parts[k], out = [];
    if (p.broken) out.push(p.splinted ? 'Broken, splinted' : 'Broken');
    if (p.cut) out.push(p.bandaged ? 'Cut, bandaged' : ['', 'Bleeding a little', 'Bleeding', 'Bleeding badly'][p.cut]);
    if (p.infection > 50) out.push('Infected'); else if (p.infection > 12) out.push('Dirty wound');
    if (p.hurt > 60) out.push('Badly bruised'); else if (p.hurt > 20) out.push('Bruised'); else if (p.hurt > 3) out.push('Sore');
    return out.length ? out : ['Fine'];
  }

  const api = { PARTS, NAMES, LIMBS, ITEMS, create, hurt, fall, legs, arms, pain, bleeding, infected, tick, refuse, treat, severity, describe };
  if (typeof module !== 'undefined') module.exports = api; else root.Body = api;
})(this);
