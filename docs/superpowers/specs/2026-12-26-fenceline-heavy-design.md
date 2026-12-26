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

## Riding, wounds and fire from outside

- **Riding.** `SEATS` gives five places on each vehicle. Riders on a tank or jeep can be hit; riders in a helicopter cannot, but a crash is worse. A helicopter told to unload lands where it is.
- **Wounds.** A shot can leave a limp or a bad arm. A man shot down bleeds for 38 seconds and may be saved twice, with less time each go. Medics come from 45 m and take half as long as a mate, who comes from 13 m. The helper drags him behind something first if they are in the open. The dead are thrown or fall the way the hit pushed them. Raiders are knocked down and limp, but nobody rescues them.
- **Smoke** hides both sides from each other for about 20 seconds.
- **Calls.** Mortars, an air strike and a drone each have a price, a wait and a pause. Raiders shell people who stay bunched up, with a spoken warning and a red ring. This makes sitting still less safe.
- **Smoke and fire** are flat cards in one draw call. Heat is a value from 0 to 1 that becomes a flame colour, then dark smoke lit by the sun. **Trees** are branches with leaf cards round a dark solid core, so hidden leaves cost nothing.

**Balance.** `LEVELS` in `cmd.js`. Simple robot players, who never call fire, won 13 of 14 on Easy, 8 of 14 on Normal and 2 of 14 on Hard. Raiders earn more for each flag they have lost, because taking all three early had been a sure win.
