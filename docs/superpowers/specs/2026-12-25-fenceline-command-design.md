# Fenceline Command: design

Approved by the user on 2026-12-25 ("Go", after "Make it rts like defilade"). Zombies first; an enemy army is a later stage.

**Intent.** An RTS mode in the style of Defilade (squads that take cover, supply trucks, flags, field works), on a phone, in Fenceline's world. Names, models and code are original.

**Goals**
- Touch: drag to pan, pinch to zoom, tap a squad, tap where it goes. Mouse and keyboard work too.
- Squads: rifle (5), machine gun (3), engineers (3), medics (2). They take cover and shoot by themselves. A player's order always comes first.
- Economy: supply comes by truck from the west road; three flags bring men and raise supply.
- Building by engineers: barracks, medic tent, outpost, trench, wire, sandbags, machine gun nest.
- Ammunition is limited and refilled at the HQ or an outpost. Badly wounded men walk to the medic tent and come back.
- Zombie waves grow until the HQ falls. The side they come from is shown beforehand.
- Pause (orders still work while paused), double speed, saving on the device.

**Not in this stage:** enemy army, tanks, aircraft, online play, fog of war, destructible houses.

**Must not happen:** soldiers ignoring orders, slow play on phones, supply trucks the player can wall out by mistake (the two loudest complaints about Defilade are lag and ignored orders).

**Approaches considered**
1. A separate page sharing models, sound and people with the survivor game. Picked: each game's rules stay small and the survivor game cannot break.
2. A switch inside the existing rules. Those are written around one player, so nearly every rule would need two versions.
3. Replacing the survivor game. The user was told it stays.

**Constraints.** Static files, no build step, three.js r160, rules run in Node without graphics, at most 110 zombies alive, playable at 667x375 and 360x740.
