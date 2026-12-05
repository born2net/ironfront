# CLAUDE.md - IRONFRONT

Guide for Claude Code (and humans) working on this project. Read this first; it describes the whole game.

IRONFRONT is an ORIGINAL browser real-time-strategy game (90s-RTS style: build a base, harvest, destroy the enemy),
set on the mining moon Kessar: the player (Colony) against a rogue mining AI (the Swarm), in a 5-mission campaign.
Plain ES modules + three.js, **no build step, no server code** - the game is static files.
This repo is PUBLIC (GitHub `born2net/ironfront`, GitHub Pages). Never commit server names, paths, keys or
any internal infrastructure; those live only in the gitignored `deploy/` folder (see `deploy/DEPLOY.md` locally).

## Layout

```
index.html          landing page (GitHub Pages home): hero, screenshots, features, controls
site/img/           landing page screenshots
game/               THE GAME (this folder is what gets deployed/served)
  index.html        game page: side panel (credits + mute, power, intel, radar, structures/forces tabs, selection,
                    help), objectives box, overlays (mission menu, briefing, pause, end screen with stars), CSS, importmap
  src/main.js       entry: renderer, camera, model loading, unit templates (unitDefs), structure templates (STRUCT,
                    makeStructure), map dressing, selection/orders/input, placing structures, radar, build panel,
                    missions (menu, briefing, beginMission), main loop, end screen
  src/levels.js     the campaign: LEVELS (start setup, tech, enemy base + AI plan, objectives, par), saved progress
  src/game.js       rules: BUILD list + tech tree (needs), POWER, credits, queues, placing, Swarm AI + waves + intel,
                    objectives, win/lose, stars
  src/units.js      Unit (movement, combat, harvesting, animation, death/wrecks), Prop (buildings, turrets,
                    barrels), VS armour table, splash damage
  src/terrain.js    procedural map: heightfield, river + fords, roads, hills, base pads, colours, water shader
  src/grid.js       walkability grid (foot / vehicle layers), A* + smoothing, formation spots
  src/shroud.js     fog of war (DataTexture patched into every material via onBeforeCompile)
  src/fx.js         pooled sprite effects: explosions, smoke, muzzle flash, tracers, shells, markers
  src/sound.js      Web Audio: effects (sfx.*), generative music (music.heat rises with fighting), the announcer
                    (sfx.say: speechSynthesis, per-tag cooldown), mute (M, kept in localStorage)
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
- URL switches: `?reveal` opens the whole map (no fog); `?m=N` opens mission N's briefing (if unlocked).
  Unlock all missions: `localStorage.setItem('ironfront.progress', '{"open":5,"stars":{}}')`.
- Test hook in the console: `window.ironfront` = `{world, cam, game, levels, shroud, THREE, version}`
  (`game` is null until a mission starts). Useful: `ironfront.game.credits.player = 20000`,
  `ironfront.game.ai.waveT = 5` (next wave now), place a structure without building it:
  `g.ready.player = 'factory'; g.place('player', x, z)`, spawn a unit anywhere:
  `g.make.unit('enemy', 'colossus', {exit: {x, z}, rally: {x, z}})`.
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

- `world` object (main.js) is shared by everything: `scene, units, props, corpses, ores, grid, fx, sfx, music, shroud,
  game, heightAt(x,z), volumeAt(pos), later(t, fn), note(text, seconds), onDeath(o), onHit(target, from)`.
- Map: `MAP = 160` units square, centred on 0; `S = MAP/96` layout scale. Key places (terrain.js):
  `START` player base (south west), `ENEMY` enemy base (north east), `ORE` / `ORE_HOME` / `ORES` flux fields,
  coolant river `riverX(z)` with fords `FORDS` (vehicles cross only at fords), four paved tracks, hills, map border.
  All missions use this one map; they differ in start setup, tech, enemy base and objectives.
- Teams: `'player'`, `'enemy'`; `hostile(a, b)`. Neutral props (barrels) have `team = null`.

## Units (`units.js` Unit, definitions in `main.js` unitDefs, labels/cost/needs in game.js BUILD)

| key | name | armour | weapon | needs | cost | role |
|---|---|---|---|---|---|---|
| soldier | Droid Trooper | infantry | rifle (laser) | barracks | 100 | cheap; Mike model (player) / Stan (Swarm) |
| buggy | Scout Rover | light | mg (rapid laser) | factory | 400 | fast scout, kills droids |
| tankLight | Striker | light | cannon (plasma) | factory | 600 | quick all-rounder |
| tank | Warhound | heavy | cannon | factory + radar | 900 | main tank |
| tankDestroyer | Railgun Tank | heavy | ap (instant beam) | factory + lab | 1000 | anti-armour, range 14 |
| tankHeavy | Juggernaut | heavy | cannon | factory + lab | 1300 | slow, tough |
| mech | Titan Walker | heavy | cannon | factory + lab | 1800 | walking super-unit |
| harvester | Harvester | heavy | none | factory + refinery | 1200 | mines flux |
| skitter | Skitter (Swarm only) | infantry | blast (self-destruct) | barracks | 150 | packs of 3 (`pack`), tiny |
| brute | Brute (Swarm only) | light | punch (melee) | barracks | 700 | big; `split` into 2 skitters on death |
| colossus | Colossus (Swarm only) | heavy | cannon barrage | factory | 3000 | boss: `burst`, big `splash`, `stomp` |

- Def fields: `kind, name, hp, sight, radius, speed, turn, turretTurn, range, reload, damage, muzzle, muzzleY,
  size, armour, weapon, burst, splash, anims{idle,run,shoot,death}, runScale, jitter (Swarm size spread), split,
  stomp (footstep weight), boss, build(team) -> {object, mixer, actions, turret, height}`.
- Weapons (units.js fire): rifle/mg = laser bolts in team colour (`FIRE`), cannon = plasma shell with splash,
  ap = instant railgun beam, blast = skitter self-destruct, punch = brute melee.
- Flags: `vehicle = kind !== 'soldier'`; `walker = !!def.anims` (clip-animated: droids, brutes, skitters, Titan, Colossus);
  `harvester`. Tanks have a `turret` node that aims independently and fires while driving (`opp`).
- Damage = weapon damage x `VS[weapon][armourOf(target)]` (units.js). Structures/props count as `building`.
  cannon: even; ap: great vs heavy, poor vs infantry, no splash; rifle: vs infantry; mg: 2.2x vs infantry.
  Cannon shells splash 40% around the impact.
- Behaviour: idle units auto-acquire (player range+8, enemy range+12), shot-at idle units retaliate,
  `attackMove` engages anything within range+3 on the way, `command(x,z)` = move order from the player.
- Harvester state machine: seek -> mine -> return -> unload at the nearest refinery (500 per load, 50 per 0.8 s);
  flux crystals hold 300 and shrink.
- Death: vehicles explode, burn and leave a wreck that sinks (`corpses`), walkers play the death clip.

To ADD A UNIT: put the model in `game/assets/models/` (CC0 only, credit it in README), add it to `MODELS`
(main.js), add a def in `unitDefs` (tanks reuse `tankBuild(key)` if the model has Tank_Turret/Tank_Gun nodes and
Tank_Forward/Turning clips; clip-animated robots use `robot(src, height, tint, clips)`; others build a pivot group
like buggy), add a `BUILD` entry in game.js (cost, time, `from: 'factory'|'barracks'`, `needs`, `tip`), add it to
the missions' `tech` (player) or `ai.units` (Swarm) in levels.js, and use it in a `WAVE` mix.
Draco-compressed .glb works (DRACOLoader is set up). Check the model's facing in the browser - rotate the inner
model (not the pivot) if it drives sideways.

## Structures (`Prop`, templates in main.js STRUCT, made by makeStructure)

`new Prop(world, object, x, z, {radius, hp, explosive, name, building, team, turret, height, role, range, reload, damage, rise})`.
Roles = structure keys: `hq` (Command Center), `reactor`, `refinery` (harvester dock), `barracks` (Droid Foundry),
`factory` (War Factory), `turret` (Pulse Turret for the player, gun turret for the Swarm: its `*_Top` node turns),
`radar` (Sensor Array), `lab` (Research Lab). `makeStructure(team, key, x, z, rise, exitDir)` stamps the grid,
sets `exit`/`rally`/`dock`, patches the shroud. `rise`: a placed structure rises out of the ground with sparks.
Damaged structures smoke and burn; destroyed ones chain-explode and sink. Health bars show once damaged, in sight.

Placing (main.js): a finished structure waits in `game.ready.player`; its button shows PLACE, a click starts a ghost
(green/red) with a ring for the reach. `placeError` rules: within `BUILD_REACH` (16) + radii of an own structure,
explored ground, no water/slope/plants/structures under it, no units in the way.

## Rules (`game.js`, missions in `levels.js`)

- Credits: per mission (`level.credits`), plus harvesting; the Swarm gets `ai.credits` + `ai.income`/s. Orders are
  paid at once; structures one at a time at the Command Center (then placed), units one at a time per building,
  queue max 5, right-click cancels with a refund. Losing a producer refunds its queue.
- Tech: `BUILD[].needs` (standing structures) and `level.tech` (what the mission allows; panel shows only those).
- Power: `POWER` per role (hq +30, reactor +60, others negative). Low power (used > made): production x0.35,
  turrets offline (`Prop.offline`), Sensor Array off. Same for the Swarm - destroying its reactors silences turrets.
- Sensor Array (powered): enemies on the radar, and the intel 45 s before each wave (red line + announcer).
- Swarm AI: builds for the next wave plan (`ai.waves`, then the last two alternate), first `ai.guards` units stay
  home, intruders within 34 of its HQ pull idle defenders. Waves from `ai.waveStart`, then every
  max(70, interval - 6*wave) s, size `ai.size` + wave; a wave launched is tracked (`ai.groups`) and counts as broken
  (`ai.beaten`) when all its units are dead.
- Objectives (`level.objectives`): build {role,count}, harvest {amount}, army {count}, survive {waves},
  destroy {role?}; `sequential` shows them one at a time. All done = win. Lose: no structures and no armed units.
- Stars: win, under `par` seconds, and no structure lost. `saveResult` keeps the best and opens the next mission.
- Pause: P. The loop only advances the simulation when `started && !paused`.

## Rendering notes

- Camera: orbit with yaw/pitch (default pitch 57 deg, range 32-86) turned by the view cube (bottom right: drag, click a
  side, double-click/⌂/Home resets, eased by `turnTo`) or Q / E; middle-drag grabs and pans the map; pan clamps
  18 units inside the map edge. Fog and the shadow box scale with zoom and tilt.
- Shroud: `Shroud.patch(material)` adds a shroud lookup in every standard material; ShaderMaterials (the water)
  are skipped and carry their own lookup (`uShroud` uniform). Call `shroud.patchObject(obj)` for anything new
  added to the scene after start (units do it in their constructor).
- Team colours: `teamColours(obj, team, amount)` tints Swarm materials red, ours a light steel blue (shared cached
  materials). Look: dark sky, violet-grey regolith, alien plants recoloured in `dressMap` (`alien(hue)`), glowing
  cyan flux crystals, coolant river shader colours in terrain.js.
- Instanced trees/rocks/bushes; everything casts shadows via `shadows(obj)`.

## Conventions

- Plain modern JS, 4-space indent, no frameworks, no bundler; keep `vendor/` pinned (three 0.187.0).
- Only CC0 / permissively licensed assets; credit every model in README.md.
- Original names, art and map only - never copy names, art, music or levels from a commercial game.
