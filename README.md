# Open Bonk

A retro 3D survivorslike for the browser about very serious cats and very strong rats.
Original code and art; no audio.

## Play locally

Requires Node 24 (`mise install` picks the pinned version).

```sh
npm ci
npm run build
npm run preview   # http://localhost:4173/open-bonk/
```

`npm run dev` serves the same path with hot reload.

## Controls

| Action | Keyboard and mouse |
| --- | --- |
| Move | WASD or arrow keys |
| Camera | Mouse, or Q / E |
| Jump | Space |
| Dodge | Shift or right click |
| Pause | Esc or P |

Attacks are automatic.

## Verify

```sh
npm test                                        # simulation rules, no browser
npx playwright install --with-deps chromium     # once
npm run verify                                  # production build, rules, browser
```

- `src/sim` holds the rules. It has no rendering, DOM or device code, and a seed plus inputs reproduces a Run.
- `src/render`, `src/input` and `src/ui` present the Run and turn devices into inputs.
- `?seed=7` fixes the layout of enemies. `?speed=8` fast-forwards for regression checks only; it is not evidence of real-time performance.
- `openBonk.snapshot()` in the browser console reports the Run, GPU resources and frame times.