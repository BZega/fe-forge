# FE Forge

Fire Emblem Forge: character building tools for Fire Emblem Fortune's Weave unit planning.
Everything runs in the browser; there is no backend and no network access at runtime.

Live at [feforge.app](https://feforge.app).

## Visual theme

Shared color, surface, frame, and font tokens live in `src/styles.scss`.
Decorative bronze (`--metal`, `--gold-line`) is separate from functional gold
(`--accent`); preserve the green, red, blue, and gold stat and verification states.
Shared sheet and card treatments live in `src/app/styles/`. Component styles
inherit these tokens, including opaque popover backgrounds for readable menus.

The application shares locally hosted Source Serif 4 for reading text, controls,
headings, and statistics, with normal and italic faces distributed under the SIL Open Font License in
`public/fonts/source-serif-4/OFL.txt`. Cinzel branding and italic HP stacks remain
available separately through `--font-brand` and `--font-hp`. The optional font
display policy avoids a late font swap, metric-adjusted local Georgia faces preserve
fallback line heights, and tabular numerals keep values aligned.
Reference-style sheet proportions, larger typography, and compact rows apply only
above the existing 900px breakpoint. Mobile keeps its existing sheet arrangement,
sizes, swipe navigation, and sticky-header behavior. Metallic rules and geometric
frames use CSS backgrounds, not clipping or decorative overlays over controls.

Timeline gains use signed gold values and the shared layered-triangle indicator;
zero results stay visible. Dashed underlines identify automatic gains, dotted
underlines and italic values identify seed predictions, and conflicts retain their
red outlines/fills and RNG badges. Locked results keep their disabled behavior.
These styles preserve the timeline's grid, cell sizes, sticky measurements, and
stored numeric values. Projected Stats tables and controls share the theme;
distribution charts and the Growth Calculator's spreadsheet styling are unchanged.

## Pages

The home page introduces each tool, has an About the Developer section, and links to
Ko-fi. The nav bar shows the three tools first, then a **Resources** dropdown
with the reference pages.

### Tools

| Page | What it does |
| --- | --- |
| Growth Mapper | Mark which stats rose on each level up to map a save's fixed growth rolls, then explore exam and reclass branches. Uses the Timeline view exclusively, with Seed RNG roll ranges and saves |
| Calculator | Stacks unit + class + mount growths; compare any two calculators side by side, using **Change** in the comparison to switch either build's unit, class (and its level), mount or bond level |
| Projected Stats | Projects a unit's stats to any level across a planned class path, with each stat's average, spread and histogram; compare two builds side by side |

The planner's ability and combat-art pickers group unlocked options in icon tabs,
with category names available as tooltips and accessible labels. **ALL** uses its
text label; class mastery and personal skills share one shield tab. Combat-art cards
expand on demand to show their descriptions and stats.
Noble/Commoner mastery is always selectable. Personal level-up abilities are indexed
from recruitment files into `src/app/data/personal-level-abilities.json` by
`tools/build-data-indexes.js`; edit recruitment data rather than the generated index.
Selected personal abilities and support combat arts advance automatically with level
and skill progression. Weapon combat arts use their card's version dropdown for
permanent shop upgrades, saved only when the picker is confirmed.

### Battle Simulator Progression

Summons use the shared engine in `src/app/models/class-progression.ts`. All balancing
values are in `DEFAULT_PROGRESSION_CONFIG`. Tier targets are 5 (Beginner), 20
(Speciality), 35 (Advanced), 45 (Master), and 60 (Divine). These are soft probability
targets, not hard level restrictions. At each eligible level-up, promotion is rolled
independently before lateral/lower reclassing. Each tier's optional `promotion`
settings configure `startLevel`, `initialChance`, `gateChance`, `guaranteedLevel`,
and `exponent`; missing values use `promotionDefaults`. Defaults start at 1%, rise
exponentially to 85% at the gate, and reach 100% two levels later (7/22/37/47/62).
A successful roll selects only the next eligible tier using the existing weighted
selector; normal units traverse Beginner, Speciality, Advanced, Master, and Divine
instead of skipping tiers. A promotion starts the next curve at that level without delaying its
guaranteed deadline. Overdue or downgraded units can therefore catch up immediately.

If promotion fails, `reclass` settings allow a 2% lateral chance or a 0.1% lower-tier
chance, with a three-level cooldown after class changes. Gate bonuses no longer
increase fallback chances. Full-length units with all five legal tiers have at
least five upward promotions; fixed-class units remain restricted to their class.
While in a Divine class, promotion stops and reclass probability is a flat 5%
(`divineReclassChance`) for lateral changes, independent of level and tenure. Earlier
promotions into the next tier remain possible through the configured windows.
The weighted pool includes every legal non-Base class except the active class;
returning to Noble/Commoner has exactly zero probability. Previously used non-Base
classes remain eligible.
Every transition requires an RNG success, resets tenure, and can happen through
level 99. Gender, mount, and fixed-class restrictions remain hard eligibility rules.
Certification skill ranks are not modeled by this app.

Class selection multiplies the affinity/archetype weights by a separate
`tierPreference` modifier: `0.8 ^ tiersBehind * exp(-levelsSinceNextGate / 60)`,
with a positive minimum weight of 0.005 for older non-Base tiers. The appropriate
tier for the current level keeps weight 1. Future tiers start with weight 0.0001
and rise exponentially toward their target. Early high-tier promotions permanently
multiply lower-tier weights by 0.0001; this protection is saved with the unit.
Actual odds depend on the character, current class, archetype, and alternatives.
These are conditional class-selection probabilities, not per-level change chances.

Every positive class skill EXP bonus contributes to affinity: each point multiplies
weight by 1.15 for a boon or 0.8 for a bane; neutral skills multiply by 1. Riding
favors Horse classes, Flying favors Pegasus/Bau, both favor Ornius, and Heavy Armor
favors classes with armor proficiency. Personal and class combat growth profiles
are compared with centered cosine similarity across Str/Mag/Spd/Dex/Def/Res.
Archetypes modify these shared affinity, growth-fit, and continuity weights;
Opportunists additionally use per-stat standardized actual growth results.
Growth happens before class decisions. New classes affect subsequent level-ups;
first-time certifications apply base stat floors. Class and mount stat modifiers
remain separate from capped base stats. Battle Simulator projection comparisons and
rarity use the character's typical-build distribution, not their randomized class path.

Edit `src/app/data/character-baselines.json` to set each character's reference path.
Every character and variant has an independent list, initially
`[[5, "Gladiator"], [20, "Myrmidon"], [35, "Shido"], [45, "Swordmaster"], [55, "The Blade"]]`.
The implicit level-1 class is Noble/Commoner; add a level-1 entry to override it.
Entries mean a class change after reaching that level: the new class's floors apply
then, and its growth applies to subsequent level-ups. An optional mount and bond can
be entered as `[20, "Light Cavalry", "Wild Horse", 5]`; pairs without a mount are
unmounted. Levels must be unique integers from 1 to 99, and class/mount names must
match the existing data. Entries are sorted by level automatically.
The reference template is used literally even for fixed-class characters until you
customize them; it never overrides the random unit's eligibility or actual history.
Baseline spreads use personal + baseline class + configured mount growths, first-time
class floors, and base stat caps. Existing roster stats/history remain unchanged;
comparisons and rarity recalculate from the current baseline when restored.

The roster stores archetype, separate seeded class/growth RNG cursors, and progression
history. `levelSummoned(id, targetLevel)` resumes the same engine without adding UI
controls. Existing roster saves retain their stats/history; imported mapper/projection
builds retain their source data and do not receive randomized class changes.

Run the development-only bulk simulator after installing project dependencies:

```sh
npm run simulate:progression -- --count=5000 --seed=42 --level=99 --output=progression-report.json --summary
```

The JSON report includes promotion levels, class selection counts by character and
archetype, class-change counts, unconventional-build frequency, and empirical final
stat histograms, plus class selections at level 75 and in late-game level bands.
It uses the same data service and engine as summoning, with the full
spoiler-inclusive data pool. An unconventional build contains a bane proficiency or
a weapon/combat-role switch after Base; this is a broad diagnostic, not a quality
judgment. Reports are reproducible and never change balancing parameters. The
simulator is only a command-line tool under `tools/`, not part of the browser bundle.

### Resources

| Page | What it does |
| --- | --- |
| Characters | Every unit's personal growths with a quality heatmap, plus recruitment details |
| Classes | Class growth modifiers and abilities, grouped by rank; male/female icons stretch to fill identical 104px square boxes on desktop and 72px square boxes on mobile |
| Weapons & Equipment | Searchable item catalog grouped by type, with upgrades and named forms in one card's version dropdown and permanently visible details; equal-height cards use three responsive columns with incomplete rows centered. New equipment types appear automatically from `src/app/data/item.json` |
| Mounts | Mount growth bonuses, grouped by mount type |
| Battalions | Each battalion's rank, flat stat bonuses and skill, grouped by battalion type |

The nav bar also has **Suggestions** (send feedback) and **Spoilers** (hide War Arc,
Salvation Arc and DLC units, classes and mounts).

Pages with spoiler-filtered data show a small reminder once per page visit only
when the current spoiler settings hide entries in that page's data. For example,
Mounts does not warn if Salvation Arc is shown and only War Arc or DLC is hidden.
Home, Weapons & Equipment, and Battalions do not show
it. **Don't tell me again** saves a browser-local preference that persists across
reloads; clearing the site's local storage restores the reminders.

### Equipment

Item name icons use cursed artwork when `Curse` is not `--`, and prototype
artwork when the name contains `Prototype`. Checked items use enabled icons;
unchecked items use disabled icons. Shield, Staff, Mask and Accessory items
use their equipment icons, including cursed versions. Skill requirements keep
their regular skill icons.

Projected Stats (in-game view and in-game stat entry) and each Growth Mapper
section have an **Equipment** modal. Weapons are separated into Sword, Spear,
Axe, Bow and Gauntlets tabs; Shield, Mask, Staff and Accessory share the Equipment
tab. Other weapon types in the catalog get their own tabs. Equip one weapon, plus one each of Shield,
Mask, Staff, and Accessory. Selecting another item in the same slot replaces it;
untick an item to remove it. Changes apply only on Confirm.
Item details are collapsed initially. Click or tap an item's name or disclosure
arrow to show or hide its details; use its checkbox to equip or unequip it.
Only one item's details can be open at a time.
Weapon names show their skill icon. Expanded details show the description,
then two columns: Mt/Hit/Crit/Curse and Wt/Avo/Rng/Skill, with skill icons beside
the required ranks. Durability stays visible beside the dropdown arrow on the
item's top row alongside effectiveness; bonus stats appear inside the details.

The standalone `ItemCardComponent` (`app-item-card`) renders this item display
without a modal. Pass `[item]` to show a read-only card. For equip selection,
set `[selectable]="true"`, bind `[selected]` and `[disabled]`, and handle
`(selectionChange)`. Cards with the same `[disclosureGroup]` allow only one
description open at a time; use a different group for each independent list.
Character Details converts each recruitment chapter's weapons, tomes and items
into read-only item cards using the recruitment document's values. Weapon type
comes from `WeaponType` or the item's `Skills`/legacy `Skill` requirement; magic
groups supply Black/White Magic. The item catalog can fill missing fields, but
items such as Cai's Wooden Spear do not need a catalog entry. Combat arts keep
their own display. Missing/non-applicable combat stats remain `--`, and white
magic retains its Pwr value. On mobile, each sheet page fits its content and the
page switcher stays at the bottom of the screen while scrolling through the sheet.

Equipped weapons described as "Treated as a magical attack" use Mag and show
**Mys**, including Levin Sword, Breidablik, Salamander, Zerberus and their upgrades.
Their weapon skill requirements remain unchanged; ordinary weapons still use Str
and show **Phys**.

Item cards display compact effectiveness symbols: orange for Effective and red
for Effective+. Assets in `public/icons/effective` use `effective_<target>.png`
and `extra_effective_<target>.png` names. They are left-aligned
in a consistent column between the item name and durability, including while details
are collapsed. Up to two symbols stay inline with the upgrade dropdown and
durability on mobile; long weapon names wrap without pushing the dropdown below.
Hover text and accessible labels show the full `Effective <type>` or `Effective+ <type>`
label plus `2x weapon Might` or `3x weapon Might`, respectively. Legacy `Extra`
prefixes map to `Effective+` without changing saved or source data.
Targets without a matching symbol retain a text badge.

### Stat boosters

Growth Mapper and Projected Stats share a Stat boosters modal. Its help button
explains permanent gains, stat caps, and input interpretation without crowding
the editor. Confirm saves all draft counts; Cancel discards them.

Boosters increase the unit's own stats, capped at 99 for every stat, including HP,
before class bonuses and the separate +10 non-class bonus pool. Shoes of the Wind
uses are tracked but do not change the displayed stats.

In Growth Mapper, enter the starting level or a specific mapped level in
**Use at level**. Values are capped at the last mapped level. A booster
on a mapped level is applied after that level up, and carries into subsequent
levels and exams. Counts are limited across the whole timeline. Branches inherit
uses through their fork, then have independent remaining allowances. Editing an
ancestor cannot exceed any descendant's allowance. Removing a level removes its
booster uses. Uses are included in browser saves and JSON exports; older saves
start with no uses.

In Projected Stats, counts describe boosters already included in manually entered
base/in-game stats or actual comparison stats; those observations are never
boosted twice. Counts extend the legal actual-stat range so valid boosted stats
are not clamped away. With untouched app-provided Lv 1/recruitment stats and no
actual comparison, boosters are added to the starting base stats automatically.
When comparing actuals, booster gains enter the projected distribution at the
actual level. The mapper's Projected Stats dialog inherits consumed uses and
allows additional boosters within the remaining allowance.

Stat values with a positive non-class modifier are gold with a
small up arrow in Growth Mapper, projection results, and Character/Class details.
Class-only bonuses, unmodified values and penalties alone use the base text color.
In BETA character cards, Mov and Bld follow the same rule; Bld is highlighted
only when bonuses increase its displayed value after Strength thresholds.
Hover breakdowns separate `Base Value`, `Class`, `Assigned`, and `Modifier`. Assigned is the
mount or battalion bonus; Modifier covers equipment, abilities and other sources.
Assigned and Modifier share a +10 limit per stat, with excess removed from
Modifier first. Base projection
views exclude these bonuses. Class floor increases remain part of the base value.
Growth Mapper and Projected Stats keep the unit's own stats (starting base plus
level gains and class floor increases) between **0 and 99 for every stat**.
Class stat bonuses and the shared **+10 non-class bonus** are added afterward,
with final stats floored at 0, so displayed in-game totals can exceed those base caps. Projected probability
distributions also stop at the base caps before bonuses are added.
Growth Planner is the default view and automatically searches for a growth seed. Choose **Mapper**
for the original manual-entry view. Switching modes starts a new growth map and confirms if there
are unsaved changes; browser saves remain available. The mode resets to Planner when the page is reopened.
In Planner, the selection controls come first; the unit summary appears below them
after a unit is selected. Hover, focus, or tap a stat in the character sheets,
timeline, or projection results to see its description and breakdown. Tooltips
do not capture pointer input, and empty values show Base Value 0. Zero bonuses are omitted.
Attack uses separate Phys, Mys, and unarmed Atk descriptions for the active weapon.
Attack Speed and Avoid have a minimum of 0; Avoid uses the floored Attack Speed.
Switching Manual, Recruited, or Saves starts a new map and asks for confirmation
before discarding unsaved changes. Changing the selected manual character also starts
a new map and confirms before discarding unsaved changes. Changing a recruited character, route, or chapter
also confirms before replacing a map edited after its recruitment data was applied.
In Planner on desktop, the selected timeline's summary stays sticky while scrolling. The
Timeline controls also stick below it, including the timeline selector, **Seed RNG**,
**Exam / Reclass**, **Stat Booster**, and Projected Stats.
Projected Stats remains available when a timeline reaches Lv 99, including
seed-filled timelines. At Lv 99 it opens the full Projected Stats page with the
currently viewed branch's class/mount path, actual stats at every mapped level,
abilities, equipment and battalion. Earlier timelines still open the planning
dialog. The transferred build can be saved from the Projected Stats page.
On mobile (720px and below), swipe left for the next character or class on their
detail pages, or right for the previous one. In the planner's character-info
card, swipes cycle through its tabs instead. Vertical scrolling, controls and
horizontal scroll areas retain their normal touch behavior; existing navigation
buttons remain available.
At mobile widths (720px and below), the Timeline utilities are grouped under
**Actions** beside the timeline selector. Save and New appear first, with Remove branch
separated at the bottom when available. Choosing an action, tapping outside, or pressing Escape closes it;
disabled actions retain their usual restrictions. Desktop buttons are unchanged.
The collapsed summary is modeled on the in-game status screen. The unit card shows
the unit name with its Bloodmark icons (tap or hover for details), the current class
with the battalion or mount button at the end of its row, a large HP value with the
battalion (or mount and bond level for mounted classes) beneath it, Lv, Mov
(4 + class Mov bonus) and Bld (Str ÷ 5, minimum 1) beside them, and the portrait on the
right with the Blaze emblem for Blaze units. Phys/Mys/Atk, Hit, Prt and Rsl run under
the card. On desktop the tabs sit beside the card; on mobile and narrower windows they
stack below it in the same card arrangement. Each tab is titled at the top of its panel,
with its **Change** button on the right, and the cycler below shows only the arrows and dots.
A tab cycler at the bottom switches one panel at a time: Stats (growth,
base, class, bonus and current stats with AS, Avo, Crit, Ddg, Rng and Rating in one row),
Inventory, Magic, Abilities (personal, class and equipped), Combat Arts,
Skill Lv, and Blaze for Blaze units. Two-column lists fill down the left column
first, then down the right. Combat-art lists fill five rows before starting the next
column, including empty slots. Every tab keeps the same height so the cycler
never moves. All Blaze Art HP costs use the displayed maximum HP, rounded up; when HP
is unknown, their percentages remain visible. Recruitment chapters use the same rule.
In the Growth Planner's character-info summary, the Blaze tab shows only the source and
Blaze Arts. Upgraded arts share one collapsed card with a version selector for the base,
`+`, and `++` versions. Arts fill three rows down the left column before moving to
the right (1/4, 2/5, 3/6); long names truncate with an ellipsis.
Eshmel's gauge-dependent arts remain separate cards without upgrade selectors for
both character variants, including arts with the same name.
The list scrolls within the existing tab height, while descriptions float over the
surrounding content rather than pushing cards down. Long Flame Lord lists do not enlarge
the summary. The expanded character
sheet is unchanged and still shows Manage Blaze when available.
On desktop, **Expand** next to the cycler opens the full character sheet
and **Collapse** returns to the summary. Mobile offers only the tabbed summary, without
Expand or Collapse; it scrolls away as you move down so the timeline's own sticky
header, stat columns and growth row take over the top of the screen. Once its tabs
have scrolled off, the timeline's Total Level-Up Stats row slides open into Base,
Class, Bonus, Level and Current so no stats are lost, and folds back on the way up.
Editing a stat makes the gain arrows on that level hop in sync, resting for one second
between hops. Each triangle has equal-sided proportions, with the lower base aligned
to the number's baseline on mobile and desktop. The double arrows match the number's height and rise by just under half
that height, briefly brightening to a softer yellow at the peak. Adding a level stops them;
editing another level moves the animation to that row. Opening a level's seed prediction
also animates that row and the positive gains in the modal's Final column in sync.
Scrolling the page, timeline, or prediction modal stops the animation.
Reduced-motion preferences keep the arrows still.
Stat tooltips and sheet details appear below and left-aligned with the field, shift inward
at the viewport edge, and highlight the field with a softly pulsing yellow border that reserves
room for stat arrows (static with reduced motion). On touch screens, a tapped tooltip closes when you scroll, tap elsewhere, or tap the
same value again. Item, ability and art details on the character sheets open as floating
popovers over the list (without moving other rows) and close when you scroll or tap or
click anywhere else. The summary also lists modeled personal and Blaze stat bonuses; listed
individual bonuses are before the shared +10 cap, which is reflected in the current
stats. The unit and starting-class selectors are in Seed setup. On mobile, the
summary folds away while a dropdown that opens
the on-screen keyboard is open, including focus changes onto its options. It
returns after selection or explicit dismissal, not when the search input blurs.
Growth rows remain in the timeline to show changes along the route. With the
Planner sheet expanded, Base, Class, Bonus, Level and Current appear at the bottom
of the timeline; Level includes applied level gains and stat boosters, while
class-floor increases remain in Base. Starting stats remain editable in Seed setup.
In Mapper mode, **Add levels** opens a draft for the selected timeline with one level ready to mark.
Choose a count from 1 to `99 - current level` to enter multiple level-ups together.
Invalid counts show the accepted range and disable confirmation.
Tap the stats that rose, then confirm the batch; Cancel, closing, or Escape discards
the draft. Shared-roll observations update together only after confirmation.
The original **+ Lv** button remains below the timeline for immediate single-level
additions without opening the modal, with **Remove Lv** on the right. In Planner,
both buttons are hidden once a seed is found, including before it is confirmed.
Inventory groups weapon versions in a dropdown. Selecting a weapon reveals another
base-version copy so the six inventory slots can contain duplicates, with a separate
version for each copy. Weapons the unit cannot currently equip are greyed out but
can still be carried. Only one carried weapon copy is marked equipped; selecting
another copy moves that marker, and the selected slot is saved with the map.
Removing a copy removes its extra selector row. Mounts are managed
through the unit card's mount control, not an ability slot.
Equipped skill abilities automatically advance to their highest unlocked version
(including Lv. tiers, Faire/Mastery and `+` upgrades); lower unlocked versions are
not separate choices. Combat arts instead have an **Upgrade** button once their
base art is learned, with no additional rank requirement. Confirming permanently
replaces that art with its upgraded version, even if it is later unequipped.
Cancel discards draft upgrades. These upgrades and duplicate weapons are saved
with the map.
The modal carries forward the timeline's current class and mount, including
level-gated growth changes. Use Exam / Reclass between batches to change class.

Planner's **Stat Booster** button opens permanent stat boosters directly. The **Stat Increase**
menu groups Items (permanent stat boosters), Inventory, Abilities and Assign (battalion)
in Mapper mode and the Projected Stats build
editor's actual-stat area. Build results show Stat boosters in Base view and
the Stat Increase menu in In-game view. The battalion
dialog has searchable type tabs and an All tab, ordered by rank; expand a battalion
to see its stat bonuses. Growth Mapper offers class abilities from added or
successfully examined classes; Projected Stats removes abilities without a
corresponding planned class when the start is confirmed, after warning which
abilities will be removed and allowing the plan to be edited instead. Mu can also select
Warrior's Blood at level 20; it upgrades automatically at level 35.
The build editor offers stat increases for base or in-game inputs and for
theoretical projections without actual stats. In-game inputs have their
selected bonuses subtracted for Base view; Base inputs receive those bonuses
only in In-game view.
Battalion bonuses share the +10 limit with equipment, mounts, abilities and Blaze,
and apply only while the current class is unmounted. A selected battalion is
inherited by new branches, saved with the map, and passed to Projected Stats.
Character recruitment stats also include passive Blaze modifiers (for example,
Cai's Mag+3) in the value and Modifier tooltip. Structured Blaze source bonuses
take precedence over legacy fallback values and are applied once, not stacked.
The Blaze tab retains the source description without a duplicate stat bonus row.
Bonus arrows sit outside the value's layout box so stat alignment is unchanged.
Character recruitment growth rates also use the gold indicator for personal
growth bonuses, such as Mu's +20%, retaining their base/bonus hover breakdown.
Character-page navigation skips internal boosted variants such as Mu*; Mu remains
the recruitment entry and retains its boosted growths.
Character details in Growth Planner and Resources display growth values without
percent signs; tooltip breakdowns retain percentages.
Growth Mapper growth rows likewise highlight positive mount and personal growth
modifiers, with Base Value / Class / Assigned / Modifier percentage tooltips for each row's
current class and mount. Class growth alone does not trigger a gold indicator.
Class growth gates apply to the level-up reaching Lv 35/45 for Charioteer and
Lv 45 for Elephant Rider.
Charioteer doubles its selected mount's growth and stat bonuses before the +10
stat bonus limit is applied.
A Riding-icon button beside each mounted timeline level opens Mount and Bond Level
controls, including on exam/reclass branches. Changes apply to that level's growth
and all subsequent levels until changed again. On an exam level, the selected mount
also appears in the preceding level's character preview alongside the exam result.
Use **Use previous mount** to remove a level's override. Mount changes persist with
the map and are included in projected history; starting Mount and Bond controls
are compactly grouped with the other selection controls. On desktop, the selection
title and mode buttons sit above the controls, which wrap when space is limited.
Shared ancestor levels must be edited on their own timeline.
The header's **Exam / Reclass** action adds a level to the selected timeline.
After a Planner seed is found, it instead asks for a level on the selected
timeline and opens an exam or reclass branch there; **Current** follows the latest branch.
Riding icons are silver without mount bonuses, gold with mount bonuses, and black
with a gold outline while that level's picker is open.
Usable skills use a gold border, retaining the normal green panel background and
the boon/bane icon colors.

Inventory category tabs use local skill icons (Heavy Armor for Equipment), with
the selected type named above the list. **ALL** is the first and default tab,
showing every category together under its own heading without a redundant ALL
heading; search applies across the full catalog in this tab.
Selectable equipment cards group catalog entries such as `Wooden Sword` and
`Wooden Sword+1` into one card with an upgrade dropdown. Blank selects the base
item; only existing single-digit upgrades (0-9) are offered. Each upgrade uses its
own catalog stats and name, including in saves. Changing a dropdown does not equip
an unchecked item; equipped items switch variants in the dialog draft until confirmed.
Answerer also groups its named Arisen, Breaker, and Huang forms after +1 through +3.
Read-only cards have no upgrade controls.
The equipment catalog also includes spears, axes, bows, gauntlets, and black/white
magic. Standalone Avoid bonuses are stored in `Avo`, effectiveness targets in
`EffectiveType` (with `Extra` for enhanced effectiveness), and curse amounts in
`Curse` without a plus sign. Conditional combat effects remain in descriptions;
combat art access uses "Allows use of the ... combat art." Unconditional
HP/Str/Mag/Spd/Dex/Def/Res/Lck/Cha bonuses use `BonusStats`, while effects on allies
or during specific combats do not modify the unit's base stats.
The upgrade control sits directly after the base name: a down arrow for the base
item, or a subtly outlined `+X` suffix with a highlighted border on focus.
On Weapons & Equipment, changing versions preserves the scroll position while
the catalog remeasures its equal-height cards.

Items with no combat values or skill requirements (such as Vulnerary) show only
their description when expanded, instead of an all-placeholder combat table.

Item stat bonuses share the existing +10 per-stat non-class bonus limit with
abilities, mounts and other bonuses. They do not change level-up growth or class
floors. Inventory is the only weapon source for weapon-dependent abilities, including
Mu's Warrior's Blood (learned at Lv 20 and upgraded at Lv 35). Equip the ability in
Abilities and a weapon in Inventory to activate its bonus; changing or removing the
weapon updates the bonus automatically. Legacy saved weapon-type selections alone
no longer activate bonuses. These bonuses also share the +10 per-stat limit.
Growth Mapper saves and new exam/reclass sections retain equipment by item name.

## Deterministic Growth Planner

Planner automatically reconstructs the growth RNG; Mapper uses manual entry and does not search for
seeds. The older `/growth-mapper/experimental` URL also opens Planner.

- **Part 3 level:** use **+Set Lv** in Selection to enter the level where Part 3 begins. Level-ups require two increases
  before that level and zero from that level onward. Master and Divine exams are available from that
  level; without a Part 3 level they cannot be selected in the planner. Dancer follows the same gate
  for other characters, but is available to Leda at any level.
- **Saved maps:** loading or uploading a map without a seed or candidate automatically searches its focused
  timeline and ancestors. Existing applied seeds are retained. The JSON's `seedFound` and `seedPopulated`
  fields record a candidate and whether it was applied; old saves without them remain compatible.
  A declined candidate can be reopened with **Check Seed**. `ERROR` means no seed matched or the entries
  were invalid; retry with known-good level-ups or correct the searched data and add a level to restart. An unchanged browser save is
  updated automatically; save or overwrite separately if the map has unsaved edits.
- **Automatic seed search:** each time a level is added (+ Lv or an
  Exam / Reclass row), only that timeline and its ancestors are validated, not descendant or sibling timelines: a
  level-up before Part 3 that shows fewer than two increases (fewer only when stats are capped) stops the
  search until it is corrected or the Part 3 level is set. Recorded increases shared with the timeline
  are included. A just-added level is left for the next push. Every 31-bit seed is simulated with
  rerolls and fallback picks in a pool of Web Workers. Each push
  starts a new pass, interrupting any pass still running: the cached candidates are re-checked against the
  new data first, then the seeds not yet scanned are checked. Matches are cached as candidates; every
  other seed checked is ruled out and never searched again, so later passes only re-check the shrinking
  candidate list. Switching timelines starts a fresh search if the previous search used events outside the
  new timeline, so candidates excluded by another branch are not lost. Levels can be added at any time.
  A progress bar at the top of the timeline restarts at
  0% with each pass and shows the share of that pass's candidates and seeds checked. When every seed has been checked, a
  single candidate opens a "Seed found" popup. Confirm applies it even if other recorded timelines differ;
  their mismatches remain visible for **Fix all timelines**. Cancel stops the search and keeps the
  candidate for **Check Seed**. No candidate offers a retry with selected known-good level-ups;
  the first five available on the focused timeline and its ancestors are selected initially. Exam results are excluded, but still affect timeline positions
  and growth rates. The retry searches from the starting slot so the result can populate other branches.
  Multiple matches retain the selected levels in the JSON while further level-ups
  narrow the search; a unique match removes those search-only records. If a retry has no matches,
  check that the character's stats match the game before retrying. **Retry Search** reopens the
  selection after dismissing the notice or loading an `ERROR` save. Either final result releases the
  in-memory caches. Changing previously searched inputs while a search is in progress or after an error
  clears the cache; the next added level starts a fresh search. After a seed is applied, direct data entry
  requires **Clear Seed**; the RNG mismatch dialog still offers **Fix all timelines**. Candidates that
  lead to the same next seed are treated as one.
- **Growth map to Lv 99:** with a seed, every timeline, including new branches, is filled through Lv 99 with
  generated level-ups. Generated rows are saved with the map (an optional `predictedRows` list). After the
  seed is applied, starting stats, starting class and mount, and level-up marks are read-only and use the same
  bright completed styling as known entries. Part 3 Lv and the available classes can still be changed, and
  branches can still be created. Opening Saves preserves the current map; loading a different save or
  starting a new map confirms before discarding unsaved changes. **Clear Seed** removes generated level-ups
  for editing but retains the found seed, which can be reapplied with **Check Seed**. Editing starting stats,
  their level, or level-up marks discards the candidate and makes **Retry Search** available.
  Known level-ups that increase zero, one or two stats have a red flag beside their
  level as reroll candidates; the flag does not indicate whether the RNG internally rerolled. On mobile,
  level text is red for a reroll candidate, yellow for a prediction mismatch, and white otherwise;
  red takes priority when both apply, with mismatched stats highlighted separately.
- **Character level preview:** select a mapped level in the collapsed character info to preview its stats
  growth rates, and class without changing the timeline. Only continuous recorded or predicted levels are selectable;
  clear the level field to return to the end of the timeline.
  The Stats growth row uses the displayed level and focused branch. An exam replacing the next level-up
  is reflected at the current level, including its class, floor bonuses, and mount, before the next level's gains.
  Opening the mount editor from the character info edits that previewed level; changes to a shared ancestor
  also affect timelines that inherit it.
- **Class floors:** in Planner, a red `!` beside a level indicates an eligible exam class can raise a base stat.
  Successful exams grant permanent floor increases even without **Change class now**;
  the active class and its growth rates remain unchanged until a class switch.
  Cai → Ornius Rider, Dietrich → Gladiator, Leda → Hunter/Dancer, and
  Theodora → Soldier do not grant class floors or appear as floor-increase suggestions.
  Failed exams and reclasses do not grant floors.
  Open it and choose **See Classes** to compare the increases, calculated from personal stats before that
  level-up; select a class in the floating table to choose it for the exam. The table
  follows **See Classes** when helper text, modal scrolling, or the visible viewport changes.
- **Exams:** selecting Pass or Fail in the exam dialog sets the chance to 100% or 1%, respectively.
  The chance can be edited, except Dancer and Divine exams always pass at 100%. With a seed, entering a success rate selects the predicted pass or fail in
  the exam dialog (and for inline exam rates); the result can still be overridden.
- **Timeline:** before a seed is confirmed, each level shows whether the recorded growth matches the
  prediction (✓), differs (!, with the differing stats outlined), or is a prediction (◇). Confirmed
  seed-populated levels use the completed ✓ appearance and are read-only; mismatches retain their ! state.
  Exams show predicted pass or fail. Predictions never change recorded marks.
- **RNG details:** tap a timeline badge or level text to see each attempt's rolls, discarded attempts, fallback
  picks, reroll count, seeds before and after, and effective growth rates. Seed RNG shows predicted
  rolls for all attempts and exams as whole percentages rounded down; a dash means no roll was used.
  When no seed is available for an event, it shows the existing estimated ranges instead.
- **Fix mismatches:** open a mismatched level and choose Fix all timelines to replace mismatching recorded
  level-ups with seed predictions across the map. This does not change exam outcomes.
- The seed and settings are saved with the map (an optional `rng` field); older saves load unchanged.

The engine (`src/app/models/deterministic-growth.ts`) and solver (`src/app/models/seed-search.ts`) are
independent of Angular. Growth rates, mount and bond modifiers, class path bonuses and stat caps come from
the mapper's existing calculations. The model:

- Xorshift128 seeded as the game does; outputs are masked to 31 bits while the state stays 32-bit.
- The next persistent seed is the first output of a fresh generator. Growth rolls use the same stream,
  starting with that output, in the internal order HP, Str, Mag, Dex, Spd, Lck, Def, Res, Cha.
- A stat rises when `roll % 1,000,000 < remainder × 10,000`, after `floor(growth ÷ 100)` guaranteed points.
  Negative growth is treated as 0%, and gains never exceed the stat cap.
- Up to four attempts; the first meeting the minimum (two distinct stats before Part 3, none from Part 3,
  limited to the eligible uncapped stats) is kept, otherwise the fourth. Discarded attempts add nothing.
- If the kept attempt is short of the minimum, extra stats are picked by `rng() % total weight` with weight
  `growth × 100`, in internal order and without replacement.
- An exam passes when the second output's roll is strictly below the success rate. It advances the seed
  once whether it passes or fails.

Experimental assumptions, which follow published research but are unverified against the game and are
isolated in `EXPERIMENTAL_RULES`:

- Capped stats, 0% (or negative) growth and exact multiples of 100% draw no roll.
- A minimum of zero still rerolls an attempt that raised nothing.
- Story Part is approximated by the level entered for Part 3; the minimums are fixed at two before
  Part 3 and zero afterward.
- Multi-level EXP settlements, empty level-ups and modifier ordering beyond FE Forge's existing growth
  calculations are not modelled specially.

The PRNG, seed advancement, stat order, exam roll, reroll sequence and weighted fallback reproduce public
simulator results ([growth seed](https://fireemblem.top/en/growth-seed),
[growth mechanics](https://fireemblem.top/en/topics/growth-mechanics),
[RNG overview](https://fireemblemwiki.org/wiki/Random_number_generator),
[fefw-editor](https://github.com/Antiadvocate/fefw-editor)); no third-party code is used.

## Running it

```bash
npm install
npm start          # http://localhost:4300
npm test           # unit tests
npm run build      # production build, then deploy to GitHub Pages
```

`ng serve` and `npm start` default to port 4300; override it with `ng serve --port <port>`.
The Node SSR server does not trust forwarded host or protocol headers by default.

`npm run build` builds into `dist/fe-forge/browser` with a base href of `/`, then
publishes that folder to the `gh-pages` branch with the `feforge.app` custom domain
(`angular-cli-ghpages` also copies `index.html` to `404.html`, so deep links work).
To build without deploying, run `npx ng build --configuration production`.

The build output is a plain static site; any host works as long as unknown paths
fall back to `index.html`.

### Local image assets

Portraits and skill icons are bundled in `public/icons/portraits` and
`public/icons/skills`. `src/app/data/icon-links.json` contains their local paths;
the original Fire Emblem Wiki URLs are preserved in `tools/image-sources.json`.
To restore missing assets and regenerate the path catalog, run:

```sh
node tools/download-image-assets.js
```

This requires `curl`, validates image formats, and reuses existing assets. Normal
builds and startup never download these images.

Ability icons use local artwork from `public/icons/abilities`, or the local
`missing.svg` placeholder when no artwork exists. Add files named after the ability
in lowercase, replacing punctuation and spaces with underscores: for example,
`combat_basics.webp` or `warrior_s_blood.png`. PNG, WebP, SVG, JPEG and GIF are
supported; use only one file per ability. `tools/build-data-indexes.js` generates
`src/app/data/ability-icons.json` automatically before startup, builds and tests.
No ability images are requested from external sites.

## Mobile behaviour

On touch devices, tapping a dropdown moves the page once, before the field takes
focus, so its list rests just above where the on-screen keyboard will open. It
uses the keyboard height measured last time (remembered in the browser), so the
field is already clear of the keyboard when it opens and iOS has no reason to
scroll the page itself. Other fields are moved right after they take focus. After
that the page only moves if the dropdown is actually covered: typing, picking an
option and closing the keyboard leave it where it is. Room under the page lets the
last calculator move up too; it is released as you scroll back up. A dropdown's
size is set once when it opens and never changes while open; it is only shorter
than normal on screens too small to fit it above the keyboard.

On phones, each calculator's pickers always take two rows, so a calculator keeps
the same height whatever is picked: Unit above Class for unmounted classes, and
Unit | Class above Mount | Bond Level once the class has a mount (a class Level
shares the right half of the second row). The Mount Growth rows are always shown.
The calculator page also leaves one calculator's worth of space below the last
calculator, so it can be scrolled up like the others.

## Where the data comes from

The data lives in [`src/app/data`](src/app/data) and is compiled into the bundle,
so the app works with no server and no fetches:

| File | Contents |
| --- | --- |
| `units.json` | Personal growth rates per unit |
| `unit-classes.json` | Class growth modifiers and rank |
| `mounts.json` | Mount growth bonuses and type |
| `class-mount-types.json` | Class name → mount type, the port of `ClassMountLookup` |
| `mount-bond-levels.json` | Special mounts' stat and growth bonuses per bond level |
| `mount-abilities.json` | Mounted ability seed: descriptions, source mount names, and bond unlock levels (3 or 5); not yet wired into the UI |
| `base-stats.json` | Each unit's Lv 1 base stats |
| `class-abilities.json` | Class abilities and combat arts, with descriptions |
| `stat-boost-abilities.json` | Abilities that raise the unit's own stats while equipped |
| `item.json` | Weapons and equipment, including descriptions, requirements and optional flat stat bonuses |
| `unit-skill-preferences.json` | Each unit's good/neutral/bad skill (weapon, magic, movement) preferences |
| `battalions.json` | Battalion stat bonuses, type, rank and skill (maintained by hand) |

`class-mount-types.json` is keyed by **class name**, not id, so reordering or
renumbering the source data does not silently remap mounts.

`mount-abilities.json` keeps the 44 supplied entries, including separate Flying
and Cavalry Arts-Focus variants. `bondLevel` is the unlock level, and `mounts`
stores source mount names. Rocinan's Brother and Bucephalus's Foal are supplied
sources not yet present in `mounts.json` or `mount-bond-levels.json`.
Copied navigation, "Useful", and repeated unlock
labels are omitted. The source labels Fierce-Arts as Cavalry even for Wild Bau;
that description is preserved pending confirmation.

### Refreshing it

`units.json`, `unit-classes.json`, `mounts.json` and `class-mount-types.json` are
exported from the `FE.Growth.API` project. To pull newer values, start that API
and run:

```bash
node tools/refresh-data.js                        # http profile, port 5081
node tools/refresh-data.js https://localhost:7252 # https profile
```

The other files don't come from the API, so the refresh leaves them alone; edit
them directly.

`GrowthDataService` reads the main growth data. It exposes the
same observable-returning methods the HTTP service used, so nothing else in the
app knows the difference. The shared equipment model reads `item.json` directly.
This catalog is a JSON array with unique `Name` values. `WeaponType` values
`Shield`, `Mask`, `Staff`, and `Accessory` use their own slots; other types share
the single weapon slot. `BonusStats` is null, omitted, or an array such as
`[{"Spd": 2, "Str": 1}]`; only HP, Str, Mag, Spd, Dex, Def, Res, Lck and Cha
(case-insensitive) contribute stat bonuses. The singular `BonusStat` is also
accepted. Combat values such as Mt, Hit and Wt are displayed but not added to
these stats.

### Recruitment

Each unit's recruitment details live in their own file in
[`src/app/data/recruitment`](src/app/data/recruitment), named after the unit
(`UnitId` must match the unit's name in `units.json`). They fill in the
character page: the personal ability, level-up personal abilities and bloodmark
sit under the name, and the Recruitment tab has a tab per route and a chapter
picker. A route only shows once it has at least one chapter. Projected Stats
also uses them as recruitment starting points.

Just drop a new file in the folder: `npm start`, `build`, `test` and `watch` run
`tools/build-recruitment-index.js` first, which regenerates
`src/app/data/recruitment.ts` to import every file. `RecruitmentDataService`
reads them, separately from `GrowthDataService`.
Inventory rank columns display all requirements from `Skills` arrays and also
accept the legacy singular `Skill` field.

Some numbers are worked out rather than taken from the files:

- **Growth rates** are the unit's growths plus the chapter class's (at its
  default class level). Alexandra and Io also get Bucephalus and Rocinan at
  Bond Lv 3 when the class has that mount type.
- **Mov** is 4 plus the class's Mov bonus.
- **Bld** is Str / 5, rounded up (Str 1-5 is 1, 6-10 is 2, and so on).

## SEO and crawling

Public tools and resource pages, plus character/class detail pages, are
prerendered so crawlers receive content without running JavaScript. Each page
has its own title, description, canonical URL and Open Graph/Twitter metadata.
Legacy numeric detail URLs and the experimental planner URL point to their
canonical equivalents; query parameters and fragments are excluded.

`public/robots.txt` allows crawling and advertises `https://feforge.app/sitemap.xml`.
`tools/build-sitemap.js` generates the sitemap from canonical public routes and
the current character/class datasets. Run `node tools/build-sitemap.js` when
checking a build directly with `ng build`; `npm run build` regenerates it
automatically before building and deploying. When adding a public page, update
the sitemap generator and `src/app/app.routes.server.ts` together. Hidden
Battle Simulator routes and legacy aliases are intentionally not in the sitemap.
No artificial modification dates are emitted.

## Saves

Choose **Saves** beside **Manual** and **Recruited**, then select a browser save
from **Select Save**. **Manage Saves** offers **Import** for JSON files, **Delete**
to select one or more browser saves for deletion with confirmation, and **Download**
for the selected saved version. The active save is preselected for deletion, and
Download is disabled until a save is selected.

**New Plan** / **New Map** and **Save Plan** / **Save Map** are in the Timeline
utilities beside **Projected Stats**. Saving opens a prompt to create a named
browser-local entry or overwrite the active save; overwrite is selected by default
when a save is active. Leaving the name empty creates an automatic name.
The bottom **Saves** panel appears only after saving, loading, or uploading a save.
It shows that save with **Overwrite**, **Rename**, **Download**, and **Delete**
actions. Use **Rename** to customize its name and **Download** for a portable JSON
copy. Unsaved changes must be overwritten before downloading the updated save.
Save, load, upload and delete messages appear in the Seed setup panel (or the
**Saves** panel when it is shown) and clear themselves after a few seconds.

Save files reference units, classes and mounts **by name** rather than by id,
so they survive edits to the underlying data. Each save carries a GUID, so a
downloaded file re-uploads onto the same entry rather than duplicating it.

An unsaved-changes counter in the header tracks edits since the last save or
load, and confirms before anything would discard them.

Browser storage uses `fe-forge.*` keys. Saves and spoiler settings stored under
the old `fe-growth.*` keys are carried over automatically on first load.
