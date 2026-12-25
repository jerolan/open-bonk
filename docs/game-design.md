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
- Target an affordable first Chest around minutes 1–2 of a normal Run, while making it difficult to purchase every Chest. Tune spawn rates, prices, currency income and rarity probabilities through simulations and playtesting rather than freezing final constants before testing.
- Common Loot Items provide useful stat improvements; Epic and Legendary Loot Items should create memorable effects, new attack behavior or synergies, not merely larger stat bonuses.
- Exclude Loot Items whose stacking limit has been reached from reward eligibility. Players must not pay for an unusable reward; Legendary Chests never downgrade their guaranteed rarity.

- If no eligible reward can be granted to every cat, the purchase fails without spending currency, consuming the Chest, advancing its purchase count, or advancing reward randomness. Two simultaneous interactions with a single Chest can succeed only once. Downed co-op partners also receive their own reward.
- Keep Run Currency, current price, Chest type, reward rarity, effect and stack feedback readable during combat without pausing; communicate when purchase is unavailable. A normal Run without Chest purchases retains viable boss progression through Experience and Evolutions.
- Acceptance criteria and scope: [Spec #36](https://github.com/jerolan/open-bonk/issues/36), approved Dec 24, 2026.
