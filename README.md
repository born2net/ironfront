# IRON FRONT

**A multiplayer browser game about an island, an Emperor, and a village that has had enough.**
One player rules from the palace; everyone else lives in the village, works, carries rice, survives the
Emperor's decrees, and decides whether to rise. Free, no install, no accounts, no game server: the room
lives in the browsers of the players (peer to peer).

**Play:** https://born2net.github.io/ironfront/game/  ·  **Home page:** https://born2net.github.io/ironfront/

## The island

A fictional river island in the style of late-1880s central Vietnam: the **Home Village** with its forge,
granary and shrine; the **Mill Town** to the west where rice is milled; the **Market** across the river; the
walled **Palace** in the north east where the Emperor sits; and the roads between them, watched by guards.

## How a round goes

- **Lobby.** One player creates a private room and shares its 5-letter code. Players who want the throne say so;
  the host appoints one of them or opens a vote. Everyone readies up; the Emperor starts the round.
- **Seven days.** Each day has a morning, a working day and a dusk. On the Emperor's days, the Emperor is dealt
  two major and two minor **decree cards** and picks one of each (or the court picks when time runs out):
  open the granary, hold a parade, invite a merchant, cut off the food supply, lock the gates, close the shops,
  ban travel, collect a tax... Each decree moves the village's **happiness**.
- **Food crises.** When food is cut off, the village must carry enough rice from the Mill to the granary before
  dusk. Each villager is safe if they delivered a sack themselves or hold a relief ration; if the village falls
  short, everyone else starves. It is fair, but not kind.
- **Work and money.** Villagers earn coins as a **Blacksmith** (rack, fire, anvil, smith) or a **Courier**
  (parcels to the village, the Mill or the Market), carry lanterns at a **Village Parade**, and spend at the
  village stall on **Market Day**. Taxes, thieves and shortages take some back.
- **Guards.** Guards stand at the village gate, the Mill road, the river bridge and the palace approach. They chase
  thieves and anyone breaking the Emperor's laws. The Emperor can **watch** any post, see what that guard sees,
  and **take control** of the guard (WASD) to enforce the law in person.
- **Uprisings.** The unhappier the village, the more likely an uprising is offered at night. Volunteers arm
  themselves at the rebellion store (muskets, a pepperbox, vests, a horse, a dog or a water buffalo, upgrades),
  vote for a **commander** (who sees the route to the Emperor), and march on the palace. If the Emperor falls, the
  village wins. A failed early uprising sends the survivors home and the round goes on; on Day 7 comes the final
  rebellion.
- **The end.** The village wins by defeating the Emperor. The Emperor wins by surviving the seven days, or when
  only one villager is left (that villager is the round's **Survivor**). A few times a round a **boatman** quietly
  appears somewhere on the shore, for a short while, with one seat: pay his fare and you leave the island for
  good, then watch the rest of the round. The results screen shows everyone's fate; the host can
  start another round in the same room.

## Controls

| Input | Action |
|---|---|
| W A S D / arrows | walk (the camera follows you at a fixed angle) |
| Click | select a person, sack or station; in reach it is used / talked to, out of reach you get a hint |
| G | drop the sack you carry |
| F | fire at the selected target (rebels with a gun), or strike (the Emperor's controlled guard) |
| R / Space / H | reload / ability (second wind) / mount or dismount the horse |
| Q / E | when you are out: switch which villager you watch |
| Esc / M | close panels, clear the selection / sound on-off |

The Emperor uses the side panel: decree cards, the guard posts (Watch, Take control, Release, Return to throne).

## Run it locally

Any static web server from the `game/` folder (ES modules do not load from `file://`):

    cd game
    python -m http.server 8765 --bind 127.0.0.1
    # open http://127.0.0.1:8765/

- `?net=local` - play several tabs of one browser against each other without the network (testing).
- **Test mode:** "Test as a villager / the Emperor" on the first screen (or `?test=villager&bots=5`) starts a round
  at once against computer players, with clock speed, skip-phase and summon-boatman buttons.
- `?dev` - adds a "skip phase" button for the host. The lobby's developer settings (host) set the clock speed,
  force decree cards and force an uprising offer.
- `npm test` (or `node tests/sim.test.js`) - runs the rules simulation tests (Node 20+).

## How it works

Plain JavaScript modules and three.js, no build step, no server code. The player who creates the room is the
**authority**: their browser runs the whole simulation (`src/sim.js`) and sends every player what they may see.
Players connect through WebRTC data channels (PeerJS; the public PeerJS signalling server only introduces the
browsers to each other). If the authority leaves, the next player in line takes over the room from a snapshot.
See `HANDOFF.md` for the architecture, the tunables and how to extend the game, and `CLAUDE.md` for the code map.

## Credits and licences

- Game code - MIT licence (`LICENSE`)
- three.js 0.187.0 (`game/vendor/`) - MIT licence, see `vendor/LICENSE`
- PeerJS 1.5.4 (`game/vendor/peerjs.min.js`) - MIT licence, see `vendor/LICENSE-peerjs`
- The island, people, buildings, effects and sounds are generated in code.

All names, art and the map are original; the setting is a fictional island inspired by the period, not a real
place or a historical account.
