# IRON FRONT - handoff (Agent 1 -> Agent 2)

Branch `shalev`. This replaces the earlier RTS (still on `main`) with the Emperor-and-village multiplayer game
described in the "IRON FRONT - AGENT 1" brief (prompts 1-10). Read `CLAUDE.md` for the code map; this file is
about status, decisions and what is left.

## Decisions that shape everything

- **No server.** Release one adds no server capability, so multiplayer is peer to peer: the room creator's
  browser is the authority and runs the whole simulation; other players connect over WebRTC through PeerJS.
  Only the public PeerJS signalling service (0.peerjs.com) is contacted, to introduce the browsers; game data
  then flows browser to browser. No accounts, no storage outside the browser.
- **Authoritative host, intent-only clients.** Clients send WASD input and actions; the authority validates
  every rule (reach, line of sight, money, stock, timing, role) and sends each player a view filtered for them.
- **Authority migration.** The authority snapshots the full state to the next player in line every second; if
  it disappears, that player re-hosts under the same room code and everyone reconnects with their token.
  Measured in the browser: the round continues after about 6-8 s (the detection timeout plus reconnect).
- **One rules file.** Every number lives in `game/src/rules.js`. Balance by editing it; the tests read it too.
- **Accelerated clock for testing**, not shortcuts: dev speed (x4/10/30) runs the same transitions faster.

## Status by prompt

| Prompt | Topic | Status |
|---|---|---|
| 1 | Lobby: private rooms, codes, names, ready, Emperor volunteer / appoint / vote (tie -> host) | done, browser-tested (3 tabs, local + real PeerJS) |
| 2 | Island, fixed camera, WASD, collision, gates, roofs fading, click-select / reach hints | done, browser-tested |
| 3 | Rice: Mill sacks, carrying, granary delivery, food crisis with fair per-villager resolution | done, browser-tested (pickup, delivery, crisis loss -> elimination -> result) |
| 4 | 7-day schedule, decree cards (2 major + 2 mini, pick 1+1, auto-pick), happiness | done, browser-tested (cards UI, confirm, effects) |
| 5 | Guards: posts, sight/FOV/foliage, chase/search, Emperor watch/control, travel ban, thieves | done; watch/control browser-tested, AI and thieves covered by tests only |
| 6 | **missing from the pasted brief** | a minimal boatman escape stands in (Day 5+, 150 coins, 2 seats, cutscene), browser-tested; see Open questions |
| 7 | Jobs (Blacksmith, Courier), wallets, Market Day stall, Village Parade, tax collection | done; smith loop browser-tested end to end, the rest by tests |
| 8 | Rebellion economy: merchant, store, guns, armour, ability, horse, pets, upgrades | done; store + purchases browser-tested |
| 9 | Early/final uprisings, commander vote, succession, palace battle | done; offer/store/vote/battle/shooting browser-tested, succession by tests |
| 10 | Results, Play Again, refresh/disconnect recovery, capacity, handoff | done; refresh + host migration browser-tested; this file |

`npm test`: 127 checks, all passing. Capacity (simulated): 31 players, 0.04 ms per tick, 29 KB full state.

## Fixed during browser testing (worth knowing)

- A 2-player room (one villager) ended at once ("one villager left"): the last-survivor rule now applies only
  when the round started with more than one villager.
- Early uprising offers appeared with fewer than 2 living villagers (they can never succeed): now skipped.
- Rebels gathered right between the two village-gate guards and died in seconds: the rally point is now the
  village square, and gates unlock when the battle starts.
- Palace defenders now hit as hard as their readiness (62% on day 1 ... 100% late), like their health.
- Interaction reach 3.0 -> 3.5: with the angled camera, 3.7 units looks like "right next to them".
- NPC dialogs dock at the bottom so they do not cover your own character.
- News lines carry their own day.
- Trees no longer grow on piers, bridges or where NPCs stand (a crown hid the player at the boatman).

## Known limitations and risks

- **Trust:** the host's browser is the authority, so a determined host can cheat (edit state in the console).
  Fine for friends; not for public matchmaking. A real fix needs a server (release two).
- **Networks:** WebRTC without a TURN relay fails on some strict corporate / mobile NATs. PeerJS's public
  signalling server is a dependency with no SLA. Self-hosting PeerServer + a TURN server would fix both, but is
  server capability.
- **Host tab:** the simulation keeps running in a background tab (Worker metronome), but if the host closes the
  tab or sleeps the machine, the room pauses ~6-8 s until migration finishes.
- **Balance is untuned:** happiness swings, offer chance curve, guard damage vs. rebels, crisis 60% target,
  prices and pay are first guesses from the brief. Needs real playtests with 5-10 people.
- **Art:** procedural low-poly people and buildings (no external models). Sounds reuse the old sci-fi effect set
  (`sound.js`), which fits the island poorly; replace with period-appropriate sounds.
- **No touch controls** (desktop keyboard + mouse only). No reconnect UI beyond the status bar.
- Not browser-tested yet (covered by the Node tests only): guard chase/search AI on screen, thieves at dusk,
  courier routes, Market Day stall purchases, parade lanterns, tax collector, merchant purchases, succession
  after a commander falls, Day 7 final rebellion, 10+ real players.

## Where to add things

See "Extending" in `CLAUDE.md`. In short: cards in `CARDS` + `Room.applyCard`/`enterDusk`; jobs in
`island.js` NPCS/STATIONS + `simplay.act/use` + `ui.renderDialog`; gear in `GEAR/UPGRADES/MERCHANT`;
map in `island.js`; models in `people.js` / `scene.js`. Add a test in `tests/sim.test.js` for every rule.

## Open questions for the owner

1. Deploy this branch to dev/production? It replaces the live RTS game (I did not deploy it).
2. Commit / merge `shalev`? (Nothing was committed.)
3. What was Prompt 6? The boatman escape is a placeholder.
4. Is depending on the public PeerJS signalling server acceptable for release one?
