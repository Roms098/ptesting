# Fenceline Command: enemy army

Asked for by the user on 2026-12-25 ("Go add the enemy army"), the next stage named in the Command design.

**Intent.** An enemy army that fights the player for the flags, as in Defilade.

**Design**
- A second battle type beside Zombie waves, with its own save. Zombie waves is unchanged.
- The raiders have a camp in the east with two gun nests. They use the same ground, cover and flags as the player.
- They arrive in pairs of squads, take cover when they meet someone, fall back to refill when half are gone, shoot trucks, and every few minutes go for the HQ.
- Both sides start with 150 strength. A death costs one, and holding fewer flags drains it. Nothing left, or a lost HQ or camp, ends the battle.
- A shot at someone in cover hits about half as often.

**Approaches considered**
1. A separate battle type. Picked: the balance of the waves stays as it was, and each kind can be tuned alone.
2. Raiders and zombies in one battle. Livelier, but hard to balance and heavier on phones. Possible later.

**Not in this stage:** tanks, helicopters, raider supply trucks, difficulty levels, online play.

**Balance.** `PAY`, `RAIDERS`, `GUNS.raid`, `GUNS.rmg` and `STRENGTH` in `cmd.js`. A simple robot player wins about half its battles, in 11 to 14 minutes.
