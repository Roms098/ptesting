# Stick and Steel

A third-person sword fight with stick figures, in the browser. Plain scripts, no build step; three.js 0.170 draws it.

- **Fight**: five rivals, best of three rounds. Beating one wins their weapon.
- **Combo school**: six combos, one button at a time. The next button is gold and lights up fully when it may be pressed.
- **Crowd**: waves; at most two swing at once.

## The fight
All moves, weapons, rivals and lessons are data in `moves.js`; the rules are in `sim.js` and know nothing of the picture. A body is standing, hurt, stunned, in the air, pinned on the wall, down or getting up, and each hit moves it from one to another. Hits that land open the next move earlier (`on`) than misses (`off`). Every hit of a combo does less and makes the body fall faster, so combos end. Guard at the last moment parries, a late dodge gives spirit, armour swings through light cuts, Dodge in the air lands on the feet.

`pose.js` holds the key poses, bends arms and legs, and has the loose body used when someone is thrown. The button pictures are drawn from the same poses. `view.js` draws, `main.js` has menus, touch and keys, `sound.js` the sound.

Keys: WASD move, J attack, K guard, Space dodge, U I O P skills, L Nine Strokes, drag to look, Esc pause.

## Check
- `node --test sim.test.js pose.test.js`
- `art/go.sh <folder> '<query>' …` pictures of any moment (`do=0:atk,10:s0&at=30`, see `art/scene.html`)
- `node art/play.js <folder> [w h]` plays the real page with taps
- `./pack.sh` collects the game in `dist/`

Fonts: Protest Strike, Alegreya Sans (OFL, licences beside them). Steel, swing, shield, flesh, cheer and horn were made with ElevenLabs on a free plan: not for sale. The names, moves and art are our own.
