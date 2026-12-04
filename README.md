# IRONFRONT

**A real-time strategy game that runs in your browser.** Harvest gold, build an army, hold off the enemy's attack
waves and wipe their base off the map. Free, no install, original game.

**Play:** https://born2net.github.io/ironfront/game/  ·  **Home page:** https://born2net.github.io/ironfront/

![Battle at the enemy base](site/img/battle.jpg)

## The mission: Operation Valley

You hold the south-west of a river valley with a small strike force, a factory, barracks, a refinery and one
harvester. The enemy is dug in at the north-east behind gun turrets and builds its own army. New units unlock as
the mission goes on, and every unit beats something and loses to something else - watch the **intel** line: it
names the next enemy wave 45 seconds before it hits, so you can build the right counter in time.

| Unit | Unlocks | Good against | Weak against |
|---|---|---|---|
| Rifleman | start | infantry | armour |
| Recon Buggy | 1:00 | infantry (machine gun), scouting | tanks |
| Light Tank / Battle Tank | start | all-round | - |
| Tank Destroyer | 2:30 | tanks (armour piercing, long range) | infantry |
| Heavy Tank | 4:00 | everything, slowly | tank destroyers |
| Titan Walker | 6:00 | everything | massed tank destroyers |
| Harvester | start | (mines gold) | - |

## Run it locally

Any static web server from the `game/` folder (ES modules do not load from `file://`):

    cd game
    python -m http.server 8765 --bind 127.0.0.1
    # open http://127.0.0.1:8765/   (add ?reveal to switch the fog of war off)

## Controls

| Input | Action |
|---|---|
| Drag (left) | box select |
| Click unit | select it; Shift adds; double-click selects all of that kind |
| Click / right-click map | move there (formation around the spot) |
| Click an enemy unit or building | attack it (units also fire on their own at enemies close by) |
| Build panel | left click builds (paid at once), right click cancels with a refund |
| P | pause |
| Middle drag / Q E | turn (left-right) and tilt (up-down) the view; Home resets |
| Ctrl+1-9 / 1-9 | save / recall a team |
| WASD, screen edge | scroll; wheel zooms |
| X / Esc | stop / deselect |
| Radar | left-click jumps the view, right-click moves the selection |

## Files

- `index.html` - layout, side panel, cursors, loading screen, importmap
- `src/main.js` - renderer, camera, model loading, map dressing, selection, orders, input, radar
- `src/terrain.js` - procedural heightfield (hills, river with a ford, roads), terrain colours, water shader
- `src/grid.js` - walkability grid (foot / vehicle layers), A* with path smoothing, formation spots
- `src/units.js` - units (movement, turret aiming, firing, auto-engage, animation) and props / enemy buildings
- `src/fx.js` - explosions, smoke, muzzle flashes, tracers, shells, markers (pooled sprites)
- `src/sound.js` - synthesized sound effects (WebAudio, no audio files)
- `window.ironfront` - test hook `{world, cam, THREE}` for the browser console

The version number shows at the bottom right of the loading screen and in the side panel.

## How it is built

Plain JavaScript modules and three.js, no build step, no server code. Terrain, river, water, fog of war,
effects and sounds are generated in code. See `CLAUDE.md` for the full structure of the code.

## Credits and licences

- Game code - MIT licence (`LICENSE`)
- three.js 0.187.0 (`game/vendor/`) - MIT licence, see `vendor/LICENSE`
- 3D models (`game/assets/models/`) - all CC0 (public domain) by Quaternius (https://quaternius.com):
  - Tank.glb, Tank2.glb, Tank3.glb - Animated Tanks pack
  - Character_Soldier.gltf - Toon Shooter Game Kit
  - PineTree_1/3, CommonTree_1/2, Rock_1/3, Rock_Moss_2, Bush_1 - Ultimate Nature pack
  - Mountain_Group_1, Mountain_Single, Resource_Gold_1/2, Barrel, Crate_Stack1 - Fantasy RTS pack
  - Enemy_HQ.glb (= Building4) - Buildings pack 2; Turret_Cannon.glb, Storage_Tank.glb - Cyberpunk pack
  - Tank_Assault.glb (= Tank4) - Animated Tanks pack; Mech.glb (= Leela) - Mech pack
  - Harvester.glb, Recon_Buggy.glb, Command_Center.glb, Factory.glb, Barracks.glb, Refinery.glb, Power_Dome.glb,
    Radar.glb, Solar_Panel.glb - Ultimate Space Kit
  - downloaded via https://github.com/trebeljahr/quaternius-showcase
- Terrain, water, effects and sounds are generated in code.

All names, art and the map are original; nothing is taken from any commercial game.
