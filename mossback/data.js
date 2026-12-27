// Everything that can be tuned: lands, things to gather, tools, buildings, gifts, creatures, people, goals.
(function (g) {
  const GOODS = ['wood', 'stone', 'food', 'hide', 'iron', 'greens'];
  // k: what gives it, hp: blows with a first tool, gives per blow, last: extra when it breaks
  const NODES = { tree: { r: .55, hp: 5, gives: { wood: 1 }, last: { wood: 2 }, s: 'chop' }, dead: { r: .45, hp: 3, gives: { wood: 1 }, last: { wood: 1 }, s: 'chop' }, rock: { r: .85, hp: 5, gives: { stone: 1 }, last: { stone: 1 }, s: 'mine' }, ore: { r: .9, hp: 7, gives: {}, every: { iron: 2 }, last: { iron: 1, stone: 1 }, s: 'mine' }, bush: { r: .6, hp: 1, last: { food: 2 }, s: 'pick' }, greens: { r: .3, hp: 1, last: { greens: 2 }, s: 'pick' }, shroom: { r: .55, hp: 2, gives: { food: 1 }, last: { food: 1, greens: 1 }, s: 'pick' }, hole: { r: .8, hp: 4, gives: {}, last: { food: 4 }, s: 'fish' }, bones: { r: .8, hp: 4, gives: {}, last: { hide: 1, stone: 2 }, s: 'mine' }, chest: { r: .6, hp: 1, s: 'open' }, wall: { r: 1.1, solid: 1 }, mound: { deco: 1 }, tuft: { deco: 1 } };
  const LANDS = {
    pine: { n: 'Pine woods', say: 'Much wood, some berries.', cold: 1, mix: { tree: 34, dead: 5, bush: 6, greens: 5, rock: 5 }, deer: 2, hare: 3, wolf: 0 },
    stone: { n: 'Grey stones', say: 'Stone and a little iron.', cold: 1.1, mix: { rock: 20, ore: 5, dead: 7, tree: 6, greens: 4 }, deer: 1, hare: 2, wolf: 1 },
    lake: { n: 'Frozen lake', say: 'Fish under the ice. Bitter wind.', cold: 1.35, mix: { hole: 9, dead: 8, tree: 8, greens: 6, rock: 4 }, deer: 1, hare: 1, wolf: 1 },
    ruin: { n: 'Lost village', say: 'Chests, iron, and sometimes people.', cold: 1, mix: { wall: 14, chest: 4, dead: 9, ore: 3, bush: 3, greens: 3 }, deer: 0, hare: 2, wolf: 3 },
    bone: { n: 'Bone field', say: 'Hides and stone. Wolves live here.', cold: 1.1, mix: { bones: 13, dead: 8, rock: 7, ore: 4, chest: 1, greens: 3 }, deer: 3, hare: 2, wolf: 4 },
    spring: { n: 'Warm springs', say: 'Mild and green. The beast eats well.', cold: .4, mix: { greens: 18, bush: 9, tree: 10, rock: 6 }, deer: 3, hare: 4, wolf: 0 },
    shroom: { n: 'Lantern wood', say: 'Mushrooms, chests, and hungry eyes.', cold: .8, mix: { shroom: 16, tree: 14, chest: 2, greens: 5, ore: 3 }, deer: 1, hare: 2, wolf: 4 },
    green: { n: 'The green valley', say: 'No snow. You made it.', cold: 0, mix: { greens: 24, bush: 14, tree: 22 }, deer: 5, hare: 5, wolf: 0 },
  };
  const TOOLS = {
    axe: { n: 'Axe', say: ['Breaks wood and stone faster.', 'Each blow gives one more.', 'Trees fall in two blows.'], cost: [{ wood: 6, stone: 4 }, { wood: 12, stone: 10, iron: 3 }, { wood: 20, stone: 16, iron: 9 }] },
    blade: { n: 'Blade', say: ['Your hits hurt more.', 'Longer reach.', 'Every third hit strikes all around.'], cost: [{ wood: 5, stone: 6 }, { wood: 8, hide: 4, iron: 4 }, { wood: 14, hide: 8, iron: 10 }] },
    coat: { n: 'Coat', say: ['The cold bites slower.', 'You take less harm.', 'Snow hardly troubles you.'], cost: [{ hide: 4 }, { hide: 9, iron: 2 }, { hide: 16, iron: 6 }] },
    bag: { n: 'Bag', say: ['Carry 8 more.', 'Carry 8 more.', 'Carry 12 more.'], cost: [{ hide: 3, wood: 4 }, { hide: 7, wood: 8 }, { hide: 12, iron: 3 }] },
    bow: { n: 'Bow', say: ['Shoot what is far.', 'Arrows hit harder.', 'Two arrows at once.'], cost: [{ wood: 8, hide: 2 }, { wood: 14, hide: 5, iron: 3 }, { wood: 20, hide: 9, iron: 8 }] },
  };
  const BUILDS = {
    tent: { n: 'Tent', say: 'You heal faster aboard, and more each dawn.', cost: { wood: 8, hide: 2 } },
    garden: { n: 'Garden', say: 'Gives food each dawn.', cost: { wood: 8, greens: 3 } },
    patch: { n: 'Moss bed', say: 'Gives greens for the beast each dawn.', cost: { wood: 4, stone: 4, greens: 3 } },
    spikes: { n: 'Stakes', say: 'Hurts whatever climbs up near it.', cost: { wood: 10 } },
    lamp: { n: 'Lantern', say: 'Moths go here first. Creatures near it are slower.', cost: { wood: 5, stone: 4 } },
    rack: { n: 'Smoke rack', say: 'A meal fills you more.', cost: { wood: 10, stone: 4 } },
    bow: { n: 'Bolt thrower', say: 'Shoots by itself at night.', cost: { wood: 12, stone: 6, iron: 3 } },
    forge: { n: 'Forge', say: 'Tools cost less.', cost: { stone: 14, iron: 3 } },
  };
  const PLOTS = [[2.7, 2.4], [-2.7, 2.4], [3.3, -.6], [-3.3, -.6], [2.5, -3.4], [-2.5, -3.4], [1.15, 4.7], [-1.15, 4.7]];
  const GIFTS = [
    ['hands', 'Strong hands', 'Every blow gathers one more', 2], ['legs', 'Long legs', 'Walk 8% faster', 3], ['blood', 'Warm blood', 'Cold bites 20% slower', 3], ['heart', 'Big heart', '25 more health, healed now', 4], ['edge', 'Keen edge', 'Your hits do 20% more', 4], ['quick', 'Quick feet', 'Dodge comes back faster', 2], ['leech', 'Wild hunger', 'Each kill heals 4', 2], ['deep', 'Deep pockets', 'Carry 6 more', 3], ['skin', 'Thick shell', 'The beast has 60 more health, healed now', 4], ['gut', 'Slow belly', 'The beast gets hungry 25% slower', 3], ['ember', 'Long embers', 'Fire burns 25% slower', 3], ['thorn', 'Shell thorns', 'Climbers are hurt as they come aboard', 3], ['stomp', 'Heavy step', 'At night the beast shakes climbers off now and then', 2], ['cook', 'Good cook', 'Meals also heal 8', 2], ['luck', 'Lucky find', 'Chests and beasts give more', 2], ['crit', 'Sharp eye', 'One hit in five does double', 3], ['last', 'Second wind', 'Once more, you get up again', 2], ['late', 'Slow to rise', 'Each day lasts 10 seconds longer', 3],
  ].map(([id, n, say, max]) => ({ id, n, say, max }));
  const FOES = { gnawer: { n: 'Gnawer', hp: 20, dmg: 5, v: 3.1, r: .5, cost: 1, reach: 1, wind: .4, wants: 'beast' }, wolf: { n: 'Frost wolf', hp: 32, dmg: 10, v: 5, r: .5, cost: 1.6, reach: 1.35, wind: .45, wants: 'me' }, moth: { n: 'Ember moth', hp: 13, dmg: 4, v: 2.7, r: .5, cost: 1.4, reach: .9, wind: .4, wants: 'fire', fly: 1 }, husk: { n: 'Husk', hp: 105, dmg: 24, v: 1.9, r: .9, cost: 5, reach: 1.9, wind: .85, wants: 'me' }, stag: { n: 'The Hollow Stag', hp: 430, dmg: 17, v: 3.8, r: 1.1, cost: 0, reach: 2.1, wind: .95, wants: 'me', boss: 1 }, deer: { hp: 18, v: 5.4, r: .5, tame: 1, gives: { food: 3, hide: 2 } }, hare: { hp: 5, v: 5.6, r: .3, tame: 1, gives: { food: 1, hide: 1 } } };
  const JOBS = { cutter: { n: 'woodcutter', say: 'cuts wood by day' }, forager: { n: 'forager', say: 'finds food by day' }, guard: { n: 'guard', say: 'fights at night' }, mason: { n: 'mason', say: 'brings stone and mends the shell' }, keeper: { n: 'keeper', say: 'feeds the fire at night' } };
  const NAMES = ['Ansa', 'Brok', 'Ylva', 'Tamsin', 'Oddo', 'Mirel', 'Hask', 'Sunne', 'Perrin', 'Ket', 'Dagny', 'Orla', 'Fenn', 'Isko'];
  // a line of small goals that teaches the game and pays for being followed
  const GOALS = [
    ['wood', 'Climb down the tail and cut 6 wood', 6, { wood: 2 }], ['aboard', 'Carry it up the tail to your store', 1, { food: 2 }], ['stoke', 'Feed the fire with wood', 1, { greens: 2 }], ['feed', 'Feed the beast. Go to its neck with greens', 1, { hide: 2 }], ['tool', 'Make a tool at the fire', 1, { wood: 4 }], ['dawn', 'Live through a night', 1, { stone: 4 }], ['build', 'Build something on the shell', 1, { hide: 3 }], ['hunt', 'Hunt 3 animals', 3, { hide: 2 }], ['kill', 'Beat 12 night creatures', 12, { iron: 3 }], ['builds', 'Have 4 buildings', 4, { iron: 3 }], ['folk', 'Bring someone home', 1, { food: 6 }], ['tool2', 'Make a second-level tool', 1, { iron: 3 }], ['boss', 'Beat the Hollow Stag', 1, { iron: 8, hide: 6 }], ['folk3', 'Travel with 3 people', 3, { food: 10 }], ['tool3', 'Make a third-level tool', 1, { iron: 6 }], ['valley', 'Reach the green valley', 1, {}],
  ].map(([id, say, need, pay]) => ({ id, say, need, pay }));
  // bought with memories, kept for ever
  const KEEP = [['axe', 'Old axe', 'Start with a first-level axe', 3], ['food', 'Full larder', 'Start with 8 food and 6 greens', 3], ['friend', 'Old friend', 'Someone travels with you from the start', 6], ['pick4', 'More to choose', 'Choose from 4 gifts, not 3', 8], ['bag', 'Grandmother’s bag', 'Start with a first-level bag', 5], ['bow', 'Father’s bow', 'Start with a bow', 9], ['shell', 'Old scars', 'The beast starts with 60 more health', 8], ['ember', 'Emberback', 'A new beast: warm, quick to hunger', 12], ['stone', 'Stoneback', 'A new beast: tough, but its days are shorter', 12]].map(([id, n, say, cost]) => ({ id, n, say, cost }));
  Object.assign(g, { DATA: { GOODS, NODES, LANDS, TOOLS, BUILDS, PLOTS, GIFTS, FOES, JOBS, NAMES, GOALS, KEEP, VALLEY: 15 } });
})(typeof window === 'undefined' ? globalThis : window);
