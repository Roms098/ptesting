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
  const LAST = ['Every courier who came after me', 'They told you the bottom was the end of the line. It was the first post office. We wrote to the surface every day. If you are reading this in daylight, then at last one of us got through. Thank you for carrying it.'];
  root.Letters = { of: q => (q.final ? LAST : LETTERS[q.letter % LETTERS.length]) };
})(this);
