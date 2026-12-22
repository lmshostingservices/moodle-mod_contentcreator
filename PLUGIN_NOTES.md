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

## Test
moodle.cbplugins.com: CC module cmid 1394 (`/mod/contentcreator/view.php?id=1394`), course id 10142. Check both views, the contents panel, console errors, and that the page rect is stable across scroll, resize, Next and drawer toggles.

## Release quirks
Release via the desk "Build from a pinned GitHub commit". CHANGELOG first heading format is `## x.y.z (YYYY-MM-DD)` and must match version.php. `.gitattributes` may only export-ignore /.github, /.gitattributes, /.gitignore.

## Before every release: Moodle's own checks
Build `amd/build` with Moodle's Grunt (Node 22, `npx grunt amd` from `mod/contentcreator/amd` inside a Moodle 5.3 checkout), not with `build.js`: Moodle Plugin CI rebuilds the files and fails with "File is stale" when they differ. Lang strings stay in alphabetical order. Wait for a green CI run before a Marketplace upload.
