# Ashwick Stands: design

**Why:** the user wants a phone game with the life of a village by day and Templar-time battles by night, with fights like real people, ki like in comics, wounds, and people you remember. The art and fight studies in `village/art/` were approved on 2026-12-26.

**Story (original):** Wystan, the gravedigger's son, died the first night the raiders came, and got up again. Only he can see the Ledger, a cold blue page that pays for every life kept. Ten nights until the Red Captain comes himself.

## One round
1. **Day.** Tap a villager, give a job: field (food), wood, wall (uses wood), train (skill), rest (heals). "Work the day" plays it: people walk to work and do it. Everyone eats 1 food at dusk.
2. **Ledger.** Points come from kept lives, spared raiders and one daily task. They buy: Wystan's ki rank 1 to 3, better iron, padded coats, bandages, a traveller who joins.
3. **Dusk.** The Ledger says who comes. Drag people to their places, or take a ready line.
4. **Night.** You are Wystan: thumb-stick to move, buttons for cut, dodge (still: parry) and ki. Orders to the line: hold, push, fall back. Everyone else thinks for themselves (`fight.js`).
5. **Dawn.** Who fell (graves by the chapel, for good), who is hurt, points.

## Rules that matter
- The wall is a line with a gateway. Better walls make the gateway narrower: 6, 4.4, 3 m. Raiders who get through carry food out of the barn.
- Whoever loses heart weighs the situation (asked for 2026-12-26). Way out free: run. Cornered, lame, badly hurt, out of breath, leader dead: kneel, and more readily if this village is known to spare people. Brave and cornered: a last stand. Left alone, a kneeling man gets up and runs. The reason is shown. Kneeling raiders are spared, and the Ledger pays 2 for each, 1 for each one killed or driven off.
- Villagers who run live, but remember it (less nerve next night).
- Three villagers carry a hidden spark. It wakes only when they would have broken. It cannot be bought.
- Wystan's own ki wakes on night 1.
- Lost when Wystan falls: try the same night again, or begin again. Saved every dawn and dusk.
- Wounds last: health, a bad arm or leg, healed by rest.

- **Cut off (asked for 2026-12-26):** a full blow from a sharp edge (axe, sickle, ki blade; never a club, spear or fork) can take a hand or a foot, and a killing blow to the neck can take the head. Whoever loses a hand or foot stops fighting at once and bleeds hard, but can live. Afterwards they never fight again: they work the field at half pace or teach others. The stump is bound in linen, the foot becomes a wooden leg. Wystan cannot lose a limb. "Blood" can be switched off on the title page.

## Not in this version
Romance and children, moving inside houses, more than one village, sound files, online play, other languages.

## Must not happen
A night that cannot end. A save that breaks the page. A villager with no way to be useful. Copying names, crosses, characters or art from Templar's Oath or the manhwa.

## Approaches
- **A. People drawn in advance as picture sheets, plain canvas (chosen).** One person takes 83 ms to draw, so live drawing is impossible on a phone. Costs a few MB of pictures and a build step for art only.
- B. Draw on the phone in the background and keep the result: small download, but minutes of waiting on the first night.
- C. Godot: the user chose plain web.

Each villager has one weapon for life, so one picture sheet per person is enough.

## Changed after the design (asked for 2026-12-26)

- **Aura instead of ki moves.** It lives in the weapon only: no flying cut, no glow on the body, no shock rings. It is on or off. On, it drains, cuts deeper and takes about half of a blow from the front. Off, it comes back. How long it lasts depends on the person: Wystan 10 seconds, later 15 and 21; Tam 5, Hild 6, Marta 7; the Red Captain 14.
- **Aura is rare and strong.** Wystan has it, the Red Captain has it, and in each village one other person is chosen (Tam, Hild or Marta, different each game, hidden until it wakes). A lit blade nearly doubles a wound, beats a plain guard aside, and frightens men who have never seen one.
- **Houses:** black tarred planks, thick straw roofs, crossed gable beams, painted doors. No stone chapel and no green roofs.
- **Giving up** has a reason (surrounded, cornered, lame, bleeding, out of breath, leader dead, your name for mercy). It is said over the man and told again at dawn.
