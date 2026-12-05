# IRONFRONT

**A sci-fi real-time strategy game that runs in your browser.** Build a base on a mining moon, harvest flux,
raise droids and tanks, and break a rogue AI in a five-mission campaign. Free, no install, original game.

**Play:** https://born2net.github.io/ironfront/game/  ·  **Home page:** https://born2net.github.io/ironfront/

![Battle at the Swarm base](site/img/battle.jpg)

## The campaign: the moon Kessar

Our drop ship is down on Kessar, a mining moon rich in glowing flux crystals. A rogue mining AI, **the Swarm**,
wants it back. Each mission has its own objectives; complete them all to win and open the next one.
Win for ★, beat the par time for ★★, and lose no structure on the way for ★★★. Progress is kept in the browser.

| # | Mission | Goal |
|---|---|---|
| 1 | Landfall | set up a base step by step, then destroy the Swarm outpost |
| 2 | Hold the Line | build a War Factory and a Sensor Array, break four attack waves |
| 3 | Power Cut | research Railgun Tanks, knock out the Swarm reactors (their turrets go dark), destroy the War Factory |
| 4 | Iron Tide | expand to a second refinery and destroy every Swarm structure |
| 5 | Titanfall | Titans against Titans, and the Swarm's Colossus: raze the base |

## Your base

The **Command Center** builds structures one at a time; when one is done, click its button and place it on the map
near your base. Every structure draws **power** from your reactors: run short and production slows and turrets go
dark. The same rule holds for the Swarm.

| Structure | Needs | Power | Does |
|---|---|---|---|
| Command Center | - | +30 | builds structures |
| Reactor | - | +60 | power |
| Refinery | Reactor | -15 | takes flux from harvesters; comes with one |
| Droid Foundry | Reactor | -10 | builds Droid Troopers |
| War Factory | Refinery | -25 | builds vehicles and walkers |
| Pulse Turret | Droid Foundry | -15 | guards the base |
| Sensor Array | War Factory | -20 | enemies on the radar, warning of each attack wave |
| Research Lab | Sensor Array | -30 | Railgun Tanks, Juggernauts, Titans |

## Units

| Unit | Needs | Good against | Weak against |
|---|---|---|---|
| Droid Trooper | Droid Foundry | droids | armour |
| Scout Rover | War Factory | droids (rapid laser), scouting | tanks |
| Striker / Warhound | War Factory (+ Sensor Array) | all-round | - |
| Railgun Tank | Research Lab | armour (instant beam, long range) | droids |
| Juggernaut | Research Lab | everything, slowly | Railgun Tanks |
| Titan Walker | Research Lab | everything | massed Railgun Tanks |
| Harvester | War Factory + Refinery | (mines flux) | - |

The Swarm brings its own robots too: **Skitters** (knee-high, come in packs and blow themselves up),
**Brutes** (big brawlers that split into two Skitters when they fall) and the **Colossus**, a war giant.

## Run it locally

Any static web server from the `game/` folder (ES modules do not load from `file://`):

    cd game
    python -m http.server 8765 --bind 127.0.0.1
    # open http://127.0.0.1:8765/   (?reveal switches the fog of war off, ?m=2 opens mission 2's briefing once it is unlocked)

## Controls

| Input | Action |
|---|---|
| Drag (left) | box select |
| Click unit | select it; Shift adds; double-click selects all of that kind |
| Click / right-click map | move there (formation around the spot) |
| Click an enemy unit or structure | attack it (units also fire on their own at enemies close by) |
| Build panel | left click builds (paid at once), right click cancels with a refund; Tab switches structures / forces |
| Finished structure | click its button, then click the map to place it; Esc or right-click cancels placing |
| P / M | pause / sound on-off |
| Middle drag | move the map |
| View cube (bottom right) / Q E | drag to turn and tilt the view, click a side to look from there; ⌂, double-click or Home resets |
| Ctrl+1-9 / 1-9 | save / recall a team |
| WASD, screen edge | scroll; wheel zooms |
| X / Esc | stop / deselect |
| Radar | left-click jumps the view, right-click moves the selection |

## Files

- `index.html` - layout, side panel, objectives, mission menu and briefing, end screen, importmap
- `src/main.js` - renderer, camera, models, unit and structure templates, map dressing, selection, orders,
  placing structures, input, radar, build panel, missions
- `src/levels.js` - the campaign: missions, objectives, enemy plans, saved progress
- `src/game.js` - rules: build list and tech tree, power, credits, queues, the Swarm AI, objectives, the end
- `src/terrain.js` - procedural moon (hills, coolant river with fords, tracks), colours, the coolant shader
- `src/grid.js` - walkability grid (foot / vehicle layers), A* with path smoothing, formation spots
- `src/units.js` - units (movement, turret aiming, weapons, auto-engage, animation) and structures / props
- `src/fx.js` - explosions, smoke, lasers, railgun beams, plasma shells, sparks, markers (pooled sprites)
- `src/sound.js` - synthesized sound effects, generative music and the announcer (Web Audio, speech synthesis)
- `window.ironfront` - test hook `{world, cam, game, levels, ...}` for the browser console

The version number shows at the bottom right of the loading screen and in the side panel.

## How it is built

Plain JavaScript modules and three.js, no build step, no server code. Terrain, river, fog of war, effects,
music and sounds are generated in code. See `CLAUDE.md` for the full structure of the code.

## Credits and licences

- Game code - MIT licence (`LICENSE`)
- three.js 0.187.0 (`game/vendor/`) - MIT licence, see `vendor/LICENSE`
- 3D models (`game/assets/models/`) - all CC0 (public domain) by Quaternius (https://quaternius.com):
  - Tank.glb, Tank2.glb, Tank3.glb, Tank_Assault.glb (= Tank4) - Animated Tanks pack
  - Mech.glb (= Leela), Droid.glb (= Mike), Droid_Swarm.glb (= Stan), Swarm_Brute.glb (= George) - Mech pack
  - PineTree_1/3, CommonTree_1/2, Rock_1/3, Rock_Moss_2, Bush_1 - Ultimate Nature pack
  - Mountain_Group_1, Mountain_Single, Resource_Gold_1/2, Barrel, Crate_Stack1 - Fantasy RTS pack
  - Enemy_HQ.glb (= Building4) - Buildings pack 2; Turret_Cannon.glb, Turret_Pulse.glb (= Turret_GunDouble) - Cyberpunk pack
  - Harvester.glb, Recon_Buggy.glb, Command_Center.glb, Factory.glb, Barracks.glb, Refinery.glb, Power_Dome.glb,
    Radar.glb - Ultimate Space Kit
  - downloaded via https://github.com/trebeljahr/quaternius-showcase
- Terrain, effects, music and sounds are generated in code; the announcer uses the browser's own speech voice.

All names, art and the map are original; nothing is taken from any commercial game.
