// The words of the Fall: relics, the teacher's journal, ranks, and what the explorer says.
(function (root) {
  'use strict';
  // Four of each grade, then one from each giant. The deeper you go, the higher the grade.
  const GRADES = ['Trinket', 'Curio', 'Wonder', 'Marvel', 'Giant\'s gift'];
  const RELICS = [
    ['Warm Stone', 'It has a heartbeat. It speeds up when you are sad.'],
    ['Ever-Drip', 'A tap with no pipe. It has never stopped, and never made a puddle.'],
    ['Humming Key', 'It hums louder near doors. There are no doors here.'],
    ['Root Knot', 'Untie it and it ties itself again, a bit more annoyed.'],
    ['Second Shadow', 'Folded in a tin. It waves back.'],
    ['Up-Feather', 'Let go and it falls at the sky.'],
    ['Slow Dice', 'They land tomorrow.'],
    ['Pocket Tide', 'A shell with a whole sea in it, going in and out.'],
    ['Quiet Bell', 'Ring it and the whole room forgets how to make noise.'],
    ['Frost Coal', 'Burns cold. Good for soup you regret.'],
    ['Compass of Elsewhere', 'Points firmly at a place that is not on any map.'],
    ['Borrowed Mask', 'Looks like whoever wore it last. Today it looks like you.'],
    ['Eye of the Orchard', 'It is always looking at the same spot, straight down.'],
    ['Bottled Dusk', 'The last evening of a town nobody remembers.'],
    ['The Small Sun', 'Warm, round and asleep. Please do not wake it.'],
    ['Crown of No One', 'It fits everybody. That is the worrying part.'],
    ['Mossback Acorn', 'Plant it, then stand well back. About a mile.'],
    ["Keeper's Claw Tip", 'It still turns toward whoever is speaking.'],
    ['First Snow Antler', 'It snows a little, but only around itself.'],
    ["Watcher's Tear", 'Everything looks calmer through it.'],
    ["Night Mother's Scale", 'Black, until Wick lands on it. Then it is every colour.'],
  ];
  const LAST = ["Odd Marrow's Lamp", 'Still lit, after eleven years. Scratched into the handle: "This is not the bottom. There is a door. Come and knock."'];
  // One giant on the last floor of each layer: name, how to get past, what it is.
  const GIANTS = [
    ['The Mossback', 'It is asleep. Walk softly and it stays that way.', 'A hill that got up once and regretted it.'],
    ['The Hall Keeper', 'It is blind and follows noise. Throw a pebble to send it away.', 'It wears the town hall. Nobody has asked for it back.'],
    ['The Pale Stag', 'It charges at bright light. Dim your lamp.', 'Its antlers grew in the dark and it means to keep it dark.'],
    ['The Watcher', 'It only sees things that move. Stand still while its eye is open.', 'It blinks slowly. That is your turn.'],
    ['The Night Mother', 'She hunts in the dark. Keep your lamp bright.', 'Every lamp-moth in the Fall is hers. She has been counting them.'],
  ];
  // One page is hidden in each layer.
  const PAGES = [
    ['Day 1', 'A moth made of light will not leave my lamp alone, so I have named it Wick. The gardens are warm and everything hums. I could stay. I will not.'],
    ['Day 9', 'People lived in these halls. They carved stairs going down. I cannot find any going up.'],
    ['Day 20', 'Wick turns red before I hear a thing. Trust the moth. I think it was born far below, and it is homesick.'],
    ['Day 33', 'The trees are glass. They all lean toward the bottom, the way flowers lean toward the sun.'],
    ['Day 41', 'There is light under the last floor. My lamp is too heavy to carry on, so I will leave it burning. Go home, Wick. Bring me someone brave.'],
  ];
  // Rank comes from the deepest floor you returned from. Each one adds to your starting pack.
  const RANKS = [[0, 'Ember', ''], [4, 'Candle', '1 more bandage'], [7, 'Lantern', 'an antidote'], [10, 'Beacon', '1 more needle'], [13, 'Star', 'a painkiller']];
  const rank = floor => RANKS.reduce((n, q, i) => (floor >= q[0] ? i : n), 0);
  // What each layer does to you, and the way round it.
  const DANGERS = [
    'Grabweed grows here. Jump over it, or throw a pebble in its mouth.',
    'The tide comes up through these floors. When you hear it gurgle, get high or swim.',
    'The white wind blows here. When it howls, stand behind rock until it passes.',
    'Hanging glass falls at loud steps. Walk softly under it.',
    'The Hush puts out bright lamps. When you hear whispers, dim yours.',
  ];
  const OMEN = { 1: 'The walls are gurgling. The tide is coming!', 2: 'The wind is rising. Get behind rock!', 4: 'Whispers. Dim your lamp!' };
  const PYM = ['Pym. Trader. Sit, warm up. I take relics, I give things that work.', 'You again! How did I get down here before you? Slowly, and long ago.', 'Third time. Odd Marrow sat right there, you know. Paid me in jokes. Take what you need.'];
  const SKILLS = { climb: ['Climbing', 'You climb faster'], tough: ['Toughness', 'Blows hurt you less'], heal: ['Healing', 'You treat and make things faster'] };
  const NAMES = [['Old', 'Quiet', 'Crooked', 'Lantern', 'Hollow', 'Drowned', 'Pale', 'Hungry', 'Sleeping', 'Broken', 'Humming', 'Velvet', 'Salt', 'Winter', 'Lost', 'Amber'], ['Well', 'Stair', 'Garden', 'Throat', 'Chimney', 'Orchard', 'Cellar', 'Mouth', 'Bell', 'Pocket', 'Kettle', 'Ladder', 'Moth', 'Tooth', 'Door', 'Harbour']];
  const name = () => NAMES.map(l => l[Math.floor(Math.random() * l.length)]).join(' ') + ' ' + (1 + Math.floor(Math.random() * 99));
  // What the explorer says out loud.
  const SAY = {
    start: ['Down we go, then.', 'Right. Lamp, scarf, bad idea.'], bone: ['Something snapped. That was me.', 'Oh no. Legs do not bend there.'], cut: ['That is meant to stay inside.', 'Ow, ow, ow.', 'I am leaking.'], thud: ['Oof!', 'My poor knees.'],
    bleed: ['I feel light. Not the good kind.', 'Too much red.'], pain: ['It hurts to think.', 'Breathe. Just breathe.'], cold: ['I cannot feel my fingers.', 'So... cold...'], food: ['I would eat my own bootlace.', 'My belly is talking.'], thirst: ['My tongue is a sock.', 'Is that pool clean? Do I care?'],
    sleep: ['Five minutes. Just five.', 'My eyes keep shutting.'], mind: ['Two lamps? I had one lamp.', 'Which way is up again?'], venom: ['My arm is... fizzing?', 'It is spreading. I can feel it.'], air: ['Cannot... breathe...'], drag: ['The Fall does not like me leaving.', 'My ears are ringing.'], germ: ['That does not smell right.'],
    giant: ['Oh. Oh, that is BIG.', 'That hill has legs.', 'Nobody told me about that.'], slam: ['The ground jumped!', 'Too close!'],
    wake: ['Good... morning?', 'I was having a nice dream.'], alarm: ['Something is here!'], relic: ['What IS this?', 'It is humming at me.', 'Nobody at home will believe this.', 'Into the bag, strange thing.'], page: ['Odd Marrow wrote this!', 'I know this handwriting.'], heard: ['It heard me.'], dark: ['The lamp! No, no, no.'], drink: ['Tastes like coins.'], calm: ['Sew. Do not look. Sew.'], snare: ['It has my foot!', 'Let GO.'], snuff: ['Who blew that out?', 'It just... went.'], trade: ['A person! A real person!', 'Is that soup?'],
    final: ['It is still burning.', 'You left it on for me.'],
  };
  const line = k => { const l = SAY[k]; return l && l[Math.floor(Math.random() * l.length)]; };
  root.Lore = { DANGERS, OMEN, PYM, SKILLS, name, GRADES, RELICS, LAST, PAGES, GIANTS, RANKS, rank, say: line, of: q => (q.final ? LAST : RELICS[q.kind - 1]), grade: kind => GRADES[Math.min(4, (kind - 1) >> 2)] };
})(this);
