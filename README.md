# RAGE – Beat the Wall

A multiplayer web game based on the 1975 board game *Blockade*: race your pawns to a rival's home and drop walls to block them.

**Modes:** 1v1 online · 4-player online · knockout tournaments (up to 8) · vs bot · pass & play
**Extras:** Google login · daily streak map · winner/champion share cards · invite links · turn timer · spectating · rematch

It's plain HTML/CSS/JS with no build step. Firebase is loaded from Google's CDN.

---

## 1. Try it locally (offline demo)

ES modules don't run from `file://`, so serve the folder:

```bash
cd rage-beat-the-wall
npx serve .          # or: python3 -m http.server 8080
```

Until you add a Firebase config, the app runs in **offline demo mode**. The bot games, pass & play and the streak map (saved in localStorage) all work there.

## 2. Connect Firebase

1. Go to https://console.firebase.google.com and click **Add project**.
2. Open **Build → Authentication → Sign-in method** and enable **Google**.
3. Open **Build → Firestore Database → Create database** and choose production mode with a region near your players (e.g. `asia-south1` Mumbai).
4. In **Project settings → Your apps**, add a **Web app** and copy the `firebaseConfig` object into `js/config.js`.
5. In **Authentication → Settings → Authorized domains**, add the domain you'll host on. `localhost` is already there.

## 3. Deploy (Firebase Hosting)

```bash
npm i -g firebase-tools
firebase login
firebase use --add                    # pick your project
firebase deploy --only hosting,firestore:rules
```

After it's live, put your URL in `GAME.shareUrl` in `js/config.js` so it shows up on share cards.

---

## Rules used

| | 1v1 | 4 players |
|---|---|---|
| Board | 11 × 14 | 13 × 13 |
| Pawns | 2 each | 2 each |
| Walls | 9 horizontal + 9 vertical | 5 + 5 |
| Goal | either of the opponent's home squares | the diagonally opposite corner's homes |

- A turn is **move one pawn 1–2 steps** (you can turn between steps), **then place one wall**. Once your walls run out, you only move.
- Walls are 2 squares long and can't overlap or cross other walls.
- A wall can't cut any pawn off from its goal (checked with BFS).
- Pawns can hop over other pawns but can't pass through walls. A pawn can't land on another pawn unless that square is its goal.
- 4-player rooms can start with 2–3 players. Empty seats are removed from the board.

All of these numbers are at the top of `js/engine.js` (`MODES`, `MAX_STEPS`) if you want to tune them.

## Files

```
index.html
css/style.css
js/config.js      Firebase config + game settings (turn timer, share URL)
js/engine.js      rules engine (pure functions, shared by every mode)
js/bot.js         AI: races its shortest path, walls whoever is leading
js/board.js       SVG board, move and wall input, mini board for cards
js/online.js      Firestore rooms, moves (transactions), tournaments
js/streak.js      daily streak, stats, heat-map
js/sharecard.js   1080×1350 winner card (Web Share API / download)
js/app.js         screens and routing
firestore.rules   security rules
firebase.json     hosting + rules deploy config
```

## Firestore data

- `users/{uid}`: name, photo, games, wins, best, `days: { "2026-12-04": { g, w } }`
- `rooms/{code}`: mode, status (`lobby | playing | done`), players, playerIds, `state` (the full board), turnStartedAt, winnerUid, tournament, match, rematch
- `tournaments/{code}`: name, cap, host, players, `matches[]` (round, slot, a, b, room, winner), champion

Every move runs in a **transaction** that checks the board version and re-runs the engine, so two players can't act on the same turn.

## Known limits for v1 (next steps)

- **Anti-cheat:** moves are validated in the client. Security rules only restrict who can write. For ranked or competitive play, move `act()` into a Cloud Function.
- **Timer:** uses each device's clock. A big clock difference can make the countdown look off.
- **No matchmaking queue yet.** Players join by code or invite link. A "Quick match" queue would be the next feature to add.
