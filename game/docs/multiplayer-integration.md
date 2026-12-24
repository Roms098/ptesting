# Online battles

One against one, best of a single match. Rooms last one match and then close.

| Entry | matchKey | How |
| --- | --- | --- |
| Find an opponent | `duel` (pool, 2 teams of 1) | public search |
| Play a friend | `friend` (private room, 2 seats) | the host shares the room code |

- `online/room/room.ts` is the server. It runs the game's own rules (`engine.ts`, copied from `engine.js` by `online/build.sh`), checks every action and hides the other hand and both draw piles.
- `online.js` is the browser side. `main.js` shows what the server sends and never changes an online match itself.
- Everyone's cards count as level 1. The server gives 75 s a turn (players see 60). Two missed turns in a row lose. A lost connection has 30 s to come back. Giving up or leaving loses.
- Rewards: the room calls `duel_done` in Logic, which pays 50 candy for a win and 10 otherwise, once per match, for ten battles a day.

After changing `engine.js`: run `online/build.sh`, deploy the room, then publish the game. Players on an older version keep their rules only if the change is compatible; otherwise raise `onlineCompatibilityRevision` in both JSON files.

## Try it locally

    cd online && npm install --install-links && npm run mock

Then serve `dist/` and open `index.html?builda_mock_shell=1&builda_mock_player=ann` and the same with `bob` in a second browser.

## Release order

1. `./.builda-agent/builda logic publish --release-key rev:4`
2. `./pack.sh`, then `./.builda-agent/builda publish dreadlings-web.zip`
3. `./.builda-online/bin/builda-online deploy online/room builda.online.json`
4. Release the game in the Builda app.

## Checked locally

Full matches between two clients, illegal and out-of-turn actions refused, hidden cards never sent, reconnect, disconnect forfeit, giving up, turn timeout, a player who never sends a team, private code, third player refused, two rooms at once. Not covered by the local server: real matchmaking and real network quality.
