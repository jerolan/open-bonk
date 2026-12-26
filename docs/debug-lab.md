# Debug Lab

A separate page for trying numbers and reaching late moments of a Run quickly.
It plays the same simulation as the game, has no access to saves or Nearby Co-op, and is never deployed.

```sh
npm run lab   # http://127.0.0.1:4174/
```

`src/sim/balance.ts` holds the official numbers of everything the lab can change. Timed surges and the mix of enemies are fixed in `src/sim/waves.ts`. The lab passes its own copy to a Run and never writes the file.

## From an idea to an official change

1. **Try it.** Choose a Character, scenario and seed, search a parameter and start. Pause to change parameters, set the speed to 2× or 5×, or start over with the same seed. Numbers that are decided when a Run begins say **Needs a new Run**, and wait for the next one.
2. **Keep it.** Pause, choose **Start over** if you changed parameters during the Run, and then **Share preset**: a preset begins as its Run began, and only lists later changes. Save the text as a file, or paste it in another browser under **Use a preset**.
3. **Measure it.** Compare the preset with the official rules over many seeds:

   ```sh
   npm run lab:compare -- --preset my.json --seeds 1-20 --json out.json
   ```

   The same input gives the same report. `--help` lists the options.
4. **Play it.** The pilot is a script. It shows in which direction a change pushes, not whether it is fair or fun.
5. **Make it official.** Edit `src/sim/balance.ts`, then run `npm run balance:report` and `npm test`. The parity test fails when a recorded Run plays differently. Only if that is what you meant, run `npm run parity:write`, and commit the numbers, `docs/balance.md` and `tests/sim/parity.json` together, with the reason.

## From a failure to a regression test

1. Reproduce it from the closest scenario, and share the preset.
2. Remove every override that is not needed to see the failure.
3. Save the preset in `tests/lab/presets/` and write a test that loads it with `fromPreset`, begins it with `createRun`, and checks what must happen. `tests/lab/compare.test.ts` has an example with `fragile-boss.json`.

A preset reproduces how a Run **begins**: rules, seed, Character and scenario. It does not hold what the player did, so it is not a replay. If the failure needs certain moves, the test has to make them, or use `drive` from `lab/pilot.ts`.

## What a preset accepts

- Another format or scenario version, an unknown name, or a number out of range: refused, and nothing changes.
- Another build, or official numbers that changed since: accepted with a warning.

Raise `version` of a scenario in `lab/scenarios.ts` whenever the same seed would begin differently.

## Where things are

| File | Holds |
| --- | --- |
| `src/sim/balance.ts` | Official numbers |
| `lab/catalog.ts` | Name, unit, range and meaning of each number, and validation |
| `lab/setup.ts` | `createRun`, the one way to begin an experiment |
| `lab/scenarios.ts` | Scenarios |
| `lab/tune.ts` | Changes during a Run |
| `lab/preset.ts` | Reading and writing presets |
| `lab/pilot.ts`, `lab/compare.ts` | Pilot, and the comparison behind `lab:compare` |
| `lab/main.ts`, `lab/views.ts` | Screens |

`openBonkLab.snapshot()` in the console of the lab shows the Run and the setup that starting over would use. It cannot change them.

## Checks

`npm run test:lab` tests the built lab in Chromium, after `npm run lab:build`.
`npm run check:isolation` proves on the built files that the game has nothing of the lab, and that the lab has no saves and no co-op. `npm run verify` includes both.
