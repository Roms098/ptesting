// The body: fifteen parts that are hurt and treated separately, and the vital signs they push around. No graphics in here.
(function (root) {
  'use strict';
  const ARM = ['upArm', 'foreArm', 'hand'], LEG = ['thigh', 'shin', 'foot'];
  const PARTS = ['head', 'chest', 'belly', ...['L', 'R'].flatMap(s => [...ARM, ...LEG].map(k => k + s))];
  const LIMBS = PARTS.slice(3);
  const WORD = { upArm: 'upper arm', foreArm: 'forearm', hand: 'hand', thigh: 'thigh', shin: 'shin', foot: 'foot' };
  const NAMES = { head: 'Head', chest: 'Chest', belly: 'Belly' };
  for (const k of LIMBS) NAMES[k] = (k.endsWith('L') ? 'Left ' : 'Right ') + WORD[k.slice(0, -1)];
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // part: treatment needs a body part. time: seconds of standing still. free: needs no item.
  const ITEMS = {
    press: { name: 'Press on it', part: true, free: true, time: 5, does: 'Slows bleeding with your bare hands' },
    bandage: { name: 'Bandage', part: true, time: 2, does: 'Stops bleeding. A deep cut still seeps' },
    needle: { name: 'Needle', part: true, time: 3.5, does: 'Sews a cut shut for good. It hurts' },
    splint: { name: 'Splint', part: true, time: 3, does: 'Steadies a broken bone' },
    cleaner: { name: 'Cleaner', part: true, time: 1.5, does: 'Clears infection. Stings, and you yelp' },
    antidote: { name: 'Antidote', time: 1.2, does: 'Clears poison from your blood' },
    pills: { name: 'Painkiller', time: 0.8, does: 'Dulls pain for a minute' },
    tin: { name: 'Tinned food', time: 1.5, does: 'Fills you up' },
    water: { name: 'Water', time: 1, does: 'Clean and safe to drink' },
    oil: { name: 'Lamp oil', time: 1.2, does: 'Refills the lamp' },
  };

  // Found lying about, and what they can become.
  const MATS = { fibre: 'Plant fibre', wood: 'Wood', cap: 'Glowcap' };
  const MAKE = { bandage: { fibre: 2 }, splint: { wood: 2, fibre: 1 }, cleaner: { cap: 1, fibre: 1 } };
  const canMake = (bag, k) => Object.entries(MAKE[k]).every(([m, n]) => bag[m] >= n);

  function create(gear) {
    gear = gear || {};
    const parts = {};
    for (const p of PARTS) parts[p] = { skin: 100, muscle: 100, cut: 0, broken: false, splinted: false, bandaged: false, infection: 0, clot: 0, mend: 0 };
    return {
      parts, blood: 100, warmth: 100, food: 100, water: 100, energy: 100, mind: 100, air: 100,
      oil: gear.flask ? 140 : 100, oilMax: gear.flask ? 140 : 100,
      numb: 0, sting: 0, wet: 0, strain: 0, faint: 0, faintClock: 8, rush: 0, sick: 0, venom: 0, stung: null, dead: null, lastHit: null,
      pulse: 68, effort: 0, asleep: false, tough: 1,
      coat: !!gear.coat, helmet: !!gear.helmet, gloves: !!gear.gloves,
    };
  }
  const hurtOf = p => 100 - p.skin * 0.4 - p.muscle * 0.6;

  function hurt(b, part, amount, o) {
    o = o || {};
    const p = b.parts[part];
    amount *= b.tough;
    if (part === 'head' && b.helmet) amount *= 0.45;
    p.skin = clamp(p.skin - amount * (o.cut ? 1.3 : 0.6), 0, 100);
    p.muscle = clamp(p.muscle - amount, 0, 100);
    if (o.cut) { p.cut = Math.min(3, p.cut + o.cut); p.bandaged = false; p.clot = 0; }
    if (o.broken && LIMBS.includes(part)) { p.broken = true; p.splinted = false; }
    if (o.why) b.lastHit = o.why;
    if (amount > 4) b.rush = 7; // a jolt of adrenaline hides the pain for a moment
    b.asleep = false;
    if (part === 'head') { b.mind = Math.max(0, b.mind - amount * 1.25); if (b.mind <= 0) b.dead = b.dead || o.why || 'a blow to the head'; }
    if ((part === 'chest' || part === 'belly') && p.muscle <= 0) b.dead = b.dead || o.why || 'your injuries';
  }

  // Poison starts in one part and spreads.
  function sting(b, part, dose) { b.venom = Math.min(100, b.venom + dose); b.stung = part; }

  // h is how many tiles the explorer fell.
  function fall(b, h, rnd) {
    if (h < 4.6) return 0;
    const over = h - 4.6, a = rnd() < 0.5 ? 'L' : 'R', c = a === 'L' ? 'R' : 'L', why = 'a long fall';
    hurt(b, 'foot' + a, 8 + over * 9, { why });
    hurt(b, 'shin' + a, 6 + over * 12, { broken: h > 6.6, why });
    hurt(b, 'foot' + c, over * 7, { why });
    hurt(b, 'thigh' + c, over * 6, { broken: h > 9.4, why });
    if (h > 8) { hurt(b, 'belly', (h - 8) * 9, { why }); hurt(b, 'chest', (h - 8) * 14, { why }); }
    if (h > 10) hurt(b, 'head', (h - 10) * 22, { why });
    return over;
  }

  function side(b, names, s) {
    let v = 1, bones = 0;
    for (const n of names) { const p = b.parts[n + s]; v -= (1 - p.muscle / 100) * 0.11; if (p.broken) { v -= (bones ? 0.08 : 0.4) * (p.splinted ? 0.33 : 1); bones++; } }
    return v;
  }
  const tired = b => (b.energy < 15 ? 0.82 : 1) * (b.air < 40 ? 0.8 : 1);
  function legs(b) { return clamp((side(b, LEG, 'L') + side(b, LEG, 'R')) / 2 * tired(b), 0.38, 1); }
  function arms(b) { return clamp((side(b, ARM, 'L') + side(b, ARM, 'R')) / 2 * tired(b), 0.38, 1) * (b.gloves ? 1.25 : 1); }
  const hands = b => (b.parts.handL.muscle + b.parts.handR.muscle) / 200;

  function pain(b) {
    let s = b.sting + b.venom * 0.35;
    for (const k of PARTS) {
      const p = b.parts[k];
      s += (100 - p.muscle) * 0.13 + (100 - p.skin) * 0.06 + (p.broken ? (p.splinted ? 6 : 22) : 0) + p.infection * 0.14 + p.cut * 2;
    }
    return clamp(s * (b.numb > 0 ? 0.35 : 1) * (b.rush > 0 ? 0.55 : 1), 0, 100);
  }
  const leak = p => p.cut * 0.15 * (p.bandaged ? (p.cut === 3 ? 0.25 : 0) : 1);
  function bleeding(b) { let s = 0; for (const k of PARTS) s += leak(b.parts[k]); return s * (1 + b.venom / 100); }
  const infected = b => PARTS.some(k => b.parts[k].infection > 50);
  const lungs = b => (b.parts.chest.muscle < 60 ? 40 + b.parts.chest.muscle : 100);

  // env: { cold: warmth lost a second, fire, light: 'bright'|'dim'|'off', water, under, effort }
  function tick(b, dt, env, rnd) {
    if (b.dead) return;
    const nap = b.asleep ? 1 : 0, well = b.food > 15 && b.water > 15;
    b.numb = Math.max(0, b.numb - dt); b.rush = Math.max(0, b.rush - dt); b.sick = Math.max(0, b.sick - dt);
    b.sting = Math.max(0, b.sting - dt * 9);
    b.wet = env.water ? 20 : Math.max(0, b.wet - dt * (env.fire ? 4 : 1));
    b.strain = Math.max(0, b.strain - dt * (env.fire ? 14 : 4));
    b.effort += ((env.effort || 0) - b.effort) * Math.min(1, dt * 0.8);
    b.food = Math.max(0, b.food - dt * (b.sick ? 0.4 : 0.12));
    b.water = Math.max(0, b.water - dt * (0.15 + b.effort * 0.05 + (b.sick ? 0.4 : 0)));
    b.energy = clamp(b.energy + dt * (nap ? 2.2 : -(0.06 + b.effort * 0.08)), 0, 100);
    b.oil = Math.max(0, b.oil - dt * (nap ? 0.03 : env.light === 'bright' ? 0.3 : env.light === 'dim' ? 0.07 : 0));
    let cold = env.cold * (b.wet > 0 ? 2.6 : 1) * (b.coat ? 0.6 : 1) * (infected(b) ? 1.3 : 1);
    if (env.light === 'bright') cold *= 0.85;
    b.warmth = clamp(b.warmth + dt * (env.fire ? 7 : -cold), 0, 100);
    b.air = clamp(b.air + dt * (env.under ? -12 : b.air > lungs(b) ? -4 : 25), 0, env.under ? 100 : Math.max(lungs(b), b.air - dt * 4));
    b.mind = Math.min(100, b.mind + dt * (nap || env.fire ? 1.6 : 0.5));

    const bl = bleeding(b);
    b.blood -= bl * dt;
    if (bl < 0.05 && well && b.warmth > 0 && !infected(b)) b.blood = Math.min(100, b.blood + dt * (env.fire ? 1.6 : nap ? 0.9 : 0.15));
    for (const k of PARTS) {
      const p = b.parts[k];
      if (p.cut > 0 && !p.bandaged) {
        p.infection = Math.min(100, p.infection + dt * (env.water ? 2.5 : 0.35));
        p.clot = p.cut > 1 ? 0 : p.clot + dt; // only small cuts close by themselves
        if (p.clot > 32) { p.cut--; p.clot = 0; }
      } else if (p.infection > 0 && p.infection < 50) p.infection = Math.max(0, p.infection - dt * 0.2);
      if (p.cut > 0 && p.bandaged) { p.mend += dt; if (p.mend > 45) { p.cut--; p.mend = 0; } }
      if (p.infection > 50) b.blood -= dt * 0.12;
      if (well && !p.cut) {
        const rate = env.fire || nap ? 1 : 0.12;
        if (p.muscle < 100) p.muscle = Math.min(p.broken && !p.splinted ? Math.max(55, p.muscle) : 100, p.muscle + dt * rate);
        p.skin = Math.min(100, p.skin + dt * rate);
      }
    }
    if (b.venom > 0) {
      b.venom = Math.max(0, b.venom - dt * (env.fire || nap ? 0.8 : 0.4));
      const p = b.parts[b.stung]; if (p) p.muscle = Math.max(15, p.muscle - dt * 0.9);
      if (b.venom > 60) { b.air = Math.max(0, b.air - dt * 28); b.mind = Math.max(5, b.mind - dt * 1.5); if (b.air <= 0) b.dead = b.dead || 'Quillback poison'; }
    }
    if (b.warmth <= 0) hurtSlow(b, dt * 1.3, 'the cold');
    if (b.food <= 0) hurtSlow(b, dt * 0.7, 'hunger');
    if (b.water <= 0) hurtSlow(b, dt * 0.9, 'thirst');
    if (b.air <= 0) b.dead = b.dead || 'drowning';
    if (b.blood <= 0) { b.blood = 0; b.dead = b.dead || (infected(b) && bl === 0 ? 'an infected wound' : 'blood loss'); }

    b.faint = Math.max(0, b.faint - dt);
    if ((pain(b) > 76 || b.mind < 22 || b.energy <= 0) && b.faint === 0) {
      b.faintClock -= dt;
      if (b.faintClock <= 0) { b.faint = 2; b.faintClock = 11 + rnd() * 9; }
    }
    const v = vitals(b); b.pulse += (v.want - b.pulse) * Math.min(1, dt * 0.7);
  }
  function hurtSlow(b, n, why) { const p = b.parts.chest; p.muscle = Math.max(0, p.muscle - n); b.lastHit = why; if (p.muscle <= 0) b.dead = b.dead || why; }

  // What a doctor would read off the monitor.
  function vitals(b) {
    const lost = 100 - b.blood, p = pain(b);
    const want = b.asleep ? 52 : clamp(66 + lost * 0.75 + p * 0.3 + b.effort * 34 + (b.rush > 0 ? 22 : 0) - Math.max(0, 40 - b.warmth) * 0.6, 38, 185);
    const sys = clamp(118 - lost * 0.85 + b.effort * 14 + (b.rush > 0 ? 16 : 0), 30, 190);
    return {
      want, pulse: Math.round(b.pulse), sys: Math.round(sys), dia: Math.round(sys * 0.64), litres: b.blood * 0.05, loss: bleeding(b) * 3 / 5,
      temp: 30 + b.warmth * 0.07, breath: Math.round(14 + b.effort * 12 + (100 - b.air) * 0.14 + (b.rush > 0 ? 4 : 0)), oxygen: Math.round(80 + b.air * 0.19), pain: Math.round(p), mind: Math.round(b.mind),
    };
  }

  // The row of small round icons. level: 0 mild, 1 bad, 2 deadly.
  function moods(b) {
    const out = [], add = (id, name, text, level) => out.push({ id, name, text, level }), bl = bleeding(b), p = pain(b), v = vitals(b), any = f => PARTS.some(k => f(b.parts[k]));
    if (bl > 0.02) add('bleed', bl > 0.5 ? 'Bleeding badly' : 'Bleeding', 'Press on it, bandage it or sew it.', bl > 0.5 ? 2 : bl > 0.2 ? 1 : 0);
    if (b.blood < 78) add('pale', b.blood < 40 ? 'Bled white' : 'Low on blood', 'Rest by a fire, eat and drink to make more.', b.blood < 40 ? 2 : b.blood < 60 ? 1 : 0);
    if (any(q => q.broken)) add('bone', 'Broken bone', any(q => q.broken && !q.splinted) ? 'It needs a splint.' : 'Splinted. It still slows you.', any(q => q.broken && !q.splinted) ? 1 : 0);
    if (p > 22) add('pain', p > 70 ? 'Agony' : p > 45 ? 'Strong pain' : 'Pain', p > 70 ? 'You may faint.' : 'Painkillers or rest will help.', p > 70 ? 2 : p > 45 ? 1 : 0);
    if (b.mind < 80) add('mind', b.mind < 35 ? 'Cracked skull' : 'Dazed', 'A knock to the head. Rest until it clears.', b.mind < 35 ? 2 : b.mind < 60 ? 1 : 0);
    if (b.venom > 0) add('venom', b.venom > 60 ? 'Poison spreading' : 'Poisoned', b.venom > 60 ? 'You need an antidote now!' : 'Rest, or use an antidote.', b.venom > 60 ? 2 : 1);
    if (any(q => q.infection > 25)) add('germ', infected(b) ? 'Infected' : 'Dirty wound', 'Use cleaner on it.', infected(b) ? 2 : 0);
    if (b.warmth < 65) add('cold', b.warmth < 20 ? 'Freezing' : 'Cold', 'Find a campfire.', b.warmth < 20 ? 2 : b.warmth < 42 ? 1 : 0);
    if (b.wet > 0) add('wet', 'Wet', 'You lose heat much faster.', 0);
    if (b.food < 50) add('food', b.food < 15 ? 'Starving' : 'Hungry', 'Eat something.', b.food < 8 ? 2 : b.food < 25 ? 1 : 0);
    if (b.water < 50) add('thirst', b.water < 15 ? 'Parched' : 'Thirsty', 'Drink. Pools are risky.', b.water < 8 ? 2 : b.water < 25 ? 1 : 0);
    if (b.energy < 40) add('sleep', b.energy < 12 ? 'Exhausted' : 'Tired', 'Sleep somewhere quiet.', b.energy < 12 ? 1 : 0);
    if (b.air < 75) add('air', b.air < 30 ? 'Cannot breathe' : 'Short of breath', b.parts.chest.muscle < 60 ? 'Your chest is hurt.' : 'Get your head above water.', b.air < 30 ? 2 : 1);
    if (b.strain > 35) add('drag', 'The Drag', 'You are rising too fast. Rest.', b.strain > 70 ? 2 : 1);
    if (b.sick) add('sick', 'Bad stomach', 'That water was not clean.', 1);
    if (b.rush > 0) add('rush', 'Adrenaline', 'You barely feel it. That will not last.', 0);
    if (b.numb > 0) add('numb', 'Numb', 'Painkiller working.', 0);
    return out;
  }

  // Why a treatment cannot be used now, or null when it can.
  function refuse(b, item, part) {
    const p = part && b.parts[part];
    if (ITEMS[item] && ITEMS[item].part && !p) return 'Pick a body part';
    switch (item) {
      case 'press': return p.cut === 0 ? 'Not bleeding' : p.bandaged ? 'Already bandaged' : null;
      case 'bandage': return p.cut === 0 ? 'Not bleeding' : p.bandaged ? 'Already bandaged' : null;
      case 'needle': return p.cut === 0 ? 'No cut to sew' : null;
      case 'splint': return !p.broken ? 'Not broken' : p.splinted ? 'Already splinted' : null;
      case 'cleaner': return p.infection < 5 ? 'Already clean' : null;
      case 'antidote': return b.venom <= 0 ? 'Not poisoned' : null;
      case 'pills': return b.numb > 20 ? 'Still working' : pain(b) < 5 && b.numb === 0 ? 'No pain' : null;
      case 'tin': return b.food > 85 ? 'Not hungry' : null;
      case 'water': return b.water > 85 ? 'Not thirsty' : null;
      case 'oil': return b.oil > b.oilMax - 15 ? 'Lamp is full' : null;
    }
    return 'Cannot use that';
  }
  function treat(b, item, part) {
    if (refuse(b, item, part)) return false;
    const p = part && b.parts[part];
    if (item === 'press') { p.cut--; p.clot = 0; b.sting = Math.max(b.sting, 8); }
    if (item === 'bandage') { p.bandaged = true; p.mend = 0; }
    if (item === 'needle') { p.cut = 0; p.bandaged = false; b.sting = 30; }
    if (item === 'splint') p.splinted = true;
    if (item === 'cleaner') { p.infection = 0; b.sting = 35; }
    if (item === 'antidote') { b.venom = 0; b.stung = null; }
    if (item === 'pills') b.numb = 60;
    if (item === 'tin') b.food = Math.min(100, b.food + 45);
    if (item === 'water') b.water = Math.min(100, b.water + 50);
    if (item === 'oil') b.oil = Math.min(b.oilMax, b.oil + 50);
    return true;
  }

  // How bad a part is, 0 to 1, for colouring and for picking what to show first.
  function severity(b, k) {
    const p = b.parts[k];
    return clamp(hurtOf(p) / 100 + (p.cut ? (p.bandaged ? 0.08 : 0.25 + p.cut * 0.12) : 0) + (p.broken ? (p.splinted ? 0.15 : 0.5) : 0) + p.infection / 160, 0, 1);
  }
  function describe(b, k) {
    const p = b.parts[k], out = [], h = hurtOf(p);
    if (p.broken) out.push(p.splinted ? 'Broken, splinted' : 'Broken');
    if (p.cut) out.push(p.bandaged ? (p.cut === 3 ? 'Deep cut, seeping' : 'Cut, bandaged') : ['', 'Small cut', 'Bleeding', 'Deep cut'][p.cut]);
    if (p.infection > 50) out.push('Infected'); else if (p.infection > 12) out.push('Dirty wound');
    if (h > 60) out.push('Mangled'); else if (h > 25) out.push('Badly bruised'); else if (h > 4) out.push('Bruised');
    return out.length ? out : ['Fine'];
  }

  // How much one part hurts, and how well it still works. Both 0 to 100.
  function ache(b, k) { const p = b.parts[k]; return Math.round(clamp(((100 - p.muscle) * 0.5 + (100 - p.skin) * 0.2 + (p.broken ? (p.splinted ? 12 : 42) : 0) + p.cut * 9 + p.infection * 0.35 + (b.stung === k ? b.venom * 0.4 : 0)) * (b.numb > 0 ? 0.35 : 1) * (b.rush > 0 ? 0.55 : 1), 0, 100)); }
  function works(b, k) { const p = b.parts[k]; return Math.round(p.muscle * (p.broken ? (p.splinted ? 0.7 : 0.3) : 1)); }
  const whole = b => Math.round(PARTS.reduce((s, k) => s + 100 - hurtOf(b.parts[k]), 0) / PARTS.length);

  const api = { PARTS, NAMES, LIMBS, ITEMS, MATS, MAKE, canMake, create, hurt, sting, fall, legs, arms, hands, pain, bleeding, leak, infected, tick, vitals, moods, refuse, treat, severity, describe, ache, works, whole };
  if (typeof module !== 'undefined') module.exports = api; else root.Body = api;
})(this);
