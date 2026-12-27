# Long Fallow Implementation Plan

**Goal:** a finished offline survival game and the files needed to put it on Google Play.
**Architecture:** `data.js` (lists and words) and `sim.js` (rules, no drawing, all state in one JSON object `G`) run in Node and in the page. `art.js` draws, `sound.js` plays, `main.js` is the screens. `mobile/` wraps `dist/` with Capacitor.
**Tech Stack:** plain JavaScript, canvas, Capacitor 8, Android SDK 36.
**Spec:** `docs/superpowers/specs/2026-12-27-long-fallow-design.md`
**Execution:** native, in this session; the user has already said to build.

## Global Constraints
- No network requests, no permissions, no third-party art or sound without a commercial licence.
- Every change to `G` goes through `Sim`; `main.js` saves after each.
- Same seed and same actions give the same game.

## Review Focus
1. App killed in mid-trip or mid-fight: reopening continues there.
2. Damaged or old save: the backup loads, never a blank screen.
3. Double tap on an action: it happens once.
4. Overweight, with food and water gone far from home: still a way on.
5. Small phone (320 px) and large text: nothing cut off or out of reach.

## Tasks
- [ ] **1 Rules.** `data.js`, `sim.js`, `sim.test.js`. Tests: every item a recipe, gate or door needs can be had in order; crafting is all or nothing; needs run at the planned hours; save and load mid-trip and mid-fight give the same future; rooms refill; fights end; dying and going back.
- [ ] **2 Robot.** `bot.js` plays whole games on many seeds; tune until a careful robot finishes most games on Traveller.
- [ ] **3 Pictures and sound.** `art.js`, `sound.js`: map, one picture per place, enemies, item icons.
- [ ] **4 Screens.** `index.html`, `style.css`, `main.js`: map, place, bag, make, you, fight, story, trade, settings, death, end.
- [ ] **5 Play test.** `art/play.js` plays with real touches at 320, 390 and 768 wide; look at every screen.
- [ ] **6 Android.** `mobile/`: app bundle, test APK, icon, splash, back button, targetSdk 36.
- [ ] **7 Store.** `store/`: listing text, icon 512, feature graphic 1024x500, 6 to 8 screenshots, privacy policy, steps for the user.
