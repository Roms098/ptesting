# Ashwick Marches: the open village (first step to a real-time open world)

**Asked:** "Make it rts open world", then "Focus village first". So this step turns the village into open land in real time. The march map and the battles stay as they are and are the next step.

**Goals:** you see and command people directly; the land is wide, partly unknown, and yours to build on; people live like people (work, supper, sleep, talk). One thumb on an upright phone is enough.
**Not now:** enemies in the valley (the user said "Not defending"), the whole county as one land, seamless battles.

## Approaches
1. The whole county at once: map, village and battles in one land. Most like the request, but the village would stay thin. Next step.
2. **Village as open real-time land, march and battles kept (picked, from "village first").** Same saved game, same people, so nothing that works is lost.
3. A new game beside the old one: two half games.

## Rules
- The valley is 72 by 96 m. Village in the middle, a stream with one bridge to the north, woods round it. What nobody has seen is dark. Seven things to find.
- One season is 120 seconds: 84 of work, 14 of supper at the fire, 22 of sleep. At dawn everybody has eaten, `town.js` does the rest (healing, hearts, winter wood, thieves, tax).
- Work is real walking: field to storehouse, tree to storehouse, wood to forge. A closer storehouse means more. Pace depends on wounds, hunger and hearts. Woods can be used up and grow again in spring. In winter field workers cut wood.
- Tap a person (or hold and drag a box, or "All"), then tap what they should do: tree, field, forge, training post, building site, person, empty ground.
- Buildings go where you put them and people have to build them. New: house (two beds), storehouse, field. One house is broken at the start and can be repaired. A free bed, food and good hearts bring one new person at dawn.
- "Walk" takes Wystan by the hand: stick and one button that does what is nearest.
- Speed: stopped, 1, 2, 4.
- "Let the season pass" and marching use the old season sums for what is left of the season, so time cannot be earned twice.
- Old saved games go on: missing land is made fresh.

## Parts
`land.js` the valley, what blocks the way, finding a way. `village.js` people and time. `view.js` drawing the valley. `town.js` keeps seasons, food and the saved game. `main.js` screens and hands.

Checked by: tests for each rule, a full season in the browser on phone sizes, screenshots.

## Added: the screen layout

The user sent two screenshots of a modern survival game and asked for a similar layout in a medieval look. What was taken is only the order of things on the screen: health, breath and needs top left with a task card under them; hour, tool buttons and a round map top right; a stick on the left, one big button with smaller ones round it on the right; the held weapon at the bottom; a pause board with a column of buttons. Everything is drawn anew as dark boards with iron edges, a map like ink on hide and signs of our own (`icons.js`). So Wystan is led by hand from the start, and commanding people opens as a small board. Sideways is supported on every page; the battle keeps its narrow field in the middle until the battles move into the open land.
