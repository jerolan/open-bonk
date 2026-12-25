# Open Bonk: first playable release

Design direction agreed December 23, 2026.

- Retro 3D forest/meadow with greenery, inspired by the starting biome of Megabonk; original level, models and characters.
- Absurd, playful and chaotic tone; cartoon enemies such as giant rats, possessed toys and strange creatures.
- The four initial characters are Cabesita, Kobe, Taiga and Wallenna; each has a characteristic Starting Item, but can acquire other attacks and upgrades.
- First release scope: one map, four characters, six weapons, ten passives, four enemy types and one boss.
- Goal: a satisfying complete solo and local co-op run before expanding content.

Include at least two weapon evolutions triggered by combinations of weapon and passive upgrades; not every weapon needs an evolution in the first release.

## Experience

- Start slowly with meaningful enemy threats, then escalate into frenetic combat. Upgrades must produce noticeable changes in attack patterns, area, frequency or effects, not only small numerical increases.
- Allow periods where the player can enjoy growing power before pressure rises again; avoid scaling every enemy exactly with the player.
- Third-person free exploration and automatic attacks, with movement, camera, jump and dodge.
- Base map: handcrafted forest terrain with randomized chests, events, enemy placement and rewards on each run.
- Approximate 20-minute run ending with a boss, followed by optional endless mode.
- Solo and two-player local split-screen; shared experience, independent builds, simultaneous paused level-up choices and partner revival. Accessible by default; optional higher challenge and extra rewards without essential content locks.
- Persistent unlocks expand choices, not accumulated permanent power.

## Character starting profiles

| Character | Starting item/attack | Profile |
| --- | --- | --- |
| Cabesita | Luck amulet | Scavenger; standard stats, increased luck and loot discovery |
| Kobe | Fast bursts | Fast, slender, low initial attack |
| Taiga | Balanced claw attacks | Balanced |
| Wallenna | Heavy area strikes | Heavy, aggressive, hits hard |

These are starting identities, not restrictions on which weapons or upgrades each character can acquire.

## Platform and delivery

- Browser-first PC release; keyboard and gamepad support, including two local controllers. Touch support deferred.
- PS1-inspired low-poly visuals. Aim for a sustained 60 FPS in representative solo and split-screen runs; validate on real hardware with a late-run horde rather than an empty scene.
- Static deploy through GitHub Pages; browser-local unlocks and settings. No accounts, backend, or online multiplayer in this release.

## Native touch — next increment (#23)

Dec 24, 2026: native touch in the mobile browser is the next priority after the initial PC release. The existing desktop keyboard/gamepad and local co-op paths remain supported. The first touch increment targets solo play; touch-based co-op is deferred. The game requires landscape orientation on touch devices. Use a left virtual joystick for movement, right-thumb drag for camera look, and dedicated jump/dodge buttons; keep automatic attacks and camera assist. Touch plays the same Run, difficulty, upgrades and persistent progression as desktop. Target sustained 60 FPS on the iPhone 16 Pro, with scalable rendering quality for less powerful devices without changing simulation. Remaining UX decisions and acceptance criteria are being refined in [#23](https://github.com/jerolan/open-bonk/issues/23).

### Touch ergonomics (agreed Dec 24)

- Floating movement joystick anchored where the left thumb contacts the movement region. The right-side look region excludes action buttons and menus.
- Keep Jump and Dodge always visible during play; show Dodge cooldown on the control. No additional Interact button: existing discoveries are proximity-activated. Keep a reachable Pause button. Menus and level-up choices use direct taps.
- On portrait rotation, loss of visibility/focus or interrupted gestures, pause the Run when appropriate and clear input. Returning to landscape/foreground requires explicit Resume; no elapsed time or queued action leaks into play.
- Prefer the last intentional input device; physical gamepad use hides touch controls, and touch can reclaim solo control without restarting. No touch-driven co-op in this increment.
- Keep the HUD readable and action controls inside the screen safe areas. Preserve visible HP, Experience and Run time.

### Touch settings and acceptance (agreed Dec 24)

- Automatic graphics quality by default, with manual High/Low options. Adapt render resolution and visual effects before sacrificing gameplay fidelity; the simulation, enemy density, difficulty and progression are identical across quality modes.
- Reuse existing camera sensitivity and inversion preferences. Fixed ergonomic default layout with floating joystick; no custom control-layout editor in this increment.
- Require landscape by displaying a rotate-device gate and preventing gameplay in portrait. Do not depend on browser orientation-lock or fullscreen permissions. [Screen Orientation standard](https://www.w3.org/TR/screen-orientation/) and [Pointer Events standard](https://www.w3.org/TR/pointerevents3/) describe browser constraints.
- Automated regression coverage must include simultaneous movement/look/action touches, canceled contacts, transitions and existing keyboard/gamepad play. Real Safari on the reference iPhone 16 Pro must demonstrate a playable Run, including upgrades, dodge, pause/resume and a crowded late-run scene with measured frame performance. Emulation is supplementary, not physical-device proof.

## Run economy and Loot Items (#20, #15) — design decisions agreed Dec 24, 2026

- Earn Run Currency directly from enemy defeats. It is shared in Local Co-op, separate from Experience and persistent Sardines, and resets at the end of the Run.
- Every Chest requires deliberate interaction and displays its price; no proximity purchase or free Chest. This supersedes the earlier no-Interact-control decision specifically for Chest purchases: use a contextual button, key, or touch affordance rather than a permanent extra touch control.
- Opening a Chest grants a randomized Loot Item without a three-choice level-up screen or pausing the fight. Weapons and Passives remain the level-up pool; rarity belongs to Loot Items, with Common, Rare, Epic and Legendary tiers.
- Completing a gong encounter unlocks a paid special Chest with improved rarity odds, not a free upgrade.
- Random Chests can grant any Loot Item rarity. Legendary Chests may appear through seeded map generation, can be absent from a Run, and guarantee Legendary Loot Items. A gong reward is a Random Chest with improved odds.
- Chest costs increase with the number already purchased in the Run. Legendary Chests cost more than Random Chests.
- Either co-op player may purchase a Chest using shared Run Currency; pay once, grant each cat a separately rolled Loot Item.
- Every Loot Item has an intrinsic rarity and its own stacking rule. Repeated items can accumulate; there is no global loot-slot limit.
- Each cat's Luck affects its own rarity roll; the identity of the player who purchases the Chest does not affect the other cat's odds. Legendary Chest placement and appearance depend on seeded map generation, not Luck.
- Aim for the first affordable Chest at 1–2 minutes. Leave more reachable Chests than a typical Run can fund. See the measured prices below.
- Common Loot Items provide useful stat improvements; Epic and Legendary Loot Items should create memorable effects, new attack behavior or synergies, not merely larger stat bonuses.
- Exclude Loot Items whose stacking limit has been reached from reward eligibility. Players must not pay for an unusable reward; Legendary Chests never downgrade their guaranteed rarity.

- If no eligible reward can be granted to every cat, the purchase fails without spending currency, consuming the Chest, advancing its purchase count, or advancing reward randomness. Two simultaneous interactions with a single Chest can succeed only once. Downed co-op partners also receive their own reward.
- Keep Run Currency, current price, Chest type, reward rarity, effect and stack feedback readable during combat without pausing; communicate when purchase is unavailable. A normal Run without Chest purchases retains viable boss progression through Experience and Evolutions.
- Acceptance criteria and scope: [Spec #36](https://github.com/jerolan/open-bonk/issues/36), approved Dec 24, 2026.

### Chest pacing (#41)

Each defeat pays 1. After **n** purchases the next Random Chest costs **70 + 35n + 24n²**. A Legendary Chest adds 25. The first successful press in seat order expires all other quotes that step. A second buyer must press again at the new price.

In the first greedy sweep (seeds 1–2, eight solo and four co-op Runs), 50 was affordable at a median 67 and 48 seconds respectively. The ninth Chest cost 330 while a late co-op minute brought in about 1,400. Raising the opening price delays the first purchase for both modes. The ninth now costs 1,886. The original pilot stopped exploring once nearby Chests ran out; the final buyers also scout landmarks when funded, so purchase counts reflect both changes.

Keep the teaching Chest Random. Other placed Chests have a 2.5% Legendary chance. Random tier weights (Common through Legendary) are 60/26/11/3, or 30/36/25/9 after a gong. Multiply non-Common weights by `1 + 0.55 × (Luck − 1)` for each recipient. A gong only rings once: even its largest co-op pack pays 28, short of the cheapest Chest.

From a checkout containing `a74e557`, with Node 24, Git and tar, run `node --experimental-transform-types tests/sim/economy.mjs economy.jsonl > economy.txt` (choose a fresh output file; append `--read` to reuse raw data). This runs four workers and may take tens of minutes. It exports the old simulation to a temporary directory for comparison. `node --experimental-transform-types tests/sim/economy.mjs --check-legacy` also walks Wallenna to automatic Chests on seeds 11–13 and finishes those Runs. The main comparison uses identical meadow policies, with no deliberate Chest visits.

Seeds 1–20 per policy and party: all four solo Characters, Cabesita/Kobe and Taiga/Wallenna. Active pilots circle the meadow, jump periodically, dodge near enemies, attempt revivals and prioritize Evolutions and damage. `none` stays on that route. `greedy` takes the nearest affordable Chest within 38 m; `strategic` detours within 30 m and saves for a Legendary within 26 m. `idle` stands still but chooses upgrades. Pilots reconsider every 200 ms, see through trees, know prices and never tire. They can snag on terrain, miss gems and ignore boss tells. These are policy comparisons, not estimates of human success.

Count a distinct Chest as **seen** if a standing cat comes within 38 m at a decision (including through obstacles), or gets a buying prompt between decisions. **In range** counts only distinct Chests for which a cat actually gets a quote before a step (within 2 m), even if unaffordable. A high bought/in-range share is expected: the pilot usually walks to Chests only after saving. Neither count includes unseen, distant Chests. Affordability measures the balance for the teaching Chest; first buy includes travel. Times exclude misses, which are counted separately. Each minute reports only complete minutes, including average awake enemies sampled each second. Damage includes overkill. Pair by party and seed; report both survivors’ differences and all pairs with zero for an unfinished minute. Routes and Level-up timing can change along with loot.

### Measured outcomes (#41)

480 normal Runs, 120 comparisons with `a74e557`, and 18 greedy attempts to continue into Endless Mode. Each active policy could afford the first Chest in 76/80 solo Runs (four deaths before earning 70) and 40/40 pairs. The 10th, 50th and 90th percentiles were 83/89/90 seconds solo and 57/60/61 co-op. All 76 solo successes and 26 pairs landed in the 60–120 second window; 14 pairs were early. Median first purchase was 92 and 63 seconds. Idle cats also earned 70 in 44/80 solo and 40/40 co-op Runs, but never came within range or reached the boss. Standing still can bank an opening purchase. A gong pack alone cannot fund one.

Counts below are totals except median spend and duration (lower middle sample, as the script reports it). Medians in the text average the two middle samples. Evolution counts Runs with at least one Evolution.

| Party and policy | Seconds | Spend | Bought / in range / seen | Legendary bought / seen | All seen bought | Evolution | Boss | Win |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Solo none | 222 | 0 | 0 / 0 / 221 | 0 / 8 | 0 | 18 | 9 | 9 |
| Solo strategic | 843 | 4900 | 475 / 475 / 657 | 12 / 15 | 7 | 44 | 34 | 33 |
| Solo greedy | 827 | 3409 | 492 / 492 / 643 | 10 / 15 | 12 | 47 | 37 | 36 |
| Pair none | 1228 | 0 | 0 / 0 / 116 | 0 / 4 | 0 | 40 | 27 | 18 |
| Pair strategic | 1230 | 15294 | 474 / 474 / 564 | 16 / 16 | 3 | 40 | 39 | 37 |
| Pair greedy | 1227 | 15294 | 477 / 478 / 554 | 14 / 16 | 5 | 40 | 39 | 38 |

Strategic median income at minutes 1, 10 and 20 was 42, 458 and 886.5 solo (80/45/34 survivors), 69, 745.5 and 1415 co-op (40/40/39). The ninth price exceeds a typical late minute of income. Only 5/40 greedy pairs cleared every seen Chest, but 477/478 in range sold. The pilots show a cost to pursuing more Chests; they barely test walking away from a quote. Greedy matched or beat strategic wins. Saving for Legendary has no demonstrated win advantage here.

All 120 no-buy Runs matched the old meadow route on duration, outcome, Evolutions, kills, damage, damage taken and complete-minute combat measures. Every Character won without loot, though Taiga and Kobe each won just once in 20. For matched strategic and no-buy survivors at minute 20 (8 solo, 27 pairs), median damage ratios were 1.029 and 1.033, kill ratios 1.012 and 0.994. The largest change was survival. Strategic cats still took median 119/209 damage that minute with 60/49 awake enemies (solo/pair, all survivors). Co-op pressure fell substantially: no-buy pairs took 716 with 93 awake. The 37–38 wins per 40 buying pairs warrant a human difficulty check.

Across both buyers, ordinary Random Chest Common/Rare/Epic/Legendary counts at base Luck were 108/48/23/3 solo and 157/60/32/10 co-op; above base, 283/290/124/29 and 571/542/278/72. Keep current weights and placement: higher Luck shifted rewards away from Common and guaranteed Chests remained scarce. Routes share seeds and Luck changes over time, so these observations cannot isolate Luck by themselves.

Normal maxima for Milk Fang/Purr Coil/Paw Drum/Star Tail were 3/3/2/2 solo and 4/3/3/3 co-op. All four appeared together on 16/160 solo and 23/160 co-op cats. Retain magnitudes for now: pressure persisted, but extreme stacking remains uncertain. On seeds 1–3 only 2/12 solo and 6/6 pair Runs entered Endless Mode. Both solo and five pairs died before 30 minutes. One pair reached 30 minutes; two cleared every seen Chest. Co-op Milk Fang reached five stacks. At minute 25 the six pairs still averaged a median 174 awake enemies and took median 559.5 damage. This small sample cannot establish long-term balance.
