# Ashwick Marches: the whole county is one open land

Asked for: "Yes, make the whole county one open land", after I offered: walk to the enemy and fight there without changing screens, with the same screen layout.

## What the player gets
- One land, 236 x 370 m. Ashwick's valley stays exactly where it was, so old games go on. Mill, camps, free villages, river, bridges, roads and castle stand where the county map shows them (0.8 m for one point of the map).
- Walk there with the thumb, or press "March" on the map: Wystan and everyone with the work March walk there by themselves along the roads. Touching the stick takes over.
- Enemies stand at their posts behind their fence. Come within about 20 m and the lower right buttons become Cut, Dodge, Aura and Bind, and the four orders appear. No other screen opens.
- Two gates in every camp: the south one is watched, the back one is open to whoever walks round.
- Walking away (25 m) is the retreat. After a victory our flag goes up on the spot, the points page opens, and the game goes on from there. The dead lie where they fell until morning.
- Free villages are places to walk to; you give the food there.
- Time keeps running at home. While an enemy is awake the sun waits, so no season ends in the middle of a fight. People on the road at dawn eat double and do not heal, unless they are in a place we hold.

## Approaches
1. **One continuous land (chosen).** Everything on one grid, one camera, one screen. More to draw, so the ground is painted in small pieces when it is needed and forgotten later.
2. Separate lands joined at the edges. Cheaper, but every edge is a screen change, which is what was asked to go away.
3. Keep the old battle screen and only open it at the camp. Same problem.

## Parts
- `county.js`: where places, roads, water, fences and houses are. Only facts.
- `land.js`: the grid, trees, what is known, ways (long ways use the roads).
- `battle.js`: `open` fights use the land's grid, a fence with two gates, and people can join late (`enlist`).
- `village.js`: `front()` puts a garrison in place when Wystan comes near, starts and ends the fight.
- `town.js`: `settle()` writes the result into the game without ending the season.
- `view.js` draws it all; `draw.js` keeps the fighters and the county map. The old camp and battle screens are gone.

## Not in this step
Patrols that walk the roads, enemies who attack our places (the player said: not defending), riding.
