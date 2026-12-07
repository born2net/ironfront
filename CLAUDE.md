# CLAUDE.md - IRON FRONT

Guide for Claude Code (and humans) working on this project. Read this first; `HANDOFF.md` has the design
decisions, the test status and the open questions.

IRON FRONT is an ORIGINAL multiplayer browser game: a fictional river island in the style of late-1880s central
Vietnam. One player is the Emperor (palace, decrees, guards); everyone else is a villager (work, rice, coins,
uprisings). A round is seven in-game days. Plain ES modules + three.js, **no build step, no game server**:
the room runs in one player's browser and the others connect peer to peer (PeerJS / WebRTC).
This repo is PUBLIC (GitHub `born2net/ironfront`, GitHub Pages). Never commit server names, paths, keys or
any internal infrastructure; those live only in the gitignored `deploy/` folder (see `deploy/DEPLOY.md` locally).
(The branch `main` still holds the earlier RTS version of IRONFRONT.)

## Layout

```
index.html          landing page (GitHub Pages home): hero, screenshots, features, controls
site/img/           landing page screenshots
game/               THE GAME (this folder is what gets deployed/served)
  index.html        game page: lobby, HUD, Emperor panel, decree cards, dialogs, rebellion store, uprising,
                    results, escape cutscene, all CSS; loads vendor/peerjs.min.js (classic script) + importmap
  src/rules.js      EVERY tunable: speeds, day lengths, happiness, food, guards, thieves, economy, shop, gear,
                    upgrades, merchant, rebellion formulas, decree CARDS, palette, fmtTime
  src/island.js     the map as data: coast, river, bridges, ponds, places (HOME, PALACE...), walls, gates,
                    buildings, stalls, forests, roads, stations, NPCs, visitors, spawns, guard posts, trees
  src/physics.js    Field: fine collision grid (0.5 cells: solid/water/forest/gate), move with sliding, lineFree,
                    sight (walls, foliage), coarse nav grid + A* path; shared by authority AND clients
  src/sim.js        Room: the authoritative state machine (lobby, Emperor selection, match, days/phases, decrees,
                    crisis, end, results, Play Again), per-player view() and positions(), handle(pid, msg)
  src/simplay.js    actors: movement, wallets, rice + crisis, every villager action (act), shops and gear, combat,
                    uprisings (offer, store, commander vote, battle, succession), disconnect/reconnect
  src/simnpc.js     guards (patrol/alert/chase/search AI, Emperor watch/control), visitors (merchant, parade,
                    boatman), thieves, tax collection, palace defenders
  src/bots.js       computer players for test mode (act only through Room.handle, like a human)
  src/net.js        Net: create/join a room, PeerJS or ?net=local transport, authority host loop (ticks, views,
                    positions, snapshots), heartbeat, authority migration, refresh recovery
  src/scene.js      builds the 3D island from island.js (terrain, water, walls, gates, buildings, roofs, trees,
                    stations, bridges); heightAt(x, z)
  src/people.js     low-poly people (villager, emperor, guard, defender, npc, thief), pets, sacks, name tags
  src/ui.js         every HTML screen; buttons carry data-do="..." and route to one handler in main.js
  src/main.js       client: renderer, fixed follow camera, WASD + prediction, entity sync/interpolation, click
                    picking, keys, roof fading, commander route arrows, effects, minimap, window.ironfront hook
  src/sound.js      Web Audio effects (sfx.*), music, mute (M) - kept from the earlier version
  src/version.js    VERSION + BUILT (auto-bumped by npm run rsync)
  vendor/           three.js 0.187.0 (+ unused addons), PeerJS 1.5.4 (MIT, LICENSE-peerjs)
tests/sim.test.js   Node test suite for the rules (npm test)
deploy/             LOCAL ONLY, gitignored: deploy.sh, release.sh, cpFiles.sh, DEPLOY.md
_work/              LOCAL ONLY, gitignored: scratch
```

## Running / testing

- `npm run serve` (or `cd game && python -m http.server 8765 --bind 127.0.0.1`), open http://127.0.0.1:8765/
  (ES modules do not load from `file://`). Python's server caches loosely: hard-reload (Ctrl+Shift+R) after edits.
- `npm test`: the rules suite (lobby, rice, crises, decrees, guards, thieves, jobs, market, tax, gear, uprisings,
  succession, escape, results, Play Again, migration, capacity). Run it after every rules change.
- Test mode: the first screen's "Test as a villager / Emperor" buttons (or `?test=villager&bots=5`) run an
  offline room with bots; the bottom bar has speed, skip phase and summon boatman.
- URL switches: `?net=local` - rooms over BroadcastChannel between tabs of one browser (no network; use it for
  multi-tab testing); `?dev` - "skip phase" button for the host; `?room=CODE` - fills the join box.
- Lobby "Developer settings" (host): clock speed x1/4/10/30, forced decree hand, force an uprising offer tonight.
- Console hook: `window.ironfront` = `{view, net, scene, camera, ents, me, version, act, fx}`. On the authority tab
  `ironfront.net.room` is the live Room: `R.s.match` is the state; after changing it set `R.isDirty = true`;
  `R.devSkip()` jumps to the next phase boundary.
- Verify in a browser with three tabs (`?net=local`); the console must stay free of errors.

## Architecture (the rules in one place)

- Authority = the browser that created the room (`Net.host`). It runs `Room.tick` 20 times a second (Worker
  metronome, so background tabs are not throttled) and is the only place where rules are decided.
- Clients send intents only: `{type:'input', mx, mz}` (screen-relative WASD) and `{type:'act', a, ...}`.
  Every act carries `mid` (match id); acts from an older match are ignored.
- The authority sends: `view` (the full state filtered for that player: the Emperor gets the hand, villagers do not;
  hidden villagers have x/z null for the Emperor; private news), `pos` (compact positions ~10 Hz, culled around the
  player's focus), `toast`, `receipt` (wallet changes), `fx`, `cutscene`, `store`.
- The client predicts its own movement with the same `field.move` + `speedOf`, then reconciles (snap if > 4 units).
- Migration: every second the authority sends a snapshot to the next player in line (lowest join order, connected).
  If the authority is silent for 6 s, that player re-hosts the room under the same code and the others reconnect
  with their tokens (sessionStorage; the authority keeps SHA-256 hashes).
- Refresh: `sessionStorage 'ironfront.room'` = {code, name}; a reloaded tab rejoins as the same player.
- State is plain JSON (it is what gets snapshotted): never put class instances, functions or Maps in `R.s`.
- Randomness that affects rules uses `R.rng()` (seeded, `M.seed`), never Math.random().

## The round

- Lobby: join (name, max 40 players; tested up to 31), "I would like to be the Emperor", the host appoints a volunteer or opens a
  vote (tie: the host chooses), ready, the Emperor starts (needs >= 2 connected, all ready). Choosing an Emperor
  clears ready flags. Play Again returns everyone to the lobby with the same room.
- Days (`DAYS` in rules.js): 1 work day, 2-3 Emperor days, 4 Market Day, 5-6 Emperor days, 7 final. Each day:
  morning (30 s, decrees), day, dusk (last 30 s: crisis resolves, merchant leaves, gates lock, thieves come).
- Decrees (`CARDS`): 2 majors + 2 minis dealt (weighted, at most one obligation), pick one of each; timeout =
  the court picks. Happiness changes once. Obligations passed over have consequences (thieves, shortages).
- Food crisis: target = ceil(60% of living villagers) sacks to the granary before dusk. Safe = delivered a sack
  yourself or hold a relief ration (Open Granary). Short = everyone unsafe is eliminated.
- End: village wins if the Emperor falls in a battle. Emperor wins at the end of day 7 (final rebellion fails or
  nobody rises) or when only one villager is left of several (that one is the Survivor; a 2-player room plays on).
- Uprising: after a day (1-6), chance `REBEL.offerChance(happiness)` if >= 2 villagers live; offer 20 s (>= 2
  volunteers), store 40 s, commander vote 20 s (tie: earliest joiner), battle 150 s from the village square.
  Defences scale with the original villager count and the day. Early defeat: survivors go home, round continues.
- Boatman: 2-3 secret visits (host setting) on days 2-6 inside the working day, one seat each, fare
  `ECON.boat.price`; seen only by villagers within `ECON.boat.hear`; purchase = simplay `boat()`; the departure
  scene and the escaped player's island ending are client-only (main.js). Other players' wallets are not sent.

## Extending

- A decree: add to `CARDS` in rules.js (lot, tone, happy, timing, weight, name, text, optional eligible /
  obligation / rare / always), then its effect in `Room.applyCard` (morning) or `enterDusk` (dusk); add tests.
- A job / errand: an NPC in island.js `NPCS` (role), stations in `STATIONS`, the steps in simplay.js `act` /
  `use`, the dialog in ui.js `renderDialog`, payouts in `ECON`.
- Gear: `GEAR` / `UPGRADES` / `MERCHANT` in rules.js; effects in simplay.js (`speedOf`, `armourOf`, `fire`, act
  'ability' / 'mount'); looks in people.js.
- Map: island.js only (data); scene.js draws it and physics.js derives collision from it. Check walking times
  (gate -> mill platform ~28 s, square -> palace ~65 s) after moving things.

## Version and deploy

- `game/src/version.js` holds `VERSION` and `BUILT`; `npm run rsync` bumps the patch number and deploys to dev,
  `npm run release` ships the same version to production. Details only in `deploy/DEPLOY.md` (local).
- Cache busting: the deploy adds `?v=<version>` to the `src/main.js` script tag and to every relative import in
  `src/` - in the uploaded copy only. So write imports as `from './name.js'` (single quotes, relative, flat in
  src/, no query). `vendor/peerjs.min.js` is a classic script tag and is not stamped (it is pinned).

## Conventions

- Plain modern JS, 4-space indent, no frameworks, no bundler; keep `vendor/` pinned (three 0.187.0, PeerJS 1.5.4).
- Rules live in sim*.js and read numbers from rules.js; the client never decides an outcome.
- Only CC0 / permissively licensed assets; credit every third-party file in README.md.
- Original names, art and map only; the island is fictional.
