# mod_contentcreator (AI Content Creator): plugin notes

## What it is
AI-generated Moodle course content with a full-space learner player ("cc16"). Never touch client sites without Jamie's say-so.

## Key files
- `view.php`, `insights.php`, `checks.php`: load `styles/player16.css` through `$PAGE->requires->css`.
- `styles/player16.css`: player styles. Not stylelint-clean (about 727 older problems); new rules go at the end, scoped `.cc16.cc16.cc16`.
- `amd/src/cc-player-shell.js`: the player shell (top bar, bottom bar, contents panel, fit()). Build with Moodle's Grunt, see "Before every release" below.

## Design rules (Jamie)
- 56px green top bar and 56px green bottom bar with icon actions; content fills everything between them (fit() sizing).
- Square corners; progress badges are a mix of circles and squares (completed ones keep their circle).
- Contents panel top (16.3.29 to 16.3.32; the card needs !important because an older rule forces it transparent): soft grey block with the logo left and × right, title, white progress card with a 2px ring. Only the area above the Welcome row changes; menu rows stay as they are. Logo comes from `cfg.logo`, else the theme's `img.ll-logo`.
- Must behave the same on Boost and Premium SaaS (theme_lmslabs). AI Visual Learning (mod_visuallearning) is kept aligned with this layout.

## Gotchas
- `cfg.logo` is empty on the test site; the `img.ll-logo` fallback is what shows the logo.
- fit() once flickered between too big and too small; it is now measured and stable (top 68, bottom 945 on the test window).
- After installing, purge caches or old CSS stays.

- The builder's localStorage draft (`restoreDraft` in `amd/src/builder.js`) never holds the topic plan. A draft taken on step 3 must reopen on step 2, or the wizard shows the "Generating Topic Structure" spinner for ever (fixed 16.3.48). Generation runs in the browser: leaving the page before the last slide is saved loses the lesson, so keep the tab open until the player appears.

## Test
moodle.cbplugins.com: CC module cmid 1394 (`/mod/contentcreator/view.php?id=1394`), course id 10142. Check both views, the contents panel, console errors, and that the page rect is stable across scroll, resize, Next and drawer toggles.

## Player architecture map (read this before measuring or fixing any layout)
Built from the source and confirmed live on 25 Dec 2026 (16.3.88, a real course, 1920x889, no Edit mode). Update it whenever the structure changes. Anything marked UNKNOWN has not been established; don't treat it as fact.

**Element tree** (markup is built in JS, `amd/src/cc-player-shell.js` around line 217; there is no `templates/` folder):
- `.cc16` (frame root, CSS grid). Direct children: `.cc16-menu`, `.cc16-scrim`, `.cc16-top`, `.cc16-stage` (a `<main>`), `.cc16-bar`, `.cc16-live` (sr-only).
- `.cc16-stage` > `.cc16-screen` > `.cc16-screen-in` > `.contentcreator-container` > `.cc5-player.cc5-slide-view` > `.cc5-slide-content` (grid: image column + text column).
- `.cc5-slide-content` > `.cc5-slide-image-container` > `.cc5-slide-image-wrapper` > `img.cc5-slide-image`, and `.cc5-slide-body` (text column).
- Text cards: `.cc5-card` (subtypes such as `.cc5-hook-scenario-card`; 8px radius since 16.3.84, `overflow: hidden`) > `.cc5-scene-parts` > `.cc5-scene-part` (the coloured tone cards; 0px as of 16.3.88, which is an open fault).

**What sets the sizes:**
- Frame height: `.cc16 { height: var(--cc16-frame-h, 760px); min-height: 520px }`. `fit()` writes `--cc16-frame-h` inline (from `band()`: visible band under the page header, minus pinned headers/sticky footers; then edge/safety-trim passes that can set it again). In Edit mode (`body.editing`) `fit()` clears it and returns.
- Frame grid: rows `var(--cc16-top-h) 1fr var(--cc16-bar-h)` (56/56), columns `var(--cc16-menu-w) 1fr` (344px; 76px at `--mid`; 0 when `--collapsed`; one column at `--phone`).
- Footer `.cc16-bar`: since 16.3.74 `position: fixed` to the **window**, placed by `pinBar()` (left/width from `.cc16-stage`'s rect). Outside fullscreen its grid row is 0 and `.cc16-stage` keeps `padding-bottom: var(--cc16-bar-h)` (56px) as room for it. So the frame must reach the window bottom, or that reserved room floats above the real footer.
- Stage height: `fit()` also writes `--cc16-stage-h` (stage clientHeight minus padding). `.cc5-slide-content` has `min-height: var(--cc16-stage-h)` on image slides (not phone) and, inside `.cc16-screen-in`, `min-height: 100%`.
- Picture height: by design the image has no height of its own (`.cc5-slide-image-container { align-self: stretch; height: auto }`, player16.css around line 6721); it matches its grid row. If the picture is short, look up the chain, not at the image.
- Text: `.cc5-slide-body` uses `zoom: var(--cc16-fit)` (set by the shell) to fit long slides.

**Known measured state (25 Dec 2026):** `--cc16-frame-h` was set to 700px with the frame starting at y68 in an 889px window, so the frame ended at y768 while the footer sat at y833-889: the picture stopped 121px short. Why `fit()` chose 700 rather than 821 is UNKNOWN (candidates: `band()`'s bottom, the trim passes, the 700 default `normalH`). See the Claude Project doc `image-height-root-cause-2026-12-25.md`.

**Traps found while mapping:** `.cc16-bar` is the footer, not the header (the header is `.cc16-top`). `styles/player16.css` is 13,672 lines and repeats core selectors (`.cc16-stage`, `.cc16-top`, `.cc16-bar`) at rising specificity, so `grep -n` every copy before editing. The theme's "View as" switcher is a display filter, not a real role switch; use Moodle's "Log in as" for student checks.

## Release quirks
Release via the desk "Build from a pinned GitHub commit". CHANGELOG first heading format is `## x.y.z (YYYY-MM-DD)` and must match version.php. `.gitattributes` may only export-ignore /.github, /.gitattributes, /.gitignore.

## Before every release: Moodle's own checks
Build `amd/build` with Moodle's Grunt (Node 22, `npx grunt amd` from `mod/contentcreator/amd` inside a Moodle 4.5 checkout (MOODLE_405_STABLE; Moodle 5.3's terser wraps the factory in parentheses, so its output is flagged stale by CI on every supported version), not with `build.js`: Moodle Plugin CI rebuilds the files and fails with "File is stale" when they differ. Lang strings stay in alphabetical order. Wait for a green CI run before a Marketplace upload.
- 16.3.33: contents menu on the MDS scale (Noto Sans via --mds-font-family-base, 14px rows, 32px min). The theme must not override the font: theme_lmslabs 1.9.15 forces --site-font-family to the theme font.

- 16.3.34: menu progress card compacted (ring 48px; JS builds the ring at 41px but CSS sizes it).
- 16.3.35: rings use non-scaling 1px strokes; circle borders 1px.
- 16.3.36: welcome cards shadow + hover lift.
- 16.3.37: builder last-step button relabels to "Go to Course" during generation (restored on failure).
- 16.3.38: welcome topic cards collapse runs of 3+ consecutive codes via rangeCodes().
- 16.3.39: setupQuietPause() (tab hidden pauses narration even without requireFocus); shell next() keeps _narrationActive when the learner was listening (pauseVoiceoverForNavigation clears it, which silenced the next card/slide).

- 16.3.40: competency-summary card hides `.cc5-flow-badge` and `.cc5-unified-title` (player16.css end); column headers 20px. Jamie wants no repeated headings on that card.
- 16.3.41: builder redirects to `checks.php?id=<cmid>&flow=1` after generation (flow banner in cc-checks-admin.js `flowHtml`); `msg()` now stores `this.flash` and `render()` draws it on every tab; `generate()` stays on the checks tab when no question was written. cc-player-shell `fit()` reclaims 8-72px of trailing page padding under the player (negative margin-bottom) because Moodle's hidden sticky footer still reserves ~64px. Unverified on the client theme; check on the test site and ask Jamie to confirm on the client site. **Superseded by 16.3.57 below** - this redirect is gone.
- 16.3.42: AMD build gotcha: /tmp/vlb/build.js is for ES-module sources. CC sources are AMD, so build with NOAMD=1 and then insert the module name into the first define([ (sed) or the file ships anonymous and fails to load (16.3.41). Always check head -c 80 of each min.js starts with define("mod_contentcreator/<name>".
- 16.3.43: player5.min.js had a nested `define("mod_contentcreator/player5",[],function(){"use strict";define([...` from the default ES build mode (16.3.39 commit) so the whole player stayed blank. Rebuild every CC AMD file with NOAMD=1 + sed name. Release gate: `grep -l 'function(){"use strict";define(\[' amd/build/*.min.js` must print nothing AND `head -c 60` of every min.js must start `define("mod_contentcreator/<name>"`. Always load the player (view.php?id=1394) on the test site and check `.cc16` exists, not just the checks page.
- 16.3.44: Element.prototype.scrollIntoView patch in cc-player-shell no longer scrolls when the card is already fully visible (stops the first card's top border being nudged under the stage edge), 24px air above otherwise; lesson menu background forced neutral (client themes tinted --cc16-surface/skin pink). Verify top border on the client site.
- 16.3.46: builder (generator.js generateCardImagesForSection) makes a picture for every card 1.. at build time (card.image); before, only teachers opening the course triggered player5.generateCardImage. cc-player-shell cardPicture crossfades 1.6s on card change. player5 card narration reveals the next card in the last 0.5s of the clip (ontimeupdate). Billing key per card: sectionId-c<k>. Build amd with Moodle Grunt (Moodle 5.3 checkout, npm ci without shifter/istanbul).

- 16.3.47: `autoFit()` in cc-player-shell.js steps type down to 90% and then gave up with `.cc5-slide-body` at overflow hidden, so a long 4-card slide (cmid 1394 slide 1, scrollHeight 705 vs clientHeight 612) cut off its bottom row and the wheel could not reach it. At the end of autoFit the body now gets `overflow-y: auto !important` only while body.scrollHeight > clientHeight. The player is `cc16--short` (551px high in an 889px viewport, top 274) when placed under the Moodle header and tabs.

- Knowledge checks "Write questions" (cc_extras_questions): the LMS Labs service refuses the request unless `subtopickey` is sent (any non-empty alphanumeric key; we use `kc_<topicid>`). Missing it gives "Invalid request parameters" (found live 23 Dec 2026, fixed 16.3.49). Note: manifest "topics" can hold several sections; the player labels each section "Topic n of N" but checks are per manifest topic.

- 23 Dec 2026: CI failed on 16.3.47-16.3.49 with 'File is stale' for cc-player-shell, builder and cc-checks-admin because they were built in a 5.3 checkout (terser 5.11 emits `(function(){...})`). Rebuilt in MOODLE_405_STABLE (babel 7.17.5, terser 5.51) and CI-matching. Build in 4.5, never 5.3. No version bump: output is functionally identical.

- 16.3.51 (23 Dec 2026): `amd/src/masterbriefs.js` is a SEPARATE document from the downloadable ChatGPT prompt (`prompts.js`'s `getSlidesOnlySystemPrompt`/`stripActivitiesFromPrompt`) - a hand-written "quality brief" the teacher pastes into the SAME chat alongside the prompt, not derived from it and not covered by the prompt-file contract test (`test-promptfile-slides-only.js`). When 16.3.14 moved decision-point activities to the plugin's own AI (written afterwards on the Knowledge checks page) and cut the downloadable prompt to slides-only, this file was not touched in the same pass: every route's brief still said "seven-card learning sequence... and a decision point" and had a whole "DECISION QUESTIONS AND FEEDBACK" section instructing ChatGPT to write quiz options - with no JSON schema slot left for any of it. A teacher pasting both together gave ChatGPT contradictory instructions. **Lesson: any future change to the downloadable prompt's card count or activity model must also update masterbriefs.js in the same commit** - `test-master-briefs.js` now asserts each route's real final slides-only card count (six on vet/workplace/pd/general/university, five on policy since its schema has no applied-scenario card, a 6-10 subtopic range on topicstext) and that no route still instructs ChatGPT to write a decision-point card. Policy's brief also wrongly listed "an applied scenario" among its cards (that route's schema has never had one, to avoid a manufactured second dramatised scene); fixed in the same pass. Topics and Text's brief had been copy-pasted from General's six-type template even though its real architecture is an independent "subtopic" card per distinct part of the source (6 to 10 of them, each self-contained) - rewritten to describe its actual shape.
- "Victoria" vs "Australia-wide" (reported same day): no code-level default to Victoria was found anywhere in `prompts.js`, `builder.js` or `legislation.js` - the state/jurisdiction dropdown defaults to blank ("Let's not assume" style `msgselectoptional`), and `ccLocationLine()`/the Location line falls back to `'Australia'` when no state is chosen; Victoria is one of eight legitimate opt-in per-course state selections for state-specific legislation overlays, not a default. If this still looks wrong to Jamie, the likely explanation is a specific demo course/activity that already had a state selected, not a plugin default - ask which course/activity he saw it on.
- `amd/src/cc-state.js`'s `CC_VERSION` constant (keys the prompt cache and the stale-build-prompt warning) was found 30 versions stale (`16.3.21`, from whenever this module was last touched) against `version.php`'s `16.3.50` at the time - `test-version-mirror.js` already existed and already caught this, but was not being run as part of a normal release (it only surfaced via `tests/js/run-all.js`, the full local suite). Bumped to match and fixed in the same commit as the masterbrief fix. **Release gate: run `node tests/js/run-all.js` (not just the one test file relevant to the change) before every release** - `CC_VERSION` in cc-state.js and `"version"` in package.json must both mirror `version.php`'s `$plugin->release` on every version bump, not just the files touched by that release's actual change.

- 16.3.57 (23 Dec 2026): activities settings (question types, count per PC, voiceover on/off, voiceover language) moved from checks.php into the main builder wizard's step 3, decided BEFORE Generate is pressed (Jamie's rule: no secondary step for activity creation). `amd/src/cc-kc-generator.js` is a new shared AMD module extracted from `cc-checks-admin.js`'s own generation engine (`rows`, `plan`, `ask`, `writeFor`, `rewriteFlagged`, `generateAll`, plus a new `extras(slots)` - 3 free slots per topic, 2 credits each one after that, mirrored verbatim so builder.js quotes the exact same number pre-Generate that checks.php already quoted post-Generate). `cc-checks-admin.js` itself is deliberately untouched - the shared module duplicates its pure functions rather than refactoring the already-tested manual-generation flow, so the two pages can evolve independently if they ever need to.
- builder.js's whole "finish" step (write activities via `KcGenerator.generateAll()` if the teacher's `kcCfg` has them on, show a partial-failure notice by topic name if any failed, then `renderLocked()`) is one shared function, `runActivitiesThenLock()`. **There were TWO places that could reach "nothing left to generate", and only one was fixed in the first pass**: the normal `saveManifest` success callback, and `triggerFailedRegeneration`'s `failedCount === 0` branch (reopening an old course where nothing needs regenerating) - the second one still had the old 16.3.41 `window.location.href = 'checks.php?...'` redirect, which skipped activities generation entirely on exactly the "nothing to fix" case and forced the two-step flow this release was meant to end. Caught by `tests/js/test-pregenerate-activities.js`, which greps builder.js's actual source for both call sites rather than trusting that a fix made in one place was made everywhere a redirect like it could hide. **Lesson: when removing an old redirect/behaviour, `grep` the whole file for every occurrence before calling it done, not just the one in the code path you were working in.**
- `kcconfig` (`classes/local/kc/store.php`'s `store::config()`/`save_config()`) is keyed per-course-instance, independent of whether a manifest/content exists yet - this is what makes "settings before Generate" possible at all, and why reopening an old course's wizard always loads that course's own real saved settings rather than a default (no code change needed for that half).
- Credit estimate: `kcActivitiesCredits()` builds a synthetic criteria/topics pair from the wizard's pre-generation `topicPlan` (no real manifest exists yet) and feeds it through the same `KcGenerator.plan()`/`extras()` used after Generate. It must be added into BOTH `ccRunTotalCredits()` and `getCreditEstimationHtml()` - `updateCreditEstimation()` was rewritten to parse and reuse `getCreditEstimationHtml()`'s own output rather than re-deriving the formula a third time, closing a drift trap this exact file already had a `v13.94.8`/`v13.97` comment warning about.
- Still open, deliberately not done in this release: per-additional-language narration for activities (today's activities are written only in the single primary/default voice-language field, even when the lesson itself has several student languages turned on) - this needs a real DB schema change (`contentcreator_kcq` has no language column at all) on a table live client courses already use, so it is being scoped and shown to Jamie before any `db/upgrade.php` migration runs, rather than built straight through under the same authorisation as the rest of this release.

- **CSS specificity override bug pattern (recurring theme, 16.3.58-16.3.66)**: several fixes this stretch were made at one specificity level in `styles/player16.css` and silently defeated by a pre-existing higher-specificity rule elsewhere in the same file. The symptom is always the same: the new rule is present, correct, and never applied. **Always grep the whole stylesheet for every other selector touching the same property/element before trusting a fix is live** - don't just add the override and assume it wins. Verify live with `javascript_tool`/`getComputedStyle`, not by reading the CSS source.
- 16.3.65 (24 Dec 2026): lesson menu (`.cc16-m-list`) scrolled into empty space below the last item - the scroll-space spacer rule (`.cc16-m-list.cc16-m-list::after`, `block-size: min(60vh, 45%)`) was being sized against the whole browser window instead of the panel's own established height. Fixed so it resolves against the panel's own height; verified live: scroll-gap went from 583px (~60% of the 945px window) to 249px on a 534px-tall list (~45% of the list's own height, as intended).
- 16.3.66 (24 Dec 2026, Jamie's explicit "fix everything now, no stopping, no follow-ups list" instruction at 12:28): the activity/challenge slide type (Challenge Mode: Quiz, Play & Learn, Category Sort) did not obey the player's text-size setting (Default/Large/Extra Large) - its ~30 selectors and 48 `font-size: Npx !important` declarations were hard-coded instead of using `calc(Npx * var(--cc16-text-scale))`. Converted all 48. Verified live on real Challenge Mode content (not just the stylesheet): `.cc5-unified-title`/`.cc5-challenge-start-title`/`.cc5-challenge-start-lead` scaled from 26px/28px/16px to 32.12px/34.59px/19.76px when `cc16--text-xl` was applied - exactly the documented 1.2353x ratio. This was originally going to be a follow-up release; Jamie's standing instruction overrode that and it was built the same day instead.

- 16.3.67 (24 Dec 2026): a batch of smaller fixes, all from the same afternoon session, all following the "CSS specificity override bug" pattern logged above - a fix added at one specificity level, silently beaten by a pre-existing rule elsewhere in the same file, found only by grepping the whole stylesheet for the same property on the same/related selectors, never by trusting the new rule alone:
  - Questions-per-PC cap: `store::MAXPER` (classes/local/kc/store.php) raised 5 -> 20; builder.js's step-3 `<select>` and display clamp mirror the same number. No other code depended on the old 5.
  - Step-3 "Generating Content" progress section moved to immediately before the Back/Export/Generate button row in builder.js's step-3 template - it is now genuinely the LAST thing in the step, as it should always have been (it reports on what Generate just did). Any future new panel in step 3 goes above it, never below/interleaved.
  - Added `getLiveThemePrimaryColor()` to cc-player-shell.js (mirrors builder.js's existing `getMoodlePrimaryColor()` - reads `--primary`/`--bs-primary`, falls back to a computed `.btn-primary` background, returns '' on failure rather than inventing a colour). `build()` now calls `this.applyBrand(this.cfg.brandcolour || getLiveThemePrimaryColor())` instead of `... || ''` - a course with no explicit brand colour now follows the real site theme (through the existing, previously-dormant `applyBrand()` cascade) instead of silently defaulting to a fixed blue. Two CSS rules that had separately hardcoded their own colours instead of reading that cascade were fixed to read it: the welcome-card hover border (was `var(--cc16-green, #357a32)`, unrelated leftover from the "welcome cards get depth" change) and the contents-menu per-row expand chevron `.cc16-m-drop` (was `var(--cc16-c-blue)`, a wholly separate hardcoded token from `--cc16-accent`/`--cc16-strong`). Both now read `var(--cc16-strong, #0f6cbf)`.
  - "Your progress" welcome-card padding: `.cc16-wl-side .cc16-wl-prog` had border/shadow from an earlier release but no matching inner padding (base rule is `padding: 0`), so its text/bar sat flush against the edge. Added `padding: 20px 22px !important`, matching `.cc16-wl-cardbtn`'s own existing padding.
  - Contents-menu corner-squaring gap: four selectors (`.cc16-m-prog`, `.cc16 .cc16-m-list--v5 .cc16-m-card.cc16-m-card`, `.cc16.cc16 .cc16-m-list--v5 .cc16-m-item`, `.cc16.cc16 .cc16-m-list--v5 .cc16-m-row.cc16-m-row`) each carried their OWN `border-radius: var(--cc16-radius-md) !important`, which beats the player's square-by-default rule (16.3.61) because both are `!important` and these are more specific. Changed all four to `border-radius: 0 !important`. This explicitly supersedes an earlier stated rule (24 Dec bible point 250) that individual contents-menu rows should be left alone - Jamie overrode that call this session ("I've asked for this 10 times - add everywhere").
  - The one actual icon TILE in the contents menu, `.cc16-m-num` (28px topic-number/home-icon/current-position badge), had the opposite bug: its own `border-radius: var(--cc16-radius-md)` had NO `!important`, so the square-by-default rule was winning and flattening it to 0 unintentionally. Given its own `!important` at `var(--cc16-radius-sm)` (6px) - a small icon tile stays slightly rounded, it is not one of the "major shapes" the square-by-default rule targets. `.cc16-m-cst` (the tick/dot) and `.cc16-m-lock` (the lock glyph) have no background tile at all, so neither needed any change.
  - **This CSS fix sat on GitHub for several releases (16.3.61 through 16.3.68) without ever actually reaching an installed site.** Checked live on moodle.cbplugins.com on 24 Dec 2026 and every `.cc16-m-num` still rendered `border-radius: 0px`, matching Jamie's screenshot complaint that it "was never done". The code was right the whole time; the gap was releasing it, not writing it. **Lesson: "fixed" in the bible/changelog means committed, not live** - when a fix is reported as done, check what version it actually shipped IN, not just that the diff exists in the repo. Finally shipped live in 16.3.69 (second build, 2026122402).
  - **Lesson for this specificity-override pattern, generalised**: a `!important` rule only "wins" over the square-by-default base rule if it is ALSO `!important`; a plain rule with no `!important` ALWAYS loses to it regardless of specificity. So the bug shows up in both directions on this stylesheet - something meant to stay rounded can be wrongly squared (missing `!important`), and something meant to be square can stay wrongly rounded (an extra, more-specific `!important` reintroducing it). Check both failure modes when auditing a corner-radius complaint here, not just one.
  - **Second pass, found live on the 16.3.69 build (not caught by the first fix above)**: adding `!important` to `.cc16 .cc16-m-num { border-radius: var(--cc16-radius-sm) !important; }` was still not enough - measured live, the badge was STILL rendering `border-radius: 0px` after 16.3.69 shipped. The square-by-default reset's selector is `.cc16.cc16, .cc16.cc16 *, ...` - TWO class selectors on the bare `.cc16.cc16`/`.cc16.cc16 *` part - giving it specificity (0,2,0), the SAME as the single-`.cc16`-prefixed `.cc16 .cc16-m-num` (also 0,2,0: one class for `.cc16`, one for `.cc16-m-num`). When two `!important` declarations tie on specificity, the one LATER in the file wins, full stop - `!important` does not override that rule, and `!important` on both sides does not create a win for the more "specific-looking" selector unless its specificity numerically differs. The square-by-default reset sits ~190KB further down `player16.css` than `.cc16-m-num`'s own rule, so it always won the tie. Fixed by changing the selector itself to `.cc16.cc16 .cc16-m-num` (0,3,0), which outranks the reset regardless of source order. **Generalise this further**: `!important` + "looks more specific to a human reading the selector" is not the same thing as a higher specificity *value* - always count class/attribute/pseudo-class selectors on both sides when two `!important` rules could plausibly collide, don't just eyeball which selector "looks" narrower. Shipped in 16.3.69's second build (2026122403).
  - Not done this release (scoped as a bigger, separate piece of work, not a quick fix): point 185's "placement" (end-of-topic/final/both) setting has server-side storage (`store.php`'s `place` field) but still no UI control on the step-3 panel; and the whole builder wizard (not just this release's additions) still runs on the plugin's own approximate `--cc-*` tokens rather than loading real MDS components, so its native checkboxes render the browser's own tick glyph rather than MDS's.

## 16.3.69 (2026-12-24) - colour-hardcode cleanup, wrong-answer colour, menu chevron overlap

- The 5 non-question-type `#0f6cbf` hardcodes flagged in 16.3.68's audit (see that section below) - fixed, see its own entry there.
- **Wrong-answer feedback moved from red to amber across all 20 question types.** Red reads as "error/failed" rather than "not the right answer", and the same red (`--cc16-red`/`--cc16-bad-bg`/`--cc16-bad-line`/`--cc16-bad-text`) is shared with unrelated UI - destructive buttons (`.cc16-btn--danger`), error alerts (`.cc16-alert--danger`), down-trend indicators (`.cc16-delta.is-down`), and plain-lesson "what bad looks like"/"dos-donts"/"mistakes" content tiles (`.cc5-slide-body` variants) - plus a second, unrelated red family (`--cc16-c-red*`, `--lx-red*`) used only by those lesson-content tiles and `.cc16-ti--warning`. Repainting any of those shared tokens would have wrongly recoloured buttons, alerts and lesson content that are legitimately red by design. Instead, repointed only the actual knowledge-check `.is-wrong` selectors (all 20 types' option/row/chip/pin/slider/ordering/gap/slot states, both the base rules ~2490-3133 and the override layers at ~7940-8430 and ~11790-12130) to the design system's existing amber/warning family (`--cc16-amber`, `--cc16-warn-bg`/`-line`/`-text`, already defined for both light and dark mode - no new tokens needed). The shared red token definitions themselves were not touched, so every other red surface keeps its original colour.
- **Fixed a genuine overlap, not just a styling complaint**: the contents-menu row's expand chevron (`.cc16-m-drop`) is absolutely positioned 8px off the row's right edge at 36px wide (a ~44px footprint), but the row's own right padding was only 40px. Measured live on a long topic title: the title text's own right edge sat 16px INSIDE the chevron's left edge - actual overlap, not just visual crowding. Raised `.cc16 .cc16-m-list--v5 .cc16-m-row.cc16-m-row`'s right padding from 40px to 56px. This was never caught in any earlier audit because it only shows up with a long enough title, and MDS doesn't have a rule for "clearance for an absolutely-positioned sibling control" - it's a plugin-specific layout bug, not a design-system gap.
- **This fix also did not actually reach the live page, for a third reason found when re-measuring after 16.3.69 shipped: `getComputedStyle` on a real row still showed `padding-right: 16px`, not 56px.** The selector `.cc16 .cc16-m-list--v5 .cc16-m-row.cc16-m-row` exists THREE times in this stylesheet - once as written above (single `.cc16`, specificity 0,4,0, line ~7078), once as part of the earlier "square the corners" pass (`.cc16.cc16 ...`, 0,5,0, line ~7486, sets `padding: 12px 40px 12px 24px !important` purely to reach the `border-radius: 0` declaration next to it - the 40px here is a leftover copy-paste of the padding shorthand, not an intentional chevron measurement), and once inside the 16.3.33 MDS-scale pass (`.cc16.cc16.cc16 ...`, 0,6,0, line ~13316, sets a flat `padding: 12px 16px !important` for unrelated 4/8-spacing reasons). The 56px edit only touched the first, lowest-specificity copy; the 16.3.33 copy - highest specificity, so the actual winner on every real page - still had the old 16px. Fixed by changing that copy's padding to `12px 56px 12px 16px !important` (keeping its vertical/left values, only widening the right side for chevron clearance).
- **Lesson, same shape as the icon-radius bug above, now confirmed as a recurring pattern in this file**: before declaring a specificity-sensitive fix (anything with `!important` on a property that another rule also sets `!important`) actually live, grep the WHOLE file for every other selector targeting the same element/property, not just the one you just edited - this file has repeated "specificity escalation" rounds (one more `.cc16` added each time someone needed to win a fight) that leave multiple live copies of what looks like the same rule, and editing the oldest/lowest one is silently a no-op. `getComputedStyle` + a grep for the bare property name across the file is the only way to be sure which copy is actually governing.
- **Lesson on auditing "is this live" vs "is this coded"**: when a user reports something as never-fixed that the bible/changelog says was already fixed, check the LIVE site's rendered CSS before assuming the user is wrong or re-explaining the fix - the code can be completely correct and still never have reached an installed site if a release never carried it through. See the `.cc16-m-num` entry under 16.3.61 below for the concrete case.

## 16.3.70 (2026-12-24) - the icon-radius and chevron-padding fixes, actually live this time

Jamie caught both the icon rounding and chevron spacing still broken on a live, up-to-date site after 16.3.69 shipped - the second time something coded correctly in this file failed to actually render, for two *different* CSS-specificity-tie reasons than the chevron issue documented under 16.3.69 below (which was itself a *third* reason, on top of the never-released 16.3.61 icon-radius fix). Root causes and fixes:

1. **Icon-radius tie**: `.cc16-m-num`'s rounding rule was `.cc16 .cc16-m-num` (specificity 0,2,0) with `border-radius: var(--cc16-radius-sm) !important`. The player's own "square by default" reset - `.cc16.cc16, .cc16.cc16 *, .cc16.cc16 *::before, .cc16.cc16 *::after { border-radius: 0 !important; }`, at file offset ~356750, i.e. ~190,000 characters (roughly the last 2% of the file) after the icon rule - is ALSO `.cc16.cc16` on a universal selector, which is ALSO 0,2,0. Two `!important` rules at the exact same specificity break the tie by source order, not by which one "looks" more deliberate or more specific - and the reset sits later, so it always won, live `getComputedStyle` showing `border-radius: 0px` on every badge even with the fix shipped. Fixed by bumping the badge's own selector to `.cc16.cc16 .cc16-m-num` (0,3,0, one more repeated `.cc16`), which now strictly outranks the reset regardless of source order.
2. **Chevron-padding tie, found by the SAME diagnostic on the SAME selector family already documented below** - the 16.3.69 fix to `.cc16 .cc16-m-list--v5 .cc16-m-row.cc16-m-row` (0,4,0, line ~7078) was real, but the actually-governing copy on a live page is the highest-specificity of the three escalating generations of that same selector - `.cc16.cc16.cc16 ...` (0,6,0, line ~13316, from the 16.3.33 MDS-scale pass) - which still carried the old flat `padding: 12px 16px !important`. Fixed that copy's right padding to 56px too.
3. **Both confirmed live this time with `document.styleSheets` + `element.matches(selector)`, not just `getComputedStyle` alone and not just confirming the served CSS file's text matches the source** - iterated every CSS rule in the live sheet, split each rule's comma-separated selector list, and tested `el.matches(subselector)` against the real DOM element to find every rule that ACTUALLY applies to it (in cascade order), rather than grepping the raw CSS text for selector+property strings (which had given misleading results earlier in this investigation, because raw-text grep can't see which of several matching rules is highest-specificity or confirm there isn't a fourth one you haven't found yet).
4. **Generalised lesson, correcting an inaccurate claim in the 16.3.69 note below**: that note says "ties break on specificity" as the explanation for the chevron bug - that's imprecise. When two rules are genuinely tied in specificity (same count of ID/class/attribute/pseudo-class selectors) and both carry `!important`, the tie breaks on SOURCE ORDER (later wins), not on anything about how the selectors look. Before trusting any `!important` fix in this file as "now correctly beats the other rule", count class/attribute/pseudo-class selectors on literally both sides - don't eyeball which one "reads" as more specific, and don't assume `!important` alone settles a fight against another `!important` rule.
5. **Release-string gotcha**: by the time these two fixes were committed and CI'd, `16.3.69` was already the live Marketplace/release-desk version (from the earlier, genuinely-broken build that never carried either fix). The release desk rejects re-uploading under an already-released version string even with a higher numeric `version` - *"v16.3.69 was not accepted because v16.3.69 is already the latest released version"*. Had to bump to `16.3.70` (numeric `2026122405`) purely to re-ship the same intended 16.3.69 fixes. Lesson: a release string, once it has actually gone out the door (even a broken one), is burned - any further correction needs a new release string, never a re-push of the same one.
6. **Live-everywhere, closed out (24 Dec 2026)**: GitHub main at `b6521fe` (commits `38da95a` icon-fix, `8897a13` chevron-fix, `b6521fe` version bump - CI green on all three, two of them needed `gh run rerun --failed` once each for a transient Docker Hub/Cloudflare pull-rate-limit, unrelated to the code). Release desk built from `b6521fe`, delivery verified (ZIP SHA-256 `4eb096e0ce6b480c04a07dbdd43c43022dbbad38a6ff7b39228987e6316d8a61` - matches both the release-desk report and the downloaded file). lms-labs.com feed confirmed serving 16.3.70/2026122405 with the matching SHA-256. Installed the official downloaded ZIP (not a local build) on moodle.cbplugins.com (cmid 1394), upgraded DB, purged caches, confirmed Plugins overview shows 16.3.70/2026122405. **Measured live, not eyeballed**: `.cc16-m-num` badges compute `border-radius: 6px` (not 0), `.cc16-m-list--v5 .cc16-m-row` rows compute `padding-right: 56px` / full `padding: 12px 56px 12px 16px` (not 16px) - both confirmed on 11 real contents-menu rows/badges on the live course page. Submitted to Moodle Marketplace as a new version (automated test queued, ~10 min). Quick Links/lms-labs.com feed is the single source Quick Links polls from, so no separate action needed there.

## 16.3.68 (2026-12-24) - audit of all 20 knowledge-check question types against moodle-design-system-premium

Jamie asked for a full audit of every one of the 20 question types (`classes/local/kc/question.php::TYPES`) against the MDS Premium skill, not just the one or two surfaces found in earlier releases. Methodology: grepped every `.cc16-q-*` selector in `styles/player16.css` (291 selectors across several override layers written at different times - base rules ~2390-3141, override passes at ~7881-8330/8418-8660 and ~11505-12140/12627-13141), rather than reading each of the 20 types' JS rendering individually, since all 20 share the same CSS component vocabulary.

**Found and fixed:**
1. **Selection-colour hardcoding (13 instances)** - the "this answer is selected/active" accent (lettered-key fill in single/multiple/true-false/odd-one-out/scenario/spot-mistake, the true/false segmented control, drag chips, drop targets, ordering items, fill-gap focus ring, hotspot pins, the slider's live value) was hardcoded `#0f6cbf` in the `.cc16.cc16.cc16.cc16 .cc16-q-*` override block (~11700-12140), the same bug class as the welcome-hover/chevron fix in 16.3.67, just not yet swept here. All 13 now read `var(--cc16-strong, #0f6cbf)`. Correct/wrong feedback (green `#357a32`/red `#ca3120`) was deliberately left alone - those should NOT follow a site's brand colour, since right-or-wrong needs to read consistently regardless of theme.
2. **Four invented control heights** - `.cc16-q-opt`/`.cc16-q-row`/`.cc16-q-ord-item` (56px), `.cc16-q-rm-c` (44px/36px across two override layers), `.cc16-q-chip`/`.cc16-q-gapin` (36px) didn't match any of the player's three declared heights (`--cc16-h-sm` 32 / `--cc16-h` 42 / `--cc16-h-lg` 48). Rounded each to its nearest declared token (56→48, 44/36→42/32 depending on the control's role). Left `.cc16-m-card`/`.cc16-m-row`/`.cc16-m-drop` (contents-menu controls, not question types) and `.cc16-gtab`/`.cc16-kci-chips`/`.cc16-wl-chip` (builder/insights/welcome-screen controls) untouched - out of scope for this specific audit, same number coincidentally.
3. **28 literal `border-radius: 99px`** across pill-shaped chips/badges - added `--cc16-radius-pill: 99px` and pointed every instance at it, so a future change to "what counts as a pill" is one line, not 28.

**Found, NOT fixed as part of the 20-type audit itself (same bug pattern, different component, deliberately out of scope for that specific pass) - FIXED SEPARATELY in 16.3.69**: `.cc5-flip-card` hover border/icon (~11050), `.cc5-sort-column-over` drag state (~11121, a *different*, older "cc5" drag-sort widget used in lesson content, not the actual `category_sort` knowledge-check type - that one already correctly uses `.cc16-q-bucket`/`.cc16-q-dnd` and was fixed in 16.3.68), `.cc16-map--pc` (course-map pin colour, ~11470), `.cc16-rs-t`/results-screen accent (~12418), and the `.cc5-regen-*` prompt-editing UI including the "choose a picture" icon (~6458-6532) all hardcoded `#0f6cbf`. All now read `var(--cc16-strong, #0f6cbf)`; the few rgba() tints alongside solid colours (flip-card icon background/box-shadow, sort-column-over background/box-shadow, regen-confirm-btn hover, image-option-icon background) were converted with `color-mix(in srgb, var(--cc16-strong, #0f6cbf) N%, transparent|white|black)` so the same theme-colour cascade reaches the tints too, not just the solid borders/text. The deliberately-fixed `.cc16-ds-blue` tag colour (a colour-coded tag meant to always read blue, not a theme accent) was left alone - out of scope, same as the always-fixed feedback colours.

**phpcs catch**: 16.3.67's `store::MAXPER` constant failed Moodle Code Checker on CI (`moodle.Commenting.MissingDocblock.Constant`) - the docblock was separated from the constant by an explanatory inline comment, so phpcs didn't see them as adjacent. Moved the docblock to sit directly above the constant. Lesson: an inline explanatory comment belongs ABOVE the docblock, never between the docblock and the thing it documents.

Live-verified by reading the actual served CSS from moodle.cbplugins.com (not the repo file) after install/upgrade/purge: zero bare `border-radius: 99px` literals remain, 15 instances of `var(--cc16-strong, #0f6cbf)` served, `.cc16-q-rm-c` confirmed serving `var(--cc16-h)`. Plugin overview on the test site confirms 16.3.68 (2026122318) installed. See claude/ project docs for the full pipeline status.

**Replit release-metadata gate gotcha (found 24 Dec 2026, during 16.3.68's "live everywhere" pass)**: the lms-labs.com Replit app has THREE separate places holding each plugin's version/build identity - `client/src/lib/pluginConfig.ts` (client-side display fallback), a server-side version fallback (`server/routes.ts`), and that same server record's `zipFile` fallback field (filename string) - and a `check:release-metadata` build gate compares all three. Updating only the client file (what the release pipeline's own Replit-brief step asks for) left the server version fallback stale, and `publish_app` failed with no visible error until asked directly via `ask_question` ("contentcreator: client fallback X != server fallback Y"). Fixing just the server version fallback then surfaced a SECOND, separate mismatch on the same record: the server's `zipFile` fallback still named the previous release's ZIP filename. Both had to be fixed before `npm run check:release-metadata` passed (confirmed clean across all 106 plugins) and the publish succeeded. **Lesson: when bumping a plugin's display version in this Replit app, update all three - client display version, server version fallback, AND server zipFile fallback - in the same change**, not just pluginConfig.ts, and not stopping after the first metadata error the gate reports (it reports one mismatch at a time, not all of them at once). `get_publish_status` itself gives no detail; only `ask_question` surfaces the real reason, and it may take more than one round to surface every mismatch on the same record.

**16.3.68 live-everywhere, closed out (24 Dec 2026)**: public lms-labs.com plugin card confirmed showing v16.3.68 (2026122318, Dec 23, 2026) after Replit publish succeeded. Quick Links feed (block_aiplugin_nav) separately confirmed current at 2.7.28, built the same morning - no action needed there. Moodle Marketplace: submission's automated test passed; sitting in Moodle's own human-review queue, nothing further to do from this side. Full pixel-rendered proof (not just served-CSS-file proof) done live on cmid 1394 for all three AS fixes - theme-colour var resolves to the test site's real green (#10883e) on the rendered selected option, not the blue fallback; question-option/button controls render at the exact declared heights (42px min-block-size, buttons exactly 42px); pill-radius token resolves correctly site-wide, with the one pill-shaped element checked (`.cc16-qdots span`) using `border-radius: 50%` from its own state classes - visually identical to the pill token on a square box, not a regression. See bible point 309 for the full measurement detail.

## 16.3.71 (2026-12-24) - Font Awesome icons invisible/garbled inside the contents menu

Reported by a client (a Moodle 5.3.1+ production site) as "icons not rendering, chevrons not rendered, home page icon not rendered, size is wrong". Initial suspicion was the Boost/Premium SaaS (theme_lmslabs) view switcher, or a Moodle 5.3 Font Awesome asset relocation (`theme/boost/scss/fontawesome/` -> `lib/bundles/fontawesome/`). **Both ruled out empirically** - reproduced identically in Boost view with the switcher never touched, and direct `fetch()` of the live served theme CSS plus a canvas glyph-ink test showed Moodle's Font Awesome CSS, webfont file and codepoint generation were all completely correct on both Moodle 4.5 and 5.3.

**A real false trail worth recording**: an early `getComputedStyle` check read `.fa-check { --fa: ""; }` and concluded the codepoint was empty. It is not - Font Awesome 6 encodes every glyph as a Unicode Private-Use-Area character (`\f00c` etc.), which serializes as empty-looking quotes in any plain-text/JSON tool output (including `JSON.stringify`, DevTools-style rule dumps, and a raw `fetch()` of the CSS text) even though the character is genuinely present. Checking `.length` and `.codePointAt(0)` on the actual string value showed a real, correct codepoint every time; a canvas ink-rendering test against the real webfont confirmed a real, non-blank glyph exists for every icon checked (check, chevron-up/down, home, gear, pencil). **Lesson: never read `--fa: ""`/`content: ""` as "empty" from a text or JSON dump - always check string length/codepoint directly before concluding a Font Awesome codepoint is missing.**

**Actual root cause**, found by walking the live cascade with `document.styleSheets` + `element.matches(selector)` (not grep, not `getComputedStyle` alone - same methodology the 16.3.69/16.3.70 specificity bugs above already established as the only reliable one): the 16.3.33 MDS-scale typography rule,
```
.cc16.cc16.cc16 .cc16-m-top,
.cc16.cc16.cc16 .cc16-m-list,
.cc16.cc16.cc16 .cc16-m-list * {
    font-family: var(--mds-font-family-base, "Noto Sans"), system-ui, sans-serif !important;
}
```
targets `.cc16-m-list *` - every descendant, with no exception for icon-font elements - at specificity (0,4,0). Moodle's own Font Awesome rule, `.fa-classic, .fas, .fa-solid, .far, .fa-regular { font-family: "Font Awesome 6 Free" }`, is a single class selector, (0,1,0), and has no `!important`. (0,4,0) + `!important` wins outright, so every `<i class="fa-solid fa-...">` inside the contents menu computed `font-family: "Noto Sans"` instead of the icon font - and since Noto Sans has no glyph at that Private-Use-Area codepoint, the browser drew its tofu/placeholder box. This is the exact same "CSS specificity override" bug class logged under 16.3.58-16.3.70 above, just against `font-family` instead of `border-radius`/`padding` - add it to that recurring pattern.

Fixed by excluding icon elements from the typography rule's match set (`*:not([class*="fa-"])`) rather than fighting it with a second, higher-specificity override rule - simpler, and avoids adding yet another escalating `.cc16` copy to a file that already has several. Verified by editing the live `CSSStyleRule.selectorText` in place (not just adding a competing stylesheet rule, which was tried first and silently failed exactly as this file's recurring pattern would predict - the old unscoped rule was still present and still matched): all 9 Font Awesome icons found inside the real `.cc16-m-panel` on the real reported-broken page (home badge, 7 chevrons, 1 checkmark) went from computing `"Noto Sans"` to computing `"Font Awesome 6 Free"`, confirmed both in computed style and visually via screenshot (badge showed a real green checkmark, rows showed real pink chevrons, where both had been tofu boxes before).

Not yet confirmed live on an installed site at the time of this entry - see the live-everywhere table for this release's actual deployment status.

## 16.3.72 (2026-12-24) - whole-stylesheet audit + standing icon safety net

Following 16.3.71, Jamie asked for a full fix rather than a one-off patch, then explicitly asked to check the whole stylesheet, not just the icon rule. Audited all 13,455 lines of `player16.css` (1,656 `!important` declarations) for any other instance of the same bug class:

- **Every `font-family` declaration in the file** (8 total): only the already-fixed `.cc16-m-list *` rule was broad enough to directly match an icon element. One other candidate, `.cc16 .cc5-slide-body :is(h1, h2, h3, h4, h5, h6, p, li, span, div, button, label, strong, em, small)`, does NOT include `i` in its tag list - and every Font Awesome icon in this plugin is rendered on an `<i>` tag (confirmed by grepping every template/JS usage for `fa-` class usage - all `<i class="fa-...">`/`<i class="fa fa-...">`, never `<span>`). A rule that doesn't directly match `<i>` can't override it even via inheritance, since a direct match (Moodle's own `.fa-solid` rule) always beats an inherited value regardless of `!important` on the inherited side. No risk there.
- **Every `content: ""` / `::before` / `::after` reset** (9 total): all scoped to specific component classes (e.g. `.cc16-wl-ring::before`); none target `.fa-*::before` or anything broad enough to clobber Font Awesome's own glyph content.
- **Every `color`/`opacity`/`visibility`/`display` change on a `*` or `:is()` selector with `!important`**: none found. The universal-selector (`*`) rules that do exist only set `box-sizing`, `border-radius: 0`, `scrollbar-width`, and `animation/transition: none` - none affect glyph legibility.

Conclusion: no other *live* instance of the icon-invisibility bug exists right now. But the enabling condition is structural, not a one-off typo - this file has a long, repeated history (16.3.58-16.3.71 above) of new rules reaching for `.cc16` specificity escalation + `!important` + broad/universal selectors to win a cascade fight, with no standing convention of excluding icon-font elements. Any future rule built the same way as 16.3.33 can silently re-break icons again, and it won't be caught until a client reports blank icons on a production site (as happened here).

**Fix**: rather than relying on every future broad typography/color rule to remember a `:not([class*="fa-"])` exception, added one standing rule that re-asserts the Font Awesome font-family on any `[class*="fa-"]` element anywhere inside `.cc16`, at specificity `.cc16.cc16.cc16.cc16 [class*="fa-"]` = (0,5,0) - one class higher than the highest existing `.cc16` escalation level (`.cc16.cc16.cc16.cc16`, (0,4,0)) used elsewhere in this file. This wins regardless of source order (no need to keep it last in the file) and regardless of how many `.cc16` copies a future conflicting rule stacks, up to that level. If a future rule ever escalates to five or more `.cc16` copies, this floor would need bumping again - noted here so the next person hitting this adds one more `.cc16`, not a different mechanism.

Not yet confirmed live on an installed site at the time of this entry - see the live-everywhere table for this release's actual deployment status.

## 16.3.73 (2026-12-24) - CC_VERSION was stuck at 16.3.69 for three releases

While verifying that the 16.3.72 release ZIP had no stale files (Jamie asked directly), the client's own console log evidence (`[CC v16.3.69]` tag on a site whose installed plugin was NOT actually behind) led to checking the `CC_VERSION` constant itself rather than assuming a caching issue on the client's end.

Found: `amd/src/cc-state.js` hardcodes `var CC_VERSION = '16.3.69';` with a comment directly above it reading "CHECK THIS ON EVERY RELEASE: it must match $plugin->release in version.php exactly" - and nobody had, across the 16.3.70, 16.3.71 and 16.3.72 releases. `git log -S` confirms it has not changed since whenever this value was last set; this file's own history (going back to the v11.x/v12.x/v13.x numbering era) shows at least five prior incidents of exactly this same staleness (v11.56, v11.58-60, v12.47-49, v13.52 FIX-CC-CCLOG-PLAYER5), each requiring its own manual catch-and-fix - this is a recurring release-process gap, not a one-off.

This matters beyond the log tag: `generator.js` imports `CC_VERSION` from `cc-state.js` (single source of truth, confirmed - no other file hardcodes its own copy) and uses it directly as part of the AI system-prompt cache key (`cacheKey = CC_VERSION + '_' + mode + ...`). A stale CC_VERSION means prompt-cache entries from an older release keep being hit after a newer release ships, silently masking any prompt-affecting fix in the releases between the stale value and the real one, until something else happens to invalidate the cache.

**Fix**: bumped to `16.3.73` in both `amd/src/cc-state.js` and the built `amd/build/cc-state.min.js` (hand-patched with the same string substitution - the structure doesn't change, only the literal value, consistent with past releases' "CRC verified: src = build = min" practice for version-only bumps).

**Process gap this points at**: this has now recurred often enough (5+ times across the plugin's history) that it is a candidate for a build-time check rather than a release-note reminder - e.g. a CI step that fails the build if `CC_VERSION` in `cc-state.js` doesn't match `$plugin->release` in `version.php`. Not implemented here; flagging for the next time this plugin's CI config is touched.

Not yet confirmed live on an installed site at the time of this entry - see the live-everywhere table for this release's actual deployment status.

## 16.3.74 (2026-12-24) - bar pinned to viewport; CI gate added for the CC_VERSION class of bug

**Bar pin (FIX-CC-BAR-PIN).** Jamie reported the slide player's sizing is "always out" on a real client site (Moodle 5.3.1, production) but not on the clean test site - and separately, that the Back/Continue bottom bar should not depend on that sizing at all: "we dont want that footer at all - the slide player back and continue buttons should be bottom of page." Investigated `cc-player-shell.js`'s `fit()`/`band()`: they already have real, documented handling for Moodle 5.x's sticky activity-navigation footer (added at 16.0.0 - `#sticky-footer, .stickyfooter, [data-region="sticky-footer"]`), so the frame-height math isn't naive, but it's still a best-effort read of page chrome that can come out wrong on an unfamiliar theme/course-format combination, and when it does, the bar (previously laid out inside the frame's own CSS grid row) goes with it, off-screen.

Fix: `.cc16-bar` is pinned with `position: fixed` directly to the viewport (not the frame), independent of `--cc16-frame-h`. New `pinBar()` in `cc-player-shell.js`:
- Reads the `.cc16-stage` column's own rect for left/width (so the bar aligns with the content column, not the menu sidebar - the grid has them as separate columns).
- Reuses the exact same sticky-footer detection `band()` already uses, to keep the bar's bottom edge clear of Moodle's own sticky footer.
- Explicitly backs off in fullscreen (`document.fullscreenElement === this.root`), resetting its own inline styles so the bar falls back to the original in-flow grid behaviour there - fullscreen was never the reported problem and didn't need touching.
- Called from the end of `fit()` (every resize/refit pass) and the end of `mode()` (menu width/column changes that happen independently of a `fit()` pass).

CSS: the bar's own grid row collapses to `0px` outside fullscreen (freed automatically into the stage's `1fr` row); `.cc16-stage` gets matching extra bottom padding (`var(--cc16-bar-h)`) so ordinary content clears the now-floating bar.

**Known trade-off, not fixed here**: `.cc16-toast` (the celebration/milestone toast) still positions itself relative to the frame's own bottom edge (`bottom: calc(var(--cc16-bar-h) + 16px)`), not the viewport. In the specific case where `--cc16-frame-h` is wrong AND a toast fires, the toast can sit away from the now-independently-pinned bar. Cosmetic, left for a future pass.

**This does not fix the underlying frame-height mis-measurement itself** - it makes the one consequence that actually blocks a learner (Back/Continue unreachable) independent of that measurement being right. The root sizing bug (why `fit()`/`band()` reads the wrong band on this specific client site) is still open; next step if it recurs is live DOM inspection on the actual client site to see whether its Moodle 5.3.1 theme's sticky footer markup actually matches the `#sticky-footer, .stickyfooter, [data-region="sticky-footer"]` selector `band()` looks for, or uses something else entirely.

**CI gate added.** While verifying "all files in the plugin are latest version" (prompted by a client console log reading a stale `[CC v16.3.69]` tag - see 16.3.73), found that `tests/js/test-version-mirror.js` - written specifically to catch `CC_VERSION` drifting from `$plugin->release`, after this exact bug recurred at least four times in this plugin's history - was present in the repo but **never run by CI**. `moodle-plugin-ci grunt`'s sha1 check only catches a forgotten rebuild (build output not matching source); it cannot catch a wrong value hardcoded in the source itself, which is this bug's actual shape. Added a dedicated `npm-tests` job to `.github/workflows/ci.yml` (checkout, `npm ci`, `grunt eslint`, `npm test`) that the full PHP/Moodle matrix now depends on (`needs: npm-tests`), so it fails fast on this class of bug before the expensive matrix even starts. Also fixed `package.json`'s own `version` field, which the test checks as a third mirror and which had itself been left at `16.3.69`.

Proposed the same check (hardcoded version constants beyond `version.php`, and actually running a plugin's own JS test suite in CI rather than just having it exist in the repo) as an addition to the `moodle-plugin-live-everywhere` skill's "Source ready" checklist, so this generalizes to every LMS Labs plugin, not just this one.

## 16.3.75 (2026-12-24) - root-caused the frame-overflow bug live on a client site

Following up on 16.3.74 (which made Back/Continue reachable regardless of the frame-height
calculation), Jamie asked to attack the sizing bug itself directly rather than just mitigate it,
and pushed back correctly when I said the root cause was still unconfirmed. It was then measured
on the affected site.

**Live reproduction** (topic 1 slide 1, edit mode off): `getComputedStyle` + `getBoundingClientRect()` via
`javascript_tool` on the real page showed:
- `.cc16` root: `top: 105, bottom: 961, height: 856` (from `--cc16-frame-h: 856px`).
- `window.innerHeight: 945`. The frame's bottom bar sat at `961`, **16px past the bottom of the
  visible window** - the exact symptom reported ("sizing is always out", bar unreachable without
  scrolling).
- Forcing a `resize` event and re-measuring after a delay gave the identical numbers - ruled out
  a one-off layout race; this is deterministic.
- `#sticky-footer` (Moodle's own "Previous/Next activity" sticky footer, the thing the 16.0.0
  Moodle-5.x handling in `band()` already watches for) was present in the DOM with the exact
  class/id expected, but `getComputedStyle` showed `display: none` - not actually visible on this
  page. **Not the cause here**, though it's a real, separate, already-handled mechanism.
- A `position: sticky` element, `aicourse-hero-sticky-wrap` (belongs to the `format_aicourse`
  course format that site uses - its own topic "hero" banner above the player), sits in the page
  between the Moodle header and the player. This is page content specific to this course format,
  not whitespace/padding.

**Mechanism**: `fit()` computes the frame's height from `band()` (navbar-bottom to viewport-bottom,
minus any visible Moodle sticky footer), then separately decides whether to pull the frame flush
against the page edges. A `pull` flag (top gap `gt0` within 0-64px) gated two things that should
never have shared a gate: (1) whether to attempt the flush horizontal pull (reasonable - only try
flush-pulling when the gap looks small), and (2) whether to run a *safety trim* that re-measures
the frame's actual rendered bottom and shrinks it if it still overflows the fold (added in 16.0.17
for exactly this class of bug). On that page, the hero banner put `gt0` at 44px - inside the
"small gap" window - which skipped the flush pull (correctly, since the horizontal gaps were too
wide for it to apply) but ALSO skipped the safety trim (incorrectly - there's no reason a small top
gap means the computed height can't still overflow the bottom). band()'s height formula implicitly
assumes the frame's rendered top will land near `band().top` (just under the page header); the
hero banner pushes the real top down by its own height instead, and nothing corrected for that
because the one check built to catch it was gated on the wrong condition.

**Fix**: removed `pull` from gating the safety-trim block entirely (`if (!fs && !pull)` →
`if (!fs)`). The trim's own internal guards (`over > 0`, `rr0.top > b.top + 13`) already ensure it
only fires on genuine, non-trivial overflow, so this doesn't reintroduce the 16.0.17 bug the trim
exists to prevent - it only removes a redundant-when-right, wrong-when-overflowing second gate.
The `pull` variable itself is now unused and was removed (`gt0` is still used by the flush-pull
logic further down).

**Why that site (Moodle 5.3.1) and not the clean test site**: almost certainly `format_aicourse` (its
sticky hero banner), not the Moodle version per se - Jamie's first instinct was Moodle 5.3's own
sticky footer, which is a real and separate mechanism but was confirmed inactive on this page.
Not independently confirmed that the test site (moodle.cbplugins.com) skips `format_aicourse`,
but that's the working explanation pending a direct check there.

**Still open**: the 16.3.74 bar-pin fix remains in place as defence in depth regardless - it makes
Back/Continue reachable even if some other, not-yet-found interaction produces frame overflow
again. Worth checking after this ships whether the `.cc16-toast` cosmetic trade-off noted in
16.3.74 ever actually surfaces now that the underlying overflow is also fixed at its source for
this specific case.

## 16.3.76 (2026-12-25) - the pinned bar now works on desktop

A check on clean Moodle 4.5 and 5.3 sites found the 16.3.74 pin never applied above the phone/tablet layout: `.cc16.cc16:not(.cc16--phone) .cc16-bar { position: relative; }` (0,4,0) beat the pin rule (0,3,0), while the bar's grid row had already been collapsed to 0. The bar was 1px tall and Back/Start could not be clicked. On phones it was pinned but only 43px tall. The room 16.3.74 reserved for the bar in the stage was also lost to `padding: 0 !important`, so the last 48px of a slide could sit behind it. Fixed by matching the specificity, giving the bar its own height and reserving that height in the stage. When a rule moves the bar, check that the Next button is the element at its own centre (`document.elementFromPoint`) at desktop, tablet and phone widths.

**16.3.71-76, live-everywhere status as of 25 Dec 2026 (gap found and closed).** Every one of 71-75's own entries above says "Not yet confirmed live on an installed site at the time of this entry - see the live-everywhere table for this release's actual deployment status", and 76's entry describes the fix but likewise never recorded a completed live-everywhere table - unlike every release back to 16.3.58, where that table was always filled in before the release was called done. Checked what was actually true rather than assume either way:
- GitHub: `main` at `3c33fa8` (16.3.76). CI green on the current head and on every commit back to 16.3.71, confirmed via `gh run list`/`gh run view`. Two runs in this range failed (`27b25c8`/16.3.73, `69475071`/a docs-only commit) - both `FATAL: role "root" does not exist` during Postgres container init, the same transient-infra class of failure logged for 16.3.70's CI, not a code fault; both were superseded by later green runs on top of the same code.
- lms-labs.com feed: confirmed serving 16.3.76 (numeric `2026122500`), SHA-256 `fbf9465f2d08a92823016cb3c0def6ace9f5611d4142aa959aea614c747c908d`.
- Test site: Plugins overview on moodle.cbplugins.com confirms 16.3.76/2026122500 actually installed (not just released to the feed).
- **Measured live** (point 116) on the real course page (cmid 1394), not eyeballed: `.cc16-bar` computes `position: fixed`, `block-size: 56px` (not the pre-fix 1px), bottom edge exactly flush with `window.innerHeight` (0px gap) on a 1936x1048 desktop window; the Back/Continue button inside it is a real 88x42px control, and `document.elementFromPoint` at its own centre resolves to itself (genuinely clickable, nothing overlapping it) - confirms the actual 16.3.76 fix (desktop bar pin) is live, not just shipped in code. All 20 Font Awesome icons found in the live contents menu (home badge, chevrons, checkmarks) compute `font-family: "Font Awesome 6 Free", "Font Awesome 6 Brands"` - confirms the 16.3.71/72 icon fix is live too.
- **Not measured**: `CC_VERSION`'s console tag (16.3.73's own fix) - no `[CC v...]` log line appeared on a plain page load in this check; that tag may only fire on a generation/AJAX action, not page view. Tablet/phone widths for the bar fix were not re-measured this pass (this environment's window-resize tool can't reliably reach phone width - same limitation noted in the live-everywhere skill; use device emulation or ask Jamie to check on an actual phone if that matters). Marketplace: not yet submitted for 16.3.71-76 as a new version at the time of this entry.
- **Process note for next time**: the two-line "Not yet confirmed live... see the live-everywhere table" habit (71-75) is only useful if something later actually fills in that table. For a run of several same-day releases, do the live-measurement/closeout pass once at the end of the run, explicitly, rather than assuming a later release's own pass will cover the ones before it - it didn't, until this check.

## 16.3.78 (2026-12-25) - Edit-mode sizing, numbered progress dots, image-first entrance

Three independent fixes batched into one release at Jamie's explicit "hold, let's fix all" instruction (09:35):
- `fit()` (cc-player-shell.js) had zero awareness of Moodle's course Edit mode and applied viewing-mode height/margin arithmetic unconditionally, which both pushed the activity's own settings/edit controls off screen AND left dead space at the bottom of the player with the left menu not reaching the bottom bar (same root cause, two symptoms). Fixed with a `document.body.classList.contains('editing')` bypass at the top of `fit()` that clears every inline style it would otherwise set. **Not yet confirmed live** - no browser session has verified `body.editing` is actually the class this Moodle 5.3 site/theme sets in Edit mode; this is the standard Moodle core convention but unverified here.
- The footer progress dots (`dots()`) were plain 10px round dots with no numbers. Rewritten as 26px numbered circles reading the live theme colour (`var(--cc16-strong, #0f6cbf)`), light tint for not-current, white fill for the current card. One flagged discrepancy never resolved: the OLD CSS was already `border-radius: 50%` (round), not square as Jamie described it - no other rule was found overriding this; unclear whether this was a live-only rendering artefact or just how the old plain/numberless dot read visually. Not live-verified either way.
- A new slide's picture and first text card could appear in an accidental, decode-latency-driven order (sometimes everything flashing in together, sometimes the picture popping in late). Added `armSlideEntrance()` (player5.js): hides `.cc5-slide-body` and the slide's own `<img>` behind a `cc5-img-pending` class on the player root until the image's `load`/`error` fires or 3s elapses. Deliberately does not touch `initStepReveal()`, the dwell lock, or narration-sync - those still run immediately, just hidden behind the opacity gate. Also fixed `initScrollReveal()`'s target selector to exclude `.cc5-prose-card` (it was double-animating prose cards, which already have their own `cc5-prose-rise` reveal) - this required updating `test-legacy-course-player-fixes.js`'s literal-selector-string assertion in a follow-up commit (69cb2b1), since it was pinned to the old selector text, not a regression in behaviour.
- Also batched in this release: the BYOK-only image-prompt specificity rule (makes the AI anchor the image on the one concrete fact a card states, not just the general topic) and the already-written "Welcome, {firstname}" code from 16.3.77 (code existed, version was never bumped to ship it until now).
- Investigated but NOT fixed this release (logged to the Claude Project bible as sections AW-AY, needs more work): whether reopening an old, already-built course gives a teacher any visible chance to add knowledge checks it predates. Confirmed: `loadActivitiesSettings()` (the function that loads/shows the activities panel) only ever runs during a full deliberate step-1-2-3 wizard pass; the actual "reopen an old course" path (`triggerFailedRegeneration()`/`runActivitiesThenLock()`, URL `?regenerate=failed`) is completely silent about it. The only door in is Moodle's own generic Settings (gear) dropdown → "Knowledge checks and glossary" (`checks.php`), which a teacher has no reason to go looking for on a course that already works. A scoped UX fix (a one-time prompt/banner for courses with no `activitySettings` ever saved) is needed but was not built blind in this session - it's new UI, not a one-line tweak.
- Two-commit pair on `main`: `968befe` (the three code fixes + version bump to 16.3.78/2026122502) and `69cb2b1` (the test-string follow-up). `npm test` 31/31, `php tests/php/static-checks.php` 61/61, `npx grunt eslint` 0 errors (7 pre-existing unrelated warnings), AMD rebuilt and CC_VERSION mirror confirmed in the built file. Live-everywhere status: see the Claude Project release evidence doc for this version - the release-desk build step needs Jamie's own login, which was not available in this pass.

## 16.3.79 (2026-12-25) - welcome-page title specificity fix; new standing rule: measure across all 3 roles

Triggered by Jamie, after install, measuring the live 16.3.78 welcome page for the first time since 16.3.77's redesign shipped it: found the "halved" look never actually applied to the one thing most visible - the course title.

- ROOT CAUSE (live-measured via `document.styleSheets` + `element.matches()`, not guessed): 16.3.71/77's halving fix set `.cc16 .cc16-wl-h1 { font-size: 19px }` (specificity 0,2,0). A pre-existing rule from the older 16.0.21 hero-grid layout block, `.cc16.cc16.cc16 .cc16-wl-hero .cc16-wl-h1 { font-size: 32px }` (specificity 0,4,0), was never touched by the halving commit and silently won the cascade on every real page load. Live `getComputedStyle` on the actual rendered title returned 35.2px, not 19px, before this fix. Exact same bug class as 16.3.70's icon-radius/chevron-padding ties and the AE/AQ sections of the bible: a new lower-specificity rule added without grepping for an existing higher-specificity rule on the same property.
- FIXED: the 16.0.21 rule's font-size/line-height changed to match the halving fix exactly (19px/24px) so the two agree instead of racing.
- STILL OPEN, not yet re-measured (depends on this fix being live first): the topic-card grid's available height budget - on one 1920x945 measurement taken before this fix, the last card row ran 78px past the bottom bar. A shorter title changes how much vertical room the grid actually has, so this needs re-measuring once 16.3.79 is actually installed, not assumed fixed as a side effect.
- **NEW STANDING RULE** (Jamie, 25 Dec 2026, 10:17-10:20, also added to the Claude Project quality bible as section AZ and proposed into the moodle-design-system-premium skill): no visual/CSS/layout change in this plugin is called done until it is measured live - `getBoundingClientRect`/`getComputedStyle`, never a screenshot alone - in all three of (a) student view, (b) teacher view with Edit mode off, (c) teacher view with Edit mode on / the relevant admin-builder screen. The 16.3.77 welcome redesign is the concrete case that exposed why: it was approved by mockup, built, released, and installed, and not once measured live, in any role, before today - the live measurement taken only now found it genuinely broken. Past "PROVEN LIVE" entries in this file and the bible that only checked one role (almost always one shared teacher/admin session) are to be treated as unverified for the other two roles, not as probably fine.

## 16.3.80 (2026-12-25) - CI gate fix: lang-string ordering

16.3.79's push failed Moodle Code Checker CI (`moodle.Files.LangFilesOrdering.IncorrectOrder`) on every matrix row: `p16_whatitcovers` and `p16_wlwelcomename` were out of alphabetical order in `lang/en/contentcreator.php` - a leftover from 16.3.77 adding the welcome-firstname string without re-sorting. The checklist step "language strings alphabetical" (live-everywhere skill, section 1) exists for exactly this; it wasn't actually run as a standalone gate before this push, only caught by CI. Fixed by moving both keys to their correct alphabetical position; verified all 319 `p16_*` keys are now in order with a script, not by eye. No functional/user-facing change - this release exists only to get CI green so 16.3.79's actual fix (welcome-page title specificity) can go live.

## 16.3.81 (2026-12-25) - the ACTUAL welcome-title fix: a site-wide plugin's !important beats any specificity fight

16.3.79 raised `.cc16.cc16.cc16 .cc16-wl-hero .cc16-wl-h1`'s specificity to beat player16.css's own older hero-grid rule - a real, legitimate fix for a real internal inconsistency - but after installing and re-measuring live (per the new section AZ rule: never call a visual change done without a live measurement), the title still computed 35.2px, not 19px.

ROOT CAUSE (found via `document.styleSheets` iteration against the real rendered `<h1>`, not guessed): `local_sitefont` (the "Change Site Font" plugin, installed and enabled on this site) ships `h1, .h1 { font-size: calc(2rem * var(--site-heading-scale)) !important; }` in its own `fonts.css`, loaded site-wide. An `!important` declaration wins over any non-`!important` rule regardless of selector specificity - so no amount of raising `.cc16-wl-h1`'s specificity inside player16.css was ever going to beat it. 32px * the site's own 1.1 heading-scale = 35.2px, matching exactly what was measured both before and after 16.3.79.

**Lesson for next time (added to the live-everywhere/MDS checklist discipline):** a specificity fight inside this plugin's own CSS is not the only way a rule can lose. Before concluding "specificity fixed it," grep the FULL `document.styleSheets` match list (not just this plugin's own file) for every other stylesheet on the page that also targets the same element/property - a site-wide theme or local-plugin CSS can carry an `!important` that no in-plugin specificity escalation can beat. The only way to win against an existing `!important` is to be `!important` too (or more specific while *also* `!important`, if another in-plugin rule is ALSO `!important`).

FIXED: `.cc16 .cc16-wl-h1`, the hero-scoped override, and the phone override all made `!important` (font-size, line-height, margin) so they now outrank `local_sitefont`'s global rule. This is the first `!important` added to this rule family - flagged in case `local_sitefont` itself later escalates further (it shouldn't need to; its rule exists to size ordinary page headings, not a plugin's own internal chrome, which per MDS Premium scoping should arguably be exempt from a site-wide heading-scale setting in the first place - worth raising with Jamie as a separate question, not assumed).

**Live-measured after this release** (point 116, 1920x945 desktop, moodle.cbplugins.com): see the Claude Project bible for the actual numbers from this install - re-measure before calling this done, same as every other item in this file.

## 16.3.82 (2026-12-25) - bottom-bar numbered progress pips (.cc16-cd) were square, not circular

Jamie flagged (screenshot) that the bottom-bar numbered progress pips (1-6 + trophy) were
"perfectly square" and asked why they don't match the MDS Premium rounded treatment used on the
play/back/next/speed buttons.

ROOT CAUSE (found via live `document.querySelectorAll('.cc16-bar button')` measurement, not
guessed): `.cc16-cd` (player16.css ~10340) already declares `border-radius: 50%` in its own rule -
a deliberate circular numbered-badge design, consistent with every other numbered pip in this
player (`.cc16-dot`, `.cc16-wl-num`, `.cc16-mini`, `.cc5-prose-num`, etc. - all explicitly kept
circular in the v16.3.25 "progress/completion circles stay round" exceptions list). `.cc16-cd` was
simply never added to that list when it was created, so the blanket square-everything reset
(`.cc16.cc16 * { border-radius: 0 !important; }`, v16.3.23) squared it by accident - same bug
pattern as several entries already in this file, just on a different element. Confirmed live before
fixing: `.cc16-cd` measured `border-radius: 0px` at 26x26px.

FIXED: added `.cc16-cd` to the v16.3.25 exceptions list so its own already-correct 50% rule
actually applies.

**New standing rule (added to the bible and to moodle-design-system-premium per Jamie's explicit
instruction, 25 Dec 2026):** every NEW element added to this player must be checked against the
MDS Premium exceptions/reset lists before shipping - specifically, if it's a numbered badge/pip/
step-indicator, it needs adding to the "stays round" list, or it silently inherits the square
default and nobody notices until a screenshot catches it. This is now a release-gate checklist
item, not just a note.

**Also answered (no fix needed):** Jamie asked whether slide titles and icons render at the right
size at the top of a slide. Live-measured: `.cc5-unified-title` (the main slide title, H3) is
26px/32.5px line-height; `.cc5-scene-part-icon` (the small icon beside a section like "The
Setting"/"The Details") is a clean 40x40px SVG container paired with `.cc5-scene-part-title` at
18px/26px. Both are correctly sized - not oversized. The `.cc5-flow-badge` pill some slide types
show near the title is intentionally `display:none` on hook/scene-setting slides (no pill
configured for that slide type), which is why none was visible in the screenshot - not a bug.

## 16.3.83 (2026-12-25) - slide entrance order: image was never animated at all, read as a "flash"

Jamie reported: clicking Next, the title and first text card visibly animate in, but the image
just flashes in - backwards from the image -> title -> card order he'd asked for.

ROOT CAUSE (confirmed live via getComputedStyle immediately after a real Next click, not
guessed): `.cc5-slide-image-container` and `.cc5-unified-title` both had **no entrance animation
at all** (`animationName: "none"`) - they simply appeared at full opacity the instant the new
slide's DOM painted. Only `.cc5-card` (and its sibling card-type classes) had a real entrance
animation (`cc5-card-enter`, 0.67s fade/translateY/scale, staggered 0.04-0.34s by nth-child). So
the image's abrupt, unanimated pop-in read as a "flash" right next to the card's visibly smooth
motion - and no image -> title -> card sequencing existed anywhere in the CSS to begin with;
nothing had ever staged these three independently.

FIXED (player16.css... actually player5.css, the cc5 layer):
- `.cc5-slide-image-container` now gets `cc5-fade-in-up 0.45s ... backwards` at delay 0 (first).
- `.cc5-unified-title` now gets `cc5-fade-in-up 0.4s ... 0.18s backwards` (second, after the image).
- Every `.cc5-card:nth-child(N)` stagger delay shifted +0.30s (0.34s/0.40s/0.46s/0.52s/0.58s/0.64s)
  so cards start only after the title (third).

**Known remaining scope (not fixed this release, flagged rather than silently left):** the other
18 card types sharing the base `cc5-card-enter` animation declaration (`.cc5-scenario-card`,
`.cc5-response-card`, `.cc5-mistake-card`, `.cc5-analysis-item`, `.cc5-activity-section`,
`.cc5-situation-item`) have no nth-child stagger of their own, so they still default to the base
rule's implicit 0s delay and could still race the title on slide types that use one of THOSE card
classes instead of plain `.cc5-card`. Jamie's reported case (`.cc5-card.cc5-hook-scenario-card`)
is fixed; a full sweep across all 19 card types for the same +0.30s-after-title treatment is a
follow-up, not yet done.

**New standing rule (added to the bible, release-gate checklist):** any element added to a slide's
entrance sequence needs an explicit, intentional animation-delay relative to its siblings -
"no animation at all" is not a neutral default, it reads as a flash/pop next to anything that IS
animated. Check every new visual element against this before shipping, same as the MDS Premium
round-corners check added earlier today.

## 16.3.84 (2026-12-25) - title icon, text cards, and PC/KE/PE pills were perfectly square

Jamie flagged (two screenshots): the small icon box beside a slide title, the text cards
("The Setting"/"The Details" etc), and the top-bar PC/KE/PE mapping chips were all perfectly
square, while he wanted the same slight rounding the player's own buttons already have
("Return to my view"/"View as" was given as the reference amount - though those two are Moodle
CORE buttons outside the plugin entirely; the actual in-plugin reference is .cc16-btn, e.g.
Contents/Next/Back, which already measures var(--cc16-radius-md) = 8px).

ROOT CAUSE (confirmed live via getComputedStyle, not guessed): `.cc16-ti` (title icon box),
`.cc5-card` and its sibling card-type classes, and `.cc16-map` (the PC/KE/PE chips, found at
`.cc16-maps > .cc16-map.cc16-map--pc/ke/pe` in the top bar markup) were never added to ANY
rounding exception list, so the v16.3.23 blanket square reset left them all at 0px - the exact
same bug pattern as the progress-dot fix earlier today (16.3.82) and the welcome-title fix
(16.3.79/81), just on three more elements.

FIXED: added `.cc16-ti`, `.cc16-map`, `.cc5-card` and its sibling card classes to the existing
v16.3.61 "controls stay rounded" exceptions list (the same list `.cc16-btn` already uses), giving
them the same `var(--cc16-radius-md)` (8px) treatment - slight rounding, not a full circle, since
these are small cards/pills/icon-boxes rather than major structural shapes (frame/bars/menu panel
correctly stay square per point 251) or numbered step-indicators (which correctly stay circular
per the separate v16.3.25 list).

**Title icon registry (answered for Jamie, no fix needed):** the slide title icon is driven by
`cc-player-shell.js` `titleIcons()`, keyed purely by the slide's card CSS class - no role branch,
so it's identical across student/teacher-edit-off/teacher-edit-on:
cc5-hook-scenario-card->book-open, cc5-concept-explainer-card->lightbulb,
cc5-mental-model-card->steps, cc5-applied-scenario-card->briefcase, cc5-mistakes-card->warning,
cc5-competency-summary-card->check. The title TEXT itself is AI-generated per slide, not fixed.

**Standing rule reinforced again:** every new visual element (icon box, card, chip, badge) needs
an explicit, deliberate corner-radius decision - square (major structural shape), circular
(numbered step/progress indicator), or slight-rounded (control-like card/pill/icon-box) - checked
against the existing exception lists before shipping. "No rule added" silently means square, which
is only sometimes right.

## 16.3.85 (2026-12-25) - title icon didn't match slide content; pasted source could leak print artifacts

**Title icon mismatch (fixed):** Jamie noticed the title icon often didn't match what the slide
was actually about. ROOT CAUSE: `titleIcons()` picked the icon purely from the card's fixed
structural TYPE (one of 6: hook-scenario->book-open, concept-explainer->lightbulb, mental-model->
steps, applied-scenario->briefcase, mistakes->warning, competency-summary->check) - never from the
actual AI-written title/content. A keyword-based matcher (`getContextualSlideIcon` in cc-icons.js)
already exists and is used for scene-part icons elsewhere in this player, but was never wired into
the title icon. FIXED: titleIcons() now tries the content-aware match first (title text + first
400 chars of card text), falling back to the old fixed-by-type icon only when nothing matches.
Also added `.cc16-ti svg { width/height: 18px }` since library icons (unlike the old 6 hardcoded
paths) carry no explicit width/height and would otherwise render oversized.
**Not yet done:** the 5 colour-by-type rules (`.cc16-ti--lightbulb` etc) only cover the original 6
icon names: a content-matched icon outside those 6 (e.g. `alert-triangle`, `users`) falls back to
the base blue colour rather than getting its own tint - cosmetically fine, not broken, but worth a
follow-up if Jamie wants full colour coverage.

**ChatGPT print-artifact leak (partially fixed - ingestion only, not retroactive):** Jamie found
literal ChatGPT-export print-header text ("5/5/26, 2:45 PM Excavator Operations Preparation
https://chatgpt.com/c/... 9/49") inside a generated card's text on the Harbourline demo course.
Confirmed by a repo-wide search: this text is NOT in any prompt, template or generation code
anywhere in this plugin - it is genuinely stored course content, not a rendering bug. ROOT CAUSE:
`handlePasteTextExtract` (builder.js, the "paste unit text" fallback source-material path) sends
whatever is pasted straight to AI generation with only a length check - no stripping of browser
print/export artifacts. If someone pastes a printed/exported chat transcript as source material,
a fragment of its print chrome (date+time stamp, the export URL, an "N/M" page count) can get
echoed verbatim into generated slide text. FIXED: added `stripPrintExportArtifacts()`, applied to
pasted text before it is sent - strips a date+time print-timestamp pattern, any chatgpt.com/
chat.openai.com/claude.ai URL, and a bare "N/M" marker that is the WHOLE of its own line (never
mid-sentence, so a real fraction like "3/4 of participants" survives).
**This does NOT retroactively clean the Harbourline demo course's already-stored content** - that
specific card's text still has the leaked artifact in it today and needs manual correction via the
Content Creator builder/edit screen for that activity (cmid 1104), which is a content edit, not a
code deploy. Flagging rather than silently leaving it.

**Still open, not yet root-caused (flagged per Jamie's no-guessing rule rather than guessed at):**
Jamie reported "the new text card is arriving too early." Investigation so far: card reveal timing
on a slide with multiple scene-parts/steps is driven by a word-count-weighted proportional schedule
in `cc-player-shell.js` (each step's reveal `start` = its cumulative word-count fraction of the
total, synced against voiceover playback position) - NOT a fixed per-card delay. A plausible
mechanism: `offsetHeight <= 0` elements are skipped entirely from the word-count sum rather than
counted-but-deferred, which could shrink the total and make a later step's computed start fraction
arrive earlier than its real weight justifies - but this has NOT been confirmed live (needs
reproducing with actual voiceover playback and comparing audio position against trigger time,
which wasn't done this session due to time). Needs live reproduction before a fix is attempted.

## 16.3.86 (2026-12-25) - voiceover spoke the "Scene Setting" label before the title; progress ring too thin

**Voiceover reading the flow-badge label before the title (fixed):** Jamie reported "on the first
slide it says a few things - scene setting then reads out the title", and wants ONLY the title
read, nothing else. ROOT CAUSE, found by reading the narration-script builder (not guessed):
`cc-state.js`'s `_voEmitCard` (the per-card/per-section narration script builder, shared by both
the legacy whole-section audio and the newer per-card clips via `buildCardVoiceoverSegments`) has
a "7-card type" branch for scene-setting/hook-scenario cards (and five sibling types) that builds
a heading line as `_7headLabel + ': ' + cardHeading` - i.e. "Scene Setting: <the title>." - and
speaks that whole line first. The flow badge's on-screen label ("Scene Setting") was never meant
to be spoken, only shown visually (cc-card-slots.js renders it as a pill); narration glued it onto
the title anyway. FIXED: when a real heading exists, only the heading itself is spoken now; the
label-only fallback (for a card with no heading at all) is unchanged. Confirmed by reading the
single shared code path both narration systems funnel through, so this fixes it for both old
whole-section audio and the newer per-card clips without a second fix elsewhere.
**Not yet regenerated**: existing narration audio already synthesised under the old script still
says "Scene Setting: ..." until a teacher re-opens the slide and its voiceover text hash changes,
triggering regeneration (the existing schema/hash-based staleness check handles this automatically
- no manual regeneration needed, but it won't happen until that card's edit screen is next opened).

**Progress ring too thin (fixed):** Jamie's own instruction from v16.3.35 (22 Dec 2026) set every
ring/circle stroke to 1px. He flagged specifically the sidebar "topics complete" ring as now too
thin and asked for 2px. Rather than reverting the whole v16.3.35 rule (which also covers the
welcome-page ring and the mini step dots, neither of which he flagged this time), split the
sidebar progress ring (`.cc16-m-prog .cc16-ring-fg/.cc16-ring-bg`) out into its own 2px rule and
left the rest at 1px.

**Image not full height in student/teacher/admin view - investigated, NOT reproduced:** Jamie
reported the image on topic 1.2 slide 6 ("You Are Ready When You Can...") not reaching full
height, with a screenshot showing a gap between the image and the bottom bar. Live-measured
`.cc5-slide-image-container`, its `<img>`, and `.cc5-slide-content` on this EXACT slide/card, in
Student view, Teacher view (edit mode off) and Site Owner/admin view, at desktop width: all three
report identical heights for container/image/content (no gap) in every role checked. Considered and
ruled out: (a) a stale `cc16--text-heavy` class surviving a step change - checked the code path
(`textHeavy()` in cc-player-shell.js only runs on a fresh slide mount, not on every stepped-card
change within a topic, so this COULD explain a stale layout class in principle) but that class
either shows the image at full size or hides it completely (`display:none` in CSS) - it has no
partial-height state, so it does not match what the screenshot shows; (b) the new 16.3.83 image
entrance animation - ruled out because moodle.cbplugins.com is still running 16.3.80, which has no
such animation at all. Not yet checked: Teacher with Edit mode ON specifically (only edit mode OFF
was tested), and a narrower viewport than the one used here. Flagging as unreproduced rather than
guessing at a fix per the "no guessing" rule - will act the moment it is caught live again or on a
specific viewport/role Jamie can point to.

## 16.3.87 (2026-12-25)

**Welcome/Progress cards still too big after the 16.3.71 "halved" pass - root cause finally
found (not guessed): two entire stale rule blocks were silently overriding the halving fix.**
Jamie reported (12:57) the cards were still way too big despite the earlier halving work, and
that card spacing looked uneven. Live-measured on a real course (5 topics): hero 244px tall, "Your progress" side card 244px tall (not a coincidence - see
below), `.cc16-wl-h1` itself genuinely at 19px (the earlier font-size-only fix from 16.3.79/16.3.81
WAS live) - so the bug was never the title text, it was everything else around it.
Reading every rule touching these selectors (not just the first match) found:
1. `styles/player16.css` has an entire stale `/* 16.0.21 */`-dated block (grep `.cc16.cc16.cc16
   .cc16-wl-hero` etc, now ~line 12354 onward) that predates the 16.3.71 halving rewrite and was
   never removed. At 0,3,0 specificity it silently out-ranks 16.3.71's own hero/side rules (0,1,0)
   for EVERY property except the one (`.cc16-wl-h1` font-size) that 16.3.79 patched in-place at
   this same specificity level. Hero padding (24px 28px, not 16.3.71's 14px 18px) and side padding
   (24px uniform) were both still coming from this dead-but-winning block. This is the exact
   "duplicate escalating-specificity selector" pattern already logged repeatedly in this file
   (sections AE/259, AQ/292-294, AT/312-313, 330) - this time it was hitting the WHOLE layout,
   not one property, because only the title had ever been patched at this specificity before.
2. The progress RING itself (`.cc16-wl-ring`, 88px x 88px since 16.3.54) was never touched by any
   halving pass at all. Because `.cc16-wl-head`'s `align-items: stretch` forces the hero and
   side/progress columns to equal height, the 88px ring (plus its own card's padding) alone was
   tall enough to force BOTH cards to 244px regardless of how compact hero's own content was -
   fixing hero's padding alone would have done almost nothing visually until this was found.
3. `.cc16-wl-side` and its child `.cc16-wl-prog` were BOTH given their own border+shadow+padding
   (a 16.3.36/22 Dec rule treats `.cc16-wl-prog` as the "real" card per its own comment, but an
   earlier shared rule also kept `.cc16-wl-side` in the bordered-card list) - a card nested inside
   an identical card, each with its own padding. This is what read as "the distance between the
   cards breaking the padding rule of everything being even": Hero had one frame/one padding,
   Progress had two of each. Also found: the 24 Dec padding fix for `.cc16-wl-prog` claimed to
   match `.cc16-wl-cardbtn`'s padding but used 20px 22px when cardbtn's real value is 12px 14px -
   never actually matched, from the day it was written.
FIXED: hero/side padding restored to the 16.3.71 compact values at the winning specificity level;
ring shrunk 88px->64px desktop (52px mid/phone, was 72px); `.cc16-wl-side` dropped from the shared
bordered-card rule so only `.cc16-wl-prog` carries chrome, and its own padding corrected to
actually match cardbtn (12px 14px); `.cc16-wl-side`'s own padding zeroed (prog's padding is now
the only inner spacing). Re-measure after install: hero and side column height should now be
driven by their own (much smaller) content, not by the 88px ring.

**Topic grid never actually gave "5 across, N rows" - root cause found, not guessed.** Jamie asked
for a 5-column grid that wraps into 2-3 rows depending on topic count; `.cc16-wl-grid` instead used
`grid-template-columns: repeat(auto-fill, minmax(200px, 1fr))`, which fits however many 200px+
tracks the current viewport allows, not a fixed count - measured live at 1920px wide it produced
7 columns, squeezing all 5 of this course's topics into one single row stretched across the full
page width; an 8-topic course would have put 7 in row one and 1 alone in row two, never 5+3.
FIXED: `repeat(5, minmax(0,1fr))` on desktop, stepped down to 3 columns at `--mid` and 2 at
`--phone` (previously also auto-fill at those sizes) - topics now wrap into rows of a fixed count
at every width instead of reflowing to fill whatever space is available. Also normalised one
spacing value (`.cc16-wl-grid`'s gap, 14px, and `.cc16-wl-cardbtn`'s horizontal padding, also 14px)
to 16px - the only two values in this entire card group that didn't fit the 4/8 spacing scale
every other value here uses (8/12/16/20/24), a likely second contributor to the "not even" look.

**Old-course knowledge-check regeneration silently skipping already-saved settings - found a more
severe bug than previously logged, and fixed it.** Bible section AY had flagged this only as "no
prompt to add activities to a legacy course". Tracing the actual call chain
(`loadManifest(regenerateFailedOnly=true)` -> `triggerFailedRegeneration` -> `runActivitiesThenLock`
in `amd/src/builder.js`) found something worse: `runActivitiesThenLock()` gated the whole AI
activities-generation step on the module-level `kcCfg` variable, which is ONLY ever populated by
`loadActivitiesSettings()` - and that function is ONLY ever called from the step-2-to-3 wizard
transition. The automatic "reopen an old course to regenerate a failed slide" path never goes
through that wizard, so `kcCfg` was still its initial `null` every time - meaning a teacher who HAD
already turned activities on and saved settings for a course got NONE generated whenever that
course was reopened via this path, silently, every time, not just missing a UI prompt.
FIXED: `extras_teacher_get.php`'s webservice response now also returns a `configured` boolean
(`!empty($cc->kcconfig)` - whether this course has ever had activity settings explicitly saved, as
distinct from `store::config()`'s result, which always looks the same whether a teacher chose
those values or the course simply predates the feature). `runActivitiesThenLock()` now always
fetches this fresh config itself instead of trusting the possibly-stale/null `kcCfg`, so activities
generation correctly runs for any course with saved settings even on this silent reopen path. A
plain reopen of an already-built course (not regenerating anything) picks up the same flag via a
new `refreshKcConfiguredFlag()` call before `renderLocked()`. When `configured` is false (a genuine
legacy course that never had activities settings saved at all, not one where a teacher chose "off"),
`renderLocked()` now shows a one-time banner offering to add knowledge checks, linking to
`checks.php?id=<cmid>` - it stops appearing on its own the moment a teacher ever saves activity
settings for that course (kcconfig stops being empty), so there's no separate dismiss state to track.

## 16.3.88 (2026-12-25) - release-packaging gate could never pass (unrelated pre-existing test bug, found while verifying the 16.3.87 zip)

SYMPTOM: `tools/package.sh` (the script that builds `mod_contentcreator_v<release>.zip` and then
re-verifies the suite *from inside the built zip*, on purpose, because the working tree passing
proves nothing about what actually got shipped) failed every time at its own verification step,
with `FAIL  JS suites do not pass inside the zip` - even though `npm test` passed cleanly in the
working tree immediately beforehand. No release ZIP had been producible this way for some time;
this was only discovered now because today's investigation (Jamie: "have you checked the latest
compiled zip file for stale files?") was the first time this script had actually been run to
completion in a while, rather than assuming the working-tree test pass was sufficient.

ROOT CAUSE (confirmed by extracting the zip and running the failing test directly, not guessed):
`tests/js/test-legacy-course-player-fixes.js` declares `JSDOM`/`jqueryFactory` behind a
`try { require(...) } catch { console.log('SKIP...') }` guard at the top (so the suite can run in
an environment without `node_modules`, which the release zip deliberately ships without - the
package script itself asserts `node_modules` is absent, `[ ! -d node_modules ]`). Two blocks further
down in the same file (`pauseDom`/`$pauseDom`/pause-navigation checks around old line 179, and
`syncDom`/`$syncDom`/per-card-voiceover-sync checks around old line 436) called `new JSDOM(...)`
and `jqueryFactory(...)` directly, with no `if (JSDOM && jqueryFactory)` guard - unlike the two
properly-guarded DOM blocks earlier in the same file. Inside the working tree (`node_modules`
present) this always succeeded, so it was never caught by ordinary `npm test` runs; only when
actually run from inside the zip (no `node_modules`) did it throw `TypeError: JSDOM is not a
constructor` and fail the suite. This is a pure pre-existing test-infrastructure bug, unrelated to
any UI/behaviour change from today or any other release - it has nothing to do with the plugin
code the zip ships, only with how one of its own tests checks itself.
FIXED: wrapped both unguarded blocks in the same `if (JSDOM && jqueryFactory) { ... } else {
console.log('SKIP: ...') }` pattern already used by the two guarded blocks earlier in the file.
Verified both ways: full suite still 31/31 (51/51 within this one file) with `node_modules`
present, and the previously-crashing checks now print a clean SKIP line and the suite still passes
(38/38 within this file) with `node_modules` temporarily moved aside to simulate the zip's actual
environment. `bash tools/package.sh` now builds and self-verifies `mod_contentcreator_v16.3.88.zip`
successfully end to end for the first time.
GOTCHA FOR NEXT TIME: `npm test`/`node tests/js/run-all.js` passing in the working tree is NOT
proof a release will package cleanly - only `tools/package.sh`'s own from-inside-the-zip
re-verification step is, because it is the only thing that actually runs without `node_modules`.
Run `bash tools/package.sh` (not just `npm test`) as the real pre-release gate from now on; add it
to the end of the standard release checklist above the version-bump/commit/push step.

## 16.4.0 (25 Dec 2026): knowledge check after each PC, old activities converted

- Knowledge checks run after each PC page (`checkId` = `<topicid>::<pc>` in `cc-player-shell.js` `items()`), plus a topic-level leftover check (`checkId` = topic id) and the final check (`__final__`). "Topic" in code and on the Knowledge checks page means the manifest topic (the Element); in the player each PC page is labelled "TOPIC n OF m".
- Max 20 questions per PC comes from `store::MAXPER`, sent to the builder and checks page as `maxper`. Do not hard-code it in JS again (it was stuck at 5 in `cc-checks-admin.js`).
- Generation is batched 10 slots per request under the same `kc_<topicid>` billing key, so the 3 free questions per topic and the per-question price are unchanged (the server counts grants across all requests).
- Flip cards (`flip_cards`) is the 21st type: 1 point per card opened, finished only when all are open.
- `classes/local/kc/legacy.php` converts the old 3-part activity (quiz / Flip & Learn / Category Sort) to approved KC questions on upgrade (db step 2026122513) and on view. Its Flip and Sort harvest is a PHP port of player5.js (caps 9 / 6, seeded shuffle). `tests/php/legacy-parity.php` (run by `tests/js/test-legacy-conversion-parity.js`) proves it against a real Harbourline page; if player5's harvest ever changes, update both, and recapture the fixture.
- `legacy::revert()` deletes only the converted copies and re-enables the old activity. Known gap: a teacher re-enabling old activities in the builder after conversion would show both.
- Build (root-caused 25 Dec 2026): CI's moodle-plugin-ci also runs `npm install` in the plugin folder, and Moodle's Grunt babel step resolves `@babel/preset-env` and the `browserslist` targets from the plugin (plugin package.json: preset-env 7.29.x, "> 0.5%, last 2 versions, Firefox ESR, not dead"). So build inside a Moodle 4.5 checkout (`npm install` there, no shrinkwrap) WITH the plugin's own `npm ci` done in `mod/contentcreator`. Without the plugin's node_modules the build falls back to Moodle's preset 7.16 and targets, and every module using `?.` (builder, player5, manifest.builder...) comes out different and CI says 'File is stale'. Check: a full rebuild must leave every untouched module byte-identical to the committed one.

### 16.4.0 feedback rules (Jamie, 25 Dec 2026)
- No placeholder before an answer: `.cc16-q-fb:empty` keeps its grid column (nothing moves) but draws nothing. The
  feedback slides in (`cc16-fb-in`) once marked. Same for the old quiz's `.cc16-fb` panel.
- The reason for the learner's own answer shows on the right (`showFeedback` copies the picked option's
  `.cc16-q-outcome` when the question has no feedback of its own, and `.cc16-q-why-moved` hides the in-answer copy on
  desktop). The narration text and its clip key are deliberately unchanged, so no clip is re-recorded (credits).
- Wrong is amber everywhere (KC alert, KC option, old quiz heading). Red is for destructive actions only.
- Browser console on moodle.cbplugins.com shows "isCameraAllowed has already been declared" on core modules: not from
  this plugin (no page script declares it; it is injected at line 0 of every module, likely a browser extension).

## 16.4.3 - 16.4.11 (25 Dec 2026): pictures per text card, landscape, Next/Back narration

- **Per-text-card pictures**: `CcCardSlots.textParts(card)` is the single list of a slide's text cards (scene parts,
  mental-model steps, concept insights, or content beats) in screen order. Pictures live in `card.partImages[i]`.
  The shell maps the step being read (`.cc5-scene-part, .cc5-concept-insight, .cc5-insight-chip` index in the active
  card) to that picture (`partNow`, `cardPicture()`).
- **Landscape**: the lms-labs.com picture service accepts only `16:9` and `2:3` (3:2 returns "Invalid request
  parameters"). New pictures carry `wide: true`. `picShape()` sets `cc16--pic-wide` and a blurred copy
  (`--cc16-pic-bg`); `picFit()` widens the column from the picture's own ratio down until the slide's text (hidden
  cards included) fits above the fold, keeping 480px of text column.
- **Billing**: the server charges 0 for the first image per (client, subtopicKey, assetRef), 5 for repeats
  (server/contentCreatorBilling.ts). The backfill always sends `legacyFirstImageBillingKey(section)` and a ref
  `<sec>-c<k>[-b][-p<n>]-l<one-time tag>` so a retry (page closed mid-picture, two tabs/teachers) is never charged.
  Before the tag, 7 of 33 measured pictures were charged as repeats.
- **Backfill load**: one picture at a time with 3s between. Three at once made moodle.cbplugins.com return 503 for
  learners' voice clips.
- **Next flip root cause** (one-clip topics): seekProseNarrationToCard leaves `lastSeg` one before the target; any
  `play` event then ran `mark(lastSeg)` and revealed the previous card (slide flipped new, old, new). Both the
  Next-handler resume and the seek now set `skipPlayMark`; the topic clip is paused, never rewound, on navigation.
  Measure with a subCards scope-change counter: one Next = one new scope.
- **Shell redraw**: a MutationObserver on the screen calls `queueSync()` on every class change; every step in sync()
  must stay idempotent (keyed guards in enterEffect/subCards/cardPicture).
- **Test trap**: wrapping `HTMLMediaElement.prototype.play` twice in the page recursed and broke playback; use
  `ajaxComplete` hooks and the on-screen clock instead.

## 16.4.12 - 16.4.18 learnings (25 Dec 2026)
- Pictures are square (1:1, 1024x1024, gpt image quality "high" on lms-labs.com) in a column `min(100cqh, 50cqw)`,
  `object-fit: cover`, centred. picShape/picFit are no-ops. No backdrop-filter anywhere in the player
  (any blur left on a course page is format_aicourse's `aicourse-*` elements, not ours).
- Pictures are drawn by the cron adhoc task `\mod_contentcreator\task\redraw_pictures` (classes/local/pictures.php), one at a
  time, ~30s each, 240s budget per run, then requeues itself (60s; 10 min after 3 failures). The task context does NOT
  load local_aiconfig: pictures::draw() require_once's local/aiconfig/lib.php (missing that = every run "0 drawn").
  Run one by hand: /admin/tool/task/run_adhoctasks.php?id=<id>; the output shows "picture not drawn: <reason>".
- One-clip topics: prepareVirtualCardClips must fetch pluginfile with credentials 'same-origin' (omit = login page =
  "could not split the section clip"). Cut points are also kept in _exactCuts so a topic already playing as one clip
  switches its slide boundaries to the real pauses (exactNarrationBounds / hasExactCuts).
- 16.4.13 deleted seekSharedClipToPeek by accident while editing the picture helpers next to it; bar Play threw and
  `_playBtnBusy` stayed true forever. tests/js/test-player-methods-defined.js now fails CI on any this.x()/self.x() call
  to a method that isn't defined. Never edit a range of methods without re-running it.
- Test-site tip: the Chrome extension's javascript_tool runs in an isolated world; to watch page audio, inject a
  <script> that wraps HTMLMediaElement.prototype.play and writes state to document.body.dataset.

## Card timing (16.4.25)
- Cards are timed by `alignCards` in cc-player-shell.js: breaks (title, sentence ends, colons = hard; commas = soft) are matched in order to pauses ≥0.2s in the decoded clip by a path search whose step cost compares the speech time between two pauses with the characters between two breaks at the clip's own speaking rate (chars / (span − pause time)).
- Why not linear char share: expectations drift several seconds late over a 50s slide (headings and titles are read slowly). Why not nearest/longest pause: commas and in-card paragraph pauses are often longer than card boundaries.
- Offline harness: /home/claude/audit/simalign.js (not in repo) with real pause lists from topic 1.5. Truth for 1.5 slide 1: 16.44 / 32.82 / 45.72.
- Auto-advance flash: subCards remembers the clip still playing when the slide built (`st.carried`) and ignores it until a new clip starts, else every card of the new slide showed for ~0.6s.

## Knowledge Check voice for learners (16.4.28)
- KC question and feedback narration goes through `generate_voiceover` (web service). Cache key is md5(text|voice|lang), site-wide. A cache miss is a paid call, and `ondemand::require_can_generate` blocks learners, so in a check no teacher had played through, learners heard nothing.
- Fix: `ondemand::is_activity_kc_text($cm, $text)` lets a learner's miss through only when sectionId starts `kcq`/`kcf` and every sentence (after a heading of up to three words such as "Correct.") is a whole sentence of this activity's approved `contentcreator_kcq.questionjson`, or a player question instruction string (`p16_q*`). Arbitrary text still returns errorgenerationstaffonly (tested live in student view).
- Testing trap: "View as student" in the Harbourline header means you are a learner for these calls.
- Testing trap: a background tab stops requestAnimationFrame, so slides do not render while audio carries on. The audit recorder overrides rAF/document.hidden in the page.

## 26 Dec 2026 (16.4.36 to 16.4.41)

- **Square reset scope.** player16.css has one blanket `.cc16.cc16 * { border-radius: 0 !important }`. Since 16.4.36 it is limited with `:not(:where(.cc16-layer *, .cc16-wl-host *, .cc16-act-shell *, .cc5-activity-in-view *, .cc5-slide-content[data-slide-type="activity"] *))`, so Knowledge Check screens, the welcome page and activity pages keep their own MDS radius. `:where()` keeps the rule at (0,2,0); don't change it to a plain `:not()` list, which raises specificity and starts beating rules it used to lose to. Structural parts (frame, bars, menu, lesson pictures) stay square.
- **Notification.confirm on current Moodle** shows its second button as "Cancel" but still runs the second callback. Never put a real action on that callback. The checks page now uses its own `.cc16-ask` dialog (on `<body>`; the `.cc16-ask` class is in the token rule so its buttons get the `--cc16-*` variables).
- **Same version = stale CSS.** The stylesheet URL is `?ver=<version>`; reinstalling a ZIP with an unchanged version leaves browsers on the old CSS. Always bump before handing a build over for testing.
- **Knowledge Check type planner** (checks page `plan()` and `cc-kc-generator.js`): `types[i % types.length]`. The old `(i * 7 + ...) % n` only reached a few types when 7, 14 or 21 were ticked. Guarded by tests/js/test-kc-type-spread.js.
- **Admin pages** (checks, glossary, insights): `.cc16-card` is 12px. Insights adds `.cc16-ins` on the root; the theme styles `.cc16-stat` with a white box, overridden under `.cc16-admin.cc16-ins`.
- **Entrance animations on the checks page** run once per page load (`_pvShown`, `_glShown`), because the page re-renders on every click.
- **Audit lessons (16.4.42–16.4.44):**
  - Moodle's drawer layout scrolls `#page`, not the window. Anything that must follow the frame (`pinBar`) listens with `document.addEventListener('scroll', …, {capture: true})`.
  - "Back" inside a topic is a *peek*: the player still treats the furthest card as current, so its own Play button plays that card. Use `playPeekCard()` (the card's own `data-vo-card` clip via `playPreparedCardNarration`). Next and Back both hand on listening through `continueIfListening()`.
  - Any change to which cards need pictures (`pictures::todo`) needs an upgrade step that queues existing courses, or they never get them.
  - Test narration with a probe on `HTMLMediaElement.prototype.play` installed **before** the first Play: the clips are `new Audio()` objects, not page elements.
  - Use `window.CC5Player.manifest` to read course data (e.g. `partImages`) from the browser console.

## 26 Dec 2026 (16.4.45 to 16.4.47): activity colour, Select the word, celebrations
- Colour tokens for questions live in player16.css as `--q-good` (#357a32), `--q-bad` (#ca3120), `--q-edge`, `--q-tint`; brand colour always comes from `--cc16-strong` (the site's theme), never a fixed hex.
- Swipe and category sort pick green/red from the label text (cc-questions.js, NEG/POS regex). Two groups where one is negative: the other is forced green (16.4.46). Otherwise groups get c0-c3 colours.
- Select the word: the learner payload carries `pick` (how many to select, never which). quality.php blocks `selectvague` (prompt says complete/fill/missing/blank) and warns `selectcount` (no count in the prompt). Older courses keep their bad prompts until Fix flagged or regenerate.
- Celebrations: `confetti(from, big)` in cc-player-shell.js; streak chip at 3 right first time; shower once per check when passed. Skipped in calm mode, reduced motion, or when celebrate is off.
- Risk matrix: the question body is only about 600px wide, so the grid must sit under the scales at full width (side by side gave it 293px and cut "Medium"/"Extreme").
- Testing types a course doesn't have: in the browser, swap `CC5Player.cc16Shell.extras.questions[0].question` for a learner-shaped payload (see question::for_learner) and call `openCheck` + `renderCheck`. Nothing is saved. Restore the original afterwards.
- 16.4.48: `question::close_enough` accepts one edit or one adjacent swap on answers of 6+ letters. `repair()` drops drag-word and dropdown distractors that repeat an answer (compared with `norm`). quality code `dropnochoice` blocks a dropdown gap with no wrong choices. Slider sets its value on change/pointerup/keyup too, not only input.
- 16.4.48: `local\voiceurl` stamps every `voiceoverUrl` with `?v=<contenthash 8>` in get_manifest and in the save-audio response. Cause: a web server served a cached 503 for voiceover_1.4.ogg while the file was fine (any query string got 200). Symptom in console: "could not split the section clip: http 503". Check with performance.getEntriesByType('resource') responseStatus.
- 16.4.48: results topic cards rotate tone (blue/green/purple/orange/cyan) by position, so colour never means pass/fail. Below-pass is the amber `.cc16-rs-tn--below` flag; p16_passmarkis names it. Don't reintroduce wording that ties pass/fail to a card colour.
- 16.4.49: glossary head grid is 44px/1fr/32px at every width, full form on row 2 (was 2 columns, truncating terms). Question editor fields have their own strings (fieldPrompt/Hint/Right/Wrong); approved-question action is S.unapprove. Glossary + KC system prompts ask for Australian spelling on en-AU.
- 16.4.49 Mapping: classes/local/mapping.php builds one structure for mapping.php (page), ?download=csv and ?download=pdf (TCPDF, client logo from the clientlogo file area else core_admin logo, theme brandcolor else #0f6cbf). Coverage comes from sections' pcNumber/pcMapping/mappings/coversMappings{pc,ke,pe,fs} and approved kcq pccodes; PC wording from context.selectedElement.performanceCriteria. KE/PE/FS/AC wording from lms-labs.com/api/tga/unit/{code} (cache mappingunit: 7 days ok, 15 min on failure). TGA was down over Christmas 2026 maintenance; the page degrades to codes.


## Picture editing (16.4.49)
- cc-player-shell `cardPicture()` records the picture on screen in `player.picTarget` = {sectionId, k, part, side}. k null = topic picture (`section.image`); part n = `card.partImages[n]`; side 'bad' = `card.imageBad`; else `card.image`.
- player5 picture buttons call `freezePicEdit()` when a dialog opens; `putPic()` writes uploads, gallery, community and generated pictures to that target. A card target is marked `square` and `chosen`; a removed card picture is stored as `{url:'', removed:true}`.
- `pictures::wide()` treats chosen/removed as done and `pictures::draw()` never draws over them, so the overnight redraw cannot replace a teacher's choice.
- Card redraws go through `generateCardImage(..., opts)` with the picture's own reference (`pic.ref`, stored on new pictures), so the picture service bills them as redraws. Pictures made before 16.4.49 have no ref: a stable `<section>-c<k>[-b][-p<n>]` reference is used.
- Step-card length: CC_FIELD_SPECS mental-model `steps[].detail` is 50-80 words (PD 55-90) since 16.4.49.

## 16.4.50-16.4.52 (2026-12-26) - review mode, auto-scroll, scroll cue, background pictures, picture word meanings
- Back = review (`state.review`): crossing back opens the previous slide on its last card, all cards shown, last part picture.
- Auto-scroll: `revealInView(el)` scrolls the text column (`.cc5-slide-body`, NOT the screen) so a new card/part is in view; skipped 4 s after a manual wheel/touch/key. It stamps `revealAt`.
- Scroll cue (`scrollCue`, `.cc16-more`): no label. Fade + 32px round accent button, shown only when content is below AND >900 ms after the last auto-scroll (so it appears only for: a card taller than the view, learner scrolled up, review mode). The button stops propagation: anything clickable over a card must, because a click on an active card falls to `replayCard()` and restarts that card's voice (Jamie read that as "the slide reset").
- Background pictures (`task\redraw_pictures`): status per activity on the plugin settings page; card title falls back to the slide title (empty-string titles on older courses); failed jobs are skipped, only service errors stop the run.
- `local\picture_words`: every picture request (ajax `generate_image`, BYOK, background task) gets industry word meanings appended to `requirements`. Beauty: "mask" = skincare mask, never PPE/face shield (one site got face shields). Add new industries/words to `table()`.

## 16.4.54-16.4.56 (2026-12-26) - export headings, bottom bar position
- Export PDF/text: the seven slide cards have no PROSE_HEADINGS entry, so the export printed the raw cardType ("mental-model"), and concept-explainer printed card.heading (a reference document name) as its heading. Export now uses the same slot labels as the player (sceneSetting, whatThisMeans, ...; policy route has its own), card.title under it, card.heading as a small line.
- Bottom bar (`pinBar`): the bar sits directly UNDER the frame (bottom = max(sticky footer, innerHeight - frame bottom - bar height)); it is pinned to the window only while the frame runs past it. 16.4.55 attached it to the frame's bottom edge instead and left a 57px empty strip in normal view - don't repeat that.
- Edit mode (`fit()` editing branch): frame height = band height - the frame's offset below the band top (measured from page top) - bar height, floor 520, so frame + bar fit the window under Moodle's activity header and edit controls.
- Measure all three after any change here: normal view, view-as student, Moodle Edit mode on: bar top == frame bottom, bar bottom <= window bottom.

## 16.4.57 (26 Dec 2026) - route tests
- Test every route, not just VET, after any player change.
- Topics & Text cards can be saved with no title/heading field (only paragraphs, keyTerms...). cc-card-slots names them from keyTerms[0], else the first sentence; the menu reads the same rendered heading. Never show noContentYet over a card that has paragraphs.
- Policy meta: gatherPolicyMeta() must not overwrite values with '' when the step-2 inputs are no longer in the DOM; it also runs on the 2->3 step change.
- extras_teacher_get 'configured' is true if kcconfig OR questions exist, otherwise new courses show the old-course KC prompt.
- Release desk: pushing a newer version to main makes a stalled older candidate fail Resume with release-downgrade-rejected. Discard it and release the newer commit.
- 16.4.58: when the pinned bar sits below the frame (16.4.56 behaviour), pinBar() sets .cc16--bar-below and --cc16-bar-below so the left menu extends down beside the bar (root overflow visible only in that state). Check the left-menu bottom matches the bar bottom in Edit mode, View as and normal view after any bar/fit change.
- 16.4.59: picture_words::CAMERA_RULE goes with EVERY picture request (any industry): props face the person using them, never the lens; documents that matter are shot over the shoulder. Older pictures keep their old framing until redrawn.
- Never write a client's name, site address or site initials in this file, CHANGELOG.md, comments or tests: they ship in the public repo and in every ZIP. Write "one site" or "a test site". 16.4.58 and 16.4.61 were released only to remove such names.
- 16.4.60: CAMERA_RULE also asks for even lighting to the edges (positive wording beats "no dramatic effects", which did not stop vignettes). The generateslideimage proxy route in ajax.php now runs picture_words::apply on its body (it previously sent no picture rules at all). Any new picture route must call picture_words::apply.
- Installing a release on a test site: after Install + Continue you MUST open /admin/index.php?cache=0&confirmrelease=1&confirmplugincheck=1 and finish the upgrade, or the files are new but the DB version (and the ?ver= on player16.css) stays old, so the browser keeps the old CSS. Check the Plugins page shows the new numeric version.
- Picture vignette (27 Dec 2026): black round "porthole" on square card pictures came from the lms-labs.com server sending the client logo to OpenAI images/edits at 1024x1024. Proven by A/B (logo on 0.01 corner/centre, logo off 1.67). The server now requests 1024x1536 for logo+1:1 and crops the square. Prompt wording alone did NOT fix it. To audit a course: download every cc-images URL from the manifest and score corner vs centre luminance (<0.55 = vignette). The browser cannot read the pixels (CORS), so do it from the shell.
- OpenAI sometimes rejects harmless pedicure/feet scenes as "sexual"; the server retries once with neutral clinical wording.


## Background picture redraw cost (16.4.62, 27 Dec 2026)
- Jamie saw ~$500 of OpenAI charges. lms-labs.com logs: 5,890 image requests 20-27 Dec (1,534 on 25 Dec, 3,039 on 26 Dec, 1,107 by 08:00 UTC on 27 Dec), 5,648 of them from moodle.cbplugins.com, 303 from Casey. Not a retry loop.
- Cause: the upgrade steps for 16.4.12, 16.4.13, 16.4.16 and 16.4.44 queued EVERY activity on the site for a full background redraw (redraw_pictures adhoc task), dormant test courses included. CB had ~35 activities queued, ~100 pictures each. On a client site this would redraw every course they own, at LMS Labs' cost.
- Fix: pictures::queue() and the task itself only work on activities a teacher opened or saved in the last 14 days (config 'teacheropens', ccid => time). New site setting 'bgpictures' (on by default) switches it off. The upgrade deletes the queued tasks.
- Rule: never queue site-wide paid work in an upgrade step. Tie it to a teacher actually opening the activity.
- A paid picture is still thrown away when the card's text changed while it was being drawn ('slide text changed while drawing'). That is rare, but worth tightening if the cost check shows it.
