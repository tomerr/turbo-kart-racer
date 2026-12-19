# Turbo Kart Racer

A fast, colorful kart-style racing game that runs entirely in the browser. Drift through corners, hit boost pads, grab item boxes, and beat seven AI rivals over three laps.

![Turbo Kart Racer](https://img.shields.io/badge/play-in%20your%20browser-ffd23f)

## Play online

**<https://tomerr.github.io/turbo-kart-racer/>**

Deployed automatically to GitHub Pages on every push to `main`.

## Play locally

No build step or dependencies. Either open `index.html` directly, or serve the folder:

```bash
python3 -m http.server 8000
```

Then visit <http://localhost:8000>.

## Controls

| Action | Keys |
| --- | --- |
| Steer | `←` `→` or `A` / `D` |
| Accelerate / brake | `↑` `↓` or `W` / `S` |
| Drift | Hold `Shift` while steering |
| Use item | `Space` |
| Pause | `P` or `Esc` |

Touch controls appear automatically on smaller screens.

## Features

- Pseudo-3D track with hills, sweeping corners, S-bends, and a chequered start/finish
- Seven AI rivals with rubber-band racing and individual driving styles
- Three-lap races with live position, lap timing, best lap, speedometer, and race-progress bar
- Drift boosts: hold a drift, then release for a mini or super boost
- Item boxes with Turbo, Shield, Rocket, and Oil Slick
- Boost pads, off-road slowdown, rival collisions, and spin-outs
- Optional engine and effects sound using the Web Audio API
- Responsive layout with touch controls

## Tech

Plain HTML, CSS, and JavaScript on a `<canvas>`. No frameworks, no assets, and no build tools — just open it and race.
