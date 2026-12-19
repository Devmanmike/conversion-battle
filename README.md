# Conversion Battle

An upgraded HTML5 territory-conversion game by Michael Rush. Win over civilians, lead a growing squad, and capture all five sectors before the red squads do.

**Play:** https://devmanmike.github.io/conversion-battle/

No build step: plain `index.html`, `style.css`, `game.js` and a local copy of the character sprite in `assets/character.png`. Works on desktop and mobile browsers (tested at 1280×800, 390×844 portrait and 844×390 landscape).

## How to play

- **Goal:** capture all 5 sectors (Northgate, Foundry, Market, Citadel, Outpost) or defeat every red unit.
- **Convert:** walk near white civilians to fill their conversion ring and recruit them as followers.
- **Sectors:** hold a majority near a sector beacon (or keep 5+ followers in the sector) to fill its capture ring. Captured sectors turn emerald, periodically send you a free recruit, and shorten your Pulse cooldown. Red-held sectors turn crimson.
- **Combat:** followers and enemies clash with morale bars, sparks and knockback. Defeated enemies can flip to your side, and outnumbering speeds that up. Your own morale regenerates when you're out of combat, and nearby followers shield you.
- **Lose:** if your morale reaches zero.

## Controls

| Action | Desktop | Mobile |
| --- | --- | --- |
| Move | Click the map or minimap (A* path with waypoint dots), or WASD / Arrow keys | Tap the map or minimap |
| Convert Pulse (shockwave that converts nearby civilians and stuns/damages enemies) | Space | Pulse button |
| Squad Order: cycle FOLLOW / HUNT / HOLD | Q | Order button |
| Dash (speed burst) | E | Dash button |
| Mute | M or the speaker button | Speaker button |

- **FOLLOW:** the squad stays in formation around you.
- **HUNT:** followers seek civilians and clash with enemy squads.
- **HOLD:** followers defend the beacon nearest to you.

## Stages

Each stage after the first adds enemy squads and crowned **Commanders** with higher morale. Victory shows time, converted civilians, peak squad and sectors held, with **Next Stage** and **Play Again**. Defeat offers an instant retry.

## Technical notes

- Procedural 72×72 maps with wall blocks; generation keeps only the largest connected region and checks with a flood fill, so the player, beacons, civilians and enemies always spawn on connected open tiles.
- A* pathfinding with a binary heap (no path-array copying), 8-directional, no corner cutting.
- Terrain is pre-rendered once per map. The minimap's static layer is cached on an offscreen canvas and rebuilt only when sector ownership changes.
- Procedural Web Audio sound effects; the AudioContext unlocks on the first click, tap or key press.
- If the sprite ever fails to load, a procedural block-person sprite is used instead.
- `window.CB` exposes a small debug/test API (`CB.snapshot()`, `CB.checkConnectivity()`).
