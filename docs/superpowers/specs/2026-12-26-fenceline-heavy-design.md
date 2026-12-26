# Fenceline Command: vehicles, houses, countries and talk

Asked for by the user on 2026-12-25 and 26: tanks and helicopters, "more defilade", going into buildings, "each flag has country not small", "negotiate like CIVILIZATION", a third floor, appliances in houses, war damage from grenades and explosions, and soldiers who talk to each other.

**Design**
- Tanks need a factory, helicopters a helipad. Rocket teams, mines and close grenades stop tanks. Raiders have a vehicle fund of their own, so a tank comes on time even when they spend everything on soldiers.
- Houses have one to three floors (`STOREYS`). Each floor adds 4 m of sight and makes men a little harder to hit. Grenades only reach the ground floor. A squad takes the highest floor with room unless told otherwise. The view opens the chosen squad's floor.
- Every explosion on a house leaves a mark on the floor it hit: a hole, soot, broken furniture. Below half health it burns for 18 seconds. At nothing it is a ruin.
- Each flag stands for a country with land, a leader and an opinion of you. Gifts, trade, alliance, tribute, offers, and a ceasefire with the raiders. The countries are invented.
- Soldiers have names and talk in turns about what happens to them, or make small talk that fits where they are. The device's own voice reads lines near the middle of the view; it can be switched off.
- Countries' and soldiers' talk use dice of their own, so talking never changes how a fight goes.

**Approaches considered for floors**
1. Open one floor at a time, near walls cut low. Picked: people and rooms stay readable on a phone.
2. See-through walls. Muddled with many windows, and slower.

**Balance.** `LEVELS` in `cmd.js`. Simple robot players won 11 of 14 on Easy, 12 of 28 on Normal and none of 14 on Hard (Hard was measured before floors were added).
