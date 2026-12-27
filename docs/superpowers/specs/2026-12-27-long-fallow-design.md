# Long Fallow: design

Approved by the user on 2026-12-27 ("yes, build it").

**Why:** a phone survival game like Day R Survival that people can download from Google Play. Players praise Day R for its big map and long play, and complain about grind, freezes and lost saves. Name, story, places, art and sound here are original.

**Story:** ten years after a fallout winter you leave Dunmere Farm to find who keeps sending a radio message in your sister Mara's voice.

## What the player does
- **Map:** a survey sheet with 25 or so places joined by roads. Tap one, see the hours and the water it costs, go on foot, by bicycle or by car (fuel and repairs). A broken bridge and a locked checkpoint divide the land in three.
- **Places:** search rooms once each. Some need a crowbar, a torch or cutters. Outdoors: wood, forage, water, fish, hunt. Weight limits what goes along.
- **Body:** food, water, rest, warmth, health, radiation; bleeding, broken bone, infection, sickness. Warning at 30, slow loss at 0, never instant death.
- **Making:** by hand, at a fire, at a workbench. A recipe shows once one of its parts has been found. The farm grows: bed, bench, stove, barrel, garden, fence, mast.
- **Fights:** turns. Each enemy shows its next move; guard, strike, heavy blow, shoot, step back, run. Before a fight: hide, run, pay or trade.
- **Ending:** Relay Nine, with a last choice of three.

## Rules
- Works offline. No ads, no purchases, no timers, no account, no data collected.
- Saves after every action, keeps the previous save as a backup, and a third save from the last sleep.
- Traveller: after death go back to the last sleep. Long Winter: one life, harder.
- Rooms refill thinly after 12 days, and water, wood and forage never run out, so nobody gets stuck.

## Approaches
1. **Chosen: 2D web game, upright, packed with Capacitor.** Light on cheap phones, same tools as the other games here.
2. 3D: heavier, smaller map. 3. Godot: starts over with new tools.

## Look (impeccable, Operate mode, code-led)
- **Idea:** the game is a land survey sheet printed in a few inks; fields left unplanted are the patterns on it. Refuses the usual black-and-rust ruin look.
- **Colours:** lichen green sheet, mustard field, lilac heath, wood green, water blue; panels in deep wood green with pale lichen text; mustard for the one main action; coral red only for danger.
- **Type:** Overpass (drawn from road signs) for names and numbers, Alegreya Sans for reading.
- **Pictures:** detailed pixel art drawn in code (asked for by the user on 2026-12-27: "Make pixel detail model"). People, animals and mutants are small solid models lit from one side and reduced to a few tones; places have bricks, planks, tiles and broken windows. They change with hour and weather.
- **Used** one-handed, upright, often in the dark: main actions at the bottom, 48 px targets.

## Limits
All art and sound made in code or under open licences: the ElevenLabs plan in use does not allow commercial work. Android 16 target, no permissions.
