# mod_contentcreator (AI Content Creator): plugin notes

## What it is
AI-generated Moodle course content with a full-space learner player ("cc16"). Used by clients GIE (elearn.gie.edu.au) and Yilabara. Never touch client sites without Jamie's say-so.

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
- 16.3.41: builder redirects to `checks.php?id=<cmid>&flow=1` after generation (flow banner in cc-checks-admin.js `flowHtml`); `msg()` now stores `this.flash` and `render()` draws it on every tab; `generate()` stays on the checks tab when no question was written. cc-player-shell `fit()` reclaims 8-72px of trailing page padding under the player (negative margin-bottom) because Moodle's hidden sticky footer still reserves ~64px. Unverified on the client theme; check on the test site and ask Jamie to confirm on the client site.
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
