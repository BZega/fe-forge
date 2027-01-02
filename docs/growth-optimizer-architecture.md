# Growth Optimizer — Architecture & Implementation Plan

**Recommendation:** Search the focused Growth Planner timeline with a bounded, deterministic beam search in a Web Worker. Keep the best complete legal plan found, compare it with the current projection, and replay it through the Planner before allowing application. This searches **actions on one known seed**, not alternative seeds.

The seed makes a proposed sequence reproducible under the [experimental growth rules](../src/app/models/deterministic-growth.ts). It does not establish that every game mechanic is modeled correctly, or that a bounded search found the global optimum. Label results **Best found**, not **Optimal**. Reaching 99 proves the primary goal for that stat, not that the path is the simplest.

## 1. Player workflow

1. In Planner mode, select a character and timeline, confirm the seed, then choose **Optimize Stats** in the timeline controls. Require a usable seed at the first future event, a known class, all nine starting stats and at least one level remaining. Explain missing prerequisites; a pending seed candidate is not enough.
2. Show the starting level, class, base stats and protected history. Ask for **Route**, **Part 3 starting level**, and **Target stats**. Require at least one of HP, Str, Mag, Spd, Dex, Def, Res, Lck or Cha; provide **All** and **Clear**.
3. Show the applicable mount rule and exam budget before running. Advanced settings can narrow the legal actions, never expand route access.
4. Run off the UI thread. Report level reached, states evaluated and elapsed time. **Cancel** leaves the map untouched. Only show Lv 99 estimates from completed simulations, not the current beam's partial stats.
5. Preview all nine Lv 99 **base** stats, signed changes from the current plan, remaining gaps to 99, and an ordered action list. Include exam chances, floor gains, keep/switch decisions, reclasses, mount changes and their counts. Show losses in unselected stats too. Offer **Adjust settings** and **Apply to a copy**.

## 2. Rules and feasibility

### 2.1 Route is not recruitment chapter, story arc or spoiler visibility

Use the player's campaign route (`Cai`, `Leda`, `Dietrich`, `Theodora`). Prefill only from a matching recruitment path. `Prologue`, `WarArc` and `SalvationArc` in [recruitment data](../src/app/services/recruitment-data.service.ts) do not identify the player's original route. Ask for it when ambiguous; never infer Cai from the character, mount, DLC or story progress. An unset or unsupported route blocks Run.

**Cai's route has early access to ordinary mounts. Salvation Arc opens general mount access on every route.** Io and Alexandra have personal exceptions. Evaluate each mount at the destination level, not the RNG slot or starting level.

| Mount (matching class type required) | Cai before Part 3 | Other routes before Part 3 | Salvation Arc, all routes |
| --- | --- | --- | --- |
| Base (+0% in all nine stats, no bond) | Yes | Yes | Yes |
| Ordinary named mount | Yes | No | Yes |
| Black Horse, Black Bau, Red Bau, Red Falicorn | No | No | Yes |
| Rocinan (Horse) | Yes | Io only | Yes |
| Bucephalus (Pegasus) | Yes | Alexandra only | Yes |

Any compatible rider can use Rocinan and Bucephalus on Cai's route or in Salvation Arc. Only on other routes before Part 3 does [SIGNATURE_MOUNTS](../src/app/models/recruitment.models.ts) grant early access to the corresponding rider. The listed recruitment bond is not a guarantee of maximum bond. With no Part 3 level, use the pre-Part 3 columns throughout. Unmounted classes never equip a mount.

```ts
// After character, class and mount-type compatibility checks:
const inSalvation = part3Level !== null && level >= part3Level;
if (mount.name === mount.type) return true;
if (inSalvation) return true;
if (salvationOnlyMounts.has(mount.name)) return false;
return route === 'Cai' || signatureOwner === characterKey(unit.name);
```

Example: with Part 3 at Lv 45, Io on Leda's route can ride Rocinan at Lv 44, but not Black Horse. Even on Cai's route Black Horse first becomes eligible at Lv 45. No class change is required. Exams advance the seed, not the unlock date.

- Resolve the class mount type through [GrowthDataService](../src/app/services/growth-data.service.ts). For a mounted type select the unique [mount catalog](../src/app/data/mounts.json) entry with `mount.type === requiredType && mount.name === requiredType`. Verify all nine growths are zero and there are no bond overrides. Missing, duplicate or invalid base data is an explicit error. Do not rely on catalog order, a null ID, or any named mount that happens to give zero growth.
- Base-only rows retain class growth and level bonuses, including Charioteer's. Inherited selections and DLC cannot bypass eligibility. Allow only compatible mounts and attainable bonds the player has enabled. Show mount options if any future row permits them and label the first eligible level.
- Use one pure eligibility helper for request preparation, candidate generation, baseline replay, refinement and final validation. Split growth profiles at the Part 3 boundary; never discard named mounts for the entire run based on the starting level. Invalidate work, cached choices and previews when route or Part 3 changes.
- Preserve recorded rows exactly. Flag historically ineligible mounts. Recheck inherited mounts per row; retain legal choices, including personal exceptions, and explicitly replace invalid selections with a legal choice. Resolve history or seed conflicts before searching.

### 2.2 Progression and character gates

- Use the Planner's Part 3 level independently of route. Accept 1–99, including a boundary already passed, or explicit **No Part 3** (`null`). The **destination level** uses minimum two distinct gains before the boundary and zero from it onward. With no boundary use two throughout. Let `simulateLevelUp` handle eligibility, empty rerolls and weighted fallback.
- Share `examClassUnlocked` and reclass checks from the [Planner](../src/app/seed-mapper-page/seed-mapper-page.component.ts) rather than approximating them with projection probabilities. For exams, Master, Divine and non-Leda Dancer use the Part 3 gate; other cases use [classUnlockLevel](../src/app/models/class-levels.ts). Reclass requires ownership and its own level check. Do not combine these different gates into one minimum.
- Enforce [character restrictions](../src/app/models/character-restrictions.ts), including fixed classes, gender, mount access and excluded class floors. For fixed-class units with one legal growth choice, report the direct projection rather than running a beam.
- Respect hidden content when suggesting new choices. [SpoilerService](../src/app/services/spoiler.service.ts) is a visibility filter, not evidence of when a class or mount is obtainable. Keep DLC opt-in and any verified story unlocks separate from route. Do not invent a War/Salvation progression rule from a spoiler label.

### 2.3 Exams and practical limits

Proposed defaults for the **future suffix**: at most 12 total exams, zero failures, and at most one exam **or** reclass before each level. The last restriction matches [SeedRow](../src/app/services/seed-mapper-state.service.ts), not a configurable multi-exam feature. Limit total exams to remaining levels. If optional failures are enabled, cap them at the smaller of five and the total budget, forbid consecutive failures, and include prior failure status at the boundary.

Use `simulateExam(seed, chance)` for the actual outcome. Dancer and Divine use 100%. For other exams, the player can specify an assumed achievable chance per class; where unknown, show a conditional pass requirement rather than promising skill progression. With integer percentages, the minimum passing chance is `floor(roll / PERCENT_SCALE) + 1`: exactly 42.00% needs **43%**, not 42%. Reject requirements above the player's ceiling. Only allow a failure with an explicit, feasible chance that actually fails; never fabricate a zero-chance exam to skip a slot.

Passing unlocks the class and grants any eligible permanent floor even with `keepClass`. Failing does neither. Passing and failing each consume one slot but no level. A reclass consumes no slot and grants no floor. Prefer simpler plans on ties so successful exams are not a free substitute for failure spam.

## 3. Build a trustworthy starting state

1. Walk `DeterministicTimeline.chainOf(focusedTimeline)` through the actual branch cuts. Protect the prefix through the last committed observation, including exams and earlier predictions needed to reach it. Exclude the empty input placeholder; do not infer an empty level from zero marks alone. Use the starting setup if there is no recorded level. If the boundary is ambiguous, require confirmation before running.
2. Carry the active class, mount, bond, owned classes **at that cut**, prior boosters and all nine base stats. Include starting/always-available classes and prefix passes, not future predicted unlocks or sibling branches. Use the Planner's base calculation: starting displayed stats minus starting class bonuses plus permanent gains, floors and recorded boosters. Never score gear, battalion, temporary class or mount stat bonuses. Do not spend new boosters in v1.
3. Resolve the first unconsumed event slot from the actual event sequence, including branch exams. Call [seedAt](../src/app/experimental-mapper/deterministic-timeline.ts) at that slot; a search anchor need not be slot zero. Do not consume a proposed first-row exam twice. Block on unresolved seed conflicts. If Part 3 changes, recheck protected observations and gates under the requested boundary; do not silently change the source map's settings.
4. Show which predicted choices will be replanned. Preserve future scheduled boosters at their existing levels in both comparison and search, or block with a specific explanation if their placement cannot be mapped. Never silently delete one or count it twice.

## 4. Search strategy

### 4.1 Simulate legal actions, not growth averages

For each level from `startLevel + 1` through 99:

1. Generate stay, legal owned reclass, or one eligible unowned exam. On a pass consider switch and keep; on failure retain the class. Pair the resulting class with legal mount choices from section 2.1.
2. Resolve any exam at the next slot and advance once. Use the same floor, stat-room and cap ordering as the Planner. In particular, `statRoomAt` reads prior progress for inline rows, while a branch exam can already be in section-start progress. Share this logic or test both representations before treating them as interchangeable.
3. Compute effective rates with `withGrowthBonus` and [levelUpGrowth](../src/app/models/recruitment.models.ts) for the destination level, including class level gates, mount multiplier and bond growth. Call `simulateLevelUp` with exact room and minimum. Apply gains and scheduled boosters using Planner caps. Advance the slot once, regardless of internal rerolls.
4. Record a parent pointer and the action, not an entire copied timeline. Reconstruct the winner and replay to produce detailed steps and `predictedMarks`.

### 4.2 Rank complete plans

Use a lexicographic comparison, not a blended exam penalty that can cost the player their last point to 99.

| Selection | Primary score to maximize |
| --- | --- |
| One stat | Final base value of that stat, capped at 99 |
| Two through nine stats | `sum(1980 * value - 7 * (99 - value)^2)` over selected base stats |

The second formula is the original mild quadratic deficit penalty scaled to integers. It favors balance without ignoring total points: at equal totals, 80/79 beats 99/60. It can trade some total for balance; show both the individual gaps and total in the preview. Treat this as a product choice to validate, not a mathematical definition of fairness.

Break ties by fewer failures, fewer total exams, fewer class/mount changes, then higher non-target total. Finally use stable action ordering and prefer the unchanged plan on a complete tie. Report the first level a target hits 99 without rewarding unnecessary exams to get there sooner.

### 4.3 Protect a baseline, then search

```text
best = replay a legal stay-in-class continuation to Lv 99
if current suffix is legal under these constraints:
    best = better(best, replay(current suffix))
beam = [starting state]
for each destination level through 99:
    expand legal actions; simulate; merge only equivalent states
    group by number of future exams used
    keep up to B diverse states per group in stable order
    if the level is 99: compare complete plans with best
optionally refine best within a fixed evaluation budget
replay and verify best before preview
```

- If staying is impossible, use another validated continuation or report no legal plan. An illegal current timeline (e.g. Black Horse before Part 3) is **comparison only**, not a candidate. Identify the violated rule and show the legal baseline separately. The returned score must never be worse than a legal current plan.
- **Why group by exams?** At a fixed depth, `nextSlot = startSlot + levelsCompleted + examsUsed`. A temporarily weaker path can reach better rolls later. Separate buckets give each reachable seed track search capacity; paths within a bucket can still be lost.
- **Exact merge key:** level, next slot, all nine base stats, owned class set, active class, mount and bond, remaining exam/failure budgets, previous failure flag, and any other state affecting future legality. Within an identical key retain the better tie-break history. Equal stats alone are insufficient: only one path may own a useful class. Never round stats or discard a state just because another has higher stats; caps change which rolls are consumed.
- **Beam ranking:** start with the current target score and reserve some places for distinct ownership sets. Benchmark a short deterministic lookahead on shortlisted states near unlocks or close cutoffs. Use the same legal transitions, compare at equal depth and count the extra evaluations. Average growth times levels remaining is neither a guarantee nor a safe pruning bound.
- **Refinement:** try moving or removing an exam or changing a class/mount choice. Replay the entire affected suffix, including downstream ownership, gates, caps and budgets. Reject illegal edits. Keep only improvements and stop at a fixed evaluation limit. Ship this pass only if it improves results enough to justify its cost.

### 4.4 Performance without changing outcomes

- Precompute the seed chain once for `remainingLevels + maxTotalExams` events from the resolved starting seed. Index it by relative slot. Precompute legal class/mount growth vectors by level band instead of rebuilding them per path.
- Share simulation results, **not actions**, for identical full nine-rate vectors. Matching only target rates misses rerolls, fallback weights and subsequent cap effects. Equal gains can still lead to different unlocks or switch costs.
- Start with a bounded per-run cache keyed by relative slot, full growth profile, minimum and **all nine room values** with rules fixed per run. If profiling justifies it, normalize each room to `min(room, max(1, ceil(max(0, rate) / 100)))` for the current engine: preserve zero room and distinguish any amount that can clip this level's gain. Verify against uncached simulation before enabling. Never assume a fixed near-cap cutoff.
- For `D` levels, exam cap `E`, width `B` per bucket and mean `A` legal actions per retained state, budget roughly `D * (E + 1) * B * A` transitions before lookahead/refinement. At 80 levels, 12 exams, width 160 and 40 actions that is about **6.7 million** evaluations at full occupancy, not a timing prediction. Measure actual branching; Cai and non-Cai workloads differ substantially.

## 5. Integration and data contracts

| Proposed location under `src/app` | Responsibility |
| --- | --- |
| `models/optimizer-route.ts` | Pure route and mount validation shared by search and replay |
| `models/growth-optimizer.ts` | Pure transitions, scoring, beam, reconstruction and small exhaustive test oracle in the corresponding spec |
| `growth-optimizer/growth-optimizer.worker.ts` | Run the pure search with structured-clone data; no Angular services |
| `growth-optimizer/growth-optimizer-runner.ts` | Worker lifecycle, request IDs, errors, cancellation and sliced browser fallback following [SeedSearchRunner](../src/app/seed-search/seed-search-runner.ts) |
| `growth-optimizer/growth-optimizer-dialog.component.*` | Configure, run, preview and confirm |
| `seed-mapper-page` and `services/seed-mapper-state.service.ts` | Capture the prefix, validate results and apply an isolated copy atomically |

Suggested contract sketch (reuse existing `StatKey`, `GrowthRates` and `DeterministicRules`):

```ts
type CampaignRoute = 'Cai' | 'Leda' | 'Dietrich' | 'Theodora';
type ClassAction =
  | { kind: 'stay' }
  | { kind: 'reclass'; classId: number }
  | { kind: 'exam'; classId: number; chance: number; passed: boolean; keepClass: boolean };

interface OptimizerConstraints {
  route: CampaignRoute;
  part3Level: number | null;
  targetStats: readonly StatKey[];
  maxTotalExams: number;
  maxFailedExams: number;
  maxExamChanceRequired: number;
}

interface OptimizerLevelStep {
  level: number;
  slot: number; // Level-up slot, after the optional exam.
  action: ClassAction;
  classId: number;
  mountId: number | null; // Explicit base ID on base-only rows; null for unmounted classes.
  bondLevel: number | null;
  floorBoost: GrowthRates;
  gains: GrowthRates;
  baseStatsAfter: GrowthRates;
}
```

- **Request:** run ID, source snapshot revision, character key, constraints, starting state from section 3, resolved seed, deterministic rules, legal catalog including class floors, gates, exam assumptions, mount types, signature owners, Salvation-only flags, allowed bonds, effective rates by level band, fixed booster schedule, baseline actions and search budget. Resolve services on the main thread. Preserve explicit base profiles even when their bond lists are empty.
- **Responses:** progress, result (ordered steps, final base stats, action counts, conditional requirements and search metrics), or actionable error, each tagged with run ID. Cancel by terminating the worker or clearing scheduled slices. Ignore late messages after input changes, dialog close or navigation. Do not run during SSR.
- **Apply:** recheck the source revision and constraints. Replay using the Planner and verify slots, exam outcomes, legal mounts, floors, gains and final base stats. Reject mismatches without mutating state. Write a separate Plan copy with the protected prefix, correct prediction flags, explicit mount overrides and the chosen Part 3 setting. Preserve the original save and its other timelines. Reuse normal snapshot/serialization paths and surface persistence errors.
- **Why a copy first?** Existing `addBranch` requires an exam/reclass draft; the first optimized change may only be a mount, or no change at all. Part 3 is also map-wide. Never insert a dummy exam or change every sibling timeline just to display a comparison. A later **Apply as branch** can reuse a real compatible divergence when settings match; consume that event exactly once.

## 6. Delivery and acceptance tests

1. **Rules and replay first.** Extract shared checks and test a hand-authored timeline against the existing Planner before optimizing. Cover nonzero seed anchors, branch cuts, prefix ownership, guaranteed gains, excluded floors, `keepClass`, equality at exam thresholds, capped stats, boosters and levels immediately before/at Part 3.
2. **Route matrix.** Test each row of section 2.1 on all four routes at `P - 1`, `P`, `P + 1` and with no Part 3. Check all four Salvation-only mounts individually, especially on Cai. For both signature mounts, allow unrelated compatible riders on Cai and in Part 3; before Part 3 on other routes, allow only Io for Rocinan and Alexandra for Bucephalus. Always reject incompatible classes. Cover starts already in Salvation Arc, mount-only changes at `P`, exams, reclasses, imported mounts, route/boundary edits, forged worker results and save/reload.
3. **Search correctness.** Exhaustively enumerate tiny fixtures (e.g. 3–6 levels with restricted actions). With pruning disabled, match the oracle's score and tie-breaks. For bounded runs measure missed points, missed reachable caps and multi-stat score gaps. Include equal-stat states with different ownership, a delayed exam payoff, an unreachable 99, zero allowed failures and a feasible current plan that the beam would otherwise drop.
4. **Performance and quality.** Compare baseline, greedy, stratified beam, lookahead and refinement on the same seeds for single, subset and all targets. Measure median and p95 runtime, peak memory, evaluations, cache hit rate and cancellation latency on desktop and mobile, for Cai and non-Cai, short and full runs. Choose widths from measured quality versus cost; publish no speed promise before benchmarking.
5. **Planner integration.** Build the worker, test cancellation and stale responses, then preview, apply, save and reload. Require exact replay of every generated event and all nine final base stats, no new RNG conflicts, and an unchanged original timeline. Verify a mount-only first change and a changed Part 3 boundary explicitly.
