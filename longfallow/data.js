// Long Fallow: every list, number and word of the game. No rules here (sim.js) and no drawing (art.js).
(function (root) {
  // id: [name, kind, weight kg, trade value, what it does, note]
  // does: food, water, rest, hp, rads, warm (points), sick (chance), stops/heals (wounds), back (what is left over), fresh (hours until it spoils)
  const ITEMS = {
    wood: ['Firewood', 'stuff', .8, 1, 0, 'Burns, or splits into planks.'],
    plank: ['Plank', 'stuff', 1, 3, 0, 'Sawn flat. Holds a roof or a bridge.'],
    scrap: ['Scrap metal', 'stuff', .6, 3, 0, 'Bent, but it can be bent again.'],
    nails: ['Nails', 'stuff', .1, 2, 0, 'Pulled out and hammered straight.'],
    cloth: ['Cloth', 'stuff', .1, 2, 0, 'Curtains, shirts, flags.'],
    rope: ['Rope', 'stuff', .4, 5, 0, 'Strong enough to trust.'],
    wire: ['Wire', 'stuff', .2, 4, 0, 'Copper. Good for snares and radios.'],
    tape: ['Tape', 'stuff', .1, 5, 0, 'Holds most things for a while.'],
    plastic: ['Plastic sheet', 'stuff', .2, 2, 0, 'Keeps rain off, or gathers it.'],
    rubber: ['Rubber', 'stuff', .3, 4, 0, 'Cut from tyres and boots.'],
    leather: ['Leather', 'stuff', .4, 5, 0, 'Hide, scraped and dried.'],
    charcoal: ['Charcoal', 'stuff', .1, 3, 0, 'Cleans water, air and stomachs.'],
    alcohol: ['Spirit', 'stuff', .3, 8, 0, 'For wounds. For fires. Not for thirst.'],
    powder: ['Gunpowder', 'stuff', .1, 8, 0, 'Keep it dry.'],
    herbs: ['Yarrow', 'stuff', .05, 3, 0, 'Stops blood and brings down fever.'],
    seeds: ['Seed potatoes', 'stuff', .3, 9, 0, 'Not to be eaten. Not yet.'],
    fuel: ['Petrol', 'stuff', .8, 10, 0, 'One can. Ten kilometres of road.'],
    cell: ['Battery cell', 'stuff', .1, 6, 0, 'Still has something in it.'],
    bottle: ['Empty bottle', 'stuff', .1, 1, 0, 'Fill it wherever there is water.'],

    beans: ['Tinned beans', 'food', .4, 6, { food: 30 }, 'Best before the winter.'],
    spam: ['Tinned meat', 'food', .4, 9, { food: 40 }, 'The label says "ham type".'],
    crackers: ['Army crackers', 'food', .2, 4, { food: 16, water: -3 }, 'Made to outlast an army. They did.'],
    berries: ['Berries', 'food', .2, 2, { food: 8, water: 5, sick: .03, fresh: 60 }, 'Sharp and cold.'],
    mushroom: ['Mushrooms', 'food', .2, 2, { food: 9, sick: .14, fresh: 60 }, 'You are nearly sure about these.'],
    meat: ['Raw meat', 'food', .5, 5, { food: 18, sick: .5, fresh: 40 }, 'Cook it first.'],
    roast: ['Roast meat', 'food', .4, 8, { food: 38, fresh: 90 }, 'The smell carries a long way.'],
    jerky: ['Dried meat', 'food', .2, 10, { food: 30, water: -4 }, 'Lasts longer than the walk.'],
    fish: ['Raw fish', 'food', .4, 4, { food: 14, sick: .4, fresh: 30 }, 'Eyes still clear.'],
    grilled: ['Grilled fish', 'food', .3, 7, { food: 30, fresh: 70 }, 'Bones and all.'],
    potato: ['Potato', 'food', .3, 4, { food: 14, fresh: 700 }, 'Grown by someone. That is the news.'],
    stew: ['Stew', 'food', .6, 14, { food: 58, water: 12, warm: 14, fresh: 90 }, 'A real meal, in a real bowl.'],
    soup: ['Mushroom soup', 'food', .5, 8, { food: 30, water: 18, warm: 10, fresh: 70 }, 'Boiled long enough to be safe.'],
    honey: ['Honey', 'food', .4, 14, { food: 26, rest: 6 }, 'It never spoils. Nothing else can say that.'],
    chocolate: ['Chocolate', 'food', .1, 12, { food: 14, rest: 10 }, 'White with age and still perfect.'],

    dirty: ['Pond water', 'drink', .6, 1, { water: 30, sick: .35, back: 'bottle' }, 'Boil it before you trust it.'],
    water: ['Clean water', 'drink', .6, 4, { water: 38, back: 'bottle' }, 'Clear all the way down.'],
    tea: ['Yarrow tea', 'drink', .6, 7, { water: 38, warm: 16, sick: 0, heals: 'sick', back: 'bottle' }, 'Settles a bad stomach.'],
    coffee: ['Coffee', 'drink', .1, 14, { rest: 26, water: -4 }, 'Six spoons left in the world.'],

    bandage: ['Bandage', 'care', .1, 7, { hp: 6, stops: 'bleed' }, 'Stops bleeding.'],
    salve: ['Yarrow salve', 'care', .1, 9, { hp: 18 }, 'Smells of summer.'],
    splint: ['Splint', 'care', .4, 7, { stops: 'broken' }, 'Holds a broken bone still.'],
    pills: ['Painkillers', 'care', .05, 11, { hp: 14, rest: 6 }, 'Two left in the strip.'],
    antibiotic: ['Antibiotics', 'care', .05, 24, { hp: 6, stops: 'infect', heals: 'sick' }, 'Clears an infection.'],
    iodine: ['Iodine tablets', 'care', .05, 14, { rads: -28 }, 'Takes some of the grey out of you.'],
    coaltab: ['Charcoal tablets', 'care', .05, 6, { rads: -10, heals: 'sick' }, 'Black tongue, calmer stomach.'],

    matches: ['Matches', 'tool', .05, 3, 0, 'One fire each.'],
    knife: ['Knife', 'tool', .3, 12, 0, 'Cuts rope, meat and arguments.', { dmg: [7, 10], uses: 60 }],
    crowbar: ['Crowbar', 'tool', 1.6, 20, 0, 'Opens what was nailed shut.', { dmg: [8, 12], uses: 40 }],
    torch: ['Torch', 'tool', .4, 14, 0, 'For cellars and tunnels.', { uses: 14 }],
    hatchet: ['Hatchet', 'tool', 1.2, 18, 0, 'Twice the wood in the same hour.', { dmg: [10, 14], uses: 50 }],
    cutters: ['Bolt cutters', 'tool', 2.2, 30, 0, 'For chains and wire fences.', { uses: 12 }],
    toolkit: ['Tool roll', 'tool', 1.5, 34, 0, 'Spanners for bicycles and cars.'],
    pot: ['Cooking pot', 'tool', .8, 10, 0, 'Boils water, makes meals.'],
    rod: ['Fishing rod', 'tool', .5, 12, 0, 'Patience on a stick.', { uses: 14 }],
    snare: ['Snare', 'tool', .2, 6, 0, 'Set it, come back later.', { uses: 4 }],
    pack: ['Big rucksack', 'wear', 1, 26, 0, 'Carry 12 kg more.', { carry: 12 }],
    mask: ['Gas mask', 'wear', .8, 34, 0, 'Works while it has a filter.'],
    filter: ['Mask filter', 'tool', .2, 12, 0, 'Eight hours of clean air.'],
    geiger: ['Dose meter', 'tool', .4, 40, 0, 'Clicks before you feel anything.'],

    coat: ['Wool coat', 'wear', 1.6, 18, 0, 'Somebody loved this coat.', { warm: 6 }],
    boots: ['Good boots', 'wear', 1, 18, 0, 'Dry feet walk faster.', { warm: 2, pace: .08 }],
    cape: ['Rain cape', 'wear', .5, 9, 0, 'Rain and ash run off it.', { dry: 1, warm: 1 }],
    furs: ['Fur coat', 'wear', 2.2, 34, 0, 'Heavy, ugly, wonderful.', { warm: 10 }],
    apron: ['Lead apron', 'wear', 4, 46, 0, 'From an X-ray room. Halves what gets through.', { lead: .5 }],
    vest: ['Plate vest', 'wear', 3, 46, 0, 'Turns a killing blow into a bad one.', { armour: .3 }],

    club: ['Nailed club', 'arm', 1.4, 10, 0, 'Not subtle.', { dmg: [9, 14], uses: 30 }],
    spear: ['Spear', 'arm', 1.6, 14, 0, 'Reaches them before they reach you.', { dmg: [10, 15], uses: 30, reach: 1 }],
    bow: ['Bow', 'arm', .8, 26, 0, 'Quiet, and the arrows come back sometimes.', { shot: [14, 20], ammo: 'arrow', hit: .78 }],
    arrow: ['Arrow', 'ammo', .05, 2, 0, 'Straight enough.'],
    pistol: ['Service pistol', 'arm', .9, 60, 0, 'Loud. Everyone will know.', { shot: [20, 28], ammo: 'round', hit: .82 }],
    round: ['Pistol round', 'ammo', .02, 5, 0, 'Count them twice.'],
    shotgun: ['Farm shotgun', 'arm', 2.6, 70, 0, 'Close up, it settles things.', { shot: [30, 42], ammo: 'shell', hit: .88, near: 1 }],
    shell: ['Shotgun shell', 'ammo', .05, 7, 0, 'Red paper, brass end.'],
    firebomb: ['Fire bottle', 'arm', .7, 14, 0, 'Throw it, then step back. Burns all of them.', { burst: [16, 24] }],

    frame: ['Bicycle frame', 'part', 5, 14, 0, 'A good one, under the rust.'],
    wheel: ['Bicycle wheel', 'part', 1.5, 9, 0, 'Round, mostly.'],
    chain: ['Bicycle chain', 'part', .4, 8, 0, 'Oiled and wrapped in paper.'],
    accu: ['Car battery', 'part', 6, 30, 0, 'Somebody kept it charged.'],
    plugs: ['Spark plugs', 'part', .3, 18, 0, 'A set of four.'],
    tyre: ['Car tyre', 'part', 5, 16, 0, 'It holds air. You checked.'],

    pass: ['Crane Hill pass', 'story', .05, 0, 0, 'A soldier\'s card. It opens the checkpoint.'],
    key14: ['Key, number 14', 'story', .1, 0, 0, 'Heavy, military, never used.'],
    codebook: ['Mara\'s notebook', 'story', .2, 0, 0, 'Her handwriting. The door code of Relay Nine is on the last page.'],
  };

  // id: [output, count, inputs, station, hours, tools that must be there]
  const RECIPES = {
    plank: ['plank', 2, { wood: 2 }, 'hand', .4, ['knife|hatchet']],
    nails: ['nails', 4, { scrap: 1 }, 'bench', .4],
    rope: ['rope', 1, { cloth: 3 }, 'hand', .5],
    knife: ['knife', 1, { scrap: 1, cloth: 1 }, 'hand', .6],
    crowbar: ['crowbar', 1, { scrap: 4 }, 'bench', 1.2],
    torch: ['torch', 1, { cell: 2, wire: 1, scrap: 1 }, 'bench', .7],
    recharge: ['torch', 1, { torch: 1, cell: 1 }, 'hand', .1],
    hatchet: ['hatchet', 1, { scrap: 3, wood: 1, rope: 1 }, 'bench', 1.2],
    cutters: ['cutters', 1, { scrap: 6, rubber: 1, nails: 2 }, 'bench', 2],
    toolkit: ['toolkit', 1, { scrap: 6, leather: 1, wire: 2 }, 'bench', 2.5],
    pot: ['pot', 1, { scrap: 3 }, 'bench', .8],
    rod: ['rod', 1, { wood: 1, wire: 1, nails: 1 }, 'hand', .5],
    snare: ['snare', 1, { wire: 1, wood: 1 }, 'hand', .3],
    matches: ['matches', 3, { wood: 1, powder: 1 }, 'bench', .4],
    boil: ['water', 1, { dirty: 1 }, 'fire', .15, ['pot']],
    sieve: ['water', 1, { dirty: 1, charcoal: 1 }, 'hand', .2],
    tea: ['tea', 1, { water: 1, herbs: 1 }, 'fire', .2, ['pot']],
    roast: ['roast', 1, { meat: 1 }, 'fire', .3],
    grilled: ['grilled', 1, { fish: 1 }, 'fire', .25],
    jerky: ['jerky', 2, { meat: 2 }, 'fire', 1.5, ['knife']],
    soup: ['soup', 1, { mushroom: 2, dirty: 1 }, 'fire', .5, ['pot'], { bottle: 1 }],
    stew: ['stew', 1, { meat: 1, potato: 1, dirty: 1 }, 'fire', .7, ['pot'], { bottle: 1 }],
    charcoal: ['charcoal', 2, { wood: 2 }, 'fire', .8],
    leather: ['leather', 1, { meat: 1, charcoal: 1 }, 'bench', 1.5, ['knife']],
    bandage: ['bandage', 1, { cloth: 2 }, 'hand', .2],
    salve: ['salve', 1, { herbs: 2, alcohol: 1 }, 'hand', .4],
    splint: ['splint', 1, { wood: 1, cloth: 1 }, 'hand', .3],
    coaltab: ['coaltab', 2, { charcoal: 2 }, 'bench', .4],
    filter: ['filter', 1, { charcoal: 2, cloth: 1, tape: 1 }, 'bench', .7],
    mask: ['mask', 1, { rubber: 3, plastic: 1, tape: 2 }, 'bench', 2],
    pack: ['pack', 1, { cloth: 5, leather: 1, rope: 1 }, 'bench', 2],
    coat: ['coat', 1, { cloth: 7, rope: 1 }, 'bench', 2],
    furs: ['furs', 1, { leather: 4, cloth: 2 }, 'bench', 3, ['knife']],
    boots: ['boots', 1, { leather: 2, rubber: 1 }, 'bench', 1.8],
    cape: ['cape', 1, { plastic: 3, tape: 1 }, 'hand', .7],
    vest: ['vest', 1, { scrap: 7, leather: 2, rope: 1 }, 'bench', 3],
    club: ['club', 1, { wood: 1, nails: 4 }, 'hand', .4],
    spear: ['spear', 1, { wood: 2, scrap: 1, rope: 1 }, 'hand', .6],
    bow: ['bow', 1, { wood: 2, rope: 1, leather: 1 }, 'bench', 1.5, ['knife']],
    arrow: ['arrow', 4, { wood: 1, scrap: 1 }, 'hand', .4, ['knife']],
    round: ['round', 3, { powder: 1, scrap: 1 }, 'bench', .6],
    shell: ['shell', 2, { powder: 1, scrap: 1, plastic: 1 }, 'bench', .6],
    firebomb: ['firebomb', 1, { bottle: 1, alcohol: 1, cloth: 1 }, 'hand', .2],
    wheel: ['wheel', 1, { rubber: 2, scrap: 2, wire: 1 }, 'bench', 1.5],
    bike: ['@bike', 1, { frame: 1, wheel: 2, chain: 1 }, 'bench', 2, ['toolkit']],
  };

  // Things built at the farm: [name, what it does, cost, hours, needs first]
  const BUILDS = {
    bench: ['Workbench', 'Make tools, clothes and parts here.', { plank: 4, nails: 4, scrap: 2 }, 2],
    bed: ['Bed', 'Sleep gives a third more rest and mends you faster.', { plank: 3, cloth: 4 }, 1.5],
    stove: ['Iron stove', 'A fire that needs no matches and keeps the house warm.', { scrap: 5, plank: 1 }, 2],
    barrel: ['Rain barrel', 'Gathers four bottles of clean water a day.', { plank: 4, plastic: 3, nails: 2 }, 1.5],
    garden: ['Potato bed', 'Four potatoes every second day.', { seeds: 3, wood: 4, rope: 1 }, 3],
    fence: ['Fence', 'Nothing comes near while you sleep here.', { plank: 6, wire: 3, nails: 6 }, 3],
    mast: ['Radio mast', 'Weather for the next day, and Mara\'s voice a little clearer.', { scrap: 5, wire: 5, cell: 2, rope: 1 }, 3],
  };

  // Tables of what lies in rooms: [item, most, chance]
  const LOOT = {
    kitchen: [['beans', 2, .6], ['crackers', 2, .4], ['bottle', 2, .5], ['matches', 2, .5], ['water', 1, .35], ['pot', 1, .15], ['honey', 1, .1], ['coffee', 1, .08], ['spam', 1, .2]],
    bedroom: [['cloth', 4, .85], ['coat', 1, .1], ['boots', 1, .07], ['cell', 1, .3], ['pills', 1, .2], ['chocolate', 1, .12], ['matches', 1, .3], ['bandage', 1, .2]],
    shed: [['wood', 3, .5], ['scrap', 3, .7], ['nails', 6, .6], ['rope', 1, .45], ['wire', 2, .4], ['plank', 3, .4], ['plastic', 2, .4], ['tape', 1, .3], ['rubber', 1, .3]],
    shop: [['beans', 2, .6], ['spam', 2, .4], ['crackers', 3, .5], ['water', 2, .5], ['cell', 2, .5], ['matches', 3, .5], ['tape', 2, .5], ['chocolate', 1, .3], ['alcohol', 1, .3], ['coffee', 1, .15]],
    clinic: [['bandage', 3, .8], ['pills', 2, .6], ['alcohol', 2, .5], ['antibiotic', 1, .35], ['iodine', 1, .4], ['cloth', 2, .5], ['coaltab', 2, .4]],
    garage: [['scrap', 4, .8], ['rubber', 2, .7], ['fuel', 2, .5], ['wire', 2, .5], ['tape', 1, .4], ['wheel', 1, .3], ['toolkit', 1, .08]],
    office: [['tape', 2, .5], ['cell', 2, .5], ['wire', 2, .5], ['chocolate', 1, .25], ['coffee', 1, .2], ['bottle', 2, .5], ['plastic', 2, .4]],
    army: [['crackers', 3, .6], ['spam', 2, .5], ['round', 6, .6], ['shell', 3, .4], ['powder', 2, .5], ['filter', 2, .5], ['iodine', 2, .45], ['bandage', 2, .5], ['cell', 2, .4], ['fuel', 2, .35]],
    works: [['scrap', 5, .9], ['wire', 3, .6], ['rubber', 2, .5], ['nails', 8, .5], ['rope', 1, .4], ['powder', 1, .3], ['fuel', 1, .4], ['plank', 3, .4], ['charcoal', 2, .3]],
    church: [['cloth', 3, .6], ['matches', 3, .6], ['honey', 1, .25], ['bottle', 2, .5], ['water', 1, .5], ['herbs', 2, .4]],
    farm: [['potato', 3, .6], ['seeds', 2, .4], ['wood', 3, .5], ['rope', 1, .4], ['shell', 2, .25], ['leather', 1, .4], ['plank', 3, .5], ['herbs', 2, .4]],
    cellar: [['beans', 3, .7], ['spam', 2, .5], ['honey', 1, .3], ['potato', 3, .5], ['alcohol', 2, .5], ['water', 2, .5], ['cell', 2, .3], ['shell', 3, .25]],
  };

  // Rooms: [name, table, hours, more]. more: need (tool), sure (always there), foe (who may be inside), risk
  // out: what the open land gives. rad: dose an hour. art: which picture
  const P = (n, x, y, reg, art, text, rooms, more) => ({ n, x, y, reg, art, text, rooms, ...more });
  const PLACES = {
    farm: P('Dunmere Farm', 480, 1575, 1, 'farm', 'Your roof, more or less. The fields have not been turned for ten years.', [
      ['Kitchen', 'kitchen', .5, { sure: { pot: 1, beans: 1, water: 1 } }], ['Mara\'s room', 'bedroom', .5, { sure: { cloth: 3 } }], ['Barn', 'shed', .8, { sure: { plank: 3, scrap: 2, nails: 4 } }]], { out: ['wood', 'water'], home: 1 }),
    village: P('Dunmere', 318, 1492, 1, 'village', 'Nine houses, a pump, a bus that never left.', [
      ['The Averys\' house', 'kitchen', .7], ['Post office', 'office', .6, { sure: { cell: 1 } }], ['Row cottages', 'bedroom', .8, { risk: .2, foe: ['dog'] }], ['Boarded house', 'cellar', 1, { need: 'crowbar', sure: { seeds: 2 } }]], { out: ['water'] }),
    shop: P('Pell\'s Stores', 212, 1385, 1, 'shop', 'The sign still promises fresh bread at seven.', [
      ['Shop floor', 'shop', .7, { sure: { matches: 2 } }], ['Counter', 'office', .4, { sure: { tape: 1 } }], ['Store room', 'shop', .8, { need: 'crowbar', sure: { spam: 2, plastic: 3 } }], ['Flat upstairs', 'bedroom', .7, { risk: .3, foe: ['scav'] }]], {}),
    wood: P('Alder Wood', 705, 1535, 1, 'wood', 'The trees did well out of it. There are more birds than people now.', [
      ['Forester\'s hut', 'shed', .7, { sure: { rope: 1, scrap: 2 } }], ['Hunter\'s hide', 'farm', .6, { risk: .25, foe: ['boar'], sure: { leather: 1 } }]], { out: ['wood', 'forage', 'hunt'] }),
    pond: P('Marl Pond', 632, 1410, 1, 'pond', 'Black water and a jetty. Something is rising under the lilies.', [
      ['Boat shed', 'shed', .7, { sure: { wire: 2, plastic: 1 } }]], { out: ['water', 'fish', 'forage'] }),
    school: P('Harrow School', 402, 1330, 1, 'school', 'Thirty-one coats on thirty-one hooks.', [
      ['Classrooms', 'office', .8, { sure: { cloth: 2 } }], ['Canteen', 'kitchen', .7, { risk: .25, foe: ['rats'] }], ['Workshop', 'works', .9, { sure: { scrap: 3, crowbar: 1 } }], ['Boiler cellar', 'cellar', .9, { need: 'torch', risk: .3, foe: ['rats'], sure: { chain: 1 } }]], {}),
    halt: P('Tidewell Halt', 565, 1262, 1, 'halt', 'A platform in a field. The clock stopped at 6.42.', [
      ['Waiting room', 'bedroom', .5], ['Ticket office', 'office', .5, { sure: { torch: 1 } }], ['Goods shed', 'shed', .9, { sure: { frame: 1 }, risk: .3, foe: ['dog', 'dogs'] }]], {}),
    clinic: P('St Orrin\'s Clinic', 196, 1225, 1, 'clinic', 'Someone wrote WAIT HERE on the wall, and many did.', [
      ['Front desk', 'office', .4], ['Treatment room', 'clinic', .8, { sure: { bandage: 2, antibiotic: 1 } }], ['Medicine store', 'clinic', .7, { need: 'crowbar', sure: { iodine: 2, pills: 1 }, risk: .3, foe: ['scav'] }]], {}),
    garage: P('Cobb\'s Garage', 790, 1300, 1, 'garage', 'One car on the lift, whole except for the parts that matter.', [
      ['Forecourt', 'garage', .5], ['Repair bay', 'garage', .9, { sure: { rubber: 2, toolkit: 1, wheel: 1 } }], ['Cobb\'s office', 'office', .5, { need: 'crowbar', sure: { shell: 3, plugs: 1 } }]], { car: 1 }),
    bridge: P('Long Bridge', 462, 1128, 1, 'bridge', 'The middle span fell in the first spring. The river below is loud and brown.', [
      ['Toll house', 'kitchen', .6, { risk: .3, foe: ['scav'], sure: { rope: 1 } }], ['Army lorry', 'army', .7, { need: 'crowbar' }]], { out: ['water', 'fish'] }),

    town: P('Market Vessel', 505, 985, 2, 'town', 'Smoke from real chimneys. Forty people live here and all of them are looking at you.', [
      ['Empty terrace', 'bedroom', .8], ['Old bakery', 'kitchen', .7], ['Bank vault', 'office', 1.2, { need: 'cutters', sure: { pistol: 1, round: 6 } }]], { out: ['water'], trade: 'market', bench: 1, safe: 1 }),
    hospital: P('Vessel Hospital', 292, 935, 2, 'hospital', 'Six floors. The lights on the fourth are on, and that is worse.', [
      ['Wards', 'clinic', .9, { risk: .3, foe: ['husk'] }], ['Pharmacy', 'clinic', .8, { need: 'crowbar', sure: { antibiotic: 2, iodine: 2 } }], ['X-ray room', 'clinic', .8, { need: 'torch', sure: { apron: 1 }, risk: .5, foe: ['husks'] }], ['Kitchens', 'kitchen', .7]], { rad: .6 }),
    tannery: P('The Tannery', 752, 1025, 2, 'tannery', 'Flags made of coats. The people here take a share of everything on the road.', [
      ['Hide loft', 'works', .8, { risk: .6, foe: ['raider'], sure: { leather: 3 } }], ['Raiders\' store', 'army', 1, { risk: .8, foe: ['raiders'], sure: { shotgun: 1, shell: 4, fuel: 2 } }], ['Chief\'s room', 'cellar', .8, { risk: 1, foe: ['chief'], sure: { accu: 1, vest: 1 } }]], {}),
    brick: P('Vessel Brickworks', 150, 1030, 2, 'brick', 'Two kilns, cold. The clay pits have filled with rain.', [
      ['Kiln house', 'works', .9, { sure: { charcoal: 4 } }], ['Drying sheds', 'shed', .8, { risk: .25, foe: ['dogs'] }], ['Works office', 'office', .5, { sure: { mask: 1 } }]], { out: ['wood', 'water'] }),
    mill: P('Sluice Mill', 330, 792, 2, 'mill', 'The wheel still turns, with nobody to tell it to stop.', [
      ['Grain floor', 'farm', .8, { sure: { seeds: 2, potato: 3 } }], ['Miller\'s house', 'kitchen', .7, { risk: .3, foe: ['scav', 'raider'] }], ['Wheel pit', 'works', .8, { need: 'torch', sure: { tyre: 1 } }]], { out: ['water', 'fish'] }),
    fir: P('Fir Plantation', 838, 868, 2, 'fir', 'Rows, rows, rows. Then a row that somebody has moved.', [
      ['Logging camp', 'shed', .8, { sure: { hatchet: 1 } }], ['Watch tower', 'army', .7, { risk: .35, foe: ['wolf'] }]], { out: ['wood', 'forage', 'hunt'] }),
    allot: P('The Allotments', 625, 858, 2, 'allot', 'Beans on strings. Whoever does this gets up before you do.', [
      ['Tool sheds', 'shed', .7, { sure: { seeds: 1 } }], ['Glass house', 'farm', .7, { sure: { herbs: 3 } }]], { out: ['forage', 'water'] }),
    depot: P('Rail Depot', 712, 722, 2, 'depot', 'Eleven engines nose to tail, waiting for a green light.', [
      ['Engine shed', 'works', .9, { sure: { fuel: 2, plugs: 1 } }], ['Stores', 'garage', .8, { need: 'crowbar', sure: { tyre: 1 }, risk: .3, foe: ['raider'] }], ['Signal box', 'office', .5, { sure: { cell: 2, wire: 2 } }]], {}),
    barracks: P('Crane Hill Barracks', 222, 672, 2, 'barracks', 'The gate is chained from the inside.', [
      ['Guard room', 'army', .7, { sure: { pass: 1 }, risk: .5, foe: ['deserter'] }], ['Armoury', 'army', 1, { need: 'cutters', sure: { round: 8, filter: 2 }, risk: .4, foe: ['deserter'] }], ['Command post', 'office', .8, { need: 'torch', sure: { key14: 1, geiger: 1 } }]], {}),
    check: P('The Checkpoint', 482, 640, 2, 'check', 'NO ENTRY BEYOND THIS LINE. Beyond this line the grass is the wrong colour.', [
      ['Guard huts', 'army', .6, { sure: { filter: 1 } }], ['Queue of cars', 'garage', .9, { sure: { fuel: 2 }, risk: .3, foe: ['husk'] }]], { rad: .4 }),

    kirk: P('Hollow Kirk', 318, 515, 3, 'kirk', 'The roof is gone and the bell is not. Someone rings it when the ash comes.', [
      ['Nave', 'church', .7], ['Crypt', 'cellar', .9, { need: 'torch', risk: .4, foe: ['husks'], sure: { iodine: 1 } }]], { rad: .5, trade: 'kirk', bench: 1, safe: 1, out: ['water'] }),
    sub: P('Substation', 652, 500, 3, 'sub', 'It hums. There is nothing for it to hum with.', [
      ['Switch house', 'works', .8, { sure: { wire: 3, cell: 2 } }], ['Transformer yard', 'works', .9, { need: 'cutters', risk: .4, foe: ['stag'] }]], { rad: 2.5 }),
    orchard: P('Grey Orchard', 492, 392, 3, 'orchard', 'The apples are the size of heads. Nothing eats them.', [
      ['Cider barn', 'cellar', .8, { risk: .5, foe: ['stag', 'husks'] }], ['Pickers\' huts', 'bedroom', .7]], { rad: 2, out: ['wood', 'hunt'] }),
    lake: P('Cooling Lake', 822, 355, 3, 'lake', 'Warm as a bath. The far shore glows a little after dark.', [
      ['Pump house', 'works', .9, { risk: .6, foe: ['hollow'], sure: { fuel: 3 } }], ['Control hut', 'army', .8, { need: 'crowbar', sure: { iodine: 2, filter: 1 } }]], { rad: 6 }),
    bunker: P('Bunker Fourteen', 218, 318, 3, 'bunker', 'A door in a hill, as thick as a bed is long.', [
      ['Living quarters', 'army', .9, { need: 'key14', sure: { spam: 3, codebook: 1 }, risk: .4, foe: ['husks'] }], ['Generator hall', 'works', .9, { need: 'key14', sure: { fuel: 3 } }]], { rad: 1 }),
    relay: P('Relay Nine', 520, 168, 3, 'relay', 'A mast, a hut, a lamp in the window.', [], { rad: .2, safe: 1, end: 1 }),
  };

  // Roads, and what blocks two of them
  const ROADS = [['farm', 'village'], ['farm', 'wood'], ['farm', 'pond'], ['village', 'shop'], ['village', 'school'], ['shop', 'clinic'], ['school', 'clinic'], ['school', 'halt'], ['pond', 'halt'], ['halt', 'garage'], ['wood', 'garage'], ['halt', 'bridge'], ['clinic', 'bridge'],
    ['bridge', 'town', 'bridge'], ['town', 'hospital'], ['town', 'tannery'], ['town', 'allot'], ['hospital', 'brick'], ['hospital', 'mill'], ['allot', 'fir'], ['allot', 'depot'], ['tannery', 'fir'], ['mill', 'barracks'], ['depot', 'check'], ['barracks', 'check'], ['allot', 'check'],
    ['check', 'kirk', 'wire'], ['check', 'sub', 'wire'], ['kirk', 'orchard'], ['sub', 'orchard'], ['sub', 'lake'], ['kirk', 'bunker'], ['orchard', 'relay', 'power'], ['bunker', 'relay', 'power'], ['lake', 'relay', 'power']];
  const GATES = {
    bridge: { at: 'bridge', n: 'Mend the bridge', text: 'The gap is six planks wide.', cost: { plank: 6, rope: 2, nails: 6 }, hours: 3, done: 'You cross on your hands and knees, and then stand up and cross it again, because you can.' },
    wire: { at: 'check', n: 'Open the checkpoint', text: 'The barrier needs a Crane Hill pass. Or bolt cutters and an hour.', any: ['pass', 'cutters'], hours: 1, done: 'The barrier goes up. The needle in the guard hut moves, once, like somebody waking.' },
    power: { at: 'bunker', n: 'Start the generator', text: 'The last fence is alive and its gate is dead. The generator that opens it is here, dry.', cost: { fuel: 4, wire: 2, cell: 2 }, hours: 2, done: 'It shakes the dust off the ceiling and holds. Far off to the north-east, a gate you cannot see swings open.' },
  };

  // Enemies. acts: [verb, least, most, weight, heavy?, warning]. gap: how far off they start
  const FOES = {
    dog: { n: 'Stray dog', kind: 'beast', hp: 20, gap: 1, brave: .35, loot: { meat: 1 }, xp: 6, acts: [['bites', 4, 8, 3, 0, 'It circles, low.'], ['leaps', 9, 14, 2, 1, 'It gathers itself to leap.']] },
    wolf: { n: 'Wolf', kind: 'beast', hp: 34, gap: 1, brave: .25, loot: { meat: 2, leather: 1 }, xp: 10, acts: [['snaps at you', 6, 10, 3, 0, 'It watches your hands.'], ['goes for the throat', 13, 19, 2, 1, 'Its back legs bend.']] },
    boar: { n: 'Boar', kind: 'beast', hp: 38, gap: 2, brave: .2, loot: { meat: 3, leather: 1 }, xp: 10, acts: [['gores you', 6, 11, 2, 0, 'It scrapes the ground.'], ['charges', 14, 20, 2, 1, 'It lowers its head to charge.']] },
    rat: { n: 'Cellar rat', kind: 'beast', hp: 9, gap: 0, brave: .1, loot: {}, xp: 2, sick: .15, acts: [['bites', 2, 5, 3, 0, 'It runs along the wall.']] },
    scav: { n: 'Scavenger', kind: 'man', hp: 28, gap: 1, brave: .45, pay: 8, loot: { cloth: 1, crackers: 1 }, xp: 8, acts: [['swings a pipe', 5, 10, 3, 0, 'They hold the pipe with both hands.'], ['swings hard', 11, 16, 1, 1, 'They draw the pipe right back.'], ['hesitates', 0, 0, 1, 0, 'They look at the door.']] },
    raider: { n: 'Raider', kind: 'man', hp: 40, gap: 1, brave: .2, pay: 18, loot: { spam: 1, cloth: 1, shell: 1 }, xp: 12, acts: [['cuts at you', 7, 12, 3, 0, 'The machete stays low.'], ['chops down', 15, 22, 2, 1, 'The machete goes up over the shoulder.']] },
    gunner: { n: 'Raider with a gun', kind: 'man', hp: 30, gap: 2, brave: .25, pay: 20, far: 1, loot: { round: 3, cloth: 1 }, xp: 14, acts: [['fires', 8, 14, 2, 0, 'The barrel follows you.'], ['aims', 17, 24, 1, 1, 'They breathe out and take aim.'], ['reloads', 0, 0, 2, 0, 'They fumble for a round.']] },
    deserter: { n: 'Deserter', kind: 'man', hp: 44, gap: 2, brave: .25, pay: 20, far: 1, loot: { round: 4, crackers: 1, bandage: 1 }, xp: 14, acts: [['fires a short burst', 8, 13, 2, 0, 'He shifts his boots and lifts the rifle.'], ['takes aim', 16, 23, 1, 1, 'He stops moving altogether.'], ['falls back', 0, 0, 1, 0, 'He looks for cover.']] },
    chief: { n: 'Hanne Coats, the chief', kind: 'man', hp: 78, gap: 1, brave: 0, pay: 0, armour: .15, loot: { chocolate: 2, shell: 3, coffee: 1 }, xp: 35, acts: [['hooks at you', 9, 14, 3, 0, 'She lets the hook swing.'], ['brings the hook down', 19, 27, 2, 1, 'She plants her feet. The hook goes up.'], ['laughs', 0, 0, 1, 0, 'She is enjoying this.']] },
    husk: { n: 'Husk', kind: 'grey', hp: 36, gap: 1, brave: 0, rad: 3, loot: { cloth: 1 }, xp: 11, acts: [['claws', 6, 11, 3, 0, 'It turns its face towards your breathing.'], ['falls on you', 13, 18, 2, 1, 'It opens its arms.']] },
    stag: { n: 'Bark stag', kind: 'grey', hp: 56, gap: 2, brave: .1, rad: 2, loot: { meat: 3, leather: 2 }, xp: 18, acts: [['rakes with its horns', 8, 13, 2, 0, 'Bark cracks along its neck.'], ['charges', 18, 25, 2, 1, 'It lowers a whole tree of horns.']] },
    hollow: { n: 'The Hollow', kind: 'grey', hp: 90, gap: 1, brave: 0, rad: 5, loot: { leather: 2, iodine: 1 }, xp: 35, acts: [['reaches', 9, 14, 3, 0, 'Steam comes out of its ribs.'], ['folds over you', 20, 28, 2, 1, 'It stands up. It keeps standing up.'], ['breathes', 0, 0, 1, 0, 'It is breathing in. The meter screams.']] },
  };
  const GROUPS = { dogs: ['dog', 'dog'], rats: ['rat', 'rat', 'rat'], raiders: ['raider', 'gunner'], husks: ['husk', 'husk'], wolves: ['wolf', 'wolf'] };
  // Who walks the roads: by part of the land, day and night
  const ROADFOES = { 1: { day: ['dog', 'scav', 'boar'], night: ['dogs', 'wolf', 'scav'] }, 2: { day: ['raider', 'scav', 'dogs', 'gunner'], night: ['wolves', 'raiders', 'husk'] }, 3: { day: ['husk', 'stag', 'deserter'], night: ['husks', 'stag', 'husk'] } };

  const WEATHER = { // [name, temperature, chance weight by part of the land, wet, dose an hour]
    clear: ['Clear', 2, [5, 4, 3], 0, 0], cloud: ['Cloud', 0, [4, 4, 3], 0, 0], rain: ['Rain', -3, [3, 3, 1], 1, 0], fog: ['Fog', -1, [2, 2, 2], 0, 0], snow: ['Late snow', -8, [1, 1, 1], 1, 0], ash: ['Ash fall', -2, [0, 1, 4], 0, 2.2],
  };

  const PERKS = {
    stride: ['Long stride', 'Walk 15% faster.'], mule: ['Mule', 'Carry 8 kg more.'], forager: ['Forager', 'One more of everything the land gives.'], aim: ['Steady hands', 'Shots hit 12% more often.'],
    gut: ['Iron stomach', 'Half the chance of falling sick.'], light: ['Light sleeper', 'Never surprised in your sleep.'], tinker: ['Tinkerer', 'One time in four, making something returns a part.'], scrounge: ['Scrounger', 'Find more in every room.'],
    medic: ['Field medic', 'Medicine heals half as much again.'], quiet: ['Quiet feet', 'Hiding works 20% more often.'], thick: ['Thick skin', 'Take 15% less from every blow.'], thrift: ['Small eater', 'Hunger grows 20% slower.'],
  };

  const MARKETS = {
    market: { n: 'Ottoline\'s stall', who: 'Ottoline weighs everything twice, you included.', stock: { water: 4, beans: 3, potato: 5, bandage: 3, matches: 5, cell: 3, rope: 2, nails: 8, fuel: 3, arrow: 8, shell: 3, round: 4, filter: 2, wheel: 1, tyre: 1, accu: 1, plugs: 1, antibiotic: 1, coat: 1, tape: 2, wire: 2, cutters: 1, torch: 1 } },
    kirk: { n: 'Brother Tamsin', who: 'Tamsin rings the bell, keeps bees in the pulpit and does not ask for much.', stock: { honey: 3, water: 5, iodine: 3, coaltab: 4, filter: 3, tea: 2, cape: 1, matches: 3, fuel: 3, bandage: 2, tyre: 1 } },
  };

  // Story scenes at places: shown once, on arrival, or when `item` is found. {who, lines}
  const SCENES = {
    start: { art: 'farm', title: 'Dunmere Farm', lines: ['Ten years since the grey winter. Four since you last heard another voice in this house.', 'Tonight the kitchen radio, which has no batteries you remember putting in, says your name.', '"This is Mara. The ground is ready. I am at the end of the road, north, where the mast is. Bring what you can carry."', 'Your sister walked out of that door in the second spring. You buried her coat, because there was nothing else to bury.', 'She says it again. Then she reads out numbers until the light comes.'] },
    school: { art: 'school', title: 'Hook twenty-two', lines: ['Mara taught here for one winter. Her name is on the blackboard, and under it a sum with the answer wrong.', 'You check it twice. She was never wrong at sums. It is not a sum. It is a wavelength.', 'You turn the dial on the little receiver. Her voice comes up out of the hiss as if she had been waiting with her mouth open.'], xp: 15 },
    bridge: { art: 'bridge', title: 'The gap', lines: ['On the last whole plank somebody has cut words with a knife. M WENT NORTH. MIND THE GAP.', 'It is her joke. It is ten years old and you laugh at it anyway, alone, over a river.'], xp: 10 },
    town: { art: 'town', title: 'Forty people', lines: ['A woman with a scale stops you at the pump. "You have her chin," she says. "The one with the seeds."', '"She came through with a handcart. Sacks and sacks. We asked for one and she cried, and gave us two."', '"That is what we eat." She points at the potatoes on her stall. "So you can use my bench. After that you pay like anyone."'], xp: 20 },
    hospital: { art: 'hospital', title: 'Fourth floor', lines: ['Under the lamp that should not be lit there is a bed, made, and a chart. Name: M. Dose: too much. Age of child: two.', 'You read the last line again. Mara had no child.'], xp: 15 },
    barracks: { art: 'barracks', title: 'What the soldiers wrote', lines: ['The duty book ends in the second spring. "Woman at gate with infant found on road. Asks for the relay station. Asks for the SEED. Told her nobody goes to Nine."', 'And below, in another hand: "Went with her to the wire. Gave her the good lamp."'], xp: 15 },
    check: { art: 'check', title: 'The line', lines: ['The message changes here. Twelve nights you have listened, and it was the same breath in the same place every time. A tape, you thought. A tape, and you had made your peace with it.', 'Tonight she coughs. Then she says: "Sorry." And begins again.', 'Tapes do not say sorry.'], xp: 20 },
    kirk: { art: 'kirk', title: 'The bell', lines: ['"She sat where you sit," says Tamsin. "Grey as the wall. The little one ate all my honey."', '"I told her the ground up there is clean. The wind goes round it. Nobody believes me. She did."', '"That was eight years back. I ring when the ash comes, so they will know to shut the window."'], xp: 20 },
    bunker: { art: 'bunker', title: 'Notebook', item: 'codebook', lines: ['Her handwriting, getting smaller. Rows, dates, weights of seed. "Rest the land ten years and the grey goes down below the roots. Long fallow, Dad called it. Ten years. I will not see ten."', '"So I am teaching W. the message. She has my voice nearly right. If somebody comes from home they will come for my voice."', 'On the last page there are four numbers, and your name.'], xp: 30 },
    relay: { art: 'relay', title: 'Relay Nine', lines: ['A girl opens the door before you knock. Eleven, twelve. She has the good lamp in her hand and your sister\'s coat to her knees.', '"This is Mara," she says, in Mara\'s voice, and then in a much smaller one: "I\'m Wren. She said you\'d be slow."', 'There is a grave behind the hut with beans growing up the marker. Two winters old. Every night since, the girl has sat down and called you.', 'Behind her, shelf on shelf to the ceiling, dry and numbered: wheat, barley, beans, flax, apple. Everything that used to grow at home.', '"She said the ten years is up," says Wren. "She said you would know what to do. Do you?"'], xp: 0, end: 1 },
  };
  const ENDINGS = {
    home: { t: 'Take the seed and Wren home', title: 'Broken ground', lines: ['It takes nineteen days with the cart. People come out to the road to see what it is, and some of them pick up a handle.', 'In April you put the first plough into Dunmere field in ten years. The meter lies in the grass and says nothing at all.', 'Wren reads the names off the sacks in her own voice. It is a good voice. You had not heard it until now.'] },
    stay: { t: 'Stay, and keep calling', title: 'The voice at the end of the road', lines: ['There is room for two at the microphone. You say what is ready, and where, and how deep to plant it.', 'In May a man comes with a wheelbarrow. In June there are eleven of them, and Tamsin, with a hive.', 'At night Wren does the numbers. When she gets tired you do them, and nobody listening can tell which of you is Mara.'] },
    open: { t: 'Leave the door open and tell everyone', title: 'Everyone\'s seed', lines: ['You read the four numbers of the door out on every wavelength there is, twice, slowly.', 'Some who come are the wrong sort. More are not. By autumn there is wheat at the Allotments and barley behind the Tannery.', 'You never do find out who planted the row of apples along the Long Bridge road. You have a guess. She is twelve, and says it was not her.'] },
  };

  // Things that happen on the road. opts: [words, needs, result, or two results with a chance]
  // result: give, take, food.. (points), hours, foe, say, xp, wound, flag
  const EVENTS = {
    cart: { art: 'road', text: 'A handcart in the ditch, wheels up. The owner is under it and has been for years.', opts: [['Search it (30 min)', 0, { hours: .5, give: { beans: 1, cloth: 2, rope: 1 }, say: 'You take what they were bringing, and set the cart upright.' }], ['Walk on', 0, { say: 'You touch your hat and go by.' }]] },
    boy: { art: 'road', reg: [1, 2], text: 'A boy of about nine is sitting on a milestone. He says he is not hungry, before you have asked.', opts: [['Give him a meal', { any: ['beans', 'spam', 'crackers', 'potato', 'roast', 'jerky'] }, { xp: 18, give: { chain: 0, cell: 2 }, flag: 'boy', say: 'He eats it all and gives you two battery cells from his sock. "My aunt is Ottoline," he says. "I will tell her."' }], ['Tell him the way to Market Vessel', 0, { xp: 5, say: 'He nods as if he were the one giving directions.' }]] },
    well: { art: 'road', text: 'A well with a new rope. Someone looks after this one.', opts: [['Drink and fill your bottles', 0, { water: 40, fill: 3, say: 'Cold enough to hurt. You coil the rope the way you found it.' }], ['Leave it alone', 0, { say: 'You have been fooled by wells before.' }]] },
    bees: { art: 'road', reg: [1, 2], text: 'A hollow oak, humming.', opts: [['Smoke them out', { matches: 1 }, { give: { honey: 2 }, hours: .5, say: 'Two combs. Three stings. A fair price.' }], ['Put your arm in', 0, [.5, { give: { honey: 1 }, hp: -6, say: 'One comb and an arm like a bolster.' }, { hp: -12, say: 'No honey. A great deal of bee.' }]], ['Let them work', 0, { say: 'Somebody should be getting on with things.' }]] },
    plane: { art: 'road', reg: [2, 3], text: 'The tail of an aeroplane stands in a field like a church.', opts: [['Climb in with the crowbar', { tool: 'crowbar' }, { hours: 1, give: { scrap: 4, wire: 3, plastic: 2 }, xp: 6, say: 'Seat after seat. You take metal, and leave the rest of it be.' }], ['Look round the outside', 0, { hours: .3, give: { scrap: 2 }, say: 'Two good pieces of wing.' }], ['Go round it', 0, { say: 'You do not count the windows.' }]] },
    tollmen: { art: 'road', reg: [2], text: 'A rope across the road and two raiders behind it. "Road\'s closed," says one. "Unless you\'ve got lunch."', opts: [['Pay with food', { any: ['spam', 'beans', 'roast', 'jerky', 'stew', 'honey'] }, { say: 'They lift the rope and wish you a good day. It is a strange country.' }], ['Talk your way past', 0, [.45, { xp: 12, say: 'You explain, at length, about your feet. They let you through to make it stop.' }, { foe: 'raiders', say: 'They have heard better.' }]], ['Go round through the ditch (1 h)', 0, { hours: 1, warm: -14, say: 'Wet to the waist, and nobody the wiser.' }]] },
    fever: { art: 'road', reg: [1, 2], text: 'A man leans on a gate, shaking. "Don\'t come close. Have you anything for a fever?"', opts: [['Give him antibiotics', { antibiotic: 1 }, { xp: 30, give: { filter: 2, iodine: 2, fuel: 1 }, say: 'He makes you take his pack. "I was going to carry it to the grave anyway."' }], ['Give him yarrow', { herbs: 1 }, { xp: 14, give: { shell: 2 }, say: 'He chews it and swears at the taste, which is a good sign.' }], ['Keep to the far side', 0, { say: 'He lifts one hand as you pass. You lift one back.' }]] },
    bus: { art: 'road', text: 'A school bus on its side. Something inside is moving about.', opts: [['Look in', 0, [.55, { give: { cloth: 3, chocolate: 1 }, xp: 4, say: 'A fox, who leaves by the other window. It was sleeping on coats.' }, { foe: 'dogs', say: 'Not a fox.' }]], ['Keep walking', 0, { say: 'Whatever it is, it lives there now.' }]] },
    mines: { art: 'road', reg: [2, 3], text: 'Small neat signs with a skull on them, all along the verge. The road ahead has been dug up and put back.', opts: [['Follow the old footprints', 0, [.75, { xp: 10, say: 'You put your feet where someone else\'s feet did not explode.' }, { hp: -26, wound: 'broken', say: 'The footprints stop. So, for a moment, does everything.' }]], ['Go the long way (2 h)', 0, { hours: 2, say: 'Two hours of brambles, and both your legs.' }]] },
    rainbow: { art: 'road', text: 'The rain stops all at once and the whole valley steams. For a minute it is only a valley.', opts: [['Sit down for a while (30 min)', 0, { hours: .5, rest: 12, xp: 5, say: 'You eat nothing, do nothing and feel better than you have since autumn.' }], ['Keep moving', 0, { say: 'You look back twice.' }]] },
    radio: { art: 'road', night: 1, text: 'The receiver wakes in your pocket. Mara, very faint: "...the ground is ready..." and behind her, somebody small, humming.', opts: [['Stand still and listen (30 min)', 0, { hours: .5, xp: 12, say: 'The humming has a tune. You used to sing it to her, not the other way about.' }], ['Save the battery', 0, { say: 'You close your hand round it. It hums on for a bit in there.' }]] },
    ashdog: { art: 'road', reg: [2, 3], text: 'An old dog, grey at the mouth, is walking the same way as you. It keeps ten steps off.', opts: [['Throw it some meat', { any: ['meat', 'roast', 'jerky', 'spam'] }, { xp: 14, rest: 10, flag: 'dog', say: 'It walks ten steps off all day, and lies across the door all night. In the morning it has gone home, wherever that is.' }], ['Shout at it', 0, { say: 'It sits down in the road and watches you get smaller.' }]] },
    tank: { art: 'road', reg: [2, 3], text: 'A tank with a birch tree growing out of the hatch.', opts: [['Drain what is left in it (1 h)', 0, [.7, { hours: 1, give: { fuel: 2 }, say: 'Two cans, brown as tea. It will burn.' }, { hours: 1, give: { fuel: 1 }, rads: 8, say: 'One can. The hull is hotter than the day is.' }]], ['Leave it to the tree', 0, { say: 'The tree seems to have the better argument.' }]] },
    pedlar: { art: 'road', reg: [1, 2], text: 'A pedlar with a pram full of tins. "One of these for two of anything that burns," she says.', opts: [['Two firewood for a tin', { wood: 2 }, { give: { beans: 1 }, say: 'She knocks on the wood, listens, and hands over the beans.' }], ['A coil of wire for tinned meat', { wire: 1 }, { give: { spam: 1 }, say: '"For my aerial," she says. "There\'s a lovely programme on at night. A girl reads numbers."' }], ['Not today', 0, { say: 'The pram squeaks away south.' }]] },
  };

  const NEEDS = { food: 'Food', water: 'Water', rest: 'Rest', warm: 'Warmth' };
  const WOUNDS = { bleed: ['Bleeding', 'Loses health every hour. A bandage stops it.'], broken: ['Broken bone', 'You move at half pace. A splint holds it.'], infect: ['Infection', 'Gets worse every hour. Needs antibiotics.'], sick: ['Stomach sickness', 'Drains food and water. Passes in a day; yarrow tea or charcoal helps.'] };
  const API = { ITEMS, RECIPES, BUILDS, LOOT, PLACES, ROADS, GATES, FOES, GROUPS, ROADFOES, WEATHER, PERKS, MARKETS, SCENES, ENDINGS, EVENTS, NEEDS, WOUNDS, KM: .082 };
  if (typeof module !== 'undefined') module.exports = API; else root.Data = API;
})(this);
