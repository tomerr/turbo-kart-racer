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

On mobile it plays full-screen in landscape with big thumb controls: steering
arrows (or slide your thumb on the track, or tilt the phone like a
steering wheel — accelerometer steering turns on when the race starts; tap
the Tilt button to recalibrate), GAS and
BRAKE pedals, and DRIFT / ITEM buttons — with haptic feedback on bumps, boosts,
and spin-outs. Add it to your home screen to install it as an app; it also
works offline after the first visit.

## Features

- Pseudo-3D track with hills, sweeping corners, S-bends, and a chequered start/finish
- Seven AI rivals with rubber-band racing and individual driving styles
- Three-lap races with live position, lap timing, best lap, speedometer, and race-progress bar
- Drift boosts: hold a drift, then release for a mini or super boost
- Item boxes with Turbo, Shield, Rocket, and Oil Slick
- Boost pads, off-road slowdown, rival collisions, and spin-outs
- 💩 Poop piles on the track (complete with stink lines and flies) — hit one and you spin out; rivals slip on them too
- Original procedural racing music (140 BPM, generated live with the Web
  Audio API — no audio files) that opens up as you go faster, plus optional
  engine and effects sound
- Rich scenery: layered mountains and hills, pine forests, billboards, lamp
  posts, gravel shoulders, tyre-polished asphalt, drift smoke, dust, boost
  flames, speed streaks, and a camera vignette that widens with speed
- Mobile-native: full-screen landscape play, safe-area aware touch pedals,
  slide/tilt steering, haptics, installable PWA with offline support
- Crisp on retina displays with resolution-aware rendering

## Tech

Plain HTML, CSS, and JavaScript on a `<canvas>`. No frameworks, no assets, and no build tools — just open it and race.
