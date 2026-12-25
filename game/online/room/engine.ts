// @ts-nocheck
// Written by ../build.sh from ../../engine.js. Do not edit.
const module: any = { exports: {} };
// Dreadlings rules and AI. No DOM and no graphics here, so `node --test` can run it.
// The whole match is one plain JSON object. Every action changes it and returns a
// list of events, which the 3D scene plays back.
(function (root) {
  'use strict';

  // fam 'machine' or 'undead': cannot be poisoned.
  // ab: ability id. text: what the card says.
  const CREATURES = {
    ticktock: { name: 'Tick-Tock', cost: 1, hp: 270, atk: 125, mv: 2, rng: 1, ab: 'boom', fam: 'ghost', fear: 'Being late', text: 'Blows up when smashed: 160 to everything next to it.' },
    sock: { name: 'Odd Sock', cost: 2, hp: 430, atk: 155, mv: 3, rng: 1, ab: '', fear: 'Laundry day', text: 'No tricks. Just quick.' },
    crumb: { name: 'Crumb', cost: 2, hp: 460, atk: 130, mv: 2, rng: 1, ab: 'poison', fear: 'The back of the fridge', text: 'Poisons: 70 damage a turn for 3 turns.' },
    brolly: { name: 'Brolly', cost: 3, hp: 440, atk: 210, mv: 3, rng: 1, ab: 'fly', fear: 'Bats', text: 'Flies over furniture and pits.' },
    peeper: { name: 'Peeper', cost: 3, hp: 370, atk: 190, mv: 1, rng: 3, ab: '', fear: 'Being watched', text: 'Shoots 3 hexes in a clear line.' },
    prickle: { name: 'Aunt Prickle', cost: 3, hp: 990, atk: 200, mv: 1, rng: 1, ab: 'thorns', fear: 'Hugs', text: 'Thorns: melee attackers take 90.' },
    waxy: { name: 'Waxwick', cost: 3, hp: 530, atk: 135, mv: 2, rng: 2, ab: 'heal', fear: 'The dark', text: 'Each turn, heals friends next to it by 110.' },
    molar: { name: 'Dr. Molar', cost: 4, hp: 1230, atk: 235, mv: 1, rng: 1, ab: '', fear: 'The dentist', text: 'A wall with a drill.' },
    jack: { name: 'Jackpop', cost: 4, hp: 360, atk: 165, mv: 1, rng: 3, ab: 'lob', fam: 'ghost', fear: 'Surprises', text: 'Lobs bombs over furniture. Half damage around the target.' },
    hoover: { name: 'Hoovermaw', cost: 4, hp: 590, atk: 165, mv: 2, rng: 1, ab: 'shove', fam: 'ghost', fear: 'Loud noises', text: 'Shoves its target back. If it can\u2019t move, 100 extra.' },
    needle: { name: 'Nurse Nip', cost: 5, hp: 470, atk: 215, mv: 3, rng: 1, ab: 'drain', fly: 1, fear: 'Injections', text: 'Flies. Heals itself by half the damage it deals.' },
    chill: { name: 'Chillbert', cost: 5, hp: 770, atk: 165, mv: 1, rng: 2, ab: 'freeze', cd: 2, fam: 'ghost', fear: 'Midnight snacks', text: 'Freezes: the target loses its next turn.' },
    tub: { name: 'The Plughole', cost: 6, hp: 1170, atk: 305, mv: 1, rng: 1, ab: 'sweep', cd: 1, fear: 'Bath time', text: 'Hits every enemy next to it at once.' },
    ted: { name: 'Big Ted', cost: 7, hp: 1400, atk: 320, mv: 1, rng: 1, ab: 'dash', cd: 2, trick: 'Teddy rush', fear: 'Old toys', text: 'Rushes at a creature up to 3 hexes away in a straight line and hits it. That ends his turn.' },
    moth: { name: 'Mothilda', cost: 1, hp: 270, atk: 115, mv: 3, rng: 1, ab: 'fly', fear: 'Things that flutter', text: 'Flies over furniture and pits.' },
    knit: { name: 'Knit Wit', cost: 2, hp: 450, atk: 135, mv: 2, rng: 1, ab: 'tough', fear: 'Loose threads', text: 'Padded: every attack on it does 40 less.' },
    pins: { name: 'Pip Cushion', cost: 2, hp: 410, atk: 160, mv: 2, rng: 2, ab: '', fear: 'Needles in the carpet', text: 'Throws its own pins 2 hexes.' },
    web: { name: 'Webster', cost: 3, hp: 530, atk: 165, mv: 2, rng: 2, ab: 'snare', cd: 1, fear: 'Spiders', text: 'Snares: the target can\u2019t move on its next turn.' },
    ringer: { name: 'Dial M', cost: 4, hp: 540, atk: 175, mv: 1, rng: 3, ab: 'pull', cd: 1, fam: 'ghost', fear: 'Calls after midnight', text: 'Pulls its target one hex closer.' },
    plug: { name: 'Zapkins', cost: 4, hp: 510, atk: 190, mv: 2, rng: 2, ab: 'chain', cd: 1, fam: 'ghost', fear: 'Bare wires', text: 'The shock jumps to one more enemy beside the target for half damage.' },
    snip: { name: 'Snippy', cost: 4, hp: 530, atk: 210, mv: 3, rng: 1, ab: 'finish', fear: 'Sharp corners', text: 'Does 150 extra to anyone below half health.' },
    nell: { name: 'Cracked Nell', cost: 5, hp: 710, atk: 180, mv: 2, rng: 1, ab: 'reflect', fear: 'Your own reflection', text: 'Throws back a third of the damage from every attack, at any distance.' },
    manor: { name: 'Moth Manor', cost: 6, hp: 1060, atk: 300, mv: 1, rng: 1, ab: 'hatch', fear: 'Open wardrobe doors', text: 'When smashed, a Mothilda flutters out.' },
    bed: { name: 'The Underbed', cost: 8, hp: 1570, atk: 405, mv: 1, rng: 1, ab: 'gobble', fear: 'Dangling a foot', text: 'Swallows what it smashes and heals 400.' },
    rat: { name: 'Squeakers', cost: 1, hp: 290, atk: 130, mv: 3, rng: 1, ab: '', fam: 'machine', fear: 'Mice in the walls', text: 'Wound up tight. Nothing runs faster.' },
    sprout: { name: 'Brussel', cost: 2, hp: 480, atk: 125, mv: 2, rng: 1, ab: 'grow', fear: 'Eating your greens', text: 'Gains 20 attack at the start of each turn, five times.' },
    sheet: { name: 'Dusty', cost: 3, hp: 390, atk: 175, mv: 2, rng: 1, ab: 'dodge', fam: 'ghost', fear: 'Ghosts', text: 'The first attack on it goes straight through and does nothing.' },
    doll: { name: 'Patience', cost: 3, hp: 610, atk: 135, mv: 2, rng: 1, ab: 'rage', fear: 'Dolls that blink', text: 'The more she is hurt, the harder she hits: up to 140 extra.' },
    cuckoo: { name: 'Cuckoo Klaus', cost: 4, hp: 470, atk: 135, mv: 1, rng: 3, ab: 'twice', fam: 'ghost', fear: 'Waking at three', text: 'Strikes twice. The second peck does half.' },
    toast: { name: 'Toastmonger', cost: 4, hp: 710, atk: 190, mv: 1, rng: 2, ab: 'burn', cd: 2, fam: 'ghost', fear: 'Leaving something on', text: 'Sets targets on fire: 70 damage a turn for 3 turns. Ghosts and machines burn too.' },
    bin: { name: 'Binjamin', cost: 5, hp: 1160, atk: 225, mv: 1, rng: 1, ab: 'guard', fear: 'What moves in the bins', text: 'Friends next to it take 60 less from attacks.' },
    piano: { name: 'Grand Slammer', cost: 7, hp: 1280, atk: 340, mv: 1, rng: 1, ab: 'quake', cd: 1, fam: 'ghost', fear: 'Piano lessons', text: 'Slams down: half damage to every enemy around the target.' },
    dust: { name: 'Dustin', cost: 1, hp: 250, atk: 140, mv: 3, rng: 1, ab: 'sneak', fear: 'Under the sofa', text: 'Too small to aim at. Only creatures next to it can attack it.' },
    fish: { name: 'Goldie Gone', cost: 2, hp: 380, atk: 135, mv: 2, rng: 1, ab: 'undead', fam: 'undead', fear: 'Pets that come back', text: 'The first time it is smashed, it gets up again with 40% health.' },
    kettle: { name: 'Miss Piper', cost: 3, hp: 500, atk: 185, mv: 1, rng: 2, ab: 'pierce', fam: 'ghost', fear: 'Screaming kettles', text: 'Her steam goes right through and hits the enemy behind as well.' },
    coat: { name: 'Mister Hook', cost: 4, hp: 550, atk: 175, mv: 2, rng: 1, ab: 'ambush', fear: 'The shape by the door', text: 'Lies in wait: his first attack does 200 extra damage.' },
    tv: { name: 'Static Stan', cost: 5, hp: 600, atk: 155, mv: 1, rng: 3, ab: 'weaken', cd: 1, fam: 'ghost', fear: 'Dead channels', text: 'Each hit takes 60 off the target\u2019s attack for good, down to 40.' },
    hat: { name: 'Abra Cadaver', cost: 5, hp: 550, atk: 175, mv: 2, rng: 3, ab: 'swap', cd: 1, fear: 'Magicians', text: 'Swaps places with whoever it hits.' },
    snow: { name: 'Flurry', cost: 6, hp: 1280, atk: 255, mv: 1, rng: 1, ab: 'storm', cd: 1, fear: 'Being snowed in', text: 'At the start of each turn, enemies within 2 hexes take 60 damage.' },
    washer: { name: 'Spin Cyclone', cost: 7, hp: 1460, atk: 340, mv: 1, rng: 1, ab: 'fling', cd: 1, fam: 'ghost', fear: 'The spin cycle', text: 'Flings every enemy next to it one hex away. The others take half damage.' },
    tin: { name: 'Rusty', cost: 1, hp: 360, atk: 115, mv: 2, rng: 1, ab: 'tough', fam: 'machine', fear: 'Toys that start by themselves', text: 'Plated: every attack on it does 40 less.' },
    gloop: { name: 'Gulp', cost: 1, hp: 300, atk: 130, mv: 2, rng: 2, ab: '', fear: 'What is in the drain', text: 'Spits 2 hexes in a clear line.' },
    fang: { name: 'Old Gnashers', cost: 1, hp: 250, atk: 125, mv: 3, rng: 1, ab: 'vamp', fam: 'undead', fear: 'Grandpa\u2019s teeth in a glass', text: 'Heals itself by all the damage it deals.' },
    cat: { name: 'Catastrophe', cost: 1, hp: 180, atk: 100, mv: 3, rng: 1, ab: 'dodge', trick: 'Nine lives', fear: 'Eyes at the end of the bed', text: 'The first attack on it misses.' },
    scrap: { name: 'Little Scraps', cost: 2, hp: 420, atk: 120, mv: 2, rng: 1, ab: 'grave', fam: 'machine', trick: 'Finders keepers', fear: 'Being left behind', text: 'Collects the bits. Gains 40 attack each time anything is smashed, six times.' },
    slime: { name: 'Wobbles', cost: 2, hp: 480, atk: 125, mv: 2, rng: 1, ab: 'vamp', trick: 'Slurp', fear: 'Something wet in the bed', text: 'Heals itself by all the damage it deals.' },
    kite: { name: 'Kite Wyrm', cost: 5, hp: 540, atk: 190, mv: 3, rng: 2, ab: 'scorch', cd: 2, fly: 1, trick: 'Dragon fire', fear: 'Letting go of the string', text: 'Flies. Its fire burns on the hex for 1 turn: 100 damage to whoever stands there.' },
    pilot: { name: 'Pilot Light', cost: 2, hp: 410, atk: 125, mv: 2, rng: 2, ab: 'burn', cd: 2, trick: 'Little flame', fear: 'The boiler at night', text: 'Sets targets on fire: 70 damage a turn for 3 turns.' },
    icicle: { name: 'Icicle Drake', cost: 6, hp: 760, atk: 185, mv: 1, rng: 2, ab: 'freeze', cd: 2, trick: 'Cold breath', fear: 'Teeth on the gutter', text: 'Freezes: the target loses its next turn.' },
    rattle: { name: 'Rattlewing', cost: 7, hp: 700, atk: 205, mv: 2, rng: 1, ab: 'lay', fam: 'undead', trick: 'Bone call', fear: 'Dragons under the hill', text: 'An enemy it smashes becomes a bone egg. A little skeleton dragon hatches from it 2 turns later.' },
    penny: { name: 'Pennywyrm', cost: 8, hp: 940, atk: 235, mv: 2, rng: 1, ab: 'sweep', cd: 1, fly: 1, trick: 'Golden tail', fear: 'Losing your savings', text: 'Flies. Hits every enemy next to it at once.' },
    spork: { name: 'Sir Spork', cost: 2, hp: 440, atk: 130, mv: 2, rng: 1, ab: 'tough', trick: 'Tin plate', fear: 'Finishing your dinner', text: 'Every attack on it does 40 less.' },
    check: { name: 'Checkmate', cost: 4, hp: 620, atk: 190, mv: 2, rng: 1, ab: 'charge', trick: 'Knight\u2019s jump', fear: 'Losing the game', text: 'Charges: 40 extra damage for every hex moved this turn.' },
    queen: { name: 'Queen of Spite', cost: 5, hp: 630, atk: 170, mv: 1, rng: 3, ab: 'weaken', cd: 1, trick: 'Off with it', fear: 'Being told off', text: 'Each hit takes 60 off the target\u2019s attack for good, down to 40.' },
    joker: { name: 'Last Joker', cost: 3, hp: 390, atk: 145, mv: 2, rng: 3, ab: 'swap', cd: 1, trick: 'Switched cards', fear: 'Never being it', text: 'Swaps places with whoever it hits.' },
    hush: { name: 'Professor Hush', cost: 5, hp: 580, atk: 185, mv: 1, rng: 3, ab: 'chain', cd: 1, trick: 'Jumping spell', fear: 'Reading past bedtime', text: 'The spell jumps to one more enemy beside the target for half damage.' },
    witch: { name: 'Broom Hilda', cost: 3, hp: 440, atk: 150, mv: 3, rng: 1, ab: 'poison', fly: 1, trick: 'Bad brew', fear: 'The house at the end of the road', text: 'Flies. Poisons: 70 damage a turn for 3 turns.' },
    wick: { name: 'Wanda Wick', cost: 3, hp: 420, atk: 150, mv: 2, rng: 2, ab: 'burn', cd: 2, trick: 'First spell', fear: 'Playing with matches', text: 'Sets targets on fire: 70 damage a turn for 3 turns.' },
    block: { name: 'Blockhead', cost: 5, hp: 1370, atk: 245, mv: 1, rng: 1, ab: 'guard', trick: 'Stand behind me', fear: 'Stepping on toys', text: 'Friends next to it take 60 less from attacks.' },
    mo: { name: 'One-Eye Mo', cost: 6, hp: 1350, atk: 320, mv: 1, rng: 1, ab: 'quake', cd: 1, trick: 'Club slam', fear: 'Giants on the roof', text: 'Half damage to every enemy around the target.' },
    bull: { name: 'Bullybull', cost: 4, hp: 600, atk: 165, mv: 2, rng: 1, ab: 'shove', trick: 'Head down', fear: 'The school yard', text: 'Shoves its target back. If it can\u2019t move, 100 extra.' },
    owl: { name: 'Screech', cost: 3, hp: 420, atk: 140, mv: 3, rng: 1, ab: 'twice', fly: 1, trick: 'Two claws', fear: 'Noises in the tree', text: 'Flies. Strikes twice. The second does half.' },
    sphinx: { name: 'Riddle Mittens', cost: 5, hp: 1170, atk: 280, mv: 1, rng: 1, ab: 'reflect', trick: 'Wrong answer', fear: 'Questions in class', text: 'Throws back a third of the damage from every attack, at any distance.' },
    scarab: { name: 'Pocket Scarab', cost: 2, hp: 430, atk: 130, mv: 2, rng: 1, ab: 'thorns', trick: 'Spiky shell', fear: 'Bugs in your shoes', text: 'Melee attackers take 90.' },
    squid: { name: 'Sink Squid', cost: 4, hp: 730, atk: 215, mv: 1, rng: 2, ab: 'snare', cd: 1, trick: 'Long arms', fear: 'Pulling the plug', text: 'The target can\u2019t move on its next turn.' },
    shark: { name: 'Tub Shark', cost: 3, hp: 510, atk: 165, mv: 2, rng: 1, ab: 'finish', trick: 'Smells fear', fear: 'The deep end', text: 'Does 150 extra to anyone below half health.' },
    mimic: { name: 'Toy Box Tina', cost: 4, hp: 940, atk: 255, mv: 1, rng: 1, ab: 'gobble', trick: 'Lid shut', fear: 'Tidying up', text: 'Swallows what it smashes and heals 400.' },
    gourd: { name: 'Old Gourdon', cost: 4, hp: 620, atk: 180, mv: 2, rng: 1, ab: 'curse', fam: 'undead', trick: 'Last candle', fear: 'The last house on Halloween', text: 'Whoever smashes it takes 220 damage.' },
    reaper: { name: 'Grim Sweeper', cost: 6, hp: 780, atk: 225, mv: 2, rng: 1, ab: 'finish', fam: 'undead', trick: 'Swept away', fear: 'The last page', text: 'Does 150 extra to anyone below half health.' },
    imp: { name: 'Stairs Imp', cost: 1, hp: 220, atk: 105, mv: 3, rng: 1, ab: 'sneak', trick: 'Too quick', fear: 'The cupboard under the stairs', text: 'Too small to aim at. Only creatures next to it can attack it.' },
    gutter: { name: 'Gutterface', cost: 3, hp: 540, atk: 140, mv: 2, rng: 1, ab: 'tough', fly: 1, trick: 'Stone skin', fear: 'Faces on the roof', text: 'Flies. Every attack on it does 40 less.' },
    rex: { name: 'Mecha Molars', cost: 6, hp: 730, atk: 185, mv: 1, rng: 3, ab: 'pierce', fam: 'machine', trick: 'Straight through', fear: 'Things that went extinct', text: 'Goes right through and hits the enemy behind as well.' },
    ninja: { name: 'Fold Ninja', cost: 2, hp: 310, atk: 100, mv: 3, rng: 1, ab: 'ambush', trick: 'Out of the fold', fear: 'Paper cuts', text: 'Its first attack does 200 extra damage.' },
    ash: { name: 'Ash Hen', cost: 4, hp: 510, atk: 170, mv: 2, rng: 1, ab: 'undead', fly: 1, trick: 'From the ashes', fear: 'The smoke alarm', text: 'Flies. The first time it is smashed, it gets up again with 40% health.' },
    spore: { name: 'Sporeloser', cost: 1, hp: 250, atk: 100, mv: 2, rng: 1, ab: 'poison', trick: 'Puff', fear: 'Mushrooms in the bathroom', text: 'Poisons: 70 damage a turn for 3 turns.' },
    moon: { name: 'The Night Shift', cost: 8, hp: 1240, atk: 300, mv: 1, rng: 2, ab: 'storm', trick: 'Moonfall', fear: 'What is behind the moon', text: 'At the start of each turn, enemies within 2 hexes take 60 damage.' },
    fetch: { name: 'Good Boy Bones', cost: 1, hp: 170, atk: 85, mv: 3, rng: 1, ab: 'undead', fam: 'undead', fear: 'What the dog dug up', text: 'The first time it is smashed, it gets up again with 40% health.' },
    hop: { name: 'Hopscotch', cost: 3, hp: 510, atk: 195, mv: 2, rng: 1, ab: 'fly', fam: 'undead', trick: 'Stiff knees', fear: 'Thumps in the hall', text: 'Hops clean over furniture and pits.' },
    tut: { name: 'Toiletankhamun', cost: 3, hp: 770, atk: 220, mv: 1, rng: 1, ab: 'curse', fam: 'undead', fear: 'Running out of paper', text: 'Cursed: whoever smashes him takes 220 damage.' },
    grub: { name: 'Sleepwalker Sid', cost: 5, hp: 860, atk: 220, mv: 1, rng: 1, ab: 'turn', fam: 'undead', fear: 'Footsteps at night', text: 'Whatever he smashes gets up on your side with 35% health.' },
    nag: { name: 'Night Mare', cost: 3, hp: 490, atk: 135, mv: 3, rng: 1, ab: 'pair', fam: 'undead', fear: 'Hooves outside the window', trick: 'Ghost gallop', text: 'Gallops: 30 extra damage for every hex moved this turn. Next to Sir Nodsoff he climbs on: they become The Dullahan.' },
    rider: { name: 'Sir Nodsoff', cost: 4, hp: 790, atk: 275, mv: 1, rng: 1, ab: 'pair', fam: 'undead', fear: 'Losing your head', text: 'Next to Night Mare he climbs on: they become The Dullahan, stronger than both added up.' },
    egg: { name: 'Bone Egg', cost: 1, hp: 150, atk: 0, mv: 0, rng: 0, fam: 'undead', made: true, fear: 'What is inside', text: 'Can\u2019t move or attack. Hatches in 2 turns, unless someone smashes it first.' },
    whelp: { name: 'Rattlet', cost: 2, hp: 160, atk: 90, mv: 3, rng: 1, fam: 'undead', made: true, fear: 'Something in the egg', text: 'Small, brittle and loud.' },
    nod: { name: 'The Dullahan', cost: 7, hp: 1320, atk: 410, mv: 3, rng: 1, ab: 'charge', fam: 'undead', made: true, fear: 'Losing your head', text: 'Rider and horse as one. Charges: 40 extra damage for every hex moved this turn.' },
    sheep: { name: 'Count Sheep', cost: 6, hp: 650, atk: 205, mv: 2, rng: 1, ab: 'vamp', fly: 1, fam: 'undead', fear: 'Not falling asleep', text: 'Flies. Heals itself by all the damage it deals.' },
    tome: { name: 'Madam Overdue', cost: 6, hp: 400, atk: 110, mv: 1, rng: 3, ab: 'raise', fam: 'undead', fear: 'The library after closing', text: 'At the start of your next two turns, raises a Good Boy Bones beside her.' },
    closet: { name: 'Closet Case', cost: 8, hp: 1590, atk: 400, mv: 1, rng: 1, ab: 'grave', fam: 'undead', fear: 'Skeletons in the closet', text: 'Gains 40 attack each time anything is smashed, six times.' }
  };

  // The Christmas event's own card: its last reward, never in a pack.
  CREATURES.gift = { name: 'Peekabox', cost: 3, hp: 580, atk: 180, mv: 2, rng: 2, ab: 'present', trick: 'Little present', fear: 'What is in the box', text: 'Gives you 1 extra puzzle piece every 2 turns.' };
  CREATURES.bolt = { name: 'Rusty v2', cost: 4, hp: 540, atk: 180, mv: 2, rng: 2, ab: 'zap', cd: 2, fam: 'machine', trick: 'Short circuit', fear: 'Sockets that spark', text: 'Electrifies machines and anything with a plug: 100 extra damage, and they lose their next turn.' };
  CREATURES.tense = { name: 'Future Tense', cost: 4, hp: 520, atk: 180, mv: 2, rng: 2, ab: 'rewind', fear: 'What comes next', text: 'Each turn, turns back time: he gets back half the health he lost since your last turn.' };
  // Everything Rusty v2 can electrify: the machines, and the ghosts that live in something with a plug.
  const PLUGGED = ['hoover', 'chill', 'ringer', 'toast', 'tv', 'washer'], powered = k => CREATURES[k].fam === 'machine' || PLUGGED.includes(k), SURGE = 100;
  // cd: how many turns an ability rests once used. The plain attack always works.
  for (const c of Object.values(CREATURES)) if (c.cd) c.text += c.cd > 1 ? ` Rests ${c.cd} turns.` : ' Rests 1 turn.';
  const ready = u => u.cool ? '' : CREATURES[u.k].ab;
  // Skills the player fires at a chosen enemy: they rest afterwards. (Flurry's storm rests too, but blows by itself, and Big Ted only rushes at someone he can't reach.)
  const aims = u => !!CREATURES[u.k].cd && !['storm', 'dash'].includes(CREATURES[u.k].ab);
  const rest = (u, ev) => { if (CREATURES[u.k].cd) { u.cool = CREATURES[u.k].cd + 1; ev.push({ t: 'cool', id: u.id, n: u.cool - 1 }); } };
  // The first set: the fifty creatures that have a card. The others wait for a later set and cannot be owned or played.
  const CARDS = Object.keys(CREATURES).slice(0, 50).concat('nag', 'rider', 'gift', 'bolt', 'tense'); // the first fifty, the two halves of the Dullahan, the Christmas card, Rusty v2 and Future Tense
  const PAIR = { nag: 'rider', rider: 'nag' };

  // . floor   # toys   o spill   x socket   A/B dream shards   a/b mouse holes
  // In code a battery is a `key`, a socket a `lock`, a dream shard a `heart` and a mouse hole a `hole`.
  // Odd rows are one hex shorter, which makes each map an exact mirror.
  // `cap` is how many creatures each side may have out at once: 5 on small boards, 8 on large ones.
  // a and b are the mouse holes. The play mat, the rug and the mattress have one a side, the others two.
  const MAPS = {
    pillow: { name: 'The Little Pillow', cap: 5, rows: ['           ', ' a......b ', '  ..#.#..  ', ' A..xx..B ', '  ..#.#..  ', ' a......b ', '           '] },
    quilt: { name: 'The Patchwork Quilt', cap: 8, rows: ['a..x...x..b', '.#..##..#.', '...........', 'A.#.xx.#.B', '...........', '.#..##..#.', 'a..x...x..b'] },
    rug: { name: 'The Starry Play Mat', cap: 8, rows: ['.a..#.#..b.', '..x....x..', '#....#....#', 'A..#..#..B', '#....x....#', '..x....x..', '....#.#....'] },
    picnic: { name: 'The Midnight Picnic', cap: 8, rows: ['a..#...#..b', '...x..x...', '..oo...oo..', 'A..o..o..B', '..oo.x.oo..', '...x..x...', 'a..#...#..b'] },
    bog: { name: 'The Spilled Swamp', cap: 8, rows: ['a...x.x...b', '.~..##..~.', '.~~.%.%.~~.', 'A..~xx~..B', '.~~.%.%.~~.', '.~..##..~.', 'a...x.x...b'] },
    hearth: { name: 'The Burning Rug', cap: 8, rows: ['a..#...#..b', '..x.^^.x..', '.#..^.^..#.', 'A.^.xx.^.B', '.#..^.^..#.', '..x.^^.x..', '...#...#...'] },
    edge: { name: 'The Torn Mattress', cap: 8, rows: ['a.x..#..x.b', '..@....@..', '..#.@.@.#..', 'A...xx...B', '..#.@.@.#..', '..@....@..', '..x..#..x..'] }
  };
  // Ground that bites. Flyers don't care. Lava burns whoever stops or starts a turn there, swamp costs two steps,
  // poison ground poisons, and an abyss is a hole: nobody walks in, but anyone thrown in is gone.
  const GROUND = { '^': 'lava', '~': 'swamp', '%': 'poison', '@': 'abyss' }, LAVA = 100;
  const ZAP = 100; // what claiming a socket does to the rival's shard, if it puts the player ahead in sockets
  const DRAIN = 2;
  const W = 11, H = 7, HEART = 3000, RESERVE = 42, HAND = 4;

  const at = (m, i) => { const c = i % W, r = (i / W) | 0; return MAPS[m].rows[r][c] || ' '; };
  const NB = [];
  for (let i = 0; i < W * H; i++) {
    const c = i % W, r = (i / W) | 0, o = r & 1, l = [];
    for (const [dc, dr] of [[1, 0], [o, 1], [o - 1, 1], [-1, 0], [o - 1, -1], [o, -1]]) {
      const x = c + dc, y = r + dr;
      l.push(x >= 0 && x < W && y >= 0 && y < H && !((y & 1) && x === W - 1) ? y * W + x : -1);
    }
    NB[i] = l; // same six directions, in order, for every hex
  }
  const cube = i => { const c = i % W, r = (i / W) | 0, x = c - (r - (r & 1)) / 2; return [x, -x - r, r]; };
  const dist = (a, b) => { const p = cube(a), q = cube(b); return Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2])); };
  function line(a, b) {
    const n = dist(a, b), p = cube(a), q = cube(b), out = [];
    for (let k = 1; k < n; k++) {
      const f = p.map((v, j) => v + (q[j] - v) * k / n + [1e-4, 2e-4, -3e-4][j]);
      const g = f.map(Math.round), d = f.map((v, j) => Math.abs(v - g[j]));
      if (d[0] > d[1] && d[0] > d[2]) g[0] = -g[1] - g[2]; else if (d[1] <= d[2]) g[2] = -g[0] - g[1];
      out.push(g[2] * W + g[0] + (g[2] - (g[2] & 1)) / 2);
    }
    return out;
  }

  const crew = (s, p) => s.units.filter(u => u.p === p).length;
  const full = (s, p = s.cur) => crew(s, p) >= MAPS[s.map].cap;
  // Hexes on fire: hex -> how many more turns end before it goes out, both players' counted: 2 is to the end of the rival's next turn. It burns everyone, flyers too.
  const FIRE = 100, burning = (s, i) => !!(s.fires && s.fires[i]);
  function light(s, i, ev) { if (' AB@^'.includes(at(s.map, i))) return; s.fires = s.fires || {}; s.fires[i] = 2; ev.push({ t: 'fire', at: i, n: 2 }); }
  const flies = u => CREATURES[u.k].ab === 'fly' || !!CREATURES[u.k].fly;
  const unitAt = (s, i) => s.units.find(u => u.at === i);
  const heartAt = (s, i) => { const t = at(s.map, i); return t === 'A' ? 0 : t === 'B' ? 1 : -1; };
  const heartTile = (s, p) => { for (let i = 0; i < W * H; i++) if (at(s.map, i) === 'AB'[p]) return i; };
  const holes = (m, p) => { const l = []; for (let i = 0; i < W * H; i++) if (at(m, i) === 'ab'[p]) l.push(i); return l; };
  const solid = (s, i, fly) => { const t = at(s.map, i); return t === ' ' || t === 'A' || t === 'B' || (!fly && (t === '#' || t === 'o' || t === '@')); };
  const ground = (s, i, u) => (i < 0 || u && flies(u) ? '' : GROUND[at(s.map, i)] || '');
  // Nobody may stop on a mouse hole, so neither side can shut the other in. Walking over one is fine.
  const hole = (s, i) => 'ab'.includes(at(s.map, i));
  const canLand = (s, i) => i >= 0 && !solid(s, i, false) && !hole(s, i) && !unitAt(s, i);
  const stat = (k, lv) => { const c = CREATURES[k], f = 1 + 0.06 * (lv - 1); return { hp: Math.round(c.hp * f / 5) * 5, atk: Math.round(c.atk * f / 5) * 5 }; };

  function shuffle(a, rnd) { for (let i = a.length - 1; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; }

  function create({ map = 'quilt', players, rnd = Math.random }) {
    const s = { v: 1, map, units: [], nid: 1, turn: 1, cur: 0, left: null, over: null, locks: {}, P: [] };
    for (let i = 0; i < W * H; i++) if (at(map, i) === 'x') s.locks[i] = -1;
    players.forEach(p => {
      const deck = shuffle(p.team.slice(), rnd);
      // Never open with a hand you can't afford anything from.
      const at = n => deck.findIndex(k => CREATURES[k].cost <= n), cheap = at(2) < 0 ? at(3) : at(2);
      if (cheap >= HAND) [deck[0], deck[cheap]] = [deck[cheap], deck[0]];
      s.P.push({ name: p.name, face: p.face || p.team[0], keys: 0, reserve: RESERVE, heart: HEART, hand: deck.splice(0, HAND), deck, lv: p.lv || {} });
    });
    s.P[1].keys = 1; s.P[1].reserve--; // going second is worth one key
    startTurn(s, []);
    return s;
  }

  // Tiles a unit can reach: Map of tile -> previous tile.
  function reach(s, u) {
    const prev = new Map([[u.at, -1]]);
    if (u.moved || u.acted || u.frozen || u.snared) return prev;
    const fly = flies(u), mv = CREATURES[u.k].mv, left = new Map([[u.at, mv]]), edge = Array.from({ length: mv + 1 }, () => []); edge[mv].push(u.at);
    for (let n = mv; n > 0; n--) for (const i of edge[n]) if (left.get(i) === n) for (const j of NB[i]) {
      if (j < 0 || solid(s, j, fly)) continue;
      const o = unitAt(s, j), m = n - (ground(s, j, u) === 'swamp' ? 2 : 1);
      if (o && o.p !== u.p && !fly || m < 0 || left.get(j) >= m) continue;
      prev.set(j, i); left.set(j, m); edge[m].push(j);
    }
    for (const i of [...prev.keys()]) if (i !== u.at && !canLand(s, i)) prev.set(i, -2 - prev.get(i)); // pass through only; -1 means the start
    return prev;
  }
  const stops = r => [...r].filter(([, p]) => p >= -1).map(([i]) => i);
  function pathTo(r, i) { const out = [i]; let p = r.get(i); while (p !== -1) { if (p < -1) p = -2 - p; out.push(p); p = r.get(p); if (p < -1) p = -2 - p; } return out.reverse(); }

  // A rush: straight at a creature 2 or 3 hexes away with nothing in between. The hexes it runs over, or null.
  const RUSH = 3;
  function rush(s, u, from, i) {
    const o = unitAt(s, i); if (ready(u) !== 'dash' || u.snared || !o || o.p === u.p || CREATURES[o.k].ab === 'sneak') return null;
    for (let d = 0; d < 6; d++) { const l = []; for (let j = NB[from][d]; j >= 0 && l.length < RUSH; j = NB[j][d]) { if (j === i) return l.length && stand(s, u, l[l.length - 1]) ? l : null; if (solid(s, j, false) || unitAt(s, j) && unitAt(s, j) !== u) break; l.push(j); } }
    return null;
  }
  const stand = (s, u, i) => !hole(s, i) && (!unitAt(s, i) || unitAt(s, i) === u);
  function canHit(s, u, from, i) {
    const c = CREATURES[u.k], d = dist(from, i);
    if (d > 1 && rush(s, u, from, i)) return true;
    if (d < 1 || d > c.rng) return false;
    const h = heartAt(s, i), o = unitAt(s, i);
    if (h >= 0 ? h === u.p : !o || o.p === u.p) return false;
    if (d === 1) return true;
    if (o && CREATURES[o.k].ab === 'sneak') return false;
    if (c.ab === 'lob') return true;
    return line(from, i).every(j => at(s.map, j) !== '#' && heartAt(s, j) < 0);
  }
  // Every creature has two actions a turn, each a move or an attack in any order. `moved` and `acted` mean none are left.
  const ACTS = 2, left = u => (u.acted ? 0 : ACTS - (u.used || 0));
  const spend = u => { u.used = (u.used || 0) + 1; u.moved = u.acted = u.used >= ACTS; };
  const mayAttack = u => !u.acted && !u.frozen && !u.fresh;
  function targets(s, u, from = u.at) {
    if (!mayAttack(u)) return [];
    const l = [heartTile(s, 1 - u.p)];
    for (const o of s.units) if (o.p !== u.p) l.push(o.at);
    return l.filter(i => canHit(s, u, from, i));
  }

  // Every turn begins with the sockets: ZAP to the rival's shard for each one held more than the rival, up to DRAIN of them.
  const drain = (s, p) => ZAP * Math.min(DRAIN, Math.max(0, held(s, p) - held(s, 1 - p)));
  const held = (s, p) => Object.values(s.locks).filter(o => o === p).length;
  // How far ahead in sockets a player would be after claiming this one. Only a lead hurts the rival's shard.
  const lead = (s, p, i) => held(s, p) + 1 - held(s, 1 - p) + (s.locks[i] === 1 - p ? 1 : 0);
  function capture(s, u, ev) {
    if (u.at in s.locks && s.locks[u.at] !== u.p) { const d = lead(s, u.p, u.at); s.locks[u.at] = u.p; ev.push({ t: 'lock', at: u.at, p: u.p, d: Math.sign(d) }); if (d > 0) hurtHeart(s, 1 - u.p, ZAP, ev, u.at); }
    tread(s, u, ev);
  }
  function tread(s, u, ev) {
    const g = ground(s, u.at, u); if (u.hp <= 0) return;
    if (g === 'lava') hurt(s, u, LAVA, ev, 'burn');
    if (burning(s, u.at)) hurt(s, u, FIRE, ev, 'burn');
    if (g === 'poison' && !immune(u) && u.poison < 3) { u.poison = 3; u.burn = false; ev.push({ t: 'status', id: u.id, s: 'poison' }); }
  }
  // Thrown onto the next hex. False when something is in the way.
  function push(s, u, j, ev) {
    const pit = ground(s, j, u) === 'abyss' && !unitAt(s, j); if (!pit && !canLand(s, j)) return false;
    u.at = j; ev.push({ t: 'shove', id: u.id, to: j });
    if (pit) { u.hp = 0; u.fell = true; } else capture(s, u, ev);
    return true;
  }
  // The dead and machines can't be poisoned; for ghosts it is 1.75 times as bad. A smashed ghost curses whoever smashed it.
  const HAUNT = 60, immune = u => ['undead', 'machine'].includes(CREATURES[u.k].fam), venom = u => CREATURES[u.k].fam === 'ghost' ? 123 : 70;
  function hurt(s, u, n, ev, why) {
    if (u.hp <= 0) return 0;
    if (!why) {
      if (CREATURES[u.k].ab === 'dodge' && !u.dodged) { u.dodged = true; ev.push({ t: 'miss', id: u.id }); return null; }
      if (CREATURES[u.k].ab === 'tough') n = Math.max(10, n - 40);
      if (NB[u.at].some(j => { const o = j >= 0 && unitAt(s, j); return o && o.p === u.p && o.hp > 0 && CREATURES[o.k].ab === 'guard'; })) n = Math.max(10, n - 60);
    }
    u.hp = Math.max(0, u.hp - n);
    ev.push({ t: 'hurt', id: u.id, n, hp: u.hp, why }); return n;
  }
  // Someone new on the board who was not paid for.
  function spawn(s, k, p, at, lv, ev, part = 1) {
    const st = stat(k, lv), u = { id: s.nid++, k, p, at, hp: Math.round(st.hp * part / 5) * 5, max: st.hp, atk: st.atk, lv, moved: false, acted: false, fresh: true, frozen: 0, poison: 0 };
    s.units.push(u); ev.push({ t: 'summon', u: { ...u }, hatch: true }); return u;
  }
  function bury(s, ev) {
    for (let dead; (dead = s.units.find(u => u.hp <= 0));) {
      if (CREATURES[dead.k].ab === 'undead' && !dead.back && !dead.fell) { dead.back = true; dead.poison = 0; dead.hp = Math.round(dead.max * 0.4 / 5) * 5; ev.push({ t: 'rise', id: dead.id, hp: dead.hp }); continue; }
      s.units.splice(s.units.indexOf(dead), 1);
      const boom = CREATURES[dead.k].ab === 'boom' && !dead.fell;
      ev.push({ t: 'die', id: dead.id, at: dead.at, p: dead.p, boom, ...(dead.fell && { fell: true }) });
      if (boom) for (const j of NB[dead.at]) {
        if (j < 0) continue;
        const o = unitAt(s, j), h = heartAt(s, j);
        if (o) hurt(s, o, 160, ev, 'boom');
        if (h >= 0) hurtHeart(s, h, 160, ev);
      }
      for (const u of s.units) if (CREATURES[u.k].ab === 'grave' && u.hp > 0 && (u.grown || 0) < 6) { u.grown = (u.grown || 0) + 1; u.atk += 40; ev.push({ t: 'grow', id: u.id, n: 40 }); }
      if (CREATURES[dead.k].ab === 'hatch' && !dead.fell) spawn(s, 'moth', dead.p, dead.at, dead.lv, ev);
    }
  }
  function hurtHeart(s, p, n, ev, from) {
    if (s.over) return;
    const P = s.P[p]; P.heart = Math.max(0, P.heart - n);
    ev.push({ t: 'heart', p, n, hp: P.heart, ...(from === undefined ? {} : { from }) });
    if (!P.heart) { s.over = { win: 1 - p, why: 'heart' }; }
  }
  // Nobody left to defend the shard: no creature on the board, and no card the player could ever still pay for.
  const spent = (s, p) => { const P = s.P[p]; return !P.hand.some(k => CREATURES[k].cost <= P.keys + P.reserve); };
  const bare = (s, p) => spent(s, p) && !s.units.some(u => u.p === p && u.hp > 0);
  function wiped(s) { const a = bare(s, 0), b = bare(s, 1); if (s.over || !a && !b) return; const d = s.P[0].heart - s.P[1].heart; s.over = { win: a && b ? (d > 0 ? 0 : d < 0 ? 1 : -1) : a ? 1 : 0, why: 'out' }; }
  const finish = (s, ev) => { wiped(s); if (s.over && !ev.some(e => e.t === 'over')) ev.push({ t: 'over', ...s.over }); return ev; };

  // Horse and rider side by side become one, where the newcomer stands: both added up, plus 200 health and 60 attack.
  function pair(s, u, ev) {
    const o = PAIR[u.k] && s.units.find(o => o.p === u.p && o.k === PAIR[u.k] && dist(o.at, u.at) === 1); if (!o) return;
    s.units.splice(s.units.indexOf(o), 1);
    Object.assign(u, { k: 'nod', hp: u.hp + o.hp + 200, max: u.max + o.max + 200, atk: u.atk + o.atk + 60, lv: Math.max(u.lv, o.lv), used: Math.max(u.used || 0, o.used || 0), moved: u.moved || o.moved, acted: u.acted || o.acted, fresh: u.fresh && o.fresh, frozen: 0, snared: 0, poison: 0 });
    ev.push({ t: 'join', id: u.id, id2: o.id, u: { ...u } });
  }
  function move(s, id, to) {
    const u = s.units.find(x => x.id === id), r = u && u.p === s.cur && !s.over && reach(s, u);
    if (!r || to === u.at || !r.has(to) || r.get(to) < -1) return null;
    const ev = [{ t: 'move', id, path: pathTo(r, to) }];
    u.at = to; spend(u); u.ran = (u.ran || 0) + ev[0].path.length - 1; capture(s, u, ev); if (u.hp > 0) pair(s, u, ev);
    bury(s, ev); return finish(s, ev);
  }

  // Attack strength right now, against whoever stands on the target hex.
  function power(u, aim, ran = u.ran || 0) {
    const ab = CREATURES[u.k].ab;
    return u.atk + (ab === 'finish' && aim && aim.hp * 2 < aim.max ? 150 : ab === 'rage' ? Math.round(140 * (1 - u.hp / u.max)) : ab === 'ambush' && !u.struck ? 200 : ab === 'charge' ? 40 * ran : u.k === 'nag' ? 30 * ran : 0);
  }
  // The hex straight behind the target, seen from the attacker.
  const behind = (from, to) => { const l = line(from, to), i = NB[l.length ? l[l.length - 1] : from].indexOf(to); return i < 0 ? -1 : NB[to][i]; };
  // plain: attack without the skill, to save it. Only skills that rest can be saved.
  function attack(s, id, to, plain) {
    const u = s.units.find(x => x.id === id);
    if (!u || u.p !== s.cur || s.over || !targets(s, u).includes(to)) return null;
    const save = plain === true && aims(u), ab = save ? '' : ready(u), ev = [{ t: 'attack', id, to, k: u.k, ...(save ? { plain: true } : {}) }];
    spend(u);
    const run = dist(u.at, to) > 1 && rush(s, u, u.at, to);
    if (run) {
      ev.unshift({ t: 'dash', id, path: [u.at, ...run] }); u.at = run[run.length - 1]; u.used = ACTS; u.moved = u.acted = true; rest(u, ev);
      // He may run onto a socket, or into a fire that stops him.
      const hot = []; capture(s, u, hot); ev.splice(1, 0, ...hot); if (s.over || u.hp <= 0) { ev.splice(ev.findIndex(e => e.t === 'attack'), 1); bury(s, ev); return finish(s, ev); }
    }
    const hitTile = (i, n) => { const o = unitAt(s, i), h = heartAt(s, i); if (o && o.p !== u.p) return hurt(s, o, n, ev) === null ? undefined : o; if (h === 1 - u.p) hurtHeart(s, h, n, ev); };
    const prey = unitAt(s, to), before = prey ? prey.hp : 0;
    const surge = ab === 'zap' && prey && powered(prey.k); // the skill is only spent on something it can electrify
    if (prey && !u.cool && !save && ab !== 'dash' && (ab !== 'zap' || surge)) rest(u, ev);
    let main = hitTile(to, power(u, prey) + (surge ? SURGE : 0)); u.ran = 0; if (ab === 'ambush') u.struck = true;
    if (ab === 'pierce') { const j = behind(u.at, to); if (j >= 0) hitTile(j, u.atk); }
    if (ab === 'twice' && !s.over && (!prey || prey.hp > 0)) { ev.push({ t: 'again', id, to }); main = hitTile(to, Math.round(u.atk / 2)); }
    if (ab === 'chain') { const j = NB[to].find(j => j >= 0 && j !== u.at && (unitAt(s, j) || {}).p === 1 - u.p); if (j !== undefined) { ev.push({ t: 'arc', from: to, to: j }); hitTile(j, Math.round(u.atk / 2)); } }
    if (ab === 'sweep') for (const j of NB[u.at]) if (j >= 0 && j !== to) hitTile(j, u.atk);
    if (ab === 'lob' || ab === 'quake') for (const j of NB[to]) if (j >= 0) hitTile(j, Math.round(u.atk / 2));
    if (ab === 'scorch') light(s, to, ev);
    if (ab === 'drain' || ab === 'vamp') { const n = Math.min(u.max - u.hp, ab === 'drain' ? Math.round(u.atk / 2) : prey ? before - prey.hp : u.atk); if (n > 0) { u.hp += n; ev.push({ t: 'heal', id, n, hp: u.hp }); } }
    if (main && main.hp > 0) {
      if (ab === 'poison' && !immune(main)) { main.poison = 3; main.burn = false; ev.push({ t: 'status', id: main.id, s: 'poison' }); }
      if (ab === 'burn') { main.poison = 3; main.burn = true; ev.push({ t: 'status', id: main.id, s: 'burn' }); }
      if (ab === 'weaken' && main.atk > 40) { const n = Math.min(60, main.atk - 40); main.atk -= n; ev.push({ t: 'grow', id: main.id, n: -n }); }
      if (ab === 'swap' && !solid(s, u.at, false) && !solid(s, to, false) && !hole(s, u.at) && !hole(s, to)) { main.at = u.at; u.at = to; ev.push({ t: 'swap', id, to, id2: main.id, to2: main.at }); capture(s, u, ev); capture(s, main, ev); }
      if (surge) { main.frozen = 1; main.zap = 1; ev.push({ t: 'status', id: main.id, s: 'shocked' }); }
      if (ab === 'freeze') { main.frozen = 1; main.zap = 0; ev.push({ t: 'status', id: main.id, s: 'frozen' }); }
      if (ab === 'snare') { main.snared = 1; ev.push({ t: 'status', id: main.id, s: 'snared' }); }
      if (ab === 'pull') { const d = dist(u.at, to), j = NB[to].find(j => canLand(s, j) && dist(u.at, j) < d); if (d > 1 && j !== undefined) { main.at = j; ev.push({ t: 'shove', id: main.id, to: j, pull: true }); capture(s, main, ev); } }
      if (ab === 'shove') {
        const j = NB[to][NB[u.at].indexOf(to)];
        if (!push(s, main, j, ev)) hurt(s, main, 100, ev, 'slam');
      }
    }
    if (ab === 'fling') NB[u.at].map((j, i) => [j >= 0 && unitAt(s, j), i]).forEach(([o, i]) => {
      if (!o || o.p === u.p) return; if (o !== main && hurt(s, o, Math.round(u.atk / 2), ev) === null) return;
      const j = NB[o.at][i]; if (o.hp > 0) push(s, o, j, ev);
    });
    if (main && CREATURES[main.k].ab === 'thorns' && dist(u.at, to) === 1) hurt(s, u, 90, ev, 'thorns');
    if (main && CREATURES[main.k].ab === 'reflect' && !main.fell) hurt(s, u, Math.round((before - main.hp) / 3), ev, 'mirror');
    if (s.units.some(o => o.p !== u.p && o.hp <= 0 && !o.fell && CREATURES[o.k].ab === 'curse')) hurt(s, u, 220, ev, 'curse');
    for (const o of s.units.filter(o => o.p !== u.p && o.hp <= 0 && !o.fell && CREATURES[o.k].fam === 'ghost')) if (u.hp > 0) hurt(s, u, HAUNT, ev, 'haunt');
    bury(s, ev);
    if (ab === 'turn' && main && main.hp <= 0 && u.hp > 0 && !s.over && !full(s, u.p) && canLand(s, to)) capture(s, spawn(s, main.k, u.p, to, main.lv, ev, 0.35), ev), bury(s, ev);
    // The egg counts its two turns down like a skill that rests.
    if (ab === 'lay' && main && main.hp <= 0 && u.hp > 0 && !s.over && !full(s, u.p) && canLand(s, to)) { const n = spawn(s, 'egg', u.p, to, u.lv, ev); n.cool = 2; ev.push({ t: 'cool', id: n.id, n: 2 }); capture(s, n, ev); bury(s, ev); }
    if (ab === 'gobble' && main && main.hp <= 0 && u.hp > 0 && u.hp < u.max) { const n = Math.min(400, u.max - u.hp); u.hp += n; ev.push({ t: 'heal', id, n, hp: u.hp }); }
    return finish(s, ev);
  }

  function openHoles(s, p = s.cur) { return holes(s.map, p).filter(i => !unitAt(s, i)); }
  function summon(s, h, to) {
    const P = s.P[s.cur], k = P.hand[h];
    if (!k || s.over || CREATURES[k].cost > P.keys || !openHoles(s).includes(to) || full(s)) return null;
    P.keys -= CREATURES[k].cost;
    // Every card works once a battle: it leaves the hand for good and the next one takes its place.
    if (P.deck.length) P.hand[h] = P.deck.shift(); else P.hand.splice(h, 1);
    const lv = P.lv[k] || 1, st = stat(k, lv);
    const u = { id: s.nid++, k, p: s.cur, at: to, hp: st.hp, max: st.hp, atk: st.atk, lv, moved: false, acted: false, fresh: false, frozen: 0, poison: 0 };
    if (CREATURES[k].ab === 'present') u.cool = 2; // turns until its next puzzle piece
    s.units.push(u);
    const ev = [{ t: 'summon', u: { ...u } }]; pair(s, u, ev); return ev;
  }

  function startTurn(s, ev) {
    const P = s.P[s.cur];
    const own = Object.values(s.locks).filter(o => o === s.cur).length;
    const n = Math.min(P.reserve, (s.turn === 1 && s.cur === 0 ? 2 : 3) + own);
    P.reserve -= n; P.keys += n;
    ev.push({ t: 'turn', p: s.cur, turn: s.turn, keys: n });
    const hit = drain(s, s.cur); if (hit) { hurtHeart(s, 1 - s.cur, hit, ev, +Object.keys(s.locks).find(i => s.locks[i] === s.cur)); if (s.over) return finish(s, ev); }
    for (const u of s.units) if (u.p === s.cur) {
      u.moved = u.acted = u.fresh = false; u.used = u.ran = 0; if (u.cool) { u.cool--; ev.push({ t: 'cool', id: u.id, n: Math.max(0, u.cool) }); }
      if (CREATURES[u.k].ab === 'present' && !u.cool && !u.frozen) { P.keys++; ev.push({ t: 'present', id: u.id, p: u.p, n: 1 }); u.cool = 2; ev.push({ t: 'cool', id: u.id, n: 2 }); }
      if (u.frozen === 1) u.frozen = 2; // sits this turn out; thaws in endTurn
      if (u.snared === 1) u.snared = 2;
      if (CREATURES[u.k].ab === 'grow' && (u.grown || 0) < 5) { u.grown = (u.grown || 0) + 1; u.atk += 20; ev.push({ t: 'grow', id: u.id, n: 20 }); }
      if (ready(u) === 'storm' && !u.frozen) { const l = s.units.filter(o => o.p !== u.p && dist(o.at, u.at) <= 2); if (l.length) { ev.push({ t: 'storm', id: u.id }); rest(u, ev); for (const o of l) hurt(s, o, 60, ev, 'storm'); } }
      if (CREATURES[u.k].ab === 'rewind') { const h = Math.floor(((u.past || u.max) - u.hp) / 10) * 5; if (h > 0 && !u.frozen) { u.hp += h; ev.push({ t: 'heal', id: u.id, n: h, hp: u.hp }); } u.past = u.hp; }
      if (CREATURES[u.k].ab === 'heal' && !u.frozen) for (const j of NB[u.at]) {
        const o = j >= 0 && unitAt(s, j);
        if (o && o.p === u.p && o.hp < o.max) { const h = Math.min(110, o.max - o.hp); o.hp += h; ev.push({ t: 'heal', id: o.id, n: h, hp: o.hp }); }
      }
    }
    for (const u of s.units.filter(u => u.p === s.cur && u.hp > 0 && !u.frozen && CREATURES[u.k].ab === 'raise' && (u.raised || 0) < 2)) { const j = NB[u.at].find(j => canLand(s, j)); if (j !== undefined && !full(s)) { u.raised = (u.raised || 0) + 1; capture(s, spawn(s, 'fetch', u.p, j, u.lv, ev), ev); } }
    for (const u of s.units) if (u.p === s.cur && u.k === 'egg' && !u.cool) { const st = stat('whelp', u.lv); Object.assign(u, { k: 'whelp', hp: st.hp, max: st.hp, atk: st.atk, poison: 0 }); ev.push({ t: 'hatch', id: u.id, u: { ...u } }); }
    for (const u of s.units) if (u.p === s.cur) tread(s, u, ev);
    for (const u of s.units) if (u.p === s.cur && u.poison) { u.poison--; hurt(s, u, u.burn ? 70 : venom(u), ev, u.burn ? 'burn' : 'poison'); }
    bury(s, ev);
    if (s.left === null && !s.P[0].reserve && !s.P[1].reserve) { s.left = 6; ev.push({ t: 'lights', left: 3 }); }
    return finish(s, ev);
  }

  function endTurn(s) {
    if (s.over) return null;
    const ev = [];
    for (const u of s.units) if (u.p === s.cur && (u.frozen === 2 || u.snared === 2)) { u.frozen = u.snared = u.zap = 0; ev.push({ t: 'thaw', id: u.id }); }
    for (const i in s.fires || {}) if (--s.fires[i] <= 0) { delete s.fires[i]; ev.push({ t: 'fire', at: +i, n: 0 }); }
    if (s.left !== null && --s.left <= 0) {
      const own = p => Object.values(s.locks).filter(o => o === p).length;
      const d = s.P[0].heart - s.P[1].heart || own(0) - own(1);
      s.over = { win: d > 0 ? 0 : d < 0 ? 1 : -1, why: 'lights' };
      return finish(s, ev);
    }
    s.cur = 1 - s.cur; if (!s.cur) s.turn++;
    return startTurn(s, ev);
  }

  // ---------- AI ----------
  // Steps from every tile to a goal, ignoring units.
  const mapCache = {};
  function steps(s, goal, fly) {
    const key = s.map + goal + fly; if (mapCache[key]) return mapCache[key];
    const d = Array(W * H).fill(99); d[goal] = 0; const q = [goal];
    for (let n = 0; n < q.length; n++) for (const j of NB[q[n]]) if (j >= 0 && !solid(s, j, fly)) { const c = d[q[n]] + (!fly && GROUND[at(s.map, q[n])] === 'swamp' ? 2 : 1); if (c < d[j]) { d[j] = c; q.push(j); } }
    return (mapCache[key] = d);
  }
  function hitValue(s, u, from, to) {
    const ab = ready(u); let v = 0;
    const one = (i, n) => {
      const h = heartAt(s, i), o = unitAt(s, i);
      if (h === 1 - u.p) v += n >= s.P[h].heart ? 9999 : 20 + 80 * n / s.P[h].heart;
      else if (o && o.p !== u.p && CREATURES[o.k].ab === 'dodge' && !o.dodged) v += 4;
      else if (o && o.p !== u.p) { const w = CREATURES[o.k].cost + 1; v += w * 5 * Math.min(1, n / o.hp) + (n >= o.hp ? w * 5 : 0); }
    };
    const aim = unitAt(s, to);
    one(to, power(u, aim, from === u.at ? u.ran : dist(u.at, from)) * (ab === 'twice' ? 1.5 : 1) + (ab === 'zap' && aim && powered(aim.k) ? SURGE : 0));
    // Worth a lot: throwing someone down an abyss.
    const thrown = i => { const o = i >= 0 && unitAt(s, i), j = o && o.p !== u.p ? NB[i][NB[from].indexOf(i)] : -1, g = j >= 0 && !unitAt(s, j) && ground(s, j, o); if (g) v += g === 'abyss' ? CREATURES[o.k].cost * 10 + 10 : g === 'lava' ? 5 : 2; };
    if (ab === 'shove') thrown(to); if (ab === 'fling') NB[from].forEach(thrown);
    if (ab === 'chain') { const j = NB[to].find(j => j >= 0 && j !== from && (unitAt(s, j) || {}).p === 1 - u.p); if (j !== undefined) one(j, u.atk / 2); }
    if (ab === 'sweep' || ab === 'fling') for (const j of NB[from]) if (j >= 0 && j !== to) one(j, ab === 'fling' ? u.atk / 2 : u.atk);
    if (ab === 'pierce') { const j = behind(from, to); if (j >= 0) one(j, u.atk); }
    if (ab === 'lob' || ab === 'quake') for (const j of NB[to]) if (j >= 0) one(j, u.atk / 2);
    const o = unitAt(s, to);
    if (o && ab === 'turn' && u.atk >= o.hp && !full(s, u.p)) v += CREATURES[o.k].cost * 3;
    if (o && ab === 'lay' && u.atk >= o.hp && !full(s, u.p)) v += 6;
    if (ab === 'vamp') v += Math.min(u.max - u.hp, u.atk) / 40;
    if (o && CREATURES[o.k].ab === 'curse' && u.atk >= o.hp) v -= 220 / u.hp * 10;
    if (o && CREATURES[o.k].fam === 'ghost' && u.atk >= o.hp) v -= HAUNT / u.hp * 10;
    if (o && u.atk < o.hp) {
      if (ab === 'weaken') v += Math.min(60, o.atk - 40) / 10;
      if (ab === 'freeze' || ab === 'zap' && powered(o.k)) v += CREATURES[o.k].cost * 2;
      if (ab === 'snare' && !o.snared) v += CREATURES[o.k].cost;
      if (ab === 'poison' && !o.poison && !immune(o)) v += CREATURES[o.k].fam === 'ghost' ? 9 : 6;
      if (ab === 'burn' && !o.poison) v += 6;
      if (ab === 'scorch') v += 6;
    }
    if (o && CREATURES[o.k].ab === 'thorns' && dist(from, to) === 1) v -= 90 / u.hp * 12;
    if (o && CREATURES[o.k].ab === 'reflect') v -= Math.min(u.atk, o.hp) / 3 / u.hp * 12;
    if (o && u.atk >= o.hp && spent(s, o.p) && s.units.filter(x => x.p === o.p).length === 1) v += 500;
    if (o && CREATURES[o.k].ab === 'boom' && u.atk >= o.hp && dist(from, to) === 1) v -= 160 / u.hp * 10;
    return v;
  }
  function tileValue(s, u, i) {
    const c = CREATURES[u.k], foe = heartTile(s, 1 - u.p), home = heartTile(s, u.p);
    let v = -2.2 * Math.max(0, steps(s, foe, flies(u))[i] - c.rng);
    if (i in s.locks) v += s.locks[i] === u.p ? 1.5 : lead(s, u.p, i) > 0 ? (s.P[1 - u.p].heart <= ZAP ? 500 : 13) : s.locks[i] < 0 ? 8 : 11;
    if (PAIR[u.k] && s.units.some(o => o.p === u.p && o.k === PAIR[u.k] && dist(o.at, i) <= 1)) v += 14;
    if (burning(s, i)) v -= u.hp <= FIRE ? 60 : 13;
    const g = ground(s, i, u); if (g === 'lava') v -= u.hp <= LAVA ? 60 : 13; if (g === 'poison' && !immune(u)) v -= u.hp <= venom(u) ? 40 : 11;
    let danger = 0;
    for (const o of s.units) if (o.p !== u.p) {
      const oc = CREATURES[o.k], d = dist(i, o.at);
      if (d <= oc.mv + oc.rng && !o.frozen) danger += o.atk;
      const near = dist(o.at, home);
      if (near <= 4) v += (5 - near) * Math.max(0, 5 - d) * 0.5; // someone is at the heart: go and meet them
    }
    v -= Math.min(1.3, danger / u.hp) * c.cost * 0.9;
    if (holes(s.map, u.p).includes(i)) v -= 4;
    return v;
  }
  // Best next action for the current player. slip 0..1 is how often it errs.
  function think(s, slip = 0, rnd = Math.random) {
    let best = null; const fuzz = () => (rnd() - 0.5) * slip * 26;
    for (const u of s.units) {
      if (u.p !== s.cur || u.frozen || u.acted) continue;
      const r = reach(s, u), base = tileValue(s, u, u.at);
      for (const i of stops(r)) {
        const tv = tileValue(s, u, i) - base;
        if (i !== u.at && tv > 0.4) { const v = tv + fuzz() * 0.4; if (!best || v > best.v) best = { v, id: u.id, to: i }; }
        for (const t of i === u.at || left(u) > 1 ? targets(s, u, i) : []) { const v = 6 + tv * 0.6 + hitValue(s, u, i, t) + fuzz(); if (!best || v > best.v) best = { v, id: u.id, to: i, hit: t }; }
      }
    }
    if (best) return best;
    const P = s.P[s.cur], open = openHoles(s);
    if (!open.length || full(s)) return null;
    const foes = s.units.filter(u => u.p !== s.cur).length, mine = s.units.filter(u => u.p === s.cur).length;
    let pick = -1, pv = -1;
    P.hand.forEach((k, h) => { const c = CREATURES[k].cost; if (c <= P.keys) { const v = c + rnd() * (2 + slip * 4); if (v > pv) { pv = v; pick = h; } } });
    if (pick < 0) return null;
    // Save up for something big now and then, but not while outnumbered.
    if (CREATURES[P.hand[pick]].cost <= 2 && P.keys < 5 && mine > foes && P.reserve && rnd() < 0.5) return null;
    return { summon: pick, to: open[(rnd() * open.length) | 0] };
  }
  function act(s, a) {
    if (!a) return endTurn(s);
    if ('summon' in a) return summon(s, a.summon, a.to);
    const u = s.units.find(x => x.id === a.id), ev = a.to !== u.at ? move(s, a.id, a.to) : [];
    return a.hit === undefined ? ev : ev.concat(attack(s, a.id, a.hit) || []);
  }

  const api = { powered, burning, ZAP, DRAIN, drain, left, aims, ground, CREATURES, CARDS, ready, MAPS, W, H, HEART, RESERVE, NB, crew, full, at, dist, line, create, reach, stops, pathTo, targets, canHit, mayAttack, move, attack, summon, openHoles, endTurn, think, act, stat, holes, heartAt, heartTile, unitAt, flies, steps };
  if (typeof module !== 'undefined') module.exports = api; else root.Engine = api;
})(typeof self !== 'undefined' ? self : this);
const E: any = module.exports;
export default E;
