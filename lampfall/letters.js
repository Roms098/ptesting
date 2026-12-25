// What was in each parcel. Shown when you bring it home.
(function (root) {
  'use strict';
  const LETTERS = [
    ['Nan Pettibone', 'One cake. It has been nineteen years. Do not open the cake.'],
    ['Whoever lives at Number 4', 'Your ladder. Sorry. It was a very good ladder.'],
    ['Tobias, Third Shelf', 'You asked if I would wait. This is me, waiting, in a jar.'],
    ['The Moth Office', 'Enclosed: one jumper, returned as requested.'],
    ['Ida', 'The sea sounds like this. Hold the shell to your good ear.'],
    ['Mr Crumb', 'Final notice. (There were eleven before it.)'],
    ['My sister Wren', 'I kept your half of the biscuit. It is not a biscuit any more.'],
    ['Captain of the Lower Boats', 'We found your boat. We did not find the lake.'],
    ['Little Osk', 'Happy birthday! You are six! (Postmarked forty years ago.)'],
    ['The Bell Ringer', 'Please ring it once more so I know which way is up.'],
    ['Aunt Fennel', 'Seeds. They glow a bit. That is probably fine.'],
    ['Lost Property', 'One left glove. I am still wearing the right one.'],
    ['Juniper Vale', 'Yes. The answer is yes. I should have run after the cart.'],
    ['The Night Baker', 'Your recipe works. The bread hums, but it works.'],
    ['Dr Plim', 'My leg is much better. It wants its own room now.'],
    ['Anyone', 'If this gets out, so can we. Follow the pipes.'],
    ['Grandad', 'I drew you the sun, in case you forgot. It is the yellow one.'],
    ['Post Inspector Hale', 'Nothing to report. Please stop asking what the noise is.'],
    ['Marl and Sons', 'Forty yards of rope, as ordered. We cut it to thirty. Good luck.'],
    ['The Choir', 'You left your high note here. I have wrapped it carefully.'],
    ['Pip', 'I taught the listener a trick. It sits. It does not stay.'],
    ['Odile', 'Your umbrella. I know. But you did love it.'],
    ['Room 9', 'Keep the lamp lit. It is only curious about you.'],
    ['Mother', 'I ate. I slept. I am wearing the coat. Stop worrying.'],
    ['The Chess Club', 'Knight to E5. Take your time.'],
    ['Basil', 'I forgive you for the soup.'],
  ];
  const RELICS = [
    ['The Warm Stone', 'It has a heartbeat. It speeds up when you are sad.'],
    ['The Ever-Drip', 'A tap with no pipe. It has never stopped, and never made a puddle.'],
    ['The Second Shadow', 'Folded in a tin. It waves back.'],
    ['The Up-Feather', 'Drop it and it falls at the sky.'],
    ['The Quiet Bell', 'Ring it and the whole room forgets how to make noise.'],
    ['The Eye of Glass Orchard', 'It is always looking at the same spot, straight down.'],
  ];
  const LAST = ['You, my best student', 'I reached the bottom of the Fall. It is not a bottom. There is a door, and a light under it, and someone on the other side sorting letters. I waited to knock until I was sure you would come. Bring a bigger lamp. Your teacher, Odd Marrow'];
  // What the courier says out loud.
  const SAY = {
    start: ['Down we go, then.', 'Right. Lamp, hat, bad idea.'], bone: ['Something snapped. That was me.', 'Oh no. Legs do not bend there.'], cut: ['That is meant to stay inside.', 'Ow, ow, ow.', 'I am leaking.'], thud: ['Oof!', 'My poor knees.'],
    bleed: ['I feel light. Not the good kind.', 'Too much red.'], pain: ['It hurts to think.', 'Breathe. Just breathe.'], cold: ['I cannot feel my fingers.', 'So... cold...'], food: ['I would eat the parcel string.', 'My belly is talking.'], thirst: ['My tongue is a sock.', 'Is that pool clean? Do I care?'],
    sleep: ['Five minutes. Just five.', 'My eyes keep shutting.'], mind: ['Two lamps? I had one lamp.', 'Which way is up again?'], venom: ['My arm is... fizzing?', 'It is spreading. I can feel it.'], air: ['Cannot... breathe...'], drag: ['The Fall does not like me leaving.', 'My ears are ringing.'], germ: ['That does not smell right.'],
    wake: ['Good... morning?', 'I was having a nice dream.'], alarm: ['Something is here!'], relic: ['What IS this?', 'It is humming at me.'], parcel: ['Somebody is still waiting for this.'], heard: ['It heard me.'], dark: ['The lamp! No, no, no.'], drink: ['Tastes like coins.'], calm: ['Sew. Do not look. Sew.'], final: ['That is my name on it.', 'Odd Marrow. You are alive?'],
  };
  root.Letters = { of: q => (q.final ? LAST : q.relic ? RELICS[q.relic - 1] : LETTERS[q.letter % LETTERS.length]), say: k => { const l = SAY[k]; return l && l[Math.floor(Math.random() * l.length)]; } };
})(this);
