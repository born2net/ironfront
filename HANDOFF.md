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
| 6 | Boatman escape, private departure scene, spectating | done; rules by tests (race, rice, expiry, cap, two rooms), offer/scene/spectate/island ending browser-tested in test mode |
| 7 | Jobs (Blacksmith, Courier), wallets, Market Day stall, Village Parade, tax collection | done; smith loop browser-tested end to end, the rest by tests |
| 8 | Rebellion economy: merchant, store, guns, armour, ability, horse, pets, upgrades | done; store + purchases browser-tested |
| 9 | Early/final uprisings, commander vote, succession, palace battle | done; offer/store/vote/battle/shooting browser-tested, succession by tests |
| 10 | Results, Play Again, refresh/disconnect recovery, capacity, handoff | done; refresh + host migration browser-tested; this file |

`npm test`: 165 checks, all passing. Capacity (simulated): 31 players, 0.04 ms per tick, 29 KB full state.

## The boatman (Prompt 6)

- **Visits.** At match start the room plans its visits from the seeded rng: 2 or 3 (the host's lobby setting
  "Boatman visits per round", default 3; about one room in three gets one fewer), on distinct days among 2-6,
  each inside the working day: from 10 s after the morning decrees up to 2 s before the dusk settlement, staying
  `ECON.boat.stay` = 90 s at one of five reachable shore spots (`BOAT_SPOTS`, 24-71 s on foot from the square).
  Never on Day 1, Day 7, during decrees, dusk, an uprising or the results. A visit counts when he arrives,
  bought or not. When the phase changes or the match ends the offer closes for everyone.
- **Secrecy.** The plan (`M.boat`) is never sent to players. A villager sees the boatman only within
  `ECON.boat.hear` = 45 units of themselves (a spectator: of the villager they watch); the Emperor never does,
  and there is no news about him. Other players' wallets are no longer sent to anyone.
- **Fare: 250 coins, fixed.** Measured with bots at human click pace (one action every 1.5-2.5 s) forging
  nonstop: 84-144 coins after Day 1, 168-264 after Day 2, 276-444 after Day 3. 250 = about 21 forge batches
  (12 coins each) or about 10 Mill parcels (26 coins, ~60 s round trip): roughly two full working days, so a
  saver who also hauls rice and pays the tax can afford it by Day 4-5.
- **Purchase.** Clicking the boatman opens a private offer (fare, balance, "Leave the island and spectate the
  rest of this match.", Accept / Walk away; the shortfall if short). Opening it reserves nothing. Accept sends
  `{a:'boat', visit}`; the authority checks the visit is here and is the one offered, the phase, reach and
  money, then in one step charges once, marks the seat sold (he leaves for everyone), drops a carried sack where
  the buyer stood, stops their job/errand/movement, marks them Escaped, announces "<name> has escaped." once and
  runs the end-of-round check (one active villager left of several: the Emperor wins, that villager is the
  Survivor, the buyer keeps Escaped). A second, stale or expired accept gets "The boat has already left." and
  keeps every coin. The original villager count is kept for rebellion difficulty.
- **Departure scene.** Only the buyer receives it. It is local (the purchase is already committed): their own
  character at the hidden cove (not on the map), the rowboat, the boatman, pulling out to sea, with Skip. Then
  they spectate living villagers (Q / E); if the escape ended the round, the results come after it.
- **Results.** Escaped players see their own character in a victory pose on a tiny island barely bigger than
  the rowboat, beside the results panel; everyone else sees the normal results.
- **Tests run.** Node: plan bounds over 20 rooms, room cap setting (host only), visibility (near / far /
  Emperor), wallets hidden, shortfall, two accepts (one charge, one cutscene, one announcement, loser keeps
  coins), spectator limits, escape while carrying rice (sack dropped, recovered and counted once), expiry with
  the offer open, a stale accept, dusk closing an offer, the 3-of-3 cap, last-villager result, a second room
  with its own cap and boatman. Headless: 12 full bot matches, sold seats always equal escapes, no exceptions.
  Browser (test mode): hover label, offer with shortfall, Accept, departure scene, Skip, spectating, the island
  ending, Play Again.

## Test mode

The first screen has "Test as a villager" / "Test as the Emperor" (and a number of computer players). It starts a
round at once in an offline room (no network) with bots that work, carry rice, pay tax, sometimes take the
boatman, join uprisings and fight. The bar at the bottom sets the clock speed (x1/4/10/30), skips a phase and
summons the boatman (the next planned visit comes now; the cap still holds). Play Again restarts a test round.
URL shortcut: `?test=villager` or `?test=emperor`, `&bots=N`. The lobby's developer settings also have "Fixed
boatman plan" (days 2-4, 20 s into the day) for repeatable multi-tab tests.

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
  The same goes for secrets: the authority, and the next player in line (who receives the 1 s migration
  snapshot), hold the full state, including the boatman's visit plan and every wallet, and could read them
  in devtools. Views sent to everyone else are filtered. The dev/test buttons (skip, summon boatman) are
  host-only, and the host already holds everything.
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

1. Not browser-tested with several real people yet: two humans accepting at the same moment (covered by tests).
2. Commit / merge `shalev`? (Nothing was committed.)
3. Prompt 6 is now built from the brief you sent; is a fare of 250 (about two working days) right?
4. Is depending on the public PeerJS signalling server acceptable for release one?
