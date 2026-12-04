# CLAUDE.md - IRONFRONT

Guide for Claude Code (and humans) working on this project. Read this first; it describes the whole game.

IRONFRONT is an ORIGINAL browser real-time-strategy game (90s-RTS style: harvest, build, destroy the enemy base).
Plain ES modules + three.js, **no build step, no server code** - the game is static files.
This repo is PUBLIC (GitHub `born2net/ironfront`, GitHub Pages). Never commit server names, paths, keys or
any internal infrastructure; those live only in the gitignored `deploy/` folder (see `deploy/DEPLOY.md` locally).

## Layout

```
index.html          landing page (GitHub Pages home): hero, screenshots, features, controls
site/img/           landing page screenshots
game/               THE GAME (this folder is what gets deployed/served)
  index.html        game page: side panel (credits, intel, radar, build, selection, help), overlays
                    (loading + mission briefing, pause, end screen), CSS, importmap for three
  src/main.js       entry: renderer, camera, model loading, unit templates (unitDefs), map dressing, bases,
                    selection/orders/input, radar, build panel, main loop, end screen
  src/game.js       rules: BUILD list (cost/time/unlock/tip), money, build queues, enemy AI + wave plan + intel, win/lose
  src/units.js      Unit (movement, combat, harvesting, animation, death/wrecks), Prop (buildings, turrets,
                    barrels), VS armour table, splash damage
  src/terrain.js    procedural map: heightfield, river + fords, roads, hills, base pads, colours, water shader
  src/grid.js       walkability grid (foot / vehicle layers), A* + smoothing, formation spots
  src/shroud.js     fog of war (DataTexture patched into every material via onBeforeCompile)
  src/fx.js         pooled sprite effects: explosions, smoke, muzzle flash, tracers, shells, markers
  src/sound.js      synthesized WebAudio sound effects (no audio files)
  src/version.js    VERSION + BUILT, shown on the loading screen and in the panel (auto-bumped by npm run rsync)
  vendor/           three.js 0.187.0 module + addons (GLTFLoader, DRACOLoader + decoder, SkeletonUtils)
  assets/models/    CC0 Quaternius models (.glb/.gltf), see README credits
deploy/             LOCAL ONLY, gitignored: deploy.sh, release.sh, cpFiles.sh, DEPLOY.md
_work/              LOCAL ONLY, gitignored: candidate models, scratch
package.json        npm scripts: serve (local test), rsync (deploy dev), release (dev -> prod)
```

## Running / testing

- `npm run serve` (or `cd game && python -m http.server 8765 --bind 127.0.0.1`) then open http://127.0.0.1:8765/
  (ES modules do not load from `file://`).
- URL switches: `?reveal` opens the whole map (no fog).
- Test hook in the console: `window.ironfront` = `{world, cam, game, THREE, ...}`.
  Useful: `ironfront.game.time = 400` (skip unlock timers), `ironfront.game.ai.waveT = 5` (next wave now),
  `ironfront.game.spawn('player', 'mech', ironfront.game.structure('player','factory'))`.
- No test suite; verify in a browser (console must stay free of errors - shader errors show up there).
- After an edit, bump the query (`?v=N`) or hard-reload; the python server sends cache headers loosely.

## Deploy (owner's server)

`npm run rsync` -> dev server, `npm run release` -> production. Static files: no node restart.

## Version

- `game/src/version.js` holds `VERSION` (e.g. `1.0.4`) and `BUILT` (UTC time of the deploy).
- Every `npm run rsync` bumps the last number (1.0.4 -> 1.0.5), stamps `BUILT`, and copies the version to
  `package.json`; `npm run release` ships the same version to production. Bump the middle/first number by hand
  in version.js for bigger releases.
- Shown at the bottom right of the loading screen and in the side panel (`OPERATION VALLEY · v1.0.5`, hover
  for the build time), logged in the browser console, and available as `window.ironfront.version`.
  After a reload, the number tells which deploy the browser is running.
- Commit version.js + package.json after a deploy so GitHub Pages shows the same number.
- Cache busting: the deploy adds `?v=<version>` to the `src/main.js` script tag and to every relative import in
  `src/` - in the uploaded copy only, the repo keeps plain paths. So write imports as `from './name.js'`
  (single quotes, relative, no query) for the stamping to catch them. The GitHub Pages copy is not stamped.
Details only in `deploy/DEPLOY.md` (local, gitignored). The GitHub Pages copy updates on `git push`.

## The world

- `world` object (main.js) is shared by everything: `scene, units, props, corpses, ores, grid, fx, sfx, shroud,
  game, heightAt(x,z), volumeAt(pos), later(t, fn), note(text, seconds), onDeath(o)`.
- Map: `MAP = 160` units square, centred on 0; `S = MAP/96` layout scale. Key places (terrain.js):
  `START` player base (south west), `ENEMY` enemy base (north east), `ORE` / `ORE_HOME` / `ORES` gold fields,
  river `riverX(z)` with fords `FORDS` (vehicles cross only at fords), four roads, hills, map border.
- Teams: `'player'`, `'enemy'`; `hostile(a, b)`. Neutral props (barrels) have `team = null`.

## Units (`units.js` Unit, definitions in `main.js` unitDefs)

| key | name | armour | weapon | unlock | cost | role |
|---|---|---|---|---|---|---|
| soldier | Rifleman | infantry | rifle | 0:00 | 100 | cheap, barracks |
| buggy | Recon Buggy | light | mg | 1:00 | 400 | fast scout, kills infantry |
| tankLight | Light Tank | light | cannon | 0:00 | 600 | quick all-rounder |
| tank | Battle Tank | heavy | cannon | 0:00 | 900 | main tank |
| tankDestroyer | Tank Destroyer | heavy | ap | 2:30 | 1000 | anti-armour, range 14 |
| tankHeavy | Heavy Tank | heavy | cannon | 4:00 | 1300 | slow, tough |
| mech | Titan Walker | heavy | cannon | 6:00 | 1800 | walking super-unit |
| harvester | Harvester | heavy | none | 0:00 | 1200 | mines gold |

- Def fields: `kind, name, hp, sight, radius, speed, turn, turretTurn, range, reload, damage, muzzle, muzzleY,
  size, armour, weapon, burst, anims{idle,run,shoot,death}, runScale, build(team) -> {object, mixer, actions, turret, height}`.
- Flags: `vehicle = kind !== 'soldier'`; `walker = !!def.anims` (clip-animated: riflemen and the mech);
  `harvester`. Tanks have a `turret` node that aims independently and fires while driving (`opp`).
- Damage = weapon damage x `VS[weapon][armourOf(target)]` (units.js). Buildings/props count as `building`.
  cannon: even; ap: great vs heavy, poor vs infantry, no splash; rifle: vs infantry; mg: 2.2x vs infantry.
  Cannon shells splash 40% around the impact.
- Behaviour: idle units auto-acquire (player range+8, enemy range+12), shot-at idle units retaliate,
  `attackMove` engages anything within range+3 on the way, `command(x,z)` = move order from the player.
- Harvester state machine: seek -> mine -> return -> unload (500 per load, 50 per 0.8 s); crystals hold 300 and shrink.
- Death: vehicles explode, burn and leave a wreck that sinks (`corpses`), walkers play the death clip.

To ADD A UNIT: put the model in `game/assets/models/` (CC0 only, credit it in README), add it to `MODELS`
(main.js), add a def in `unitDefs` (tanks reuse `tankBuild(key)` if the model has Tank_Turret/Tank_Gun nodes and
Tank_Forward/Turning clips; others build a pivot group like buggy/mech), add a `BUILD` entry in game.js
(cost, time, `from: 'factory'|'barracks'`, `unlock` seconds, `tip`), optionally use it in a `WAVES` mix.
Draco-compressed .glb works (DRACOLoader is set up). Check the model's facing in the browser - rotate the inner
model (not the pivot) if it drives sideways.

## Buildings (`Prop`)

`new Prop(world, object, {radius, hp, explosive, name, building, team, turret, height, role, range, reload, damage})`.
Roles: `hq` (player: Command Center), `factory`, `barracks`, `refinery` (harvester dock), `turret` (gun turret:
top node `Turret_Cannon_Top` turns and fires shells), plus decoration buildings. Built via `building(...)` in main.js
(`exitDir` sets where new units leave, `dock` for refineries). Damaged buildings smoke and burn; destroyed ones chain-
explode and sink. Health bars show only once damaged and only where the player can see.

## Rules (`game.js`)

- Credits: player 3000 (+harvesting), enemy 2500 + 11/s. Build orders are paid at once, one unit at a time per
  building, queue max 5, right-click cancels with a refund. Losing the factory/barracks clears its queue.
- Unlocks: `BUILD[].unlock` mission seconds, same for both sides (`game.unlocked(key)`); the panel shows
  `locked m:ss` and flashes when a unit becomes available.
- Enemy AI: builds for the upcoming wave plan (`WAVES` list: infantry, armour, mixed, heavy armour, infantry,
  titans, then the last two alternate). First 4 units are home guards. Player units within 34 of the enemy HQ pull
  all idle defenders. Waves start at 2:30, then every max(75, 115 - 7*wave) s; size 3 + wave.
- Intel: 45 s before each wave the panel's intel line turns red and names the wave type with a counter tip
  ("INTEL: armour attack coming - ..."). That is the game's core decision: build the counter in time.
- Win: every enemy building destroyed. Lose: no player buildings and no armed units. End screen shows stats.
- Pause: P. The loop only advances the simulation when `started && !paused`.

## Rendering notes

- Camera: orbit with yaw/pitch (default pitch 57 deg, range 32-86), middle-drag / Q / E, Home resets; pan clamps
  18 units inside the map edge. Fog and the shadow box scale with zoom and tilt.
- Shroud: `Shroud.patch(material)` adds a shroud lookup in every standard material; ShaderMaterials (the water)
  are skipped and carry their own lookup (`uShroud` uniform). Call `shroud.patchObject(obj)` for anything new
  added to the scene after start (units do it in their constructor).
- Team colours: `teamColours(obj, team, amount)` tints enemy materials red (shared cached materials).
- Instanced trees/rocks/bushes; everything casts shadows via `shadows(obj)`.

## Conventions

- Plain modern JS, 4-space indent, no frameworks, no bundler; keep `vendor/` pinned (three 0.187.0).
- Only CC0 / permissively licensed assets; credit every model in README.md.
- Original names, art and map only - never copy names, art, music or levels from a commercial game.
