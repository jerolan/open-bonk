# Open Bonk

A retro 3D survivorslike for the browser about very serious cats and very strong rats.
Original code and art; no audio.

**Play it at <https://jerolan.github.io/open-bonk/>** in a desktop browser, alone or with two players on one screen, or on a phone held sideways, alone or with a partner on a second phone.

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
| Buy a nearby Chest | F | Y |
| Jump | Space | A |
| Dodge | Shift or right click | B, X, RB or RT |
| Pause | Esc or P | Menu |

On a touchscreen, the left thumb moves from wherever it lands and the right one turns the camera. Jump, Dodge and Pause are buttons. Buy appears within reach of a Chest.

Each defeat earns 1 shared Run Currency. Random Chests start at 70, then cost 129, 236 and more as purchases add up. Buy a Chest to give each cat a stackable Loot Item, including Downed partners. Random Chests can roll any rarity. Look for a floating crown and a fan of beams: a Legendary Chest costs 25 extra and guarantees Legendary loot for everyone. Some Runs have none. Each purchase raises both prices. Beating a gong pack unlocks a paid Random Chest (better odds), marked by a spinning gong. Each cat’s Luck improves its own rarity odds. Pause to read each cat’s Loot Items, effects and stacks. Scroll with a swipe, mouse wheel or left/right menu input. Currency resets each Run.

Attacks are automatic.

In Local Co-op, each player joins with their own device: two controllers, or one controller and the keyboard.
Stand close to a Downed partner to revive them. Every further revival of the same player takes longer.

## Nearby Co-op

Two devices play one Run together over a direct connection. There is no account and no game server.

1. Put both on the same Wi-Fi, or join one phone's hotspot. Guest networks often keep devices apart.
2. On one device choose **Nearby Co-op**, then **Create a Lobby**. The other scans its QR code, or opens the copied link.
3. The first device scans the reply code. Both choose a cat and press **Ready**.

The Host's device runs the game. If the connection breaks, the Run waits, and the same two devices pair again with new codes. If the Host closes the page, the Run is over. Each device keeps its own Sardines.

## Between Runs

Every 30 seconds survived and every boss beaten pays Sardines, whether the Run is won or lost. They buy Unlocks: other Starting Items and hats, never a stronger cat.
Challenges are optional, make a Run harder and pay more.

Settings and progress stay in this browser, under the `open-bonk/save` key.
If a save is damaged, the game recovers what it can and keeps the original as `open-bonk/save.broken-<timestamp>`.

## Verify

```sh
npm test                                        # simulation rules, no browser
npx playwright install --with-deps chromium     # once
npm run verify                                  # production build, rules, browser
```

- `src/sim` holds the rules. It has no rendering, DOM or device code, and a seed plus inputs reproduces a Run.
- `src/render`, `src/input` and `src/ui` present the Run and turn devices into inputs.
- `src/sim/balance.ts` is the only place for the numbers of the game. [docs/balance.md](docs/balance.md) lists and explains them; `npm run balance:report` writes it again after a change.
- `npm run lab` opens the Debug Lab: start near the boss, change numbers while playing, and share or compare experiments. It is only for development. See [docs/debug-lab.md](docs/debug-lab.md).
- `?seed=7` fixes the layout of enemies. `?speed=8` fast-forwards for regression checks only; it is not evidence of real-time performance.
- `?report` adds a **Frame report** button to the pause, result and Nearby Co-op screens, for devices without a console. It covers the last minute of play and the connection, names no addresses or codes, and copies to the clipboard without sending anything.
- `openBonk.snapshot()` in the browser console reports the Run, GPU resources and frame times.
- `FULL_RUN=1 npx playwright test shared-full` plays a whole Run on two devices, boss included. It takes over 20 minutes. Set `GAME_URL` to test a published build.
