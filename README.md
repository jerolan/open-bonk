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

| Action | Keyboard and mouse | Controller |
| --- | --- | --- |
| Move | WASD or arrow keys | Left stick |
| Camera | Mouse, or Q / E | Right stick |
| Jump | Space | A |
| Dodge | Shift or right click | B, X, RB or RT |
| Pause | Esc or P | Menu |

Attacks are automatic.

In Local Co-op, each player joins with their own device: two controllers, or one controller and the keyboard.
Stand close to a Downed partner to revive them. Every further revival of the same player takes longer.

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