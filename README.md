# Turbo Kart Racer

A fast, colorful kart-style racing game that runs entirely in the browser. Drift through corners, hit boost pads, grab item boxes, and beat eleven AI rivals over three laps.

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

On mobile there are no buttons while racing: tilt the phone like a steering
wheel (accelerometer steering turns on when the race starts) or slide your
thumb to steer, the kart accelerates by itself, hold the left side to brake,
hold the right side to drift, tap to use an item, and tap the top of the
screen for the pause menu (music, sound, tilt, full screen, restart). Haptic
feedback fires on bumps, boosts, and spin-outs. Add it to your home screen to install it as an app; it also
works offline after the first visit.

## Features

- Pseudo-3D track with hills, sweeping corners, S-bends, and a chequered start/finish
- Eleven AI rivals with rubber-band racing and individual driving styles
- Three-lap races with live position, lap timing, best lap, speedometer, and race-progress bar
- Drift boosts: hold a drift, then release for a mini or super boost
- Item boxes with Turbo, Shield, Rocket, and Oil Slick
- Boost pads, off-road slowdown, rival collisions, and spin-outs
- 💩 Poop piles on the track (complete with stink lines and flies) — hit one and you spin out while poop washes over your screen with a wet squish; rivals slip on them too
- Original procedural racing music (145 BPM earworm hook, generated live with the Web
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
