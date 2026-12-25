// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// Moodle is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with Moodle.  If not, see <http://www.gnu.org/licenses/>.

/**
 * Content Creator v9.16 - AI Content Generator with Route-Aware Card Model
 * 
 * v9.16: Route-specific card layouts (VET/University/Workplace)
 * - VET (7 cards): performance-anchor, plain-english, action-breakdown, competence-standard, scenario-1, scenario-2, common-errors
 * - University (6 cards): concept-anchor, theoretical-framework, analytical-lens, ethics-considerations, case-study-1, case-study-2
 * - Workplace (6 cards): business-impact, action-framework, risk-card, policy-alignment, scenario-1, scenario-2
 * - Smart voiceover padding (no fluff filler, meaningful extras only)
 * - Repetition detection memory bank across topics (stops samey garbage)
 * - Debug Log Capture: window.ccDownloadDebugLogs() to download failed AI outputs
 * - Verb Ladder Reducer: stops "Check... Confirm... Review..." patterns
 * - Banned Phrase Replacer: REWRITE logic (not just replace) to remove robot language
 * - ALL local fixes applied BEFORE scoring (score repaired version, not raw AI)
 * 
 * @module     mod_contentcreator/generator
 * @package    mod_contentcreator
 * @copyright  2025 AI Grader
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
// v15.3.10: cc-icons added as a dependency so generation can drop icon names this
// plugin does not have, instead of passing them through to render as shields.
define(['mod_contentcreator/prompts', 'mod_contentcreator/cc-state', 'mod_contentcreator/card-quality', 'mod_contentcreator/cc-icons'], function(Prompts, CcState, CardQuality, CcIcons) {
    'use strict';

    // v8.3.7: Debug logging with version prefix
    // v12.86: Read from CcState so this file never goes stale again (was hardcoded).
    const CC_VERSION = CcState.CC_VERSION;
    // v9.77 PERF: Verbose logging disabled in production. Hundreds of console.log calls
    // per section per attempt (including JSON.stringify(context, null, 2)) block the JS
    // event loop during generation and inflate GC pressure. Set true only when debugging.
    // v15.2.1: was a hardcoded `false`, so turning diagnostics on required editing this line,
    // rebuilding the AMD bundles and cutting a release - which is why nobody ever did it, and
    // why the 4 Sep General outage was diagnosed by guesswork three times instead of by
    // reading what the server actually said.
    //
    // A support engineer can now switch it on in the browser console on the affected site:
    //
    //     localStorage.setItem('cc_debug', '1');   // then reload
    //     localStorage.removeItem('cc_debug');     // to turn it off
    //
    // Off by default, per viewer, never shared, and wrapped because a browser set to block
    // site data throws on access rather than returning null. The most important failure
    // diagnostics - the full server error response, the card shapes - do NOT depend on this
    // flag any more; this only adds the verbose per-step trace on top.
    const CC_VERBOSE_LOG = (function() {
        try {
            return window.localStorage && window.localStorage.getItem('cc_debug') === '1';
        } catch (e) {
            return false;
        }
    }());
    // All diagnostics route through the shared gated logger in cc-state.js  -  no raw console here.
    const ccLogger = CcState.createLogger(CC_VERBOSE_LOG);
    const ccLog = ccLogger.log;
    const ccWarn = ccLogger.warn;
    const ccError = ccLogger.error;
    // v9.77 PERF: ccDiag also gated on CC_VERBOSE_LOG  -  was always-on and fired 20+
    // times per section including expensive JSON.stringify(context, null, 2) calls.
    const ccDiag = (...args) => ccLog('[CC DIAG]', ...args);

    // v15: New authoring routes are vet | workplace | university | general | policy.
    // Legacy 'pd' remains readable but resolves through General for generation.
    //
    // FIX-CC-TOPICSTEXT-GENERATED-AS-GENERAL (v15.4.7): 'topicstext' NO LONGER FOLDS.
    //
    // Reported: "topics and text created the normal 7 cards - same as other routes? It's
    // supposed to be just sub headings and text, up to 10 cards."
    //
    // Exactly right, and the failure was here. Topics and Text was folded onto General
    // when the route was withdrawn from the mode picker. v15.3.11 RESTORED it as a
    // teacher-selectable route and un-folded the TEACHER-side normaliser
    // (ccNormaliseTeacherRoute in builder.js), whose comment spells out why:
    //
    //     "leaving the fold in place while restoring the card would let an author pick
    //      Topics and Text and silently generate a seven-card General pack - the same
    //      class of defect as the Policy route running as University."
    //
    // That is a description of this line. The generation-side normaliser was never
    // touched, so the prediction came true: buildFiveCardSystemPrompt received
    // mode:'general' and built GENERAL_SYSTEM_PROMPT, validateCards expected General's
    // seven fixed cards instead of the route's 3-10 content-driven range, and every
    // Topics-and-Text pack came back as hook-scenario / concept-explainer / mental-model
    // / applied-scenario / mistakes / competency-summary / decision-point - not one
    // subtopic card among them.
    //
    // The image route unfolds with it, which its own call site already asked for: the
    // note there records that the vendor has a dedicated 'topicstext' branch, verified
    // live, and that "the workaround is therefore removed so the correct branch is
    // actually reached" - but the workaround lived in THIS function, so the call site
    // went on sending 'general' and Topics-and-Text kept getting workplace imagery.
    //
    // 'pd' still folds, and correctly: it is genuinely off the mode picker, it has no
    // card order of its own, and ccNormaliseTeacherRoute folds it too. The two
    // normalisers now agree, which is the property that was missing.
    const ccNormaliseGenerationRoute = function(mode) {
        return (mode === 'pd') ? 'general' : (mode || 'general');
    };


    // v15: legislation packs are verified candidate context, not blanket course content.
    // Inject them only when the actual topic/source signals a compliance dimension. This
    // prevents generic WHS/privacy/EEO boilerplate from leaking into unrelated VET or
    // Workplace topics while keeping named legal references source-grounded.
    const ccLegislationRelevant = function(mode, context, topic) {
        if (mode !== 'vet' && mode !== 'workplace') return false;
        if (context?.forceLegislation === true) return true;
        const parts = [
            topic?.title, topic?.name, topic?.description, topic?.elementText, topic?.criterionText,
            topic?.knowledgeEvidence, topic?.performanceEvidence, topic?.assessmentConditions,
            context?.priorityContent, context?.pastedContent, context?.trainingType,
            context?.industryContext, context?.additionalInstructions
        ];
        const text = parts.map(function(v) {
            if (Array.isArray(v)) return v.join(' ');
            if (v && typeof v === 'object') {
                try { return JSON.stringify(v); } catch (e) { return ''; }
            }
            return v || '';
        }).join(' ').toLowerCase();
        if (!text.trim()) return false;
        return /\b(act|regulation|regulations|code of practice|standard|legislation|legal|law|statutory|compliance|licen[cs]e|duty|obligation|whs|ohs|safety|hazard|risk|incident|privacy|personal information|discrimination|harassment|equal opportunity|electrical|food safety|manual handling|hazardous|child safety|safeguarding)\b/.test(text);
    };

    // ===========================================================================
    // v7.9.65: DEBUG LOG CAPTURE SYSTEM (ChatGPT Approved)
    // Saves raw AI responses + issues so dev can download them for analysis
    // Usage: window.ccDownloadDebugLogs() in DevTools
    // ===========================================================================
    const CC_DEBUG_CAPTURE_ENABLED = true;
    const CC_DEBUG_MAX_ENTRIES = 30;
    let ccDebugLogBuffer = [];

    const pushDebugLogEntry = (entry) => {
        if (!CC_DEBUG_CAPTURE_ENABLED) return;
        ccDebugLogBuffer.unshift({
            capturedAt: new Date().toISOString(),
            ...entry
        });
        if (ccDebugLogBuffer.length > CC_DEBUG_MAX_ENTRIES) {
            ccDebugLogBuffer = ccDebugLogBuffer.slice(0, CC_DEBUG_MAX_ENTRIES);
        }
    };

    /**
     * v15.3.2: the floor contract this plugin's guards were written against.
     *
     * The server publishes its word floors and repair ceilings as a versioned contract
     * (GET /api/moodle/content-creator/contracts/floors/v1). tests/js/test-field-ranges.js
     * holds a hand-copied snapshot of it and fails the build when one of our ranges sits
     * under a floor or above a repair ceiling. A snapshot is only as good as its currency,
     * and nothing would have told us it had gone stale - the plugin would simply start
     * guarding against last month's numbers while production enforced this month's.
     *
     * So the version is logged on every generation and shouted about when it moves. The
     * cost of not having this was measured: floors changed under us on 4 Sep and the first
     * anyone knew was a route failing in production.
     */
    // v15.3.9: the server reported it is enforcing .3, so the guard tracks .3. The
    // VENDOR_FLOORS snapshot in tests/js/test-field-ranges.js was written from what the
    // vendor SAID it built, which is not the same as what it published - re-verify it
    // against a live GET /contracts/floors/v1 before trusting the suite.
    // v15.3.19: a LIST, for the same rollout reason the card contract became one. The
    // vendor built `2026-09-05.1` on 5 September - it carries the concept-explainer floors
    // for the five-key-point card - and it is on their development runtime, not published.
    // Accepting both means the guard stays quiet across the publish instead of shouting
    // for however long the window lasts. Drop `2026-09-04.3` once production serves the
    // newer one.
    // v15.4.0: the window closed. Production served 2026-09-05.1 when this was read from
    // the live endpoint on 5 September, so the older entry is gone - a window left open
    // after the rollout is a guard that no longer notices the next move.
    const CC_FLOOR_CONTRACT_VERSIONS = ['2026-09-05.1'];

    /**
     * v15.3.13: the CARD-COUNT contract this plugin's route table was written against.
     *
     * Until 5 Sep there was no such contract. The per-route card count lives on the
     * vendor's server as `ccExpectedCardCount`, we could not read it, and the only copy
     * on this side was a number hand-typed into a test file. That is not a theoretical
     * risk - it is the direct cause of the 4 September General outage, where the client
     * asked for seven cards against a server expecting six, failed its own count check on
     * every section, burned a billed repair each time, and shipped packs whose opening
     * scenario the pipeline had dropped.
     *
     * The vendor now publishes GET /api/moodle/content-creator/contracts/cards/v1,
     * carrying both the count AND the ordered card types per route - the ordering matters,
     * because a count alone would not have noticed that the missing card was
     * hook-scenario. Version 2026-09-04.1 says: vet 7, workplace 7, pd 7, university 7,
     * general 6, policy 6, topicstext 3-10. Every one of those now agrees with
     * CC_CARD_ORDER and getCardCountForMode in prompts.js, and tests/js/test-field-ranges.js
     * fails the build if they stop agreeing.
     *
     * As with the floor contract, the version is watched on every generation rather than
     * trusted, because a snapshot's only failure mode is going quietly out of date.
     *
     * v15.3.14: a LIST, not a single string, and the reason is a rollout window rather
     * than indecision. `2026-09-05.1` adds a per-route `decisionPointByRoute` map and
     * makes Topics/Text `keyTerms`/`goodItems`/`badItems` explicit. Both changes are
     * additive - the counts and orders are identical - so this client is correct against
     * either. Pinning the new one alone would shout "CONTRACT MOVED" on every generation
     * until the vendor publishes; pinning the old one alone would shout it forever after
     * they do. A guard that cries wolf during a planned rollout is a guard people learn to
     * ignore, which is how the floor contract moved unnoticed on 4 September.
     *
     * Drop the older entry once production serves the newer one.
     */
    // v15.3.19: `2026-09-05.3` added to the window BEFORE the vendor publishes it, which
    // is the whole point of having a window. It binds `questions`/`schemaVersion` to
    // decision-point, requires the v2 three-question shape on the fixed routes, requires
    // each card type's primary content array, and raises concept-explainer to five key
    // points. The first three are things this client already does or wants; the FIFTH is
    // not, and the client half of it is deliberately NOT in this release - see the note on
    // CC_EXPECTED_ITEMS in prompts.js. Accepting the version here only silences the
    // "contract moved" alarm during the rollout; it does not claim the client matches it.
    // v15.4.0: the window closed here too. Production now serves 2026-09-05.3 - verified
    // against the live endpoint before this line was changed, not taken from the release
    // note - and the client implements its five-key-point half as of this release.
    const CC_CARD_CONTRACT_VERSIONS = ['2026-09-05.3'];

    /**
     * v15.3.13: has THIS server been seen honouring Idempotency-Key?
     *
     * Set from the acknowledgement the vendor added on 5 Sep: /prompt/start returns
     * `idempotency: true` on every keyed path and `false` on the legacy unkeyed one.
     *
     * It gates one thing - whether an ABORTED submit may be retried. That retry is worth
     * having: since v15.3.7 the client fails the whole section instead, so a transient
     * network blip costs the author a section. But it is only safe against a server that
     * deduplicates, and against one that does not it reinstates v15.3.7's defect exactly -
     * a slow submit bought up to four times, because PHP is not bound by the browser's
     * abort and the vendor charges at submit.
     *
     * So the flag is earned, not assumed, and never from a version number: it flips only
     * when a real response on this page said so. The first section of a run establishes
     * it; every abort after that can recover. Deliberately module-level and one-way - a
     * server does not stop honouring keys mid-run, and a per-call variable would be false
     * on exactly the call that needs it.
     */
    let ccIdempotencyHonoured = false;

    /**
     * Report the server's own quality verdict on a successful generation.
     *
     * @param {Object} data        The parsed server response.
     * @param {String} route       Route string sent with the request.
     * @param {String} contentType Content type sent with the request.
     * @return {Object|null} The server's verdict when it flagged one, else null.
     */
    /**
     * v15.3.13: watch the two vendor contracts, on EVERY response.
     *
     * Split out of ccQuality because ccQuality is only reached after the
     * `if (!data.success)` throw - and a card-count contract that has moved under us
     * manifests precisely as success:false ("all providers exhausted", "Expected N cards,
     * got M"). The detector was running only on the path where the symptom is absent.
     *
     * Both warnings are cheap and idempotent, so calling this on the failure path as well
     * costs nothing and is the only way the card-count watch ever fires in anger.
     *
     * @param {Object} data        The parsed server response, successful or not.
     * @param {String} route       Route string sent with the request.
     */
    const ccWatchContracts = (data, route) => {
        try {
            const meta = (data && data.meta) || {};
            const seen = meta.floorContractVersion;
            if (seen && CC_FLOOR_CONTRACT_VERSIONS.indexOf(seen) === -1) {
                ccWarn('[CC] FLOOR CONTRACT MOVED: the server is enforcing ' + seen
                    + ' but this plugin\'s guards were written against '
                    + CC_FLOOR_CONTRACT_VERSIONS.join(' or ')
                    + '. Re-read GET /contracts/floors/v1 and update VENDOR_FLOORS in '
                    + 'tests/js/test-field-ranges.js before trusting them.');
            }
            // v15.3.13: the same watch on the card-count contract. This is the one whose
            // absence cost a live outage, so it gets the same treatment and the same
            // instruction: re-read the contract, then move the snapshot - never the other
            // way round.
            const seenCards = meta.cardsContractVersion || meta.cardContractVersion;
            if (seenCards && CC_CARD_CONTRACT_VERSIONS.indexOf(seenCards) === -1) {
                ccWarn('[CC] CARD-COUNT CONTRACT MOVED: the server is publishing ' + seenCards
                    + ' but this plugin\'s route table was written against '
                    + CC_CARD_CONTRACT_VERSIONS.join(' or ')
                    + '. Re-read GET /contracts/cards/v1 and update CC_CARD_ORDER and '
                    + 'getCardCountForMode in prompts.js - plus VENDOR_CARD_COUNTS in '
                    + 'tests/js/test-field-ranges.js - BEFORE the next generation run. A count '
                    + 'this plugin disagrees with fails on every section and is billed on '
                    + 'every section.');
                pushDebugLogEntry({
                    type: 'CARD_CONTRACT_MOVED',
                    route: route,
                    serverVersion: seenCards,
                    clientVersion: CC_CARD_CONTRACT_VERSIONS.join(',')
                });
            }
        } catch (e) {
            // A malformed meta must never take down a generation.
        }
    };

    const ccQuality = (data, route, contentType) => {
        try {
            const meta = (data && data.meta) || {};
            // Recorded on the verdict below so a section flagged for review carries the
            // floor version it was judged against. The WARNING for a moved contract lives
            // in ccWatchContracts, which also runs on the failure path.
            const seen = meta.floorContractVersion;
            ccWatchContracts(data, route);
            const warned = !!data.warning || meta.qualityStatus === 'warning';
            if (!warned) { return null; }
            const under = meta.underFloorFields || [];
            const banned = meta.finalBannedWords || [];
            ccWarn('[CC] SERVER RETURNED CONTENT THAT NEEDS TEACHER REVIEW (route=' + route
                + ', type=' + contentType + '). ' + (data.warning || '')
                + (under.length ? ' Still under floor: ' + under.join(', ') + '.' : '')
                + (banned.length ? ' Banned wording remaining: ' + banned.join(', ') + '.' : ''));
            pushDebugLogEntry({
                type: 'AJAX_QUALITY_WARNING',
                contentType: contentType,
                route: route,
                warning: data.warning || '',
                qualityStatus: meta.qualityStatus || '',
                underFloorFields: under,
                finalBannedWords: banned,
                floorContractVersion: seen || ''
            });
            // v15.3.9 FIX-CC-SERVER-VERDICT-DISCARDED: hand the verdict back.
            //
            // This function used to return void, and nothing else in the plugin read
            // `underFloorFields` or `qualityStatus` - so the server said, in as many
            // words, "this content needs teacher review, here are the exact fields I
            // could not fix", and the only place that landed was a console line no
            // teacher opens.
            //
            // The comment at the call site claimed fieldIssues() covers this anyway
            // because it measures the same fields. Tested: it does not. A short
            // `standardItems[].benefit` produces "standard benefit 1: 4 words, needs
            // 14-22", which matches no CC_REPAIRABLE and no CC_REVIEW_ONLY pattern -
            // deliberately, because pure length shortfall is capped server-side and
            // flagging it would flag every section forever. So needsReview stayed
            // undefined and the section never appeared in "N sections need attention".
            //
            // The server's verdict is a different and much stronger signal than our own
            // length measurement: it is the vendor saying it ran its repair passes and
            // could not resolve the problem. That is exactly the case a human should
            // see, and it is narrow enough not to flag everything.
            return {
                route: route,
                contentType: contentType,
                warning: String(data.warning || ''),
                qualityStatus: String(meta.qualityStatus || ''),
                underFloorFields: under,
                finalBannedWords: banned,
                floorContractVersion: seen || ''
            };
        } catch (e) {
            // Diagnostics must never be the thing that breaks a generation.
            ccWarn('[CC] could not read the server quality metadata: ' + (e && e.message ? e.message : e));
        }
        return null;
    };

    const downloadDebugLogs = (filename = null) => {
        if (!CC_DEBUG_CAPTURE_ENABLED) return;
        const safeName = filename || `cc_debug_logs_${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
        const blob = new Blob([JSON.stringify(ccDebugLogBuffer, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = safeName;
        var dlRoot = document.getElementById('contentcreator-app') || document.body;
        dlRoot.appendChild(a);
        a.click();
        setTimeout(() => {
            if (a.parentNode) a.parentNode.removeChild(a);
            URL.revokeObjectURL(url);
        }, 250);
    };

    // Expose debug functions to window for DevTools access
    window.ccDownloadDebugLogs = downloadDebugLogs;
    window.ccGetDebugLogs = () => ccDebugLogBuffer;
    window.ccClearDebugLogs = () => { ccDebugLogBuffer = []; };

    // ===========================================================================
    // v7.9.65: BANNED PHRASE REPLACER (ChatGPT Approved)
    // REWRITE logic - triggers full sentence rewrite, not just word swap
    // Removes "it is important to", "to ensure", "highlights the importance of"
    //
    // v13.98.2: FIFTEEN RULES REMOVED.
    //
    // This table is a blind find-and-replace run over every generated string, and it
    // was the plugin's own contribution to the artefact class v13.98 set out to stop.
    // "ensuring" -> "making sure" produced the "makes sure" family; "critical" ->
    // "important" deleted a word that means something; "holistic" -> "complete" gave
    // "this complete approach"; "landscape" -> "environment" turned landscape painting
    // into environment painting on the Topics-and-Text route (recorded in the v13.95.8
    // audit and never fixed here).
    //
    // v13.98 rewrote BANNED_WORDS in prompts.js - the list the MODEL is shown - but
    // left this table, which is what actually rewrites the text. Fixing one without the
    // other fixes nothing. What remains below is the set that is both a genuine LLM
    // tell and grammatical in every position it can match.
    //
    // NOTE: "in total" does NOT come from here, and never did. It appears nowhere in
    // this plugin. See the v13.98.2 finding on the vendor's rewrite passes.
    // ===========================================================================
    const BANNED_PHRASE_RULES = [
        { pattern: /\bthis section covers\b/gi, replace: "This section shows you" },
        { pattern: /\bthis section explains\b/gi, replace: "This section shows you" },
        { pattern: /\bit is important to\b/gi, replace: "You need to" },
        { pattern: /\bhighlights the importance of\b/gi, replace: "shows why it matters to" },
        { pattern: /\bemphasizes the importance of\b/gi, replace: "shows why it matters to" },
        // v13.77 FIX-GRAMMAR-SO-YOU: these were blanket swaps that only read correctly
        // when a subject and verb followed. "to ensure accuracy" became "so you accuracy",
        // "to ensure they feel heard" became "so you they feel heard". The corruption ran
        // through every card, and the "so you <adjective>" repair rules further down in
        // builder.js and cc-state.js were band-aids over this rule rather than a fix.
        // Each replacement below is grammatical in every position it can match.
        { pattern: /\bto ensure that\b/gi, replace: "to make sure" },
        // Only rewrite to "so <subject>" when a subject actually follows.
        {
            pattern: /\bto ensure\s+(?=(?:you|they|we|it|he|she|everyone|no one|nobody|staff|workers|operators|customers|students|learners|the team)\b)/gi,
            replace: "so "
        },
        // Any remaining "to ensure" is followed by a noun phrase, where "so you" is
        // ungrammatical. "to keep" reads plainly and is always correct there.
        { pattern: /\bto ensure\b/gi, replace: "to keep" },
        { pattern: /\bin order to\b/gi, replace: "so you can" },
        { pattern: /\bso that you can\b/gi, replace: "so you can" },
        // "to prevent accidents" -> "to stop accidents"; "to prevent you falling" -> "to stop
        // you falling". Grammatical with both nouns and clauses, unlike "so you don't".
        { pattern: /\bto prevent\b/gi, replace: "to stop" },
        // "avoid" and "reduce" are already plain English; the old swaps broke noun phrases
        // ("to avoid delays" -> "so you don't delays"). Only the formal variants are changed.
        { pattern: /\bto minimise\b/gi, replace: "to cut down" },
        { pattern: /\bto minimize\b/gi, replace: "to cut down" },
        { pattern: /\bfor your safety and the safety of others\b/gi, replace: "so no one gets hurt" },
        { pattern: /\bensure compliance\b/gi, replace: "stay within site rules" },
        { pattern: /\bensure that\b/gi, replace: "make sure" },
        { pattern: /\bin accordance with\b/gi, replace: "following" },
        { pattern: /\bpursuant to\b/gi, replace: "under" },
        { pattern: /\bmaintain compliance\b/gi, replace: "stay compliant" },
        { pattern: /\bdelve\b/gi, replace: "look at" },
        { pattern: /\bdive into\b/gi, replace: "look at" },
        { pattern: /\bunpack\b/gi, replace: "explain" },
        { pattern: /\bleverage\b/gi, replace: "use" },
        { pattern: /\butilize\b/gi, replace: "use" },
        { pattern: /\butilise\b/gi, replace: "use" },
        { pattern: /\bsynergy\b/gi, replace: "cooperation" },
        { pattern: /\btapestry\b/gi, replace: "mix" , academicSafe: true},
        { pattern: /\bcutting-edge\b/gi, replace: "modern" },
        { pattern: /\bgame-changer\b/gi, replace: "improvement" },
        { pattern: /\bstreamline\b/gi, replace: "simplify" },
        { pattern: /\bstakeholder engagement\b/gi, replace: "working with people involved" },
        { pattern: /\bbest practice\b/gi, replace: "proven method" },
        { pattern: /\bbest practices\b/gi, replace: "proven methods" },
        { pattern: /\bin today's workplace\b/gi, replace: "at work" },
        { pattern: /\bin today's\b/gi, replace: "in current" },
        { pattern: /\bin the modern workplace\b/gi, replace: "at work" },
        { pattern: /\bkey considerations\b/gi, replace: "main points" },
        { pattern: /\bcomply with standards\b/gi, replace: "follow site rules" },
        { pattern: /\bfollow procedures appropriately\b/gi, replace: "follow the correct steps" },
        { pattern: /\bensure safety at all times\b/gi, replace: "keep the area safe" },
        { pattern: /\bfor safety purposes\b/gi, replace: "to stay safe" },
        { pattern: /\bensure everyone returns home safely\b/gi, replace: "so no one gets hurt" }
    ];

    const stripBannedPhrases = (text, isAcademicMode = false) => {
        if (!text || typeof text !== 'string') return text;
        let result = text;
        for (const rule of BANNED_PHRASE_RULES) {
            if (isAcademicMode && rule.academicSafe) continue;
            result = result.replace(rule.pattern, rule.replace);
        }
        return result;
    };

    const deepCleanBannedPhrases = (obj, isAcademicMode = false) => {
        if (!obj) return obj;
        if (typeof obj === 'string') return stripBannedPhrases(obj, isAcademicMode);
        if (Array.isArray(obj)) return obj.map(item => deepCleanBannedPhrases(item, isAcademicMode));
        if (typeof obj === 'object') {
            const cleaned = {};
            for (const [key, value] of Object.entries(obj)) {
                cleaned[key] = deepCleanBannedPhrases(value, isAcademicMode);
            }
            return cleaned;
        }
        return obj;
    };

    // ===========================================================================
    // v7.9.65: VERB LADDER REDUCER (ChatGPT Approved)
    // Stops repeated starting verbs like "Check... Confirm... Review..."
    // Forces variety: minimum 4 unique starting verbs in 5 requirements
    // ===========================================================================
    const TEMPLATE_VERBS = new Set([
        'read', 'ask', 'check', 'inspect', 'confirm', 'verify', 'review', 'ensure',
        'obtain', 'interpret', 'examine', 'monitor', 'clarify', 'follow', 'identify',
        'apply', 'access', 'use', 'complete', 'understand', 'learn', 'practice'
    ]);

    const VERB_ALTERNATIVES = {
        'check': ['cross-check', 'run through', 'verify', 'confirm', 'look over'],
        'confirm': ['lock in', 'nail down', 'finalise', 'verify', 'sign off on'],
        'review': ['go over', 'run through', 'scan', 'look back at', 'assess'],
        'verify': ['double-check', 'cross-check', 'confirm', 'validate', 'test'],
        'ensure': ['make sure', 'guarantee', 'lock in', 'confirm', 'secure'],
        'inspect': ['look over', 'scan', 'eyeball', 'examine', 'assess'],
        'read': ['scan', 'go through', 'look at', 'check out', 'review'],
        'ask': ['touch base with', 'check with', 'speak to', 'reach out to', 'talk to'],
        'follow': ['stick to', 'keep to', 'go by', 'adhere to', 'match'],
        'identify': ['spot', 'pick out', 'flag', 'recognise', 'locate'],
        'apply': ['use', 'put in place', 'action', 'carry out', 'implement'],
        'obtain': ['get', 'collect', 'grab', 'secure', 'pick up'],
        'access': ['open', 'get into', 'reach', 'pull up', 'locate'],
        'monitor': ['keep an eye on', 'watch', 'track', 'observe', 'check on'],
        'examine': ['look at', 'inspect', 'go over', 'scan', 'assess'],
        'interpret': ['understand', 'read', 'make sense of', 'decode', 'work out'],
        'clarify': ['clear up', 'sort out', 'confirm', 'check', 'double-check'],
        'use': ['apply', 'work with', 'operate', 'deploy', 'put to use'],
        'complete': ['finish', 'wrap up', 'finalise', 'get done', 'close out']
    };

    const normaliseFirstVerb = (text) => {
        if (!text || typeof text !== 'string') return { verb: null, rest: text };
        const words = text.trim().split(/\s+/);
        if (words.length === 0) return { verb: null, rest: text };
        const verb = words[0].toLowerCase().replace(/[.,;:!?]/g, '');
        return { verb, rest: words.slice(1).join(' ') };
    };

    const pickSwapVerb = (original, usedSet) => {
        const alts = VERB_ALTERNATIVES[original] || [];
        for (const alt of alts) {
            const altLower = alt.toLowerCase();
            if (!usedSet.has(altLower)) return alt;
        }
        return null;
    };

    const rewriteLeadingVerb = (text, newVerb) => {
        if (!text || typeof text !== 'string' || !newVerb) return text;
        const words = text.trim().split(/\s+/);
        if (words.length === 0) return text;
        const firstWord = words[0];
        const wasCapital = firstWord[0] === firstWord[0].toUpperCase();
        const newFirst = wasCapital ? newVerb.charAt(0).toUpperCase() + newVerb.slice(1) : newVerb;
        return [newFirst, ...words.slice(1)].join(' ');
    };

    const reduceVerbLadder = (items, minUnique = 4) => {
        if (!Array.isArray(items) || items.length < 3) return items;
        const newItems = [...items];
        const usedVerbs = new Set();
        for (let i = 0; i < newItems.length; i++) {
            const { verb } = normaliseFirstVerb(newItems[i]);
            if (!verb) continue;
            const verbLower = verb.toLowerCase();
            if (usedVerbs.has(verbLower) && TEMPLATE_VERBS.has(verbLower)) {
                const swap = pickSwapVerb(verbLower, usedVerbs);
                if (swap) {
                    newItems[i] = rewriteLeadingVerb(newItems[i], swap);
                    usedVerbs.add(swap.toLowerCase());
                } else {
                    usedVerbs.add(verbLower);
                }
            } else {
                usedVerbs.add(verbLower);
            }
        }
        return newItems;
    };

    // ===========================================================================
    // v7.9.65: VOICEOVER NORMALISER (ChatGPT Approved)
    // v8.3.9: padVoiceover DEPRECATED - normaliseAllVoiceovers now uses
    // padVoiceoverSmart + extractCardExtras to pad from card-specific content
    // instead of generic VOICEOVER_STARTERS filler phrases
    // ===========================================================================
    const VOICEOVER_LIMITS = {
        // v10.27 unified 7-card types
        'hook-scenario':       { min: 60, max: 110 },
        'concept-explainer':   { min: 60, max: 110 },
        'mental-model':        { min: 60, max: 110 },
        'applied-scenario':    { min: 60, max: 110 },
        'decision-point':      { min: 50, max: 100 },
        'mistakes':            { min: 50, max: 100 },
        'competency-summary':  { min: 40, max: 80 },
        // v13.92 topics-and-text prose cards. Each card is narrated on its own as the
        // learner reveals it, so these need real text - shorter than the 7-card routes
        // because the card itself is only 110-140 words.
        'overview':             { min: 55, max: 95 },
        'key-concepts':         { min: 55, max: 95 },
        'examples-application': { min: 55, max: 95 },
        'key-takeaways':        { min: 55, max: 95 },
        // v13.91 topics-and-text slots (legacy, still narratable in saved modules)
        'orientation':         { min: 55, max: 95 },
        'foundations':         { min: 55, max: 95 },
        'mechanism':           { min: 55, max: 95 },
        'in-practice':         { min: 55, max: 95 },
        'boundaries':          { min: 55, max: 95 },
        // legacy types (backward compat)
        'performance-anchor': { min: 40, max: 80 },
        'plain-english': { min: 60, max: 100 },
        'action-breakdown': { min: 80, max: 120 },
        'competence-standard': { min: 60, max: 100 },
        'scenario-1': { min: 60, max: 100 },
        'scenario-2': { min: 60, max: 100 },
        'common-errors': { min: 40, max: 80 },
        'concept-anchor': { min: 60, max: 100 },
        'theoretical-framework': { min: 80, max: 120 },
        'analytical-lens': { min: 60, max: 100 },
        'ethics-considerations': { min: 60, max: 100 },
        'case-study-1': { min: 60, max: 100 },
        'case-study-2': { min: 60, max: 100 },
        'business-impact': { min: 60, max: 100 },
        'action-framework': { min: 60, max: 100 },
        'risk-card': { min: 60, max: 100 },
        'policy-alignment': { min: 60, max: 100 },
        'skill-anchor': { min: 60, max: 100 },
        'core-framework': { min: 80, max: 120 },
        'application-guide': { min: 60, max: 100 },
        'common-pitfalls': { min: 60, max: 100 },
    };

    const VOICEOVER_STARTERS = {
        'performance-anchor': [
            "Here is the performance standard you need to meet.",
            "This is what competent performance looks like.",
            "Let's start with what you are expected to demonstrate."
        ],
        'plain-english': [
            "Here is the plain-English breakdown of this requirement.",
            "Let's make this requirement clear and practical.",
            "This is what the standard means in everyday terms."
        ],
        'action-breakdown': [
            "Here are the specific actions you need to take.",
            "Let's walk through each step in detail.",
            "This is the detailed breakdown of what to do."
        ],
        'competence-standard': [
            "This is the standard of competence expected.",
            "Here is how your performance will be measured.",
            "This defines what competent practice looks like."
        ],
        'scenario-1': [
            "Picture this situation in your workplace.",
            "Here is a real challenge you might face.",
            "This is how it plays out on the job."
        ],
        'scenario-2': [
            "Here is another situation to consider.",
            "Now consider this different scenario.",
            "This presents a variation on the challenge."
        ],
        'common-errors': [
            "These are the mistakes people commonly make.",
            "Watch out for these common pitfalls.",
            "Here is what to avoid in practice."
        ],
        'concept-anchor': [
            "Here is the foundational concept you need to understand.",
            "Let's ground this topic in its core idea.",
            "This is the key concept that underpins everything else."
        ],
        'theoretical-framework': [
            "Here is the theoretical framework for this topic.",
            "Let's examine the theory behind the practice.",
            "This is the academic foundation you need."
        ],
        'analytical-lens': [
            "Here is how to analyse this critically.",
            "Let's apply an analytical lens to this topic.",
            "This is the framework for deeper analysis."
        ],
        'ethics-considerations': [
            "Here are the ethical dimensions to consider.",
            "Let's examine the ethical implications.",
            "This raises important ethical questions."
        ],
        'case-study-1': [
            "Here is a case study to examine.",
            "Let's look at how this plays out in practice.",
            "This case illustrates the concept in action."
        ],
        'case-study-2': [
            "Here is another case to consider.",
            "Now examine this contrasting example.",
            "This case offers a different perspective."
        ],
        'business-impact': [
            "Here is the business impact of this topic.",
            "Let's look at why this matters to the organisation.",
            "This is how it affects business outcomes."
        ],
        'action-framework': [
            "Here is the action framework to follow.",
            "Let's walk through the practical steps.",
            "This is the structured approach to take."
        ],
        'risk-card': [
            "Here are the risks you need to manage.",
            "Let's examine the potential risks involved.",
            "This covers the key risk considerations."
        ],
        'policy-alignment': [
            "Here is how this aligns with policy.",
            "Let's connect this to organisational policy.",
            "This shows the policy requirements in context."
        ],
        'skill-anchor': [
            "Here is the skill you will be developing.",
            "This is the professional capability we are focusing on.",
            "Let's ground this in the skill you need to build."
        ],
        'core-framework': [
            "Here is the framework that guides this skill.",
            "Let's walk through the structured approach.",
            "This is the method that underpins effective practice."
        ],
        'application-guide': [
            "Here is how to apply this in your work.",
            "Let's look at practical application scenarios.",
            "This shows how to put the skill into practice."
        ],
        'common-pitfalls': [
            "Here are the common mistakes to watch for.",
            "Let's look at where professionals often go wrong.",
            "These are the pitfalls that can derail your progress."
        ],
        // v10.27 unified 7-card starters
        'hook-scenario': [
            "Here is a situation that happens in this kind of work.",
            "Picture this.",
            "This is the kind of moment where the right knowledge matters."
        ],
        'concept-explainer': [
            "What you just saw is a good example of why this matters.",
            "In that situation, there is something important to understand.",
            "Here is what that situation is really about."
        ],
        'mental-model': [
            "Here is how to handle situations like this.",
            "There is a clear way to think through this.",
            "Follow these steps and you will get it right."
        ],
        'applied-scenario': [
            "Later in the same job, the situation develops further.",
            "Back at the worksite, things move on.",
            "Continuing the story  -  here is what happens next."
        ],
        'decision-point': [
            "Now it is your turn.",
            "Based on what you have seen  -  what would you do?",
            "Here is the decision moment."
        ],
        'mistakes': [
            "Here is what goes wrong in situations like this.",
            "These are the mistakes people make in this kind of work.",
            "Watch out for these."
        ],
        'competency-summary': [
            "You are ready when you can do all of these.",
            "Here is what competent performance looks like.",
            "This is the standard."
        ]
    };

    const countWords = (str) => (str || '').trim().split(/\s+/).filter(w => w).length;

    // ===========================================================================
    // v7.9.66: SMART VOICEOVER PADDING (ChatGPT Approved - NO fluff filler)
    // Pads using meaningful extras only, no generic filler
    // ===========================================================================
    const padVoiceoverSmart = (text, minWords, maxWords, extras = [], cardType = '') => {
        let out = (text || '').trim();

        const safeAdd = (line) => {
            if (!line) return;
            if (out.toLowerCase().includes(line.toLowerCase())) return;
            out = `${out} ${line}`.replace(/\s+/g, ' ').trim();
        };

        extras.forEach(safeAdd);

        const typeStarters = (cardType && VOICEOVER_STARTERS[cardType]) ? VOICEOVER_STARTERS[cardType] : [];
        const genericFallback = [
            "Make sure you understand each point before moving on, because skipping details leads to gaps in your knowledge.",
            "If anything is unclear, take time to review it now rather than building on an incomplete understanding.",
            "Consider how this content connects to what you have already learned and what comes next."
        ];
        const fallback = typeStarters.length ? typeStarters : genericFallback;

        let i = 0;
        while (countWords(out) < minWords && i < fallback.length) {
            safeAdd(fallback[i++]);
        }

        const words = out.split(/\s+/);
        if (words.length > maxWords) {
            out = words.slice(0, maxWords).join(' ').trim();
        }
        return out;
    };

    // ===========================================================================
    // v7.9.66: REPETITION DETECTION MEMORY BANK (ChatGPT Approved)
    // Prevents samey scenarios across topics within a session
    // ===========================================================================
    // v8.4.53: extractCardExtras DEPRECATED - returns empty array.
    // buildFullVoiceoverText in player5.js reads ALL visible structured fields
    // (requirements, description, contrast pairs, terms, accent cards, scenario
    // fields) directly from the section data. Baking extras into voiceoverText
    // caused: (1) duplicate reading, (2) non-displayed content being narrated
    // (e.g. keyFacts), and (3) voiceover/display mismatches on overview cards.
    const extractCardExtras = () => {
        return [];
    };

    // v10.44 FIX-VO-7CARD: 7-card types must NOT have voiceoverText padded with fallback starters.
    // buildFullVoiceoverText() in player5.js reads structural fields (sceneParts, conceptInsights,
    // steps, items, goodItems/badItems) for these types  -  it never uses card.voiceoverText.
    // Padding it with generic filler causes the fallback text to be promoted to section.voiceoverText
    // and narrated as Card 1's voiceover instead of the actual displayed content.
    // v10.46: Extended to include University 6-card route types.
    // These must also NOT be padded with generic starters  -  player5.js reads their
    // structural fields directly (conceptDefinition, frameworks, cognitiveConsiderations,
    // considerations, context, keyInsight, criticalReflection, analysisPrompts).
    // Padding voiceoverText with filler caused it to be promoted to section.voiceoverText
    // and narrated as card-0's content instead of the actual displayed fields.
    const _7CARD_TYPES_SET = new Set([
        'hook-scenario','concept-explainer','mental-model',
        'applied-scenario','mistakes','competency-summary','decision-point',
        'concept-anchor','theoretical-framework','analytical-lens',
        'ethics-considerations','case-study-1','case-study-2',
        // v13.92: Topics-and-Text. cc-state.buildVoiceoverText() reads the paragraphs
        // verbatim for these, so voiceoverText must stay empty - padding it with
        // generic filler would be narrated on any path that falls back to it.
        'overview','key-concepts','examples-application','key-takeaways',
        'orientation','foundations','mechanism','in-practice','boundaries'
    ]);

    const normaliseAllVoiceovers = (cards) => {
        if (!Array.isArray(cards)) return cards;
        for (const card of cards) {
            if (!card || typeof card !== 'object') continue;
            // v10.44a FIX-VO-7CARD: For 7-card types, NEVER pad with fallback starters.
            // player5.js buildFullVoiceoverText reads structural display fields for narration.
            // If card.voiceoverText is already set (explicitly written VOICEOVER: field from
            // the text-label prompt format), preserve it verbatim  -  player5.js will use it as
            // the narration script when structural fields yield no content (e.g. hook-scenario
            // with CONTENT: label instead of PART N TITLE/TEXT labels).
            // If voiceoverText is empty (JSON format, no VOICEOVER: field), leave it empty  - 
            // player5.js will build narration from sceneParts/conceptInsights/steps/items/etc.
            if (_7CARD_TYPES_SET.has(card.cardType)) {
                // BUG-VO-DP-STILL-NARRATED FIX (v11.02): decision-point is an interactive
                // activity  -  it must NEVER be narrated. Force-clear voiceoverText even if
                // ChatGPT wrote one (the prompt used to request it; old manifests have it).
                if (card.cardType === 'decision-point') { card.voiceoverText = ''; continue; }
                if (!card.voiceoverText) card.voiceoverText = '';
                continue;
            }
            if (!card.voiceoverText) card.voiceoverText = "";
            const limits = VOICEOVER_LIMITS[card.cardType] || { min: 50, max: 100 };
            const extras = extractCardExtras(card);
            card.voiceoverText = padVoiceoverSmart(card.voiceoverText, limits.min, limits.max, extras, card.cardType || '');
        }
        return cards;
    };




    // ===========================================================================
    // v8.4.18: LOCAL FIX PIPELINE (Mode-Aware)
    // VET fixes for VET mode, academic fixes for university mode, workplace fixes for workplace mode
    // ===========================================================================
    const fixVerbFirstRequirements = (items) => {
        if (!Array.isArray(items)) return items;
        const banned = new Set(['if', 'when', 'the', 'a', 'an', 'for', 'in', 'at', 'on', 'to', 'by', 'with', 'it', 'this', 'that', 'all', 'any', 'do', 'be', 'is', 'are', 'was', 'were', 'has', 'have', 'had', 'should', 'would', 'could', 'may', 'must', 'shall', 'will', 'each', 'every', 'before', 'after', 'during', 'while', 'once', 'also', 'then', 'per', 'based', 'according', 'immediately', 'always', 'never', 'only', 'first', 'where', 'not']);
        return items.map(req => {
            if (!req || typeof req !== 'string') return req;
            const fw = req.trim().split(/\s+/)[0].toLowerCase().replace(/[^a-z]/g, '');
            if (!banned.has(fw)) return req;
            const text = req.trim();
            const ifMatch = text.match(/^[Ii]f\s+(.+?),\s*(.+)/);
            if (ifMatch) {
                const condition = ifMatch[1].trim();
                const action = ifMatch[2].trim();
                const actionCapped = action.charAt(0).toUpperCase() + action.slice(1);
                const condLower = condition.charAt(0).toLowerCase() + condition.slice(1);
                return actionCapped.replace(/\.$/, '') + ' if ' + condLower + (actionCapped.endsWith('.') ? '' : '.');
            }
            const whenMatch = text.match(/^[Ww]hen\s+(.+?),\s*(.+)/);
            if (whenMatch) {
                const condition = whenMatch[1].trim();
                const action = whenMatch[2].trim();
                const actionCapped = action.charAt(0).toUpperCase() + action.slice(1);
                const condLower = condition.charAt(0).toLowerCase() + condition.slice(1);
                return actionCapped.replace(/\.$/, '') + ' when ' + condLower + (actionCapped.endsWith('.') ? '' : '.');
            }
            const adverbMatch = text.match(/^(Immediately|Always|Never|Only|First|Also|Then)\s+(.+)/i);
            if (adverbMatch) {
                const adverb = adverbMatch[1].toLowerCase();
                const rest = adverbMatch[2].trim();
                const verb = rest.split(/\s+/)[0];
                const afterVerb = rest.slice(verb.length);
                return verb.charAt(0).toUpperCase() + verb.slice(1) + afterVerb.replace(/\.$/, '') + ' ' + adverb + '.';
            }
            const beforeAfterMatch = text.match(/^(Before|After|During|While|Once)\s+(.+?),\s*(.+)/i);
            if (beforeAfterMatch) {
                const prep = beforeAfterMatch[1].toLowerCase();
                const clause = beforeAfterMatch[2].trim();
                const action = beforeAfterMatch[3].trim();
                const actionCapped = action.charAt(0).toUpperCase() + action.slice(1);
                return actionCapped.replace(/\.$/, '') + ' ' + prep + ' ' + clause + (actionCapped.endsWith('.') ? '' : '.');
            }
            const articleModalMatch = text.match(/^(The|A|An|This|That|Each|Every|All|Any|It)\s+(.+?)\s+(must|should|shall|will|would|could|may|needs?\s+to|has?\s+to|is\s+to|are\s+to)\s+(be\s+)?(.+)/i);
            if (articleModalMatch) {
                const article = articleModalMatch[1].toLowerCase();
                const subject = articleModalMatch[2].trim();
                const verbPhrase = articleModalMatch[5].trim();
                const verbWords = verbPhrase.split(/\s+/);
                let mainVerb = verbWords[0];
                if (mainVerb.toLowerCase() === 'reviewed') mainVerb = 'Review';
                else if (mainVerb.toLowerCase() === 'checked') mainVerb = 'Check';
                else if (mainVerb.toLowerCase() === 'confirmed') mainVerb = 'Confirm';
                else if (mainVerb.toLowerCase() === 'inspected') mainVerb = 'Inspect';
                else if (mainVerb.toLowerCase() === 'completed') mainVerb = 'Complete';
                else if (mainVerb.toLowerCase() === 'documented') mainVerb = 'Document';
                else if (mainVerb.toLowerCase() === 'reported') mainVerb = 'Report';
                else if (mainVerb.toLowerCase() === 'maintained') mainVerb = 'Maintain';
                else if (mainVerb.toLowerCase() === 'secured') mainVerb = 'Secure';
                else if (mainVerb.toLowerCase() === 'verified') mainVerb = 'Verify';
                else if (mainVerb.toLowerCase() === 'followed') mainVerb = 'Follow';
                else if (mainVerb.toLowerCase() === 'worn') mainVerb = 'Wear';
                else if (mainVerb.toLowerCase() === 'used') mainVerb = 'Use';
                else if (mainVerb.toLowerCase() === 'removed') mainVerb = 'Remove';
                else if (mainVerb.toLowerCase() === 'replaced') mainVerb = 'Replace';
                else if (mainVerb.toLowerCase() === 'recorded') mainVerb = 'Record';
                else if (mainVerb.toLowerCase() === 'tested') mainVerb = 'Test';
                else if (mainVerb.toLowerCase() === 'applied') mainVerb = 'Apply';
                else if (mainVerb.toLowerCase() === 'assessed') mainVerb = 'Assess';
                else if (mainVerb.toLowerCase() === 'identified') mainVerb = 'Identify';
                else if (mainVerb.toLowerCase() === 'monitored') mainVerb = 'Monitor';
                else if (mainVerb.toLowerCase() === 'stored') mainVerb = 'Store';
                else if (mainVerb.toLowerCase() === 'cleaned') mainVerb = 'Clean';
                else if (mainVerb.toLowerCase() === 'positioned') mainVerb = 'Position';
                else if (mainVerb.toLowerCase() === 'adjusted') mainVerb = 'Adjust';
                else if (mainVerb.toLowerCase() === 'labelled') mainVerb = 'Label';
                else if (mainVerb.toLowerCase() === 'tagged') mainVerb = 'Tag';
                else if (mainVerb.toLowerCase() === 'sealed') mainVerb = 'Seal';
                else if (mainVerb.toLowerCase() === 'locked') mainVerb = 'Lock';
                else if (mainVerb.toLowerCase() === 'covered') mainVerb = 'Cover';
                else if (mainVerb.toLowerCase() === 'placed') mainVerb = 'Place';
                else if (mainVerb.toLowerCase() === 'set') mainVerb = 'Set';
                else if (mainVerb.toLowerCase() === 'marked') mainVerb = 'Mark';
                else if (mainVerb.toLowerCase() === 'filled') mainVerb = 'Fill';
                else if (mainVerb.toLowerCase() === 'emptied') mainVerb = 'Empty';
                else if (mainVerb.toLowerCase() === 'loaded') mainVerb = 'Load';
                else if (mainVerb.toLowerCase() === 'prepared') mainVerb = 'Prepare';
                else if (mainVerb.toLowerCase() === 'measured') mainVerb = 'Measure';
                else if (mainVerb.toLowerCase() === 'selected') mainVerb = 'Select';
                else if (mainVerb.toLowerCase() === 'obtained') mainVerb = 'Obtain';
                else if (mainVerb.toLowerCase() === 'submitted') mainVerb = 'Submit';
                else if (mainVerb.toLowerCase() === 'managed') mainVerb = 'Manage';
                else if (mainVerb.toLowerCase() === 'communicated') mainVerb = 'Communicate';
                else if (mainVerb.toLowerCase() === 'analysed') mainVerb = 'Analyse';
                else if (mainVerb.toLowerCase() === 'organised') mainVerb = 'Organise';
                else if (mainVerb.toLowerCase() === 'recognised') mainVerb = 'Recognise';
                else if (mainVerb.toLowerCase() === 'minimised') mainVerb = 'Minimise';
                else if (mainVerb.toLowerCase() === 'prioritised') mainVerb = 'Prioritise';
                else if (mainVerb.toLowerCase() === 'supervised') mainVerb = 'Supervise';
                else if (mainVerb.toLowerCase() === 'operated') mainVerb = 'Operate';
                else if (mainVerb.toLowerCase() === 'allocated') mainVerb = 'Allocate';
                else if (mainVerb.toLowerCase() === 'calculated') mainVerb = 'Calculate';
                else if (mainVerb.toLowerCase() === 'delegated') mainVerb = 'Delegate';
                else if (mainVerb.toLowerCase() === 'evaluated') mainVerb = 'Evaluate';
                else if (mainVerb.toLowerCase() === 'investigated') mainVerb = 'Investigate';
                else if (mainVerb.toLowerCase() === 'coordinated') mainVerb = 'Coordinate';
                else if (mainVerb.toLowerCase() === 'implemented') mainVerb = 'Implement';
                else if (mainVerb.toLowerCase() === 'administered') mainVerb = 'Administer';
                else if (mainVerb.toLowerCase() === 'demonstrated') mainVerb = 'Demonstrate';
                else if (mainVerb.toLowerCase() === 'escalated') mainVerb = 'Escalate';
                else if (mainVerb.toLowerCase() === 'isolated') mainVerb = 'Isolate';
                else if (mainVerb.toLowerCase() === 'calibrated') mainVerb = 'Calibrate';
                else if (mainVerb.toLowerCase() === 'disposed') mainVerb = 'Dispose';
                else if (mainVerb.toLowerCase() === 'transferred') mainVerb = 'Transfer';
                else if (mainVerb.toLowerCase() === 'resolved') mainVerb = 'Resolve';
                else if (mainVerb.toLowerCase() === 'processed') mainVerb = 'Process';
                else if (mainVerb.toLowerCase() === 'notified') mainVerb = 'Notify';
                else if (mainVerb.toLowerCase() === 'validated') mainVerb = 'Validate';
                else if (mainVerb.endsWith('ated')) {
                    mainVerb = mainVerb.replace(/ated$/i, 'ate');
                    mainVerb = mainVerb.charAt(0).toUpperCase() + mainVerb.slice(1);
                } else if (mainVerb.endsWith('ised') || mainVerb.endsWith('ized')) {
                    mainVerb = mainVerb.replace(/i[sz]ed$/i, 'ise');
                    mainVerb = mainVerb.charAt(0).toUpperCase() + mainVerb.slice(1);
                } else if (mainVerb.endsWith('ed')) {
                    mainVerb = mainVerb.replace(/ed$/i, '');
                    mainVerb = mainVerb.charAt(0).toUpperCase() + mainVerb.slice(1);
                } else {
                    mainVerb = mainVerb.charAt(0).toUpperCase() + mainVerb.slice(1);
                }
                const restOfVerb = verbWords.slice(1).join(' ');
                const rebuilt = mainVerb + ' ' + article + ' ' + subject + (restOfVerb ? ' ' + restOfVerb : '');
                return rebuilt.replace(/\.\s*$/, '').replace(/\s+/g, ' ').trim() + '.';
            }
            const modalStartMatch = text.match(/^(Should|Must|Would|Could|May|Do|Has|Have|Is|Are|Was|Were)\s+(.+)/i);
            if (modalStartMatch) {
                const rest = modalStartMatch[2].trim();
                const modalSentence = rest.replace(/^(you|we|they|workers?|staff|the\s+\w+)\s+/i, '');
                const firstVerbWord = modalSentence.split(/\s+/)[0];
                const capped = firstVerbWord.charAt(0).toUpperCase() + firstVerbWord.slice(1);
                const afterFirst = modalSentence.slice(firstVerbWord.length);
                return (capped + afterFirst).replace(/\.\s*$/, '').trim() + '.';
            }
            const forInAtMatch = text.match(/^(For|In|At|On|To|By|With|Per|Based|According)\s+(.+?),\s*(.+)/i);
            if (forInAtMatch) {
                const prep = forInAtMatch[1].toLowerCase();
                const clause = forInAtMatch[2].trim();
                const action = forInAtMatch[3].trim();
                const actionCapped = action.charAt(0).toUpperCase() + action.slice(1);
                return actionCapped.replace(/\.$/, '') + ' ' + prep + ' ' + clause + (actionCapped.endsWith('.') ? '' : '.');
            }
            return req;
        });
    };

    const localFixFiveCards = (cards, context, topicTitle) => {
        if (!Array.isArray(cards)) return cards;
        const mode = context?.mode || 'vet';
        const useVerbFirst = (mode === 'vet' || mode === 'workplace');
        // v13.96 FIX-CC-PROSE-WORDSURGERY: Topics-and-Text writes articles on any subject,
        // so the blind phrase replacements turn "landscape painting" into "environment
        // painting" and "critical theory" into "important theory". University was already
        // exempted from the same rules for the same reason; this route needs it more, because
        // its whole selling point is that the subject is unconstrained.
        const isAcademicMode = (ccNormaliseGenerationRoute(mode) === 'university');
        let fixed = [...cards];
        fixed = deepCleanBannedPhrases(fixed, isAcademicMode);
        for (const card of fixed) {
            if (Array.isArray(card.requirements)) {
                card.requirements = reduceVerbLadder(card.requirements, 4);
                card.requirements = card.requirements.map(r => stripBannedPhrases(r, isAcademicMode));
                if (useVerbFirst) {
                    card.requirements = fixVerbFirstRequirements(card.requirements);
                }
            }
            if (Array.isArray(card.positiveList)) {
                card.positiveList = reduceVerbLadder(card.positiveList, 4);
                card.positiveList = card.positiveList.map(r => stripBannedPhrases(r, isAcademicMode));
                if (useVerbFirst) {
                    card.positiveList = fixVerbFirstRequirements(card.positiveList);
                }
            }
            if (Array.isArray(card.negativeList)) {
                card.negativeList = reduceVerbLadder(card.negativeList, 4);
                card.negativeList = card.negativeList.map(r => stripBannedPhrases(r, isAcademicMode));
            }
        }
        fixed = normaliseAllVoiceovers(fixed);
        return fixed;
    };

    // v7.9.60: Australian spelling corrections (applied to all generated content)
    // Extended with VET-sector specific terms - AU uses double-l in many cases
    const australianSpelling = {
        // Common -or  ->  -our
        'behavior': 'behaviour', 'behaviors': 'behaviours',
        'color': 'colour', 'colors': 'colours',
        'favor': 'favour', 'favors': 'favours',
        'honor': 'honour', 'honors': 'honours',
        'labor': 'labour', 'labors': 'labours',
        'neighbor': 'neighbour', 'neighbors': 'neighbours',
        // Common -ize  ->  -ise
        'organize': 'organise', 'organizes': 'organises', 'organized': 'organised', 'organizing': 'organising',
        'recognize': 'recognise', 'recognizes': 'recognises', 'recognized': 'recognised', 'recognizing': 'recognising',
        'analyze': 'analyse', 'analyzes': 'analyses', 'analyzed': 'analysed', 'analyzing': 'analysing',
        'minimize': 'minimise', 'minimizes': 'minimises', 'minimized': 'minimised', 'minimizing': 'minimising',
        'maximize': 'maximise', 'maximizes': 'maximises', 'maximized': 'maximised', 'maximizing': 'maximising',
        'authorize': 'authorise', 'authorizes': 'authorises', 'authorized': 'authorised', 'authorizing': 'authorising',
        'prioritize': 'prioritise', 'prioritizes': 'prioritises', 'prioritized': 'prioritised', 'prioritizing': 'prioritising',
        'standardize': 'standardise', 'standardizes': 'standardises', 'standardized': 'standardised', 'standardizing': 'standardising',
        'specialize': 'specialise', 'specializes': 'specialises', 'specialized': 'specialised', 'specializing': 'specialising',
        'customize': 'customise', 'customizes': 'customises', 'customized': 'customised', 'customizing': 'customising',
        // v13.84: these turned up in the 24 Aug proof run inside an en-AU pack and
        // were simply absent from this map - the -ation/-ational noun forms above all
        // were, which is why "organize" was corrected but "organization" was not.
        'emphasize': 'emphasise', 'emphasizes': 'emphasises', 'emphasized': 'emphasised', 'emphasizing': 'emphasising',
        'organization': 'organisation', 'organizations': 'organisations', 'organizational': 'organisational',
        'authorization': 'authorisation', 'authorizations': 'authorisations',
        'unauthorized': 'unauthorised',
        'specialization': 'specialisation', 'specializations': 'specialisations',
        'standardization': 'standardisation', 'standardizations': 'standardisations',
        'customization': 'customisation', 'customizations': 'customisations',
        'summarize': 'summarise', 'summarizes': 'summarises', 'summarized': 'summarised', 'summarizing': 'summarising',
        'categorize': 'categorise', 'categorizes': 'categorises', 'categorized': 'categorised', 'categorizing': 'categorising',
        'finalize': 'finalise', 'finalizes': 'finalises', 'finalized': 'finalised', 'finalizing': 'finalising',
        'utilize': 'utilise', 'utilizes': 'utilises', 'utilized': 'utilised', 'utilizing': 'utilising',
        'realize': 'realise', 'realizes': 'realises', 'realized': 'realised', 'realizing': 'realising',
        'apologize': 'apologise', 'apologizes': 'apologises', 'apologized': 'apologised', 'apologizing': 'apologising',
        'criticize': 'criticise', 'criticizes': 'criticises', 'criticized': 'criticised', 'criticizing': 'criticising',
        'normalize': 'normalise', 'normalizes': 'normalises', 'normalized': 'normalised', 'normalizing': 'normalising',
        'optimize': 'optimise', 'optimizes': 'optimises', 'optimized': 'optimised', 'optimizing': 'optimising',
        'formalize': 'formalise', 'formalizes': 'formalises', 'formalized': 'formalised', 'formalizing': 'formalising',
        // VET-specific terms - AU uses single-l for base, double-l for suffixes
        'enroll': 'enrol', 'enrolls': 'enrols', 'enrollment': 'enrolment', 'enrollments': 'enrolments',
        'fulfill': 'fulfil', 'fulfills': 'fulfils', 'fulfillment': 'fulfilment', 'fulfillments': 'fulfilments',
        'skillful': 'skilful', 'skillfully': 'skilfully',
        'counseling': 'counselling', 'counselor': 'counsellor', 'counselors': 'counsellors', 'counseled': 'counselled',
        // Common -er  ->  -re
        'center': 'centre', 'centers': 'centres', 'centered': 'centred', 'centering': 'centring',
        // v13.90.1: 'meter' -> 'metre' REMOVED. Australian and British English spell the
        // MEASURING INSTRUMENT "meter" (flow meter, gas meter, water meter, multimeter)
        // and only the UNIT OF LENGTH "metre". This map has no way to tell them apart,
        // and this plugin's core use case is trades and WHS content, where the instrument
        // sense dominates: "check the flow meter before starting" was being rewritten to
        // "check the flow metre" in shipped learner content. The unit is far more often
        // written as "m" or already correct, so removing the rule is the safer default.
        'theater': 'theatre', 'theaters': 'theatres',
        'fiber': 'fibre', 'fibers': 'fibres',
        'liter': 'litre', 'liters': 'litres',
        // Common -se/-ce
        // v13.90.1: 'license' -> 'licence' REMOVED for the same reason. In Australian
        // English "licence" is the NOUN and "license" is the VERB, both correct - so
        // "the regulator will license the operator" was being corrupted to "will licence
        // the operator". A word-level map cannot resolve part of speech.
        'defense': 'defence', 'offense': 'offence',
        'practicing': 'practising', 'practiced': 'practised',
        // Common -og  ->  -ogue
        'catalog': 'catalogue', 'catalogs': 'catalogues',
        'dialog': 'dialogue', 'dialogs': 'dialogues',
        'analog': 'analogue',
        // Double consonants (AU doubles the consonant before -ing/-ed/-er)
        'traveling': 'travelling', 'traveled': 'travelled', 'traveler': 'traveller', 'travelers': 'travellers',
        'canceled': 'cancelled', 'canceling': 'cancelling',
        'labeled': 'labelled', 'labeling': 'labelling',
        'modeling': 'modelling', 'modeled': 'modelled',
        'leveling': 'levelling', 'leveled': 'levelled',
        'rivaling': 'rivalling', 'rivaled': 'rivalled',
        'signaling': 'signalling', 'signaled': 'signalled',
        'fueling': 'fuelling', 'fueled': 'fuelled',
        'dialing': 'dialling', 'dialed': 'dialled',
        'totaling': 'totalling', 'totaled': 'totalled'
        // Note: 'program' kept as-is (used in technical/software context)
    };

    // v9.77 PERF: Pre-compile all Australian spelling regexes once at module load.
    // Previously applyAustralianSpelling() called `new RegExp(...)` for every entry
    // on EVERY string, creating 60 new RegExp objects per call. Since normalizeContent()
    // recurses over every string in every card's entire object tree, a 7-card section
    // triggered 60  x  (strings per card) new regex compilations  -  many thousands per
    // generation. Pre-compiling cuts that to zero allocations at call time.
    const AUSTRALIAN_SPELLING_COMPILED = Object.entries(australianSpelling).map(([american, australian]) => ({
        regex: new RegExp('\\b' + american + '\\b', 'gi'),
        au: australian
    }));

    const applyAustralianSpelling = (text) => {
        if (!text || typeof text !== 'string') return text;
        let result = text;
        for (const rule of AUSTRALIAN_SPELLING_COMPILED) {
            result = result.replace(rule.regex, (match) => {
                // v13.84: an ALL-CAPS match used to come back title-cased, so
                // "AUTHORIZED PERSONNEL ONLY" became "Authorised PERSONNEL ONLY".
                if (match.length > 1 && match === match.toUpperCase()) {
                    return rule.au.toUpperCase();
                }
                if (match[0] === match[0].toUpperCase()) {
                    return rule.au.charAt(0).toUpperCase() + rule.au.slice(1);
                }
                return rule.au;
            });
        }
        return result;
    };

    // v13.84: every Commonwealth English variant wants the same convention.
    // The gate below used to be language === 'en-AU' exactly, so an en-GB or en-NZ
    // pack got no spelling normalisation at all.
    const COMMONWEALTH_ENGLISH = /^en-(AU|GB|UK|NZ|IE|ZA|IN|PK|SG|MY|HK)$/i;

    // v7.9.60: Recursively normalize all text in generated content
    // Only applies Commonwealth spelling for Commonwealth English locales
    // v11.02: Also replaces em dashes ( - ) with spaced hyphens ( - ) globally.
    const normalizeContent = (obj, language = 'en-AU') => {
        if (!obj) return obj;
        if (typeof obj === 'string') {
            // v11.02 FIX-EM-DASH: ChatGPT loves em dashes  -  replace with spaced hyphens.
            let result = obj.replace(/\u2014/g, ' - ').replace(/ {2,}/g, ' ');
            if (COMMONWEALTH_ENGLISH.test(language || '')) {
                return applyAustralianSpelling(result);
            }
            return result;
        }
        if (Array.isArray(obj)) {
            return obj.map(item => normalizeContent(item, language));
        }
        if (typeof obj === 'object') {
            const normalized = {};
            for (const [key, value] of Object.entries(obj)) {
                normalized[key] = normalizeContent(value, language);
            }
            return normalized;
        }
        return obj;
    };

    // VERSION CHECK - This proves Moodle is loading the correct JS file

    // Content depth modes (v7.9.7: all use pure 5-card model)
    const DEPTH_MODES = {
        QUICK: 'quick',           // Legacy - now uses 5-card
        RTO_COMPLIANT: 'rto',     // 5-Card per PC
        AUDIT_READY: 'audit',     // 5-Card per PC (more thorough)
        FIVE_CARD: 'fivecard'     // Explicit 5-Card model flag
    };

    // v10.27: All 4 routes use the same 7-card unified flow.
    // v10.43b: decision-point moved to LAST so voiceover completes before learner interacts.
    // Legacy per-route card types are kept renderable for backward compat.
    const UNIFIED_CARD_ORDER = [
        'hook-scenario',
        'concept-explainer',
        'mental-model',
        'applied-scenario',
        'mistakes',
        'competency-summary',
        'decision-point'
    ];

    // FIX-CC-UNIVERSITY-CARDTYPES (v13.65): University is NOT a unified 7-card route.
    // UNIVERSITY_SYSTEM_PROMPT in prompts.js requests exactly 6 academic cards with
    // their own cardTypes. getExpectedCardOrder() accepted a `mode` argument and then
    // ignored it, always returning UNIFIED_CARD_ORDER. Because the university types are
    // absent from that list, normalizeCardSchema() force-rewrote each one to the
    // positional unified type — concept-anchor became hook-scenario, analytical-lens
    // became mental-model — and validateCards() then failed with
    // "mental-model: requires at least 3 steps".
    const UNIVERSITY_CARD_ORDER = [
        'concept-anchor',
        'theoretical-framework',
        'analytical-lens',
        'ethics-considerations',
        'case-study-1',
        'case-study-2',
        // v13.98.1: the academic sequence now ends on a decision the learner commits to.
        // See the note on UNIVERSITY_CARD_SCHEMA in prompts.js.
        'decision-point'
    ];

    // v13.92: Route 5 - "Topics and Text". Four short prose cards with FIXED universal
    // headings (Overview / Key Concepts / Examples & Application / Key Takeaways), then a
    // decision-point which is not a content card at all - it renders as the same
    // three-activity challenge block every other route ends on.
    //
    // Replaces the v13.91 five-slot Explanatory Spine (orientation / foundations /
    // mechanism / in-practice / boundaries), which generated its own topic-specific
    // headings and ran long. The legacy five are still rendered by cc-card-slots.js so
    // modules built on v13.91 keep working; nothing generates them any more.
    const TOPICSTEXT_CARD_ORDER = [
        'overview',
        'key-concepts',
        'examples-application',
        'key-takeaways',
        'decision-point'
    ];

    // v13.92: the v13.91 slots. Retained for rendering and normalising saved modules.
    // Unused (v13.95.5): superseded ordering, underscored to satisfy no-unused-vars.
    const _TOPICSTEXT_LEGACY_CARD_ORDER = [
        'orientation', 'foundations', 'mechanism', 'in-practice', 'boundaries'
    ];

    // v16: General is no longer the unified 7-card flow. It reuses 6 of the 7 unified
    // card-shape renderers (drops applied-scenario), reassigned to the six-card adaptive
    // Learning Arc - Orient, Understand, Explore, Apply, Challenge, Consolidate. See
    // GENERAL_CARD_SCHEMA / CC_CARD_ORDER.general / GENERAL_SYSTEM_PROMPT in prompts.js.
    // VET, Workplace and PD still use UNIFIED_CARD_ORDER below - untouched.
    // v15.3.10: applied-scenario restored - see CC_CARD_ORDER.general in prompts.js,
    // which is now the authority (getExpectedCardOrder reads it directly). This copy is
    // the legacy fallback for an unrecognised mode and is kept in step deliberately.
    const GENERAL_CARD_ORDER = [
        'hook-scenario',       // ORIENT
        'concept-explainer',   // UNDERSTAND
        'mistakes',            // EXPLORE
        'mental-model',        // APPLY (Instructional Model Router)
        'applied-scenario',    // APPLY IN CONTEXT - the second scenario, continuing Card 1
        'decision-point',      // CHALLENGE
        'competency-summary'   // CONSOLIDATE
    ];

    /**
     * v15.3.7: one table, not seven hand-written branches.
     *
     * This function had grown a branch per route, each repeating the same two steps -
     * pick that route's order, then drop decision-point when activities are off - and
     * each added only after the route had already shipped without it. The file's own
     * comments record three of those: v13.65 University, v13.94.3 Route 5, v15.3.6c
     * Policy. Every one produced the same failure, because the fallthrough returns the
     * 7-card unified order: a good 6-card section fails `cards.length >=
     * expectedCardCount`, so "Regenerate Failed" re-bills every section of the pack; a
     * failed section renders placeholders for cards the route never produces; and an
     * untyped card is stamped with the wrong cardType.
     *
     * `Prompts.CC_CARD_ORDER` is the contract the model is actually held to - it is what
     * the system prompts are written from - so this now reads it directly rather than
     * keeping a parallel copy in sync by hand. A route added to the prompts is a route
     * this function already knows about, which is the property that was missing.
     *
     * Verified at the time of the change: all seven routes already agreed, so this is a
     * structural fix rather than a behaviour change. test-route-dispatch.js now asserts
     * that agreement for every route so it cannot drift again.
     *
     * @param {String} mode The route.
     * @param {Boolean} activitiesEnabled False to drop the decision-point card.
     * @returns {Array} The card types this route produces, in order.
     */
    const getExpectedCardOrder = (mode, activitiesEnabled) => {
        var declared = Prompts.CC_CARD_ORDER && Prompts.CC_CARD_ORDER[mode];
        // v15.3.11: a content-driven route's CC_CARD_ORDER entry is a SHAPE - the card
        // types it emits - not a fixed list. Expand it to the minimum complete pack so
        // callers that count this array (the regenerate completeness check, placeholder
        // rendering) get a real length rather than 2.
        var range = (typeof Prompts.getCardCountRange === 'function')
            ? Prompts.getCardCountRange(mode) : null;
        if (range && Array.isArray(declared) && declared.length) {
            var body = declared.filter(function(t) { return t !== 'decision-point'; });
            var out = [];
            for (var ri = 0; ri < range.min; ri++) { out.push(body[0] || 'subtopic'); }
            if (activitiesEnabled !== false && declared.indexOf('decision-point') !== -1) {
                out.push('decision-point');
            }
            return out;
        }
        if (Array.isArray(declared) && declared.length) {
            var order = declared.slice();
            if (activitiesEnabled === false) {
                order = order.filter(function(t) { return t !== 'decision-point'; });
            }
            return order;
        }
        // An unrecognised mode keeps the historical fallthrough below rather than
        // returning nothing.
        return getExpectedCardOrderLegacy(mode, activitiesEnabled);
    };

    const getExpectedCardOrderLegacy = (mode, activitiesEnabled) => {
        // v16: General's own 6-card order. Must come before the generic fallback below,
        // which would otherwise return the WRONG (7-card) UNIFIED_CARD_ORDER for general.
        if (mode === 'general') {
            var genOrder = GENERAL_CARD_ORDER.slice();
            if (activitiesEnabled === false) {
                genOrder = genOrder.filter(function(t) { return t !== 'decision-point'; });
            }
            return genOrder;
        }
        // v13.92: topics-and-text now carries a decision-point like the unified routes,
        // so the activities toggle applies to it in exactly the same way.
        if (mode === 'topicstext') {
            var ttOrder = TOPICSTEXT_CARD_ORDER.slice();
            if (activitiesEnabled === false) {
                ttOrder = ttOrder.filter(function(t) { return t !== 'decision-point'; });
            }
            return ttOrder;
        }
        // v13.98.1: university has a decision-point since v13.98.1, so the activities
        // toggle now applies to it exactly as it does to every other route. Before this
        // it was the one route with no retrieval practice and no activity block.
        if (mode === 'university') {
            var uniOrder = UNIVERSITY_CARD_ORDER.slice();
            if (activitiesEnabled === false) {
                uniOrder = uniOrder.filter(function(t) { return t !== 'decision-point'; });
            }
            return uniOrder;
        }
        // v15.3.6c: POLICY has six cards, not seven - applied-scenario is deliberately
        // dropped, exactly as General drops it. Without this branch the route fell through
        // to the 7-card unified order and three things broke at once: a fully-good 6-card
        // section failed `cards.length >= expectedCardCount`, so "Regenerate Failed"
        // regenerated and RE-BILLED every policy section; a failed section rendered seven
        // placeholders including an applied-scenario card the route never produces; and a
        // card returned without a cardType at index 3 was stamped applied-scenario instead
        // of mistakes. The same class of defect as the v13.65 University and v13.94.3
        // Route 5 bugs this file's own comments record - a route added to the prompts and
        // not to the order table.
        if (mode === 'policy') {
            var polOrder = (Prompts.CC_CARD_ORDER && Prompts.CC_CARD_ORDER.policy)
                ? Prompts.CC_CARD_ORDER.policy.slice()
                : ['hook-scenario', 'concept-explainer', 'mental-model', 'mistakes',
                   'competency-summary', 'decision-point'];
            if (activitiesEnabled === false) {
                polOrder = polOrder.filter(function(t) { return t !== 'decision-point'; });
            }
            return polOrder;
        }
        // v10.27: unified 7-card flow for vet / workplace / pd
        var order = UNIFIED_CARD_ORDER.slice();
        // v11.11: When activities are disabled, exclude decision-point card
        if (activitiesEnabled === false) {
            order = order.filter(function(t) { return t !== 'decision-point'; });
        }
        return order;
    };

    // =======================================================================
    // v13.92: PROSE PARAGRAPH SANITISER  -  Topics-and-Text.
    //
    // The v13.91 build shipped cards reading "...contemporary society.\n\nThis piece
    // focuses on..." with the backslash and the n VISIBLE on screen. Cause: the model
    // returned the whole card as ONE string in paragraphs[0] with escaped newlines
    // inside it, so nothing ever split it and escapeHtml() faithfully printed the
    // literal characters.
    //
    // This normalises every shape into a clean array of plain-text paragraphs:
    //   - a single string, an array of strings, or an array of {text}/{paragraph}/{body}
    //   - splits on real newlines AND on the two-character sequences \n and \r
    //   - strips markdown emphasis, bullet glyphs, leading list markers and stray <br>
    //   - drops a paragraph that is only a heading repeat
    // Defensive on purpose: the prompt already forbids all of this. Prompts are advice;
    // this is the guarantee.
    // =======================================================================
    // v15.4.31: 'subtopic' leads the list. Since v15.3.11 the Topics-and-Text route
    // emits subtopic cards exclusively - the four names after it are the retired
    // four-slot shape, kept only so saved modules still normalise. cc-state.js had
    // exactly this omission and it was fixed there in v15.4.10; generator.js was
    // never updated, so on the LIVE route every one of the following was inert:
    //   - normaliseProseParagraphs() never ran, so the literal \n escape sequences
    //     that v13.92 exists to strip reached the renderer again
    //   - keyTerms were never coerced to {term, definition}, so CC_FIELD_SPECS read
    //     keyTerms[].definition as 0 words and reported every card short, forever
    //   - the "missing paragraphs" structural check never fired on the route's only
    //     content card
    const CC_PROSE_TYPES = ['subtopic',
        'overview', 'key-concepts', 'examples-application', 'key-takeaways',
        'orientation', 'foundations', 'mechanism', 'in-practice', 'boundaries'];

    const normaliseProseParagraphs = function(raw) {
        var out = [];
        var push = function(v) {
            if (typeof v !== 'string') { return; }
            // Literal escape sequences first, then real newlines and <br>.
            var t = v.replace(/\\r\\n|\\n|\\r/g, '\n')
                     .replace(/<br\s*\/?>/gi, '\n')
                     .replace(/<\/?p[^>]*>/gi, '\n');
            t.split(/\n{1,}/).forEach(function(part) {
                var cleaned = part
                    .replace(/^\s*(?:[-*•–—]|\d+[.)])\s+/, '') // list markers
                    .replace(/\*\*(.+?)\*\*/g, '$1')                          // bold
                    .replace(/(^|\s)\*(?!\s)(.+?)\*(?=\s|$)/g, '$1$2')        // italic
                    .replace(/^#{1,6}\s*/, '')                                // md heading
                    .replace(/\s{2,}/g, ' ')
                    .trim();
                if (cleaned) { out.push(cleaned); }
            });
        };
        if (typeof raw === 'string') { push(raw); }
        else if (Array.isArray(raw)) {
            raw.forEach(function(item) {
                if (typeof item === 'string') { push(item); }
                else if (item && typeof item === 'object') {
                    push(item.text || item.paragraph || item.body || item.content || '');
                }
            });
        }
        return out;
    };

    /**
     * v15.3.10: keep only an icon name this plugin actually has.
     *
     * The model is asked for an `icon` on several card types, and two routes were never
     * told which names exist - so it invented plausible ones (`clipboard-list`, `play`,
     * `chart`) that getIcon() turned into a SHIELD. Rather than keep chasing the
     * vocabulary, generated icons are now DROPPED and each card renders its own set
     * icon by panel position (CARD_ICON_STRATEGY in cc-icons.js).
     *
     * A name that IS real is kept, so nothing regresses for saved content or for a
     * teacher's deliberate pick in the Edit Slide icon picker - that writes to the same
     * field, and after this change it is the only thing that puts a value there.
     *
     * @param {String} name The icon name from the model.
     * @returns {String} The name if this plugin has it, else ''.
     */
    const ccKeepKnownIcon = function(name) {
        try {
            return (name && CcIcons && typeof CcIcons.hasIcon === 'function'
                && CcIcons.hasIcon(name)) ? name : '';
        } catch (e) {
            return '';
        }
    };

    const normalizeCardSchema = (cards, mode) => {
        if (!Array.isArray(cards)) return cards;
        const expectedOrder = getExpectedCardOrder(mode);
        const allNewTypes = new Set([
            // v10.43b unified 7-card types (decision-point last)
            'hook-scenario','concept-explainer','mental-model','applied-scenario','mistakes','competency-summary','decision-point',
            // legacy VET types
            'performance-anchor','plain-english','action-breakdown','competence-standard','scenario-1','scenario-2','common-errors',
            // legacy university types
            'concept-anchor','theoretical-framework','analytical-lens','ethics-considerations','case-study-1','case-study-2',
            // legacy workplace types
            'business-impact','action-framework','risk-card','policy-alignment',
            // legacy PD types
            'skill-anchor','core-framework','application-guide','common-pitfalls',
            // v13.92 topics-and-text prose types (+ the v13.91 slots they replaced)
            'overview','key-concepts','examples-application','key-takeaways',
            'orientation','foundations','mechanism','in-practice','boundaries'
        ]);
        const typeMap = {};
        expectedOrder.forEach(t => { typeMap[t] = t; });
        // v10.27 unified type aliases
        typeMap['hook_scenario']        = 'hook-scenario';
        typeMap['hookscenario']         = 'hook-scenario';
        typeMap['hook scenario']        = 'hook-scenario';
        typeMap['concept_explainer']    = 'concept-explainer';
        typeMap['conceptexplainer']     = 'concept-explainer';
        typeMap['concept explainer']    = 'concept-explainer';
        typeMap['mental_model']         = 'mental-model';
        typeMap['mentalmodel']          = 'mental-model';
        typeMap['mental model']         = 'mental-model';
        typeMap['applied_scenario']     = 'applied-scenario';
        typeMap['appliedscenario']      = 'applied-scenario';
        typeMap['applied scenario']     = 'applied-scenario';
        typeMap['decision_point']       = 'decision-point';
        typeMap['decisionpoint']        = 'decision-point';
        typeMap['decision point']       = 'decision-point';
        typeMap['competency_summary']   = 'competency-summary';
        typeMap['competencysummary']    = 'competency-summary';
        typeMap['competency summary']   = 'competency-summary';
        // legacy type aliases
        typeMap['performance_anchor'] = 'performance-anchor';
        typeMap['plain_english'] = 'plain-english';
        typeMap['action_breakdown'] = 'action-breakdown';
        typeMap['competence_standard'] = 'competence-standard';
        typeMap['scenario_1'] = 'scenario-1';
        typeMap['scenario_2'] = 'scenario-2';
        typeMap['common_errors'] = 'common-errors';
        typeMap['concept_anchor'] = 'concept-anchor';
        typeMap['theoretical_framework'] = 'theoretical-framework';
        typeMap['analytical_lens'] = 'analytical-lens';
        typeMap['ethics_considerations'] = 'ethics-considerations';
        typeMap['case_study_1'] = 'case-study-1';
        typeMap['case_study_2'] = 'case-study-2';
        typeMap['business_impact'] = 'business-impact';
        typeMap['action_framework'] = 'action-framework';
        typeMap['risk_card'] = 'risk-card';
        typeMap['policy_alignment'] = 'policy-alignment';
        typeMap['skill_anchor'] = 'skill-anchor';
        typeMap['core_framework'] = 'core-framework';
        typeMap['application_guide'] = 'application-guide';
        typeMap['common_pitfalls'] = 'common-pitfalls';
        typeMap['performanceanchor'] = 'performance-anchor';
        typeMap['plainenglish'] = 'plain-english';
        typeMap['actionbreakdown'] = 'action-breakdown';
        typeMap['competencestandard'] = 'competence-standard';
        typeMap['commonerrors'] = 'common-errors';
        typeMap['conceptanchor'] = 'concept-anchor';
        typeMap['theoreticalframework'] = 'theoretical-framework';
        typeMap['analyticallens'] = 'analytical-lens';
        typeMap['ethicsconsiderations'] = 'ethics-considerations';
        typeMap['casestudy1'] = 'case-study-1';
        typeMap['casestudy2'] = 'case-study-2';
        typeMap['businessimpact'] = 'business-impact';
        typeMap['actionframework'] = 'action-framework';
        typeMap['riskcard'] = 'risk-card';
        typeMap['policyalignment'] = 'policy-alignment';
        typeMap['skillanchor'] = 'skill-anchor';
        typeMap['coreframework'] = 'core-framework';
        typeMap['applicationguide'] = 'application-guide';
        typeMap['commonpitfalls'] = 'common-pitfalls';
        // v13.92 topics-and-text aliases. The model is asked for the exact hyphenated
        // names, but it reliably drifts to the human labels it sees in the heading spec.
        // v13.92 topics-and-text aliases. SCOPED TO THE ROUTE ON PURPOSE. The
        // unambiguous hyphen/underscore variants would be harmless anywhere, but the
        // bare words below are not: 'application', 'examples', 'summary' and
        // 'introduction' are plausible cardType values on the other four routes, and
        // mapping them globally would route a PD or VET card into renderProseSection(),
        // which drops every field it does not know and stamps a fixed Topics-and-Text
        // heading on it. typeMap is consulted for any card whose type is not already
        // known, on every route, so the gate has to be here.
        if (mode === 'topicstext') {
            typeMap['key_concepts']          = 'key-concepts';
            typeMap['keyconcepts']           = 'key-concepts';
            typeMap['key concepts']          = 'key-concepts';
            typeMap['examples_application']  = 'examples-application';
            typeMap['examplesapplication']   = 'examples-application';
            typeMap['examples application']  = 'examples-application';
            typeMap['examples & application'] = 'examples-application';
            typeMap['examples and application'] = 'examples-application';
            typeMap['application']           = 'examples-application';
            typeMap['examples']              = 'examples-application';
            typeMap['key_takeaways']         = 'key-takeaways';
            typeMap['keytakeaways']          = 'key-takeaways';
            typeMap['key takeaways']         = 'key-takeaways';
            typeMap['takeaways']             = 'key-takeaways';
            typeMap['summary']               = 'key-takeaways';
            typeMap['introduction']          = 'overview';
            typeMap['in_practice']           = 'in-practice';
            typeMap['inpractice']            = 'in-practice';
        }

        // v15.3.18: THREE QUESTIONS THAT LANDED ON THE WRONG CARD.
        //
        // Found in the first real generation after General went to seven, not by any test.
        // The vendor's shared strict schema exposes `schemaVersion` and `questions` on
        // EVERY card object, not only the decision-point - so when the prompt asks for
        // three questions the model can, and did, attach them to a sibling. The live log:
        //
        //   card 6 (competency-summary) ... schemaVersion questions[3] ...
        //   card 7 (decision-point)     ... standardItems[1] errorItems[3], questions EMPTY
        //
        // Two costs, both silent. The learner got ONE question, because the decision-point
        // came back in the legacy shape and nothing renders `questions` on a summary card.
        // And the three orphans were harvested as competency-summary prose, inflating that
        // card's word count and measuring it against the wrong field spec.
        //
        // Rehomed rather than discarded. The questions were written for THIS section, by
        // the same model, in response to the instruction on the decision-point - only the
        // object they were attached to is wrong. Throwing them away would lose content the
        // author asked for and paid for; moving them is the only other option, since
        // nothing anywhere reads `questions` on a non-decision-point card.
        //
        // Done BEFORE the per-card pass so the decision-point's own v2 branch normalises
        // them exactly as if the server had put them in the right place. The vendor has
        // been asked to bind `questions` to the decision-point in the schema, which is the
        // real fix; this keeps working either way.
        try {
            const _dpCard = cards.filter(function(c) {
                return c && typeof c === 'object' && c.cardType === 'decision-point';
            })[0];
            if (_dpCard) {
                const _dpHas = Array.isArray(_dpCard.questions) ? _dpCard.questions.length : 0;
                cards.forEach(function(c) {
                    if (!c || typeof c !== 'object' || c === _dpCard) { return; }
                    if (!Array.isArray(c.questions) || !c.questions.length) { return; }
                    const _stray = c.questions;
                    delete c.questions;
                    delete c.schemaVersion;
                    if (_stray.length > _dpHas) {
                        ccWarn('[CC] ' + _stray.length + ' quiz questions arrived on the '
                            + (c.cardType || 'unknown') + ' card instead of the decision-point. '
                            + 'Moved. The vendor\'s schema exposes `questions` on every card, '
                            + 'so the model can attach them to the wrong one.');
                        _dpCard.questions = _stray;
                        _dpCard.schemaVersion = 2;
                    }
                });
            }
        } catch (e) {
            // Never let a reconciliation take down a generation.
        }

        return cards.map((card, index) => {
            if (!card || typeof card !== 'object') return card;
            // Belt and braces for the block above: whatever the cardType turned out to be,
            // `questions` is meaningless anywhere but a decision-point and must not be
            // harvested as that card's prose.
            if (card.cardType && card.cardType !== 'decision-point' && card.questions) {
                delete card.questions;
            }
            if (!card.cardType && card.type) {
                const mapped = typeMap[(card.type || '').toLowerCase()];
                card.cardType = mapped || card.type;
                delete card.type;
            }
            if (card.cardType && !allNewTypes.has(card.cardType)) {
                const mapped = typeMap[(card.cardType || '').toLowerCase()];
                if (mapped) {
                    card.cardType = mapped;
                }
            }
            if (!card.cardType && index < expectedOrder.length) {
                card.cardType = expectedOrder[index];
            }
            if (!card.description && card.body) { card.description = card.body; delete card.body; }
            if (!card.description && card.content && typeof card.content === 'string') { card.description = card.content; delete card.content; }
            if (!card.description && card.header) { card.description = card.header; delete card.header; }
            if (!card.keyFacts && card.facts) { card.keyFacts = card.facts; delete card.facts; }
            if (!card.keyFacts && card.key_facts) { card.keyFacts = card.key_facts; delete card.key_facts; }
            if (!card.keyFacts && card.listItems && Array.isArray(card.listItems)) {
                card.keyFacts = card.listItems;
                delete card.listItems;
            }
            if (!card.positiveList && card.positive_list) { card.positiveList = card.positive_list; delete card.positive_list; }
            if (!card.negativeList && card.negative_list) { card.negativeList = card.negative_list; delete card.negative_list; }
            if (!card.keyTakeaway && card.key_takeaway) { card.keyTakeaway = card.key_takeaway; delete card.key_takeaway; }
            if (!card.keyTakeaway && card.takeaway) { card.keyTakeaway = card.takeaway; delete card.takeaway; }
            if (!card.checklistItems && card.checklist_items) { card.checklistItems = card.checklist_items; delete card.checklist_items; }
            if (!card.checklistItems && card.checklist) { card.checklistItems = card.checklist; delete card.checklist; }
            if (!card.voiceoverText && card.voiceover_text) { card.voiceoverText = card.voiceover_text; delete card.voiceover_text; }
            if (!card.voiceoverText && card.voiceover) { card.voiceoverText = card.voiceover; delete card.voiceover; }
            if (!card.context && card.text) { card.context = card.text; delete card.text; }
            if (card.policies && !card.policyItems) { card.policyItems = card.policies; delete card.policies; }
            if (card.analysisPrompt && !card.analysisPrompts) {
                card.analysisPrompts = Array.isArray(card.analysisPrompt) ? card.analysisPrompt : [card.analysisPrompt];
                delete card.analysisPrompt;
            }
            if (card.impact_statement && !card.impactStatement) { card.impactStatement = card.impact_statement; delete card.impact_statement; }
            if (card.key_metrics && !card.keyMetrics) { card.keyMetrics = card.key_metrics; delete card.key_metrics; }
            if (card.optimisation_tips && !card.optimisationTips) { card.optimisationTips = card.optimisation_tips; delete card.optimisation_tips; }
            if (card.key_insight && !card.keyInsight) { card.keyInsight = card.key_insight; delete card.key_insight; }
            if (card.critical_reflection && !card.criticalReflection) { card.criticalReflection = card.critical_reflection; delete card.critical_reflection; }
            if (card.policy_items && !card.policyItems) { card.policyItems = card.policy_items; delete card.policy_items; }
            // v13.92: Topics-and-Text prose cards. Paragraphs are cleaned into plain
            // strings, and any heading the model returned against instructions is
            // DROPPED - the four headings are fixed, supplied by the renderer, and must
            // never carry the topic name ("Overview - Colonisation" was the defect).
            // MODE-GATED, and it must stay that way. This branch DELETES heading, title,
            // bodyText, text and string content/description and rewrites the card into
            // paragraphs[]. 'overview' and 'key-takeaways' are perfectly natural cardType
            // values for a model to emit on a PD or VET section; without the gate such a
            // card would have its authored text destroyed and then render through
            // renderProseSection() with a fixed Topics-and-Text heading inside a
            // vocational module.
            if (mode === 'topicstext' && CC_PROSE_TYPES.indexOf(card.cardType) !== -1) {
                var _rawParas = card.paragraphs;
                if (!_rawParas || (Array.isArray(_rawParas) && !_rawParas.length)) {
                    _rawParas = card.bodyText || card.content || card.description || card.text || '';
                }
                card.paragraphs = normaliseProseParagraphs(_rawParas);
                // v13.92: hard cap at two paragraphs. An overrun is merged into the
                // second rather than thrown away - silently deleting generated content is
                // worse than an over-long card, and an over-long one does not go
                // unnoticed: depthIssues()/readabilityIssues() measure the merged card
                // against the route's 110-150 band and drive a repair pass on it.
                if (card.paragraphs.length > 2) {
                    card.paragraphs = [
                        card.paragraphs[0],
                        card.paragraphs.slice(1).join(' ')
                    ];
                }
                delete card.heading;
                delete card.title;
                delete card.bodyText;
                delete card.text;
                if (typeof card.content === 'string') { delete card.content; }
                if (typeof card.description === 'string') { delete card.description; }
                // keyTerms feed the flip-card activity; goodItems/badItems feed the sort.
                if (!card.keyTerms && card.key_terms) { card.keyTerms = card.key_terms; delete card.key_terms; }
                if (!card.keyTerms && card.terms) { card.keyTerms = card.terms; delete card.terms; }
                if (Array.isArray(card.keyTerms)) {
                    card.keyTerms = card.keyTerms.map(function(t) {
                        if (typeof t === 'string') { return { term: t, definition: '' }; }
                        return {
                            term: (t && (t.term || t.title || t.name)) || '',
                            definition: (t && (t.definition || t.text || t.meaning || t.description)) || ''
                        };
                    }).filter(function(t) { return t.term && t.definition; });
                }
                if (!card.goodItems && card.good_items) { card.goodItems = card.good_items; delete card.good_items; }
                if (!card.badItems && card.bad_items) { card.badItems = card.bad_items; delete card.bad_items; }
                ['goodItems', 'badItems'].forEach(function(k) {
                    if (Array.isArray(card[k])) {
                        card[k] = card[k].map(function(it) {
                            return typeof it === 'string' ? { text: it } : { text: (it && (it.text || it.item || it.statement)) || '' };
                        }).filter(function(it) { return it.text; });
                    }
                });
            }

            // v10.27: Unified 7-card field normalizations
            if (card.cardType === 'hook-scenario' || card.cardType === 'concept-explainer' || card.cardType === 'applied-scenario') {
                if (!card.content && card.description) { card.content = card.description; delete card.description; }
                if (!card.content && card.bodyText) { card.content = card.bodyText; }
                if (card.highlight && !card.highlightText) { card.highlightText = card.highlight; delete card.highlight; }
                if (card.pull_quote && !card.highlightText) { card.highlightText = card.pull_quote; delete card.pull_quote; }
            }
            // v10.43: sceneParts[] normalization for hook-scenario + applied-scenario
            if (card.cardType === 'hook-scenario' || card.cardType === 'applied-scenario') {
                if (!card.sceneParts && card.scene_parts) { card.sceneParts = card.scene_parts; delete card.scene_parts; }
                if (!card.sceneParts && card.parts && Array.isArray(card.parts)) { card.sceneParts = card.parts; delete card.parts; }
                // v13.75 VENDOR-SCHEMA: the API stopped emitting sceneParts and now returns
                // the same content as keyPoints[]. Aliased so the renderers stay untouched.
                // Saved content that already has sceneParts keeps its own value  -  this only
                // ever fills a field that is missing.
                if (!card.sceneParts && Array.isArray(card.keyPoints) && card.keyPoints.length) {
                    card.sceneParts = card.keyPoints;
                }
                // v13.89: the delete added in v13.86 is REVERTED. Keeping both copies
                // wastes a little space, but it is what 13.83 shipped and it acts as a
                // fallback if a later pass answers in the vendor's field names rather than
                // the internal ones. Removing it was implicated in the v13.87 content loss.
                if (Array.isArray(card.sceneParts)) {
                    card.sceneParts = card.sceneParts.map(function(p) {
                        if (typeof p === 'string') return { title: '', icon: '', text: p };
                        // v10.99: widened alias  -  also reads detail/body/narrative in case
                        // the AI or a repair pass used a non-standard field name.
                        return { title: p.title || p.label || '', icon: ccKeepKnownIcon(p.icon), text: p.text || p.content || p.description || p.detail || p.body || p.narrative || '' };
                    });
                }
                // v10.97 FIX-SCENE-PARTS-SYNTHESIS: When the AI (or Story QA pass) wrote a flat
                // `content` string instead of a sceneParts array, synthesise 4 parts from the text
                // so the icon-panel renderer path always fires instead of the numbered-circle fallback.
                if (!card.sceneParts || !card.sceneParts.length) {
                    var _hookTitles97   = ['The Setting', 'The Details', 'What Happened', 'The Pressure'];
                    var _applyTitles97  = ['Back on the Job', 'The New Challenge', 'The Decision Moment', 'The Right Move'];
                    var _titles97 = (card.cardType === 'applied-scenario') ? _applyTitles97 : _hookTitles97;
                    // FIX-CC-FAILED-SCENE-PARTS: failed card descriptions contain the topic title
                    // which may have dots (e.g. "1.4. Load is packed..."), causing the sentence-split
                    // regex to fragment the error message across all 4 quadrant fields.
                    // Guard: build clean error sceneParts for failed cards instead of splitting.
                    if (card.failed) {
                        card.sceneParts = [
                            { title: _titles97[0], icon: '', text: 'AI generation failed for this topic.' },
                            { title: _titles97[1], icon: '', text: '' },
                            { title: _titles97[2], icon: '', text: '' },
                            { title: _titles97[3], icon: '', text: 'Please use \u201cRegenerate Failed\u201d to retry.' },
                        ];
                    } else {
                        var _flat97 = (card.content || card.description || '').trim();
                        if (_flat97) {
                            // 16.4.19: closing quotes stay with their sentence (the old regex moved them to the next).
                            var _sents97 = CcState.sceneSentences ? CcState.sceneSentences(_flat97)
                                : (_flat97.match(/[^.!?]+[.!?][\s]*/g) || [_flat97]);
                            _sents97 = _sents97.map(function(s) { return s.trim(); }).filter(Boolean);
                            // v13.85 FIX BUG-SCENE-QUADRANT-DUPES: this always built FOUR
                            // quadrants, and the Math.max(start + 1, end) floor guaranteed a
                            // non-empty slice - so with fewer than four sentences the
                            // quadrants collided and the learner saw the same sentence twice
                            // or three times, under headings the AI never wrote:
                            //   1 sentence  -> S0, S0, S0, S0
                            //   2 sentences -> S0, S0, S1, S1
                            //   3 sentences -> S0, S0, S1, S2
                            // validateCards() then passed the card because the array was
                            // non-empty. Build only as many panels as there is text for, and
                            // distribute the sentences without overlap.
                            // 16.4.19: a panel never ends inside a quotation, so a speaker's words stay on one card.
                            var _groups97 = CcState.groupSceneSentences ? CcState.groupSceneSentences(_sents97, 4) : null;
                            card.sceneParts = [];
                            if (_groups97) {
                                _groups97.forEach(function(g, gi) {
                                    card.sceneParts.push({ title: _titles97[gi], icon: '', text: g });
                                });
                            } else {
                                var _n97 = Math.min(4, _sents97.length);
                                for (var _pi97 = 0; _pi97 < _n97; _pi97++) {
                                    var _s97 = Math.floor(_pi97 * _sents97.length / _n97);
                                    var _e97 = Math.floor((_pi97 + 1) * _sents97.length / _n97);
                                    var _txt97 = _sents97.slice(_s97, _e97).join(' ').trim();
                                    if (!_txt97) { continue; }
                                    card.sceneParts.push({ title: _titles97[_pi97], icon: '', text: _txt97 });
                                }
                            }
                        }
                    }
                }
            }
            // v10.43: conceptInsights[] normalization for concept-explainer
            if (card.cardType === 'concept-explainer') {
                if (!card.conceptInsights && card.concept_insights) { card.conceptInsights = card.concept_insights; delete card.concept_insights; }
                if (!card.conceptInsights && card.insights && Array.isArray(card.insights)) { card.conceptInsights = card.insights; delete card.insights; }
                // v13.75 VENDOR-SCHEMA: conceptInsights is no longer emitted; the same
                // content arrives as keyPoints[], and the legalLink narrative as keyInfo.
                if (!card.conceptInsights && Array.isArray(card.keyPoints) && card.keyPoints.length) {
                    card.conceptInsights = card.keyPoints;
                }
                // v13.89: reverted for the same reason as sceneParts above.
                // v13.98: do not build the panel when there is no real governing document.
                //
                // The v13.97.1 Sports Nutrition pack rendered a "Legislation" panel on all
                // five slides of a topic that has no legislation, filled with invented
                // obligations that were not obligations: "Obligation: Each energy system
                // contributes to ATP production based on exercise intensity and duration."
                // That is a fact with a compliance label stapled to it, and a subject-matter
                // expert reads it as the system not knowing what it is talking about.
                //
                // The tell is the heading: when the model has no document to name it either
                // leaves it empty or echoes the topic title back. Either way there is no
                // document, so there is no panel. legislationName must be a NAME.
                var _llHeading = String(card.heading || '').trim();
                var _llTopic = String(card.topicTitle || '').trim();
                var _llNorm = function(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); };
                var _llIsRealDocument = !!_llHeading &&
                    _llNorm(_llHeading) !== _llNorm(_llTopic) &&
                    _llHeading.split(/\s+/).length <= 14;
                if (!card.legalLink && card.keyInfo && !_llIsRealDocument) {
                    ccWarn('[LEGAL LINK] no governing document named for "' + (_llTopic || 'this topic') +
                        '" (heading: "' + _llHeading + '") - panel suppressed rather than shown ' +
                        'with an invented obligation');
                }
                if (!card.legalLink && card.keyInfo && _llIsRealDocument) {
                    card.legalLink = {
                        legislationName: card.heading || '',
                        legalObligation: card.keyInfo,
                        scenarioConnection: card.summaryLine || '',
                        // v13.94.3: the panel this feeds is headed "What the law says".
                        // PD is explicitly the NON-regulatory route, so on PD that banner
                        // was appearing over an invented obligation - a module about
                        // giving feedback would grow a legal panel. The PD prompt now
                        // asks for a principle or professional standard instead, and this
                        // tells the renderer which banner to use.
                        // v13.96: Workplace card 2 now asks for the internal policy, SOP or
                        // service standard rather than legislation, so "What the law says" over
                        // an internal SOP name was simply wrong. Third key added.
                        // v15.2.0: Policy takes the same panel header as Workplace. That is
                        // the one place the pack visually separates "what the document says"
                        // from the explanation around it, which is the whole point of a
                        // compliance route - and 'whatThePolicyRequires' already exists and
                        // is already translated in all 52 locales, so this costs no new copy.
                        // 'whatTheLawSays' would be wrong here: an internal policy is not law,
                        // and labelling it as law is the class of overstatement this route
                        // exists to avoid.
                        labelKey: (mode === 'pd') ? 'whatThePrincipleRequires'
                            : ((mode === 'workplace' || mode === 'policy') ? 'whatThePolicyRequires' : 'whatTheLawSays')
                    };
                }
                if (Array.isArray(card.conceptInsights)) {
                    card.conceptInsights = card.conceptInsights.map(function(i) {
                        if (typeof i === 'string') return { title: '', icon: '', text: i };
                        return { title: i.title || i.label || '', icon: ccKeepKnownIcon(i.icon), text: i.text || i.content || i.description || '' };
                    });
                }
            }
            if (card.cardType === 'mental-model') {
                if (!card.steps && card.actions) { card.steps = card.actions; delete card.actions; }
                if (!card.steps && card.process) { card.steps = card.process; delete card.process; }
                if (!card.steps && card.framework) { card.steps = Array.isArray(card.framework) ? card.framework : Object.values(card.framework || {}); delete card.framework; }
                if (!card.steps && card.frameworkSteps) { card.steps = card.frameworkSteps; }
                // v15.3.18: the model's step icons are DROPPED here.
                //
                // v15.3.10 made mental-model steps numbered, "unless a teacher picked an
                // icon by hand" - and then read that hand-picked icon out of `s.icon`,
                // which is also where the MODEL's icon lands. The two are
                // indistinguishable once they are in the same field, so the renderer
                // numbered a step only when the model's guess happened to be a name that
                // is not in ICONS. Reported from a live pack: steps 1 and 2 showed icons,
                // steps 3 and 4 showed numbers, on one card.
                //
                // A mental-model card is a sequence - the prompt lets the model choose the
                // framework, so no icon set fits them all, and the number is the thing
                // that tells the learner where they are. Numbers on every step, always.
                //
                // The editor still writes `icon` when a teacher chooses one, and the
                // renderer still honours it; stripping the model's guess at normalisation
                // is what makes that field mean "a person chose this" again. Note it is
                // stripped rather than left for the renderer to ignore, so the manifest
                // does not carry a value the product no longer acts on.
                if (Array.isArray(card.steps)) {
                    card.steps = card.steps.map(function(s) {
                        if (typeof s === 'string') return { step: s, detail: '', icon: '' };
                        var step = s.step || s.action || s.title || '';
                        var detail = s.detail || s.description || s.explanation || '';
                        return { step: step, detail: detail, icon: '' };
                    });
                }
            }
            // v15.3.13: Topics-and-Text subtopic cards carry their heading in `title`.
            //
            // The vendor's published Topics/Text schema names the field `heading`, and the
            // prompt was changed to match it - but CC_FIELD_SPECS measures `title`, and
            // ccReadFieldPathRaw reports a missing scalar as 0 words rather than absent. A
            // perfectly written pack therefore reported every subtopic heading as "0 words,
            // needs 2-6" and tripped the "THE PACK IS WRITTEN SHORT" verdict, which is
            // unshifted to the head of the repair queue. Worse, the check went inert: it
            // exists to catch generic headings like "Introduction", and it now said 0 words
            // whether the heading was perfect, generic or genuinely absent.
            //
            // Canonicalised here, in one place, rather than teaching the field spec, the
            // renderer, the exporters and the editors a second field name each.
            if (card.cardType === 'subtopic' && !card.title && card.heading) {
                card.title = card.heading;
                // Deleted, not just copied. `heading` is in neither CC_NON_PROSE_KEYS nor
                // CC_ALIAS_KEYS, so leaving it behind makes harvestCardText count the
                // subtopic's heading TWICE - inflating the card's word count by 2-6 words
                // on every one of the 3-10 subtopic cards in a section, and with it the
                // padding, density and repair-regression measurements built on top.
                delete card.heading;
            }
            if (card.cardType === 'decision-point') {
                // v15.3.13: DECISION-POINT SCHEMA v2 - three questions on one card.
                //
                // The author asked for three multiple-choice questions instead of one, on
                // every route. Two ways to get there: three decision-point cards, or one
                // card carrying three questions. The vendor was asked which they preferred
                // and chose the second, for a reason worth recording - the card COUNT is
                // theirs, not ours, and it is enforced by a strict output schema. Three
                // cards would have changed the ordered sequence of all seven routes and
                // every count in the contract; three questions inside one card changes a
                // field. Given that the last count mismatch on this plugin cost a live
                // outage, that is not a close call.
                //
                // v2 shape, as published by the server on 5 Sep:
                //   {cardType, schemaVersion: 2, questions: [{question, options: [4
                //    strings], correctIndex: 0-3, feedback}]}  - exactly three questions.
                //
                // v1 - {question, options: [{text, feedback, correct}]} - is still
                // returned by production until the vendor publishes, and by every manifest
                // already in a database. Both are folded into `card.questions` here so the
                // renderer never branches on schema, and `card.question`/`card.options`
                // are kept pointing at the first question so the quality checks, the
                // voiceover builder and the older tests keep working unchanged.
                // An empty array is not "no questions" to the guard below - `.length` is
                // 0 so the whole block is skipped INCLUDING its cleanup, and the v1
                // reassembly is then skipped too because `questions` still exists. The
                // card ends up with no question and no options. Cleared first.
                if (Array.isArray(card.questions) && !card.questions.length) {
                    delete card.questions;
                }
                if (Array.isArray(card.questions) && card.questions.length) {
                    card.questions = card.questions.map(function(q) {
                        if (!q) { return null; }
                        var correctIdx = (typeof q.correctIndex === 'number') ? q.correctIndex : -1;
                        var rawOpts = Array.isArray(q.options) ? q.options : [];
                        var opts = rawOpts.map(function(o, i) {
                            // The published v2 carries plain strings and ONE feedback per
                            // question. Objects are accepted too, because per-option
                            // feedback teaches better than a single line and has been
                            // requested - if it arrives, it is used; if not, the question's
                            // feedback goes on the correct answer, where "why this is the
                            // right answer" belongs.
                            if (typeof o === 'string') {
                                return {
                                    text: o,
                                    feedback: (i === correctIdx) ? (q.feedback || '') : '',
                                    correct: (i === correctIdx)
                                };
                            }
                            if (!o) { return {text: '', feedback: '', correct: false}; }
                            var isRight = (i === correctIdx) || !!(o.correct || o.isCorrect);
                            return {
                                text: o.text || o.option || o.label || '',
                                feedback: o.feedback || o.explanation || o.result
                                    || (isRight ? (q.feedback || '') : ''),
                                correct: isRight
                            };
                        }).filter(function(o) { return o.text; });
                        var text = q.question || q.text || q.prompt || '';
                        if (!text || opts.length < 2) { return null; }
                        // v15.3.13: a question nobody can answer is worse than a missing
                        // one. `correctIndex` arrives from the server; missing, out of
                        // range, or sent as the string "1" all resolve to -1 above, which
                        // marks no option correct - and the player's gate only unlocks on
                        // a correct answer, so the learner cannot finish the section at
                        // all. Dropped here rather than shipped; validateCards reports the
                        // shortfall, and the v1 reassembly below takes over if every
                        // question is unusable.
                        if (!opts.some(function(o) { return o.correct; })) { return null; }
                        return {question: text, options: opts};
                    }).filter(Boolean);
                    if (!card.questions.length) {
                        // A `questions` array we could not read is worse than none - it
                        // would render an activity with nothing in it. Drop it and let the
                        // v1 reassembly below have its turn.
                        delete card.questions;
                    }
                }
                if (!card.options && card.choices) { card.options = card.choices; delete card.choices; }
                if (!card.question && card.scenario) { card.question = card.scenario; delete card.scenario; }
                if (!card.question && card.prompt) { card.question = card.prompt; delete card.prompt; }
                // v13.75 VENDOR-SCHEMA: the API emits neither question nor options under any
                // name or content type, so the prompt now asks for the decision to be carried
                // in fields that do survive  -  the question as heading, the correct answer as
                // standardItems[0], and the distractors as errorItems[{error, consequence}].
                // Reassembled here into the {question, options[]} shape the player expects.
                if (!card.question && (card.heading || card.summaryLine)) {
                    card.question = card.heading || card.summaryLine;
                }
                if (!card.options && (Array.isArray(card.standardItems) || Array.isArray(card.errorItems))) {
                    var _readOpt = function(o) {
                        if (typeof o === 'string') { return { text: o, feedback: '' }; }
                        if (!o) { return { text: '', feedback: '' }; }
                        return {
                            text: o.text || o.error || o.mistake || o.pitfall || o.step || '',
                            feedback: o.consequence || o.feedback || o.detail || ''
                        };
                    };
                    // The correct answer is the FIRST usable standardItem. Any extras are
                    // ignored rather than added, because a decision point must have exactly
                    // one right answer  -  the expansion pass sometimes pads these arrays.
                    var _right = null;
                    (card.standardItems || []).some(function(s) {
                        var o = _readOpt(s);
                        if (o.text) { _right = o; return true; }
                        return false;
                    });
                    var _wrong = (card.errorItems || []).map(_readOpt).filter(function(o) { return o.text; });
                    if (_right && _wrong.length) {
                        card.options = [{ text: _right.text, feedback: _right.feedback, correct: true }]
                            .concat(_wrong.map(function(o) {
                                return { text: o.text, feedback: o.feedback, correct: false };
                            }));
                    }
                }
                // normalise option fields: {text,feedback,correct/isCorrect}
                if (Array.isArray(card.options)) {
                    card.options = card.options.map(function(o) {
                        if (typeof o === 'string') return { text: o, feedback: '', correct: false };
                        return {
                            text: o.text || o.option || o.label || '',
                            feedback: o.feedback || o.explanation || o.result || '',
                            correct: !!(o.correct || o.isCorrect || o.is_correct)
                        };
                    });
                }
                // accept correctOption letter  ->  mark correct
                if (card.correctOption && Array.isArray(card.options)) {
                    var letters = { A:0,B:1,C:2,D:3,a:0,b:1,c:2,d:3 };
                    var correctIdx = letters[card.correctOption];
                    if (correctIdx !== undefined) {
                        card.options.forEach(function(o, i) { o.correct = (i === correctIdx); });
                    }
                    delete card.correctOption;
                }
                // v15.3.13: `questions` and the legacy `question`/`options` pair are made
                // to point at the SAME objects, here, at the very end.
                //
                // Both directions matter. A v1 card gets a one-entry questions array so the
                // renderer has one shape to draw and never asks which schema it was handed.
                // A v2 card gets its legacy pair back, because the quality checks, the
                // voiceover builder and several suites read card.question and card.options
                // directly and would otherwise see an empty card.
                //
                // Why LAST, and why it is not a detail: the v1 reassembly above runs in
                // several passes - choices, scenario, prompt, heading, standardItems and
                // errorItems - and the last of them REBUILDS card.options with .map(). Doing
                // this earlier therefore left card.options as a value-equal COPY of
                // questions[0].options rather than the same array, so a later edit to one
                // would not be seen by the other. Two arrays that agree today and drift
                // silently tomorrow is the defect shape this plugin keeps paying for.
                if (Array.isArray(card.questions) && card.questions.length) {
                    card.question = card.questions[0].question;
                    card.options = card.questions[0].options;
                } else if (card.question && Array.isArray(card.options) && card.options.length) {
                    card.questions = [{question: card.question, options: card.options}];
                }
            }
            if (card.cardType === 'mistakes') {
                if (!card.items && card.mistakes) { card.items = card.mistakes.map(function(m) { return typeof m === 'string' ? { mistake: m } : m; }); delete card.mistakes; }
                // v13.85: `icon` was dropped on every one of these paths, so the icon the
                // prompt asks for and the renderer reads never survived the middle of the
                // pipe - resolveScenePartIcon() always fell back to keyword guessing.
                if (!card.items && card.errorItems) {
                    card.items = card.errorItems.map(function(e) {
                        return { mistake: e.error || e.pitfall || '', icon: ccKeepKnownIcon(e.icon), consequence: e.consequence || '' };
                    });
                }
                if (!card.items && card.pitfallItems) {
                    card.items = card.pitfallItems.map(function(p) {
                        return { mistake: p.pitfall || p.error || '', icon: ccKeepKnownIcon(p.icon), consequence: p.consequence || '' };
                    });
                }
                // normalise item fields
                if (Array.isArray(card.items)) {
                    card.items = card.items.map(function(item) {
                        if (typeof item === 'string') return { mistake: item, icon: '', consequence: '' };
                        return {
                            mistake: item.mistake || item.error || item.pitfall || '',
                            icon: item.icon || '',
                            consequence: item.consequence || item.result || item.impact || ''
                        };
                    });
                }
                // v13.89: deletes reverted. See the note on sceneParts above.
            }
            if (card.cardType === 'competency-summary') {
                // v10.39: goodItems / badItems dual-column schema  -  normalise all AI field aliases
                const _toStrArray = function(arr) {
                    if (!Array.isArray(arr)) return [];
                    return arr.map(function(item) {
                        if (typeof item === 'string') return item.trim();
                        return (item.text || item.behaviour || item.criterion || item.item || '').trim();
                    }).filter(Boolean);
                };
                // v13.85: like _toStrArray but keeps the consequence alongside the label.
                const _toPairArray = function(arr) {
                    if (!Array.isArray(arr)) return [];
                    return arr.map(function(item) {
                        if (typeof item === 'string') { return { text: item.trim(), consequence: '' }; }
                        return {
                            text: (item.text || item.error || item.behaviour || item.criterion || item.item || '').trim(),
                            consequence: (item.consequence || item.impact || item.result || '').trim()
                        };
                    }).filter(function(p) { return p.text; });
                };
                // goodItems aliases
                if (!card.goodItems) {
                    // v13.75 VENDOR-SCHEMA: standardItems is what the API now emits for the
                    // "what good looks like" column.
                    card.goodItems = card.good_items || card.dos || card.whatGoodLooksLike ||
                                     card.what_good_looks_like || card.positiveExamples ||
                                     card.standardItems || null;
                }
                // v13.95.8: goodItems now carry a benefit line, the mirror of the
                // consequence on badItems, so that both Card 6 columns read as a short
                // label plus one explanatory line. _toStrArray would flatten them back
                // to bare labels, so this uses its own pair mapper. An item with no
                // benefit still renders as a single line, which is what saved modules
                // from earlier builds contain.
                const _toGoodPairArray = function(arr) {
                    if (!Array.isArray(arr)) return [];
                    return arr.map(function(item) {
                        if (typeof item === 'string') { return { text: item.trim(), benefit: '' }; }
                        return {
                            text: (item.text || item.behaviour || item.criterion || item.item || '').trim(),
                            benefit: (item.benefit || item.why || item.outcome || item.result || '').trim()
                        };
                    }).filter(function(p) { return p.text; });
                };
                if (card.goodItems) card.goodItems = _toGoodPairArray(card.goodItems);
                // badItems aliases
                if (!card.badItems) {
                    // v13.75 VENDOR-SCHEMA: errorItems is what the API now emits for the
                    // "what to avoid" column. Entries are {error, consequence} objects, and
                    // _toStrArray below already reads .text/.behaviour/.criterion/.item, so
                    // the label is lifted out here first.
                    var _vendorBad = card.bad_items || card.donts || card.whatToAvoid ||
                                     card.what_to_avoid || card.negativeExamples || null;
                    if (!_vendorBad && Array.isArray(card.errorItems) && card.errorItems.length) {
                        // v13.85: this used to keep only the label and throw the
                        // consequence away - about fifty words of generated, billed
                        // content per section, deleted before anything could render it.
                        // The prompt asks for a 10+ word consequence on every item.
                        _vendorBad = card.errorItems.map(function(e) {
                            if (typeof e === 'string') return { text: e, consequence: '' };
                            return {
                                text: e.error || e.mistake || e.pitfall || e.text || '',
                                consequence: e.consequence || e.impact || e.result || ''
                            };
                        });
                    }
                    card.badItems = _vendorBad;
                }
                // v13.85: preserve {text, consequence} objects; _toStrArray would flatten
                // them back to bare labels and undo the fix above.
                if (card.badItems) { card.badItems = _toPairArray(card.badItems); }
                // backward-compat: old items[] checklist still supported for legacy saved content
                if (!card.items && card.standardItems) { card.items = card.standardItems; }
                if (!card.items && card.checklistItems) { card.items = card.checklistItems; }
                if (!card.items && card.criteria)       { card.items = card.criteria; }
                if (!card.items && card.behaviours)     { card.items = card.behaviours; }
                if (Array.isArray(card.items)) {
                    card.items = _toStrArray(card.items);
                }
            }
            if (card.cardType && index < expectedOrder.length && card.cardType !== expectedOrder[index]) {
                const expectedSet = new Set(expectedOrder);
                if (!expectedSet.has(card.cardType)) {
                    card.cardType = expectedOrder[index];
                }
            }
            return card;
        });
    };

    const unwrapCardsObject = (parsed) => {
        if (!parsed) return parsed;
        if (Array.isArray(parsed)) return parsed;
        if (typeof parsed === 'object' && Array.isArray(parsed.cards)) return parsed.cards;
        return parsed;
    };

    const parseJsonResponse = (text) => {
        const sanitizeJsonString = (jsonText) => {
            return jsonText.replace(/"([^"\\]*(?:\\.[^"\\]*)*)"/g, (match, content) => {
                const escaped = content
                    .replace(/\r\n/g, '\\n')
                    .replace(/\n/g, '\\n')
                    .replace(/\r/g, '\\r')
                    .replace(/\t/g, '\\t')
                    // Intentional control-character match: after the escapes above, any
                    // remaining C0 control character (U+0000-U+001F) or DEL (U+007F) is
                    // illegal inside a JSON string literal and would break JSON.parse,
                    // so the model's stray control bytes are dropped here.
                    // eslint-disable-next-line no-control-regex
                    .replace(/[\x00-\x1F\x7F]/g, '');
                return '"' + escaped + '"';
            });
        };
        
        try {
            let cleaned = text
                .replace(/```json/gi, '')
                .replace(/```/g, '')
                .trim();
            
            try {
                return unwrapCardsObject(JSON.parse(cleaned));
            } catch (directError) {
                const sanitized = sanitizeJsonString(cleaned);
                return unwrapCardsObject(JSON.parse(sanitized));
            }
        } catch (e) {
            
            try {
                let repaired = text
                    .replace(/```json/gi, '')
                    .replace(/```/g, '')
                    .trim();
                
                repaired = sanitizeJsonString(repaired);
                
                repaired = repaired.replace(/,\s*"[^"]*":\s*\[?\s*$/, '');
                repaired = repaired.replace(/,\s*"[^"]*":\s*"[^"]*$/, '');
                repaired = repaired.replace(/,\s*"[^"]*"\s*$/, '');
                repaired = repaired.replace(/,\s*$/, '');
                
                const openBrackets = (repaired.match(/\[/g) || []).length;
                const closeBrackets = (repaired.match(/\]/g) || []).length;
                const openBraces = (repaired.match(/\{/g) || []).length;
                const closeBraces = (repaired.match(/\}/g) || []).length;
                const missingBraces = openBraces - closeBraces;
                const missingBrackets = openBrackets - closeBrackets;
                
                if (missingBraces > 0 || missingBrackets > 0) {
                    repaired += '}'.repeat(Math.max(0, missingBraces));
                    repaired += ']'.repeat(Math.max(0, missingBrackets));
                }
                
                const parsed = JSON.parse(repaired);
                return unwrapCardsObject(parsed);
            } catch (repairError) {
                // v11.69 Fix 1 (ChatGPT): Salvage pass  -  extract embedded array/object from prose.
                // Handles AI responses that wrap JSON in explanatory text before or after the array.
                try {
                    const arrMatch = text.match(/(\[[\s\S]*\])/);
                    const objMatch = text.match(/(\{[\s\S]*\})/);
                    const fragment = (arrMatch && arrMatch[1]) || (objMatch && objMatch[1]);
                    if (fragment) {
                        return unwrapCardsObject(JSON.parse(sanitizeJsonString(fragment)));
                    }
                } catch (salvageError) { /* fall through */ }
                return null;
            }
        }
    };

    /**
     * v15.4.31: a transport fault that must never be retried.
     *
     * Distinct from an ordinary Error so the retry ladders in pollJob() and callAI()
     * can tell "the AI call failed, try again" from "the request never reached the
     * plugin". The second kind cannot be improved by retrying and, on a path where
     * the job is already billed, retrying is what loses the content.
     *
     * @param {String} message Human-readable cause.
     */
    function CcFatalTransportError(message) {
        this.name = 'CcFatalTransportError';
        this.message = message;
        this.ccFatal = true;
        if (Error.captureStackTrace) { Error.captureStackTrace(this, CcFatalTransportError); }
    }
    CcFatalTransportError.prototype = Object.create(Error.prototype);
    CcFatalTransportError.prototype.constructor = CcFatalTransportError;

    /**
     * Does this response body look like an HTML page rather than the JSON we asked for?
     *
     * Deliberately narrow: only a body whose FIRST non-whitespace bytes open an HTML
     * document counts. A JSON payload that merely contains markup inside a string - which
     * generated card content legitimately does - starts with { or [ and is not matched.
     *
     * @param {String} body Raw response text.
     * @return {Boolean} True when the body is an HTML document.
     */
    // v15.5.1: this WAS a private copy. builder.js needed the same predicate for the
    // voiceover path and did not have it, so a live site retried three times per card
    // against a bot-protection interstitial. Two copies is how that happens; there is one
    // now, in cc-state.js, which both modules already depend on.
    var ccLooksLikeHtml = CcState.looksLikeHtml;

    // -- Async job poller: used by callAI after it starts a generate_slide_async job --
    // Polls GET ajax.php?action=poll_job&jobId=xxx every 3s (first poll after 2s).
    // Returns the inner payload {success, content, credits} when status=done.
    // FIX-CC-POLL-CEILING (v13.65): MAX_POLLS was 50 (2s + 49x3s = 149s hard ceiling).
    // The server-side pipeline is PASS 1 (7 cards, 54-field schema, ~14k token target)
    // PLUS Pass 2 expansion, Pass 3 banned-word rewrite and micro-expansion — several
    // sequential OpenAI calls, where a single 14k-token completion alone routinely takes
    // 90-150s. ajax.php already allows the server 180s (CURLOPT_TIMEOUT => 180), so the
    // browser was the tighter constraint and was abandoning jobs the server was still
    // working on. 120 polls = ~6 minutes.
    //
    // FIX-CC-POLL-TOLERANCE (v13.65): a single non-2xx response, or the cURL timeout
    // inside ajax.php's poll_job handler, used to throw immediately and abandon a job that
    // was almost certainly still running fine — callAI() then started a BRAND NEW billable
    // job. Transient poll failures are now absorbed.
    //
    // FIX-CC-POLL-AUTH (v13.65): poll_job in ajax.php now requires cmid so it can enforce
    // a capability check, so cmid is passed through here. The AMD build and ajax.php must
    // be deployed together.
    const pollJob = async(ajaxUrl, jobId, sesskey, cmid) => {
        const MAX_POLLS = 120;               // 2s + 119x3s = ~6 minutes
        const MAX_CONSECUTIVE_POLL_ERRORS = 5;
        let consecutiveErrors = 0;
        for (let i = 0; i < MAX_POLLS; i++) {
            // Wait before polling: 2s on first attempt so the loopback has time to start
            await new Promise(resolve => setTimeout(resolve, i === 0 ? 2000 : 3000));

            let pollData;
            try {
                // v13.93.3: a poll with no deadline can hang forever, and because the
                // loop awaits it the whole polling sequence stops - no further polls, no
                // consecutive-error counting, no timeout. 25s is well beyond the 20s
                // ajax.php allows its own status call.
                const pollResp = await CcState.fetchWithDeadline(
                    ajaxUrl + '?action=poll_job&jobId=' + encodeURIComponent(jobId) +
                        '&sesskey=' + encodeURIComponent(sesskey) +
                        '&cmid=' + encodeURIComponent(cmid),
                    { method: 'GET' }, 'The job status check', 25000
                );
                if (!pollResp.ok) { throw new Error('Poll HTTP error: ' + pollResp.status); }
                var pollText = await pollResp.text();
                // v15.4.31 FIX-CC-WAF-CHALLENGE-BURNS-PAID-JOB.
                //
                // Seen live at Octec on 17 Sep 2026. Every poll came back HTTP 200 with a
                // bot-protection interstitial instead of ajax.php's JSON:
                //
                //   <!DOCTYPE html><title>One moment, please...</title>
                //   <script>setTimeout(function(){window.location.reload();},5000)</script>
                //
                // `pollResp.ok` is true for a 200, so the challenge fell through to
                // JSON.parse, threw "Unexpected token '<'", and was counted as a TRANSIENT
                // failure - five times, three seconds apart - after which the job was
                // abandoned. The jobs had already been submitted and charged, so the site
                // paid for content it never received and the section shipped as
                // placeholders. Three sections in that one run.
                //
                // An HTML body where JSON belongs is never transient. It means the request
                // did not reach ajax.php at all: a WAF or bot-challenge page, a maintenance
                // page, or a login redirect. Retrying cannot help, and retrying is what
                // turns a recoverable interruption into a lost paid job.
                if (ccLooksLikeHtml(pollText)) {
                    throw new CcFatalTransportError(
                        'The server returned a web page instead of the plugin response while '
                        + 'polling job ' + jobId + '. This is a security-challenge, maintenance '
                        + 'or login page from the web server, not a fault in the plugin or the '
                        + 'AI provider. The job has already been paid for; it can be recovered '
                        + 'once the server stops intercepting POSTs to ajax.php.');
                }
                pollData = JSON.parse(pollText);
                if (!pollData.ok) { throw new Error(pollData.error || 'Job status check failed'); }
            } catch (pollErr) {
                // v15.4.31: a transport fault is fatal on the first sighting. Counting it
                // as transient spends four more pointless polls and then discards a job the
                // site has been charged for.
                if (pollErr instanceof CcFatalTransportError) { throw pollErr; }
                consecutiveErrors++;
                if (consecutiveErrors >= MAX_CONSECUTIVE_POLL_ERRORS) {
                    throw new Error('Job status check failed ' + consecutiveErrors +
                        ' times in a row: ' + (pollErr.message || pollErr));
                }
                ccWarn('callAI() poll #' + (i + 1) + ' transient failure (' +
                    consecutiveErrors + '/' + MAX_CONSECUTIVE_POLL_ERRORS + '): ' +
                    (pollErr.message || pollErr) + '  ->  job still running, retrying');
                continue;
            }

            consecutiveErrors = 0;
            if (pollData.status === 'done')  { return pollData.result; } // {success, content, credits}
            if (pollData.status === 'error') { throw new Error(pollData.error || 'Generation job failed'); }
            ccDiag('callAI() poll #' + (i + 1) + '  ->  pending, waiting 3s...');
        }
        throw new Error('OPENAI_TIMEOUT: Content generation timed out after ~6 minutes of polling');
    };

    // FIX-CC-LANG-EXPLICIT (v12.99): Add language parameter so the server receives
    // it directly instead of having to extract it from the system prompt text.
    // Server-side secondary passes (Pass 2 expansion, Pass 3 rewrite, micro-expansion)
    // use this field to inject the mandatory language guard — extraction from prompt
    // text was fragile and silently failed for German and other non-English languages,
    // causing secondary passes to rewrite content in English.
    // v15.3.9: `qualityOut` is an OUT-PARAMETER, not a return value.
    //
    // The first version of this attached the server's verdict to the returned value with
    // Object.defineProperty. callAI returns `data.content`, and the caller does
    // parseJsonResponse(rawResponse) on it - it is a STRING. `typeof 'x' === 'object'` is
    // false, so the property was never attached and the whole fix was inert. Caught by
    // mutation-testing the fix and getting zero failures.
    //
    // An out-object is passed in by the caller, so each concurrent section has its own
    // and there is no shared state to cross-contaminate, and the return shape - which two
    // call sites depend on - does not change.
    const callAI = async(prompt, cmid, contentType, retryCount = 0, route = 'vet', language = 'en-AU', billingKey = '', qualityOut = null, idemKey = '') => {
        const MAX_RETRIES = 5;
        const BASE_DELAY_MS = 1000;
        const MAX_DELAY_MS = 32000;

        // FIX-CC-RETRY-RESUBMITS-BILLED-JOB (v13.95.1): the server charges at SUBMIT, not at
        // completion - ajax.php sends creditsToUse to /prompt/start. So once we hold a jobId the
        // credits are already spent, and re-entering callAI() (which POSTs generate_slide_async
        // again) buys the same content a second time. That is how one flaky section could bill
        // 6 times; on an ml_translate_* pass, priced at 50 credits a submit, that is 300 credits
        // for a section quoted at 50. Retrying is only ever safe BEFORE a job exists.
        let billedJobId = null;
        // v15.3.7 FIX-CC-SUBMIT-ABORT-RESUBMITS: true while the generate_slide_async POST
        // is in flight and no response has been parsed.
        //
        // The billedJobId guard above can only fire once a jobId is IN HAND. On the abort
        // path no response is ever parsed, so billedJobId stays null, the abort is
        // classified transient, and callAI re-POSTs generate_slide_async - up to three
        // more times. But "no jobId in hand" is not "no job exists": PHP is not bound by
        // the browser's abort, ajax.php's cURL timeout on /prompt/start is 180s, and the
        // server charges at SUBMIT. So a slow submit produced a charged job the client
        // abandoned, then bought the same content again, up to four times per section -
        // and burned four slots against the 60-per-hour rate limit.
        let submitInFlight = false;

        /**
         * v15.3.13: one idempotency key per LOGICAL attempt.
         *
         * The vendor added Idempotency-Key on /prompt/start on 5 Sep, after being told
         * that our client no longer re-POSTs an aborted submit and that the cure had its
         * own cost: a transient network blip now loses the author a whole section instead
         * of silently charging them twice. Their semantics: same site + key + payload
         * returns the ORIGINAL job; same key with a different payload returns 409.
         *
         * The scope of the key is the thing to get right, and it is not the section.
         * Generated once per callAI invocation and threaded through the retry recursion,
         * so every network-level retry of THIS attempt is deduplicated - while a
         * deliberate second attempt at the same section (the repair pass, the retry pass,
         * an author pressing Regenerate Failed) is a fresh invocation, gets a fresh key,
         * and is allowed to buy new content. Keying on the section instead would have
         * made the repair pass return the very output it was sent to repair.
         *
         * Sent unconditionally. A server without the feature ignores an unknown header,
         * so this is safe against today's production and live the moment they publish.
         *
         * NOT yet paired with retry-on-abort. The submit-abort guard further down still
         * fails the section rather than re-POSTing, and it must keep doing so until we can
         * SEE that the server honoured a key - a client that retries against a server
         * without idempotency reinstates the four-charges-per-section defect of v15.3.7
         * exactly. The vendor has been asked to echo support in the start response; when
         * it arrives, that guard becomes a retry and this comment goes with it.
         */
        // CC_VERSION's dots are stripped here rather than by PARAM_ALPHANUMEXT in
        // ajax.php. Letting the sanitiser do it means the key we generate is not the key
        // the vendor receives, which is survivable (it is deterministic either way) but
        // makes the value in our logs not match the value in theirs - and that is exactly
        // the kind of small discrepancy that costs an hour when a charge is disputed.
        const idempotencyKey = idemKey
            || ('cc-' + String(CC_VERSION).replace(/[^A-Za-z0-9]/g, '') + '-'
                + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10));

        ccDiag('callAI() START | type=' + contentType + ' | cmid=' + cmid + ' | retry=' + retryCount + '/' + MAX_RETRIES);
        ccDiag('callAI() systemPrompt length=' + (prompt.system?.length || 0) + ' | userPrompt length=' + (prompt.user?.length || 0));
        
        if (retryCount > 0) {
            ccDiag('callAI() RETRY #' + retryCount + ' for ' + contentType);
        }
        
        const formData = new FormData();
        formData.append('sesskey', M.cfg.sesskey);
        formData.append('action', 'generate_slide_async'); // v11.45: async start+poll to beat proxy timeout
        formData.append('cmid', cmid);
        formData.append('slidetype', contentType);
        formData.append('route', route); // v11.42 FIX BUG-CC-ROUTE-MISSING: pass route so server uses correct ccExpectedCardCount (was always defaulting to 'vet')
        formData.append('language', language); // FIX-CC-LANG-EXPLICIT (v12.99): explicit language for server secondary passes
        formData.append('systemprompt', prompt.system);
        formData.append('userprompt', prompt.user);
        // FIX-CC-SUBTOPIC-BILLING-KEY (v13.95.2): identifies the subtopic this call belongs to,
        // so the vendor charges the subtopic once and treats the structural repair pass - and
        // every voiceover and image for the same subtopic - as already paid for.
        formData.append('subtopickey', billingKey || '');
        // v15.3.13: forwarded by ajax.php as the Idempotency-Key header. See above.
        formData.append('idempotencykey', idempotencyKey);

        const ajaxUrl = M.cfg.wwwroot + '/mod/contentcreator/ajax.php';
        ccDiag('callAI() POST  ->  ' + ajaxUrl);

        try {
            // v11.45 ASYNC: The /start endpoint just enqueues the job and returns a jobId in
            // ~500ms via loopback  -  no need for a long abort window. 12s is plenty.
            const fetchStart = Date.now();
            const abortController = new AbortController();
            // v15.3.7: 30s, not 12s. The 12s figure assumed "/start just enqueues and
            // returns in ~500ms via loopback", but ajax.php's own cURL timeout on that
            // call is 180s - so under vendor load the browser gave up while the server
            // was still submitting, and the job it could no longer see was created and
            // charged anyway. See the submit-abort guard in the catch block below.
            const abortTimer = setTimeout(() => abortController.abort(), 30000);
            // Marks the phase this abort would belong to. Once a response is parsed and
            // we hold a jobId, `billedJobId` takes over as the guard.
            submitInFlight = true;
            let response;
            try {
                response = await fetch(ajaxUrl, {
                    method: 'POST',
                    body: formData,
                    signal: abortController.signal
                });
            } finally {
                clearTimeout(abortTimer);
            }
            const fetchMs = Date.now() - fetchStart;

            ccDiag('callAI() HTTP response: status=' + response.status + ' | ok=' + response.ok + ' | time=' + fetchMs + 'ms');
            
            if (!response.ok) {
                ccError('callAI() HTTP ERROR: status=' + response.status + ' statusText=' + response.statusText);
                throw new Error('Server error: ' + response.status);
            }

            // A response arrived, so the submit phase is over either way.
            submitInFlight = false;
            const rawText = await response.text();
            ccDiag('callAI() Raw response length=' + rawText.length + ' chars | preview=' + rawText.substring(0, 200));

            let data;
            // v15.4.31 FIX-CC-WAF-CHALLENGE-BURNS-PAID-JOB, submit side. Same reasoning as
            // pollJob(): an HTML body means the POST never reached ajax.php, so the retry
            // ladder below cannot help and its five attempts only widen the window in which
            // a charged job is lost. Raised before the generic JSON-parse handler so the
            // author is told what actually happened instead of "invalid JSON".
            if (ccLooksLikeHtml(rawText)) {
                ccError('callAI() SERVER RETURNED AN HTML PAGE, NOT JSON');
                ccError('callAI() Raw response (first 400 chars):', rawText.substring(0, 400));
                throw new CcFatalTransportError(
                    'The server returned a web page instead of the plugin response. This is a '
                    + 'security-challenge, maintenance or login page from your web server, not a '
                    + 'fault in the plugin or the AI provider. Ask your host to allow POST '
                    + 'requests to /mod/contentcreator/ajax.php for signed-in users.');
            }
            try {
                data = JSON.parse(rawText);
            } catch (jsonErr) {
                ccError('callAI() FAILED TO PARSE SERVER RESPONSE AS JSON');
                ccError('callAI() Raw response (first 1000 chars):', rawText.substring(0, 1000));
                pushDebugLogEntry({
                    type: 'AJAX_JSON_PARSE_FAIL',
                    contentType,
                    retryCount,
                    rawResponseLength: rawText.length,
                    rawResponsePreview: rawText.substring(0, 2000),
                    parseError: jsonErr.message
                });
                throw new Error('Server returned invalid JSON: ' + jsonErr.message);
            }
            
            // v11.45 ASYNC: if the start endpoint returned a jobId, poll until done.
            // pollJob() returns the inner {success, content, credits} payload so the
            // rest of callAI continues unchanged.
            if (data.async && data.jobId) {
                // v15.3.13: earn the retry. See ccIdempotencyHonoured.
                if (data.idempotency === true && !ccIdempotencyHonoured) {
                    ccIdempotencyHonoured = true;
                    ccLog('%c[CC] the server honours Idempotency-Key - an aborted submit can '
                        + 'now be retried instead of failing the section.', 'color: #10b981;');
                }
                ccDiag('callAI() ASYNC JOB queued | jobId=' + data.jobId + ' | polling every 3s (max ~6 min)');
                // From here the credits are spent. See FIX-CC-RETRY-RESUBMITS-BILLED-JOB above.
                billedJobId = data.jobId;
                data = await pollJob(ajaxUrl, data.jobId, M.cfg.sesskey, cmid);
                ccDiag('callAI() ASYNC JOB done | content items=' + (Array.isArray(data?.content) ? data.content.length : 'n/a'));
            }

            if (!data.success) {
                const errorStr = data.error || 'Unknown error';
                // v15.3.13: watch the contracts BEFORE throwing. A card-count contract
                // that has moved shows up as a failure, not as a warning, so checking it
                // only on the success path meant the guard could not fire on the one
                // symptom it was written for.
                ccWatchContracts(data, route);
                ccError('callAI() SERVER RETURNED ERROR: ' + errorStr);
                // v15.2.1 FIX-CC-BLIND-SERVER-ERROR. This next line was ccDiag(), which is
                // gated on CC_VERBOSE_LOG - a hardcoded `false` no site can change without a
                // new release. So the server's FULL error payload, the one thing that says
                // WHICH field failed and against WHAT range, has been printed to nowhere.
                //
                // The cost of that was nine releases. The General outage of 4 Sep was
                // diagnosed three times from static reading - word ranges, then field names,
                // then the repair prompt - each diagnosis survived code review, each shipped,
                // and each was disproven by the next production run showing the identical
                // error. Every one of those rounds would have been settled in one run by the
                // payload this line already had in hand.
                //
                // It is now unconditional and on the error channel. It runs only on the
                // failure path, so there is no hot-path cost, and it prints the vendor's own
                // response - not learner content. The route is included because the route
                // string is what the server keys its per-route expectations off (see the
                // `formData.append('route', ...)` comment above), and confirming what we
                // actually sent is the first question to answer when the server rejects a job.
                ccError('callAI() FULL SERVER RESPONSE (route=' + route + ', type=' + contentType
                    + '): ' + JSON.stringify(data).substring(0, 2000));
                pushDebugLogEntry({
                    type: 'AJAX_SERVER_ERROR',
                    contentType,
                    retryCount,
                    serverError: errorStr,
                    fullResponse: JSON.stringify(data).substring(0, 2000)
                });
                const is429 = errorStr.includes('429') || errorStr.includes('RESOURCE_EXHAUSTED') || errorStr.includes('Resource exhausted');
                // v11.41 FIX: Added "generation failed" / "invalid structure" to transient patterns.
                // These errors fire when PASS 1 returns truncated JSON (token limit hit).
                // Retrying with backoff gives the server a chance to succeed on a subsequent attempt.
                const isTransient = /API error: (?:0|408|5\d\d)\b|timeout|timed out|connection|curl|ECONNRESET|ETIMEDOUT|503|502|500|generation failed|invalid structure|empty response/i.test(errorStr);
                // v10.23: curl/OpenAI timeouts are ~180s waits. After that we need a meaningful
                // pause (20s base, doubling) before hammering the server again  -  not 3s.
                const isTimeoutError = /curl 28|OPENAI_TIMEOUT|timed out after \d/i.test(errorStr);
                if (billedJobId) {
                    ccError('callAI() job ' + billedJobId + ' was already submitted and charged - refusing to re-submit (FIX-CC-RETRY-RESUBMITS-BILLED-JOB). Failing this section instead of paying twice.');
                    throw new Error(errorStr);
                }
                if ((is429 || isTransient) && retryCount < MAX_RETRIES) {
                    const delay = is429
                        ? Math.min(BASE_DELAY_MS * Math.pow(2, retryCount), MAX_DELAY_MS)
                        : isTimeoutError
                            ? Math.min(20000 * Math.pow(2, retryCount), MAX_DELAY_MS)
                            : Math.min(3000 * Math.pow(2, retryCount), MAX_DELAY_MS);
                    const jitter = Math.random() * 1000;
                    const totalDelay = delay + jitter;
                    ccDiag('callAI() ' + (is429 ? '429 rate limit' : isTimeoutError ? 'timeout error' : 'transient error') + ' - waiting ' + Math.round(totalDelay) + 'ms before retry ' + (retryCount + 1) + '/' + MAX_RETRIES);
                    await new Promise(resolve => setTimeout(resolve, totalDelay));
                    return callAI(prompt, cmid, contentType, retryCount + 1, route, language, billingKey, qualityOut, idempotencyKey);
                }
                throw new Error(errorStr);
            }

            // v15.3.2: a SUCCESS can now carry unresolved quality problems.
            //
            // Until floor contract 2026-09-04.2 the server returned 502 when content was
            // left under floor, and the whole pack was thrown away. It now returns the
            // cards it did produce with success:true and qualityStatus "warning", which is
            // the right call - a teacher can review and fix a thin card, and cannot do
            // anything at all with an error. But it means the success path is no longer
            // proof the content is sound, and this function used to read exactly one field
            // off the response and discard the rest.
            //
            // Logged unconditionally, on the warn channel, for the same reason the failure
            // payload above is: the one release where this information was gated behind a
            // debug flag cost nine releases and three wrong diagnoses. The plugin's own
            // fieldIssues() independently measures these same fields and records them on
            // the card, so the teacher is told either way - but when the server has already
            // named the exact fields it could not fix, that belongs in the log next to them.
            const _verdict = ccQuality(data, route, contentType);

            ccDiag('callAI() SUCCESS | content length=' + (data.content?.length || 0) + ' chars');
            // Hand the verdict back through the caller's out-object. Sections generate
            // concurrently (Promise.all(workers)), so each call owns its own out-object
            // and one section's warning can never be attributed to another's cards.
            if (qualityOut) { qualityOut.verdict = _verdict; }
            return data.content;
        } catch (error) {
            ccError('callAI() EXCEPTION: ' + error.message);
            const errorMsg = error.message || '';
            // v15.4.31: a transport fault is never retried, whatever its wording. Checked
            // by TYPE rather than by matching the message, because every other branch in
            // this function classifies on prose and that is exactly how the WAF challenge
            // came to be treated as transient in the first place.
            if (error && error.ccFatal) { throw error; }

            const is429 = errorMsg.includes('429') || errorMsg.includes('RESOURCE_EXHAUSTED') || errorMsg.includes('Resource exhausted');
            // v10.25: AbortError fires when our 175-second client deadline fires  -  treat it
            // as a timeout transient so it retries with the longer 20s base delay.
            // Belt-and-suspenders: also check error.name === 'TimeoutError' (AbortSignal.timeout()
            // in some browsers), and match 'aborted'/'abort' in the message itself as a fallback
            // in case error.name is not exactly 'AbortError' in non-standard environments.
            const isAbort = error.name === 'AbortError' || error.name === 'TimeoutError';
            // v11.41 FIX: Added "generation failed" / "invalid structure" / "empty response" to transient patterns (mirrors !data.success branch above).
            const isTransient = isAbort || /API error: (?:0|408|5\d\d)\b|timeout|timed out|aborted|abort|connection|curl|ECONNRESET|ETIMEDOUT|503|502|500|Failed to fetch|NetworkError|Load failed|generation failed|invalid structure|empty response/i.test(errorMsg);
            const isTimeoutError = isAbort || /curl 28|OPENAI_TIMEOUT|timed out after \d/i.test(errorMsg);
            // v10.25: Abort retries are capped at 3 (not MAX_RETRIES=5). Each abort waits
            // 175s for the server + 20-32s backoff; 5 retries = ~17 minutes of invisible
            // spinning. 3 retries = ~10 minutes max, still giving multiple recovery chances
            // without holding the user hostage indefinitely.
            const abortMaxRetries = 3;
            const effectiveMaxRetries = isAbort ? abortMaxRetries : MAX_RETRIES;
            if (billedJobId) {
                // Covers the OPENAI_TIMEOUT / poll-exhaustion throws out of pollJob(), which are
                // by definition post-submit: the job is running and paid for. Re-submitting here
                // was the single largest credit-burn path in the client.
                ccError('callAI() job ' + billedJobId + ' was already submitted and charged - refusing to re-submit (FIX-CC-RETRY-RESUBMITS-BILLED-JOB). Failing this section instead of paying twice.');
                throw error;
            }
            if (isAbort && submitInFlight) {
                // v15.3.7 FIX-CC-SUBMIT-ABORT-RESUBMITS. We aborted while the submit was
                // still open, so we do not know whether the server got far enough to
                // create and charge a job - and it usually did, because its own ceiling
                // on that call is 180s. Guessing "no job exists" is what bought the same
                // section up to four times.
                //
                // v15.3.13: that guess is no longer a guess, IF this server has been seen
                // honouring Idempotency-Key. Re-POSTing with the same key returns the
                // original job rather than creating a second, so the blip costs a few
                // seconds instead of the section. Gated on the acknowledgement rather than
                // on a version number, because being wrong here costs the author money.
                if (ccIdempotencyHonoured && retryCount < effectiveMaxRetries) {
                    ccWarn('[CC] submit aborted with no jobId - re-submitting with the same '
                        + 'Idempotency-Key. The server honours it, so this returns the '
                        + 'original job rather than buying the section twice.');
                    await new Promise(function(r) { setTimeout(r, 1500); });
                    return callAI(prompt, cmid, contentType, retryCount + 1, route, language,
                        billingKey, qualityOut, idempotencyKey);
                }
                // Otherwise fail this section. It lands in "N sections need attention" and
                // the author can retry it deliberately from Regenerate Failed, which
                // costs one call they chose to spend rather than three they did not.
                ccError('callAI() submit aborted with no jobId - '
                    + 'the server has not acknowledged Idempotency-Key on this run, so it may '
                    + 'already have created and charged this job. Failing the section rather '
                    + 'than re-submitting (FIX-CC-SUBMIT-ABORT-RESUBMITS). '
                    + 'Use "Regenerate Failed" to retry it.');
                throw error;
            }
            if ((is429 || isTransient) && retryCount < effectiveMaxRetries) {
                const delay = is429
                    ? Math.min(BASE_DELAY_MS * Math.pow(2, retryCount), MAX_DELAY_MS)
                    : isTimeoutError
                        ? Math.min(20000 * Math.pow(2, retryCount), MAX_DELAY_MS)
                        : Math.min(3000 * Math.pow(2, retryCount), MAX_DELAY_MS);
                const jitter = Math.random() * 1000;
                const totalDelay = delay + jitter;
                ccDiag('callAI() ' + (is429 ? '429 rate limit' : isTimeoutError ? 'timeout error' : 'transient error') + ' (catch) - waiting ' + Math.round(totalDelay) + 'ms before retry ' + (retryCount + 1) + '/' + effectiveMaxRetries);
                await new Promise(resolve => setTimeout(resolve, totalDelay));
                return callAI(prompt, cmid, contentType, retryCount + 1, route, language, billingKey, qualityOut, idempotencyKey);
            }
            ccError('callAI() FATAL - no more retries (' + retryCount + '/' + effectiveMaxRetries + '), throwing error: ' + error.message);
            pushDebugLogEntry({
                type: 'AJAX_EXCEPTION',
                contentType,
                retryCount,
                errorMessage: error.message,
                errorStack: error.stack
            });
            throw error;
        }
    };

    // ===================================================================
    // v7.4.7: AI Image Generation for Topics
    // Generates one image per PC/topic to display at top of slide
    // ===================================================================
    /**
     * v16.3.45: every text card gets a picture of its own at build time (until now only a teacher opening the
     * finished course made them, so a course nobody had opened showed the topic picture on every card).
     * Same request as player5.generateCardImage. Cards 1.. only: card 0 keeps the topic picture.
     * Returns the number of pictures made. Never throws.
     */
    const generateCardImagesForSection = async(section, cards, context, cmid) => {
        let made = 0;
        if (!section || !Array.isArray(cards) || cards.length < 2 || !section.id) {
            return made;
        }
        const jobs = [];
        for (let k = 1; k < cards.length; k++) {
            const c = cards[k];
            if (c && !c.failed && !(c.image && c.image.url) && c.cardType !== 'activity') {
                jobs.push(k);
            }
        }
        const one = async(k) => {
            const card = cards[k];
            const panels = (Array.isArray(card.sceneParts) && card.sceneParts.length ? card.sceneParts
                : (Array.isArray(card.keyPoints) ? card.keyPoints : []));
            let body = panels.map((x) => (typeof x === 'string' ? x
                : ((x && (x.text || x.content || x.description || x.title)) || ''))).filter(Boolean).join(' ');
            body = (body || card.bodyText || card.content || card.keyTakeaway || card.description || '').toString();
            const title = card.title || card.heading || section.title || '';
            const requestData = {
                subtopicKey: section.billingKey || '',
                sectionId: String(section.id || '') + '-c' + k,
                slideTitle: title,
                slideDescription: body.substring(0, 500),
                requirements: '',
                topicTitle: context?.unitTitle || section.title || '',
                unitCode: context?.unitCode || '',
                unitTitle: context?.unitTitle || '',
                industry: context?.industry || '',
                subIndustry: context?.subIndustry || context?.industrySector || '',
                workplace: context?.workplace || '',
                jobRole: context?.jobRole || context?.jobTitle || '',
                country: context?.country || 'Australia',
                state: context?.state || '',
                route: section.route || context?.route || context?.mode || 'vet',
                scenarioContext: (title + '. ' + body).substring(0, 600),
                aspectRatio: '2:3'
            };
            try {
                const formData = new FormData();
                formData.append('action', 'generate_image');
                formData.append('cmid', cmid);
                formData.append('sesskey', M.cfg.sesskey);
                formData.append('data', JSON.stringify(requestData));
                const response = await CcState.fetchWithDeadline(M.cfg.wwwroot + '/mod/contentcreator/ajax.php', {
                    method: 'POST',
                    body: formData
                }, 'Card image generation', 210000);
                if (!response.ok) {
                    return;
                }
                const data = JSON.parse(await response.text());
                if (data.success && data.images && data.images.length > 0 && data.images[0].url) {
                    card.image = {
                        url: data.images[0].url,
                        prompt: data.images[0].prompt || title,
                        generatedAt: new Date().toISOString()
                    };
                    made++;
                }
            } catch (e) {
                ccWarn('generateCardImagesForSection() card ' + k + ' failed: ' + (e && e.message));
            }
        };
        // Two at a time within a section; sections already run in parallel.
        for (let i = 0; i < jobs.length; i += 2) {
            await Promise.all(jobs.slice(i, i + 2).map(one));
        }
        return made;
    };

    const generateTopicImage = async(section, context, cmid) => {
        ccDiag('generateTopicImage() START | section="' + (section?.title || 'NO TITLE') + '" | cmid=' + cmid);
        
        try {
            const requestData = {
                slideTitle: section.title,
                slideDescription: section.description || '',
                requirements: (section.keyPoints || section.requirements || []).slice(0, 3).join('. '),
                topicTitle: section.topicTitle || context?.unitTitle || section.title || '',
                route: section.route || context?.mode || 'vet',
                unitCode: context?.unitCode || '',
                unitTitle: context?.unitTitle || '',
                industry: context?.industry || '',
                subIndustry: context?.subIndustry || '',
                workplace: context?.workplace || '',
                jobRole: context?.jobRole || '',
                country: context?.country || 'Australia',
                state: context?.state || '',
                // v10.27: hook-scenario narrative context so the image depicts the actual job story
                scenarioContext: section.scenarioContext || '',
                // v13.98.2: the BULK image route sent no aspect ratio at all, while the
                // single-slide route in player5.js has always sent '16:9'. Almost every
                // image in a pack comes through THIS path, so almost every image was
                // being generated at the model's default (square) and then displayed in
                // a 16:9-ish box by .cc5-slide-image (width:100%, max-height:480px,
                // object-fit:cover). A square source in that box is cropped to about 40%
                // of its own height and scaled UP to the container width - which is a
                // large part of what "the images look low res" actually is.
                //
                // The vendor decides the pixel dimensions; this at least stops it
                // composing for a shape the player never displays.
                aspectRatio: '2:3', // v16.0.3: tall, for the frame beside the cards
                // v15.3.7 FIX-CC-BULK-IMAGE-BILLING-KEY: the bulk image route sent
                // neither of these, so every image generated during a build was billed
                // as an uncovered image.
                //
                // ajax.php reads exactly `subtopicKey` and `sectionId` out of this blob
                // and forwards them to the vendor, which covers the FIRST image for each
                // section inside that subtopic's price and charges regeneration
                // separately. Both arrived empty on every call from this path, so the
                // vendor could not match any of them to a paid subtopic: a 15-section
                // pack with images on paid 15 separate image generations ON TOP of the
                // subtopic price that already covered them.
                //
                // This is the MAIN image path - the comment above says so, and both of
                // the other two paths (player5.js bulk and single-slide) have sent these
                // since v13.95.2. Same defect class as FIX-CC-SUBTOPIC-BILLING-KEY, and
                // the same one the "URGENT revenue leak" doc records; unlike TTS there is
                // no server-side image cache to absorb it.
                subtopicKey: section.billingKey || '',
                sectionId: String(section.id || '')
            };

            ccDiag('generateTopicImage() Request data:', JSON.stringify(requestData).substring(0, 300));

            const formData = new FormData();
            formData.append('action', 'generate_image');
            formData.append('cmid', cmid);
            formData.append('sesskey', M.cfg.sesskey);
            formData.append('data', JSON.stringify(requestData));

            const imgUrl = M.cfg.wwwroot + '/mod/contentcreator/ajax.php';
            const fetchStart = Date.now();
            // v13.93.3: image generation runs 100s+ against ajax.php's 180s ceiling and
            // had no client deadline at all, so a stalled image hung its section forever.
            const response = await CcState.fetchWithDeadline(imgUrl, {
                method: 'POST',
                body: formData
            }, 'Image generation', 210000);
            const fetchMs = Date.now() - fetchStart;

            ccDiag('generateTopicImage() HTTP response: status=' + response.status + ' | time=' + fetchMs + 'ms');

            if (!response.ok) {
                ccError('generateTopicImage() HTTP ERROR: status=' + response.status);
                pushDebugLogEntry({
                    type: 'IMAGE_HTTP_ERROR',
                    sectionTitle: section?.title,
                    httpStatus: response.status
                });
                return null;
            }

            const rawText = await response.text();
            ccDiag('generateTopicImage() Raw response length=' + rawText.length + ' | preview=' + rawText.substring(0, 200));

            let data;
            try {
                data = JSON.parse(rawText);
            } catch (jsonErr) {
                ccError('generateTopicImage() FAILED TO PARSE RESPONSE AS JSON:', jsonErr.message);
                ccError('generateTopicImage() Raw (first 500):', rawText.substring(0, 500));
                pushDebugLogEntry({
                    type: 'IMAGE_JSON_PARSE_FAIL',
                    sectionTitle: section?.title,
                    rawResponsePreview: rawText.substring(0, 1000),
                    parseError: jsonErr.message
                });
                return null;
            }

            if (data.success && data.images && data.images.length > 0) {
                ccDiag('generateTopicImage() SUCCESS | images=' + data.images.length + ' | url=' + (data.images[0].url || '').substring(0, 80));
                return {
                    url: data.images[0].url,
                    prompt: data.images[0].prompt || section.title,
                    generatedAt: new Date().toISOString()
                };
            } else {
                ccWarn('generateTopicImage() SERVER RETURNED success=' + data.success + ' | error=' + (data.error || 'none') + ' | images=' + (data.images?.length || 0));
                pushDebugLogEntry({
                    type: 'IMAGE_GEN_FAIL',
                    sectionTitle: section?.title,
                    serverSuccess: data.success,
                    serverError: data.error || null,
                    imagesCount: data.images?.length || 0,
                    fullResponse: JSON.stringify(data).substring(0, 1000)
                });
                return null;
            }
        } catch (error) {
            ccError('generateTopicImage() EXCEPTION:', error.message);
            pushDebugLogEntry({
                type: 'IMAGE_EXCEPTION',
                sectionTitle: section?.title,
                errorMessage: error.message,
                errorStack: error.stack
            });
            return null;
        }
    };

    // ===================================================================
    // v9.15: Get failed card sequence (placeholder cards when AI fails)
    // Route-aware: returns correct number of cards with correct cardTypes
    // MUST be defined before generateFiveCardSequence (no hoisting for const)
    // ===================================================================
    const getFailedCardSequence = (topic, mode, errorReason = 'AI generation failed', activitiesEnabledParam) => {
        ccError('getFailedCardSequence() RETURNING FAILURE CARDS | topic="' + (topic?.title || topic?.name || 'UNKNOWN') + '" | mode=' + mode + ' | reason=' + errorReason);
        pushDebugLogEntry({
            type: 'FAILED_CARD_SEQUENCE',
            topicTitle: topic?.title || topic?.name,
            mode,
            errorReason
        });
        const cardTypes = getExpectedCardOrder(mode, activitiesEnabledParam);
        const now = Date.now();

        return cardTypes.map((cardType, index) => ({
            cardType,
            id: `${topic.id || 'topic'}_card_${index + 1}`,
            topicId: topic.id,
            topicTitle: topic.title || topic.name,
            cardIndex: index,
            description: `AI generation failed for "${topic.title || topic.name}". Please use "Regenerate Failed" to retry.`,
            keyFacts: [],
            requirements: [],
            positiveList: [],
            negativeList: [],
            terminology: [],
            generated: false,
            failed: true,
            failedAt: now,
            failureReason: errorReason
        }));
    };

    // ===================================================================
    // v11.73: VALIDITY GATE  -  replaces the old dual scoring system.
    // ChatGPT analysis: the engineered prompt already guarantees quality.
    // The old scorer was double-marking the prompt's output, triggering unnecessary
    // retries and hard failures on content that was perfectly usable.
    // This validator only blocks genuinely broken content:
    //   wrong card count, missing required fields, empty content,
    //   broken decision-point structure, mental-model with <3 steps.
    // ===================================================================
    // ===================================================================
    // v13.85: MEASURED CONTENT QUALITY
    //
    // The only live gate is validateCards() below, which checks card count, cardType
    // presence, a title on three card types, decision-point options and mental-model
    // step count.
    //
    // v13.96 UPDATE: the dead scoring machinery this comment used to describe -
    // scoreQualityGate, scoreAuditDefensibility, enterprise_qa.js and
    // quality_scoring.js - has been DELETED. It had been exported, built and shipped
    // while called from nowhere since v11.73, and it had drifted: it described card
    // shapes that no longer existed (six legacy card types on routes that generate
    // seven unified ones) and scoring rules that failed good content (any card
    // mentioning "email" or "meeting" scored zero as "not office-safe"). Four of the
    // seven specifications for card 6 in this repo were unreachable, which is how the
    // three unified routes were able to drift apart without anyone noticing.
    //
    // That drift is why the 24 August proof run passed 190 of 190 cards while shipping
    // doubled words, US spellings, unexpanded acronyms, 43-word sentences,
    // 411-word screens and sentences duplicated across cards: nothing in the
    // shipping pipeline looked for any of them.
    //
    // v13.89 UPDATE: these checks are REPORT-ONLY. They no longer drive the repair
    // pass - that behaviour shipped in v13.85-13.87 and was withdrawn in v13.88/13.89.
    // They are measured, logged, and stamped on the card as `qualityIssues` /
    // `contentWords`. Nothing they find changes what is generated, so they cannot
    // make content worse. A readability score must never be able to send a section to
    // getFailedCardSequence() and replace real content with placeholders - that would
    // be a far worse outcome than prose that reads two grades high. A repair pass
    // still runs for genuine STRUCTURAL failure, exactly as it did in 13.83.
    // ===================================================================

    /** Fields that hold markup, identifiers or media rather than learner-facing prose. */
    // v13.96 FIX-CC-DEPTH-DOUBLECOUNT: the four names after attemptCount are the VENDOR
    // spellings that normalizeCardSchema() aliases and then deliberately RETAINS -
    // keyPoints -> sceneParts/conceptInsights, standardItems -> goodItems,
    // errorItems -> badItems, and items -> a copy of one of those. Both copies were
    // walked, so every card measured roughly twice its real length: a genuinely 75-word
    // card reported 150 and cleared a 140 floor. The telemetry added in v13.87 to detect
    // thin packs could not detect them, and contentWords stamped on every shipped card
    // has been inflated the same way. Excluding the vendor-name copies counts each
    // string exactly once. The floors below are recalibrated to match.
    const CC_NON_PROSE_KEYS = /^(voiceoverText|voiceover|audioUrl|imageUrl|imagePrompt|image|icon|id|cardType|type|contrastType|slideHtml|html|url|src|class|className|topicId|topicTitle|qualityAction|failureReason|correct|isCorrect|generatedAt|cardIndex|attemptCount)$/;

    /**
     * v13.96: the retained VENDOR-name copies, excluded so each string is counted once.
     *
     * normalizeCardSchema() aliases the vendor field names onto the internal ones and
     * then deliberately RETAINS both copies (the v13.86 deletes were reverted in v13.89
     * because dropping them was implicated in content loss). Walking both meant every
     * card measured roughly twice its real length.
     *
     * `items` is NOT in this list, because it is not always an alias: on the mistakes
     * card it is the canonical field that the renderer and the narrator both read, built
     * from errorItems. Excluding it flatly made the entire mistakes card measure zero.
     * It is handled per card type in ccDedupeKeysFor() below instead.
     */
    const CC_ALIAS_KEYS = /^(keyPoints|standardItems|errorItems)$/;

    /**
     * v13.96: the legalLink panel is assembled from heading + keyInfo + summaryLine that
     * are already counted on the card, so counting the panel too triple-counts card 2.
     */
    const CC_DERIVED_KEYS = /^(legalLink)$/;

    /**
     * v13.96: which duplicate keys to skip for a given card.
     *
     * @param {Object} card The card being measured.
     * @return {Function} Predicate: true when the key is a duplicate and must be skipped.
     */
    const ccDedupeKeysFor = function(card) {
        // competency-summary is the one card where `items` is a copy of standardItems
        // (see normalizeCardSchema). Everywhere else - mistakes above all - it is the
        // only copy of the content and must be counted.
        const itemsIsAlias = !!(card && card.cardType === 'competency-summary');
        // v15.3.7: on a decision-point, `question` is normalizeCardSchema's copy of
        // `heading` (or of `summaryLine`) - the vendor emits no `question` field, so the
        // prompt asks for the decision to be carried in fields that survive and it is
        // reassembled here. Both copies are retained, so the scenario line was counted
        // twice on every decision-point on every route.
        //
        // That is not cosmetic: harvestCardText feeds contentWords, readabilityIssues,
        // duplicateSentenceIssues, concretenessIssues and specificDensityIssues. A card
        // measuring ~40 words when it holds ~28 reads as longer and denser than it is,
        // and the duplicate-sentence check was being handed a genuine duplicate that the
        // model never wrote. Skip whichever copy is redundant, never both, and only when
        // they are actually identical - a route where the two differ keeps both.
        const dupQuestionKey = (function() {
            if (!card || card.cardType !== 'decision-point' || !card.question) { return null; }
            if (card.heading && card.heading === card.question) { return 'heading'; }
            if (card.summaryLine && card.summaryLine === card.question) { return 'summaryLine'; }
            return null;
        }());
        // v15.3.13: `questions` (schema v2) and `question`/`options` (v1) are the same
        // content twice over. normalizeCardSchema keeps both deliberately - the quality
        // checks, the voiceover builder and several suites read the v1 pair - but
        // harvesting both counts question one twice, which is the v15.3.7 defect above
        // arriving by a new route.
        //
        // Which copy to skip depends on which is complete, and the choice matters:
        //
        //   - One question (every v1 card, and every pack already in a database): the
        //     legacy pair holds all of it, so skip `questions`. Harvested text is then
        //     byte-identical to what this function returned before v15.3.13, including
        //     field ORDER - and field order feeds splitSentences, so a reshuffle would
        //     move sentence boundaries and quietly re-tune readabilityIssues and
        //     duplicateSentenceIssues on content nobody had changed.
        //   - Three questions: the legacy pair is only question one, so skip IT and count
        //     the full set. Otherwise two thirds of the quiz would be invisible to every
        //     length, density and banned-word check the plugin runs.
        // v15.3.18: gated on the card type. `questions` only ever means the quiz on a
        // decision-point; a stray copy on another card - which the vendor's schema permits
        // and the model has actually produced - would otherwise have its `question` and
        // `options` keys skipped and its three entries harvested as that card's own prose.
        const _isDp = !!(card && card.cardType === 'decision-point');
        const multiQuestion = !!(_isDp && Array.isArray(card.questions) && card.questions.length > 1);
        const hasQuestions = !!(_isDp && Array.isArray(card.questions) && card.questions.length);
        // The `depth` argument exists for the two question rules below and nothing else.
        //
        // The predicate is built once from the CARD and then applied at EVERY level of the
        // walk. That was harmless while every rule named a key that only ever appears on a
        // card. The question rules broke it, because `question` and `options` are also the
        // key names INSIDE each entry of `questions` - so skipping them card-wide skipped
        // them inside the array too, and a three-question decision-point harvested to the
        // empty string. Not two thirds missing: all of it. Every check that reads harvested
        // text - word count, readability, duplicate sentences, padding, specific density,
        // the Policy invented-figure guard - saw a blank card and passed it.
        //
        // Worse than that, it could destroy good content: the repair-regression guard
        // compares the candidate's total harvested words against the previous version's and
        // discards a repair that came back shorter. A repair that upgraded a one-question
        // card to three would have scored zero and been thrown away.
        //
        // Found by an adversarial review of this release, not by the suite that shipped
        // with it - which is why tests/js/test-quiz-three-questions.js now asserts the
        // harvested text of a three-question card directly.
        return function(key, depth) {
            if (CC_NON_PROSE_KEYS.test(key)) { return true; }
            if (CC_ALIAS_KEYS.test(key)) { return true; }
            if (CC_DERIVED_KEYS.test(key)) { return true; }
            if (itemsIsAlias && key === 'items') { return true; }
            if (dupQuestionKey && key === dupQuestionKey) { return true; }
            // Card-level only. Inside `questions`, `question` and `options` are the
            // content, not a duplicate of it.
            if (depth === 0 && hasQuestions && !multiQuestion && key === 'questions') { return true; }
            if (depth === 0 && multiQuestion && (key === 'question' || key === 'options')) { return true; }
            return false;
        };
    };

    /**
     * Collect every learner-facing string on a card into one block of prose.
     *
     * @param {Object|Array|String} node Card, or any node within it.
     * @param {Number} depth Recursion guard.
     * @return {String} Space-joined prose.
     */
    const harvestCardText = function(node, depth, skipKey) {
        depth = depth || 0;
        if (depth > 6 || node === null || node === undefined) { return ''; }
        if (typeof node === 'string') { return node; }
        // v13.96: the skip predicate is decided once, from the CARD, and carried down.
        if (depth === 0) { skipKey = ccDedupeKeysFor(node); }
        if (!skipKey) { skipKey = function(k) { return CC_NON_PROSE_KEYS.test(k); }; }
        if (Array.isArray(node)) {
            return node.map(function(item) { return harvestCardText(item, depth + 1, skipKey); })
                .filter(Boolean).join(' ');
        }
        if (typeof node !== 'object') { return ''; }
        return Object.keys(node).map(function(key) {
            if (skipKey(key, depth)) { return ''; }
            return harvestCardText(node[key], depth + 1, skipKey);
        }).filter(Boolean).join(' ');
    };

    /**
     * v14.1.1: same traversal as harvestCardText(), but inserts a sentence-terminating
     * period between two joined fields when the first does not already end in
     * [.!?]. harvestCardText() joins every field with a single space and no
     * punctuation, which is correct for the checks that only look for keywords or
     * substrings (sourceAnchorIssues, subjectDriftIssues, and so on) - but it means a
     * short "title" field glued straight onto the next field's first word reads, to
     * splitSentences(), as one run-on sentence. That produced false "longest sentence
     * exceeds limit" flags on well-formed content, on every title-bearing card type
     * (hook-scenario, applied-scenario, concept-explainer, mental-model), because the
     * title and the sentence after it were never a single sentence to begin with.
     *
     * Scoped to the two checks that actually split text into sentences
     * (readabilityIssues, duplicateSentenceIssues) rather than changing
     * harvestCardText() itself, so the many other checks that rely on its plain
     * space-joined output are untouched.
     *
     * @param {Object|Array|String} node Card, or any node within it.
     * @param {Number} depth Recursion guard.
     * @return {String} Space-joined prose with sentence boundaries preserved between fields.
     */
    const harvestCardTextForSentences = function(node, depth, skipKey) {
        depth = depth || 0;
        if (depth > 6 || node === null || node === undefined) { return ''; }
        if (typeof node === 'string') { return node; }
        if (depth === 0) { skipKey = ccDedupeKeysFor(node); }
        if (!skipKey) { skipKey = function(k) { return CC_NON_PROSE_KEYS.test(k); }; }
        var join = function(parts) {
            return parts.filter(Boolean).reduce(function(acc, part) {
                if (!acc) { return part; }
                var needsStop = !/[.!?]['")\]]?$/.test(acc.trim());
                return acc + (needsStop ? '.' : '') + ' ' + part;
            }, '');
        };
        if (Array.isArray(node)) {
            return join(node.map(function(item) {
                return harvestCardTextForSentences(item, depth + 1, skipKey);
            }));
        }
        if (typeof node !== 'object') { return ''; }
        return join(Object.keys(node).map(function(key) {
            if (skipKey(key, depth)) { return ''; }
            return harvestCardTextForSentences(node[key], depth + 1, skipKey);
        }));
    };

    /**
     * Approximate syllable count for an English word.
     *
     * Vowel-group heuristic with the usual silent-e and -le corrections. It is not
     * exact, and does not need to be: Flesch-Kincaid is only ever used here as a
     * relative signal with a wide tolerance band.
     *
     * @param {String} word A single word.
     * @return {Number} Syllable count, minimum 1.
     */
    const countSyllables = function(word) {
        var w = String(word).toLowerCase().replace(/[^a-z]/g, '');
        if (!w) { return 0; }
        if (w.length <= 3) { return 1; }
        w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '');
        w = w.replace(/^y/, '');
        var groups = w.match(/[aeiouy]{1,2}/g);
        return groups ? groups.length : 1;
    };

    /**
     * Split prose into sentences.
     *
     * @param {String} text Prose.
     * @return {Array} Trimmed, non-empty sentences.
     */
    const splitSentences = function(text) {
        return String(text || '')
            .split(/(?<=[.!?])\s+/)
            .map(function(sentence) { return sentence.trim(); })
            .filter(Boolean);
    };

    /** Reading-grade ceiling and sentence-length ceiling per route. */
    // v13.98.2: sentence caps raised to MATCH the caps the prompts state.
    //
    // They did not match, and the mismatch was the single largest cause of thin
    // content in this pipeline. The prompt asked for "EXACTLY 2 sentences, 42-58
    // words" while telling the model to keep sentences under 20 words, and this
    // validator then enforced 18. Two sentences of at most 18 words is 36 words -
    // so the 42-58 word range was ARITHMETICALLY IMPOSSIBLE, on every scenario card,
    // on all three unified routes, since the ranges were introduced in v13.94.3.
    //
    // Measured output sat at 28.1 and 27.1 words on the two scenario cards and 20.8
    // on the mistakes consequence: exactly two short sentences, every time. The model
    // was not ignoring the word ranges - it was obeying the constraint that made them
    // unreachable, which is the one it could actually satisfy.
    //
    // The prompts now ask for three short sentences, and these caps match what the
    // prompts say, so the ranges are reachable: 3 x 20 = 60 against a 42-58 ask.
    const CC_READABILITY_TARGET = {
        vet: { grade: 9, sentence: 20 },
        workplace: { grade: 9, sentence: 20 },
        pd: { grade: 11, sentence: 22 },
        // v13.98.3: 25 to match "Sentences under 25 words" in the prompt. This was the
        // only route whose validator was STRICTER than its own instruction.
        university: { grade: 14, sentence: 25 },
        // v13.92: general-audience explanatory prose, sentences capped at 22 by prompt.
        topicstext: { grade: 10, sentence: 22 },
        // v15.1.2: General was missing from this table from the day it became a route in
        // v15.0.0, so `CC_READABILITY_TARGET[mode] || CC_READABILITY_TARGET.pd` below
        // silently measured every General card against PD's targets. Nothing failed and
        // nothing warned - the fallback is what a missing route looks like. General is
        // general-audience explanatory prose, so it takes the same numbers as
        // Topics-and-Text rather than PD's professional-development register.
        // tests/js/test-field-ranges.js now asserts every route in CC_FIELD_SPECS has an
        // entry here, so the next new route cannot inherit someone else's limits in silence.
        general: { grade: 10, sentence: 22 },
        // v15.2.0: Policy reads like a workplace document, not a story - plain register,
        // short sentences, matching the 22-word cap its own prompt states.
        policy: { grade: 10, sentence: 22 }
    };

    /**
     * Measure reading grade and sentence length on every card.
     *
     * @param {Array} cards Normalised cards.
     * @param {String} mode Route mode.
     * @return {Array} Human-readable issue strings for the repair prompt.
     */
    const readabilityIssues = function(cards, mode) {
        var target = CC_READABILITY_TARGET[mode] || CC_READABILITY_TARGET.pd;
        var issues = [];
        cards.forEach(function(card, i) {
            var text = harvestCardTextForSentences(card, 0);
            var sentences = splitSentences(text);
            if (!sentences.length) { return; }
            // v15.4.26: Flesch-Kincaid is a formula over ENGLISH words and syllables, and
            // both counts here come from splitting on whitespace. Japanese, Chinese and
            // Thai have no word spaces and no syllable structure this counts, so a whole
            // card measured as one 1-word sentence and the grade came out as nonsense.
            // Report-only - these strings are in neither CC_REPAIRABLE nor CC_REVIEW_ONLY -
            // so it cost no credits, but it filled the author's quality issues with numbers
            // that meant nothing. Skipped rather than approximated: there is no honest
            // reading-grade formula for those scripts in this file.
            if (CC_HAN_ONE.test(text) || CC_THAI_ONE.test(text)) { return; }
            var words = sentences.join(' ').split(/\s+/).filter(Boolean);
            var label = 'Card ' + (i + 1) + ' (' + (card.cardType || 'unknown') + ')';

            // The grade formula needs enough text to be meaningful; a single clause
            // would skew it. Sentence length below is checked at any card size,
            // because one 43-word sentence is a defect however short the card.
            if (words.length >= 25) {
                var syllables = words.reduce(function(sum, w) { return sum + countSyllables(w); }, 0);
                var grade = (0.39 * (words.length / sentences.length))
                    + (11.8 * (syllables / words.length)) - 15.59;
                // 1.5 grades of tolerance: repair the real outliers, not every card.
                if (grade > target.grade + 1.5) {
                    issues.push(label + ': reads at grade ' + grade.toFixed(1) + ', target is ' +
                        target.grade + '. Rewrite in shorter sentences and plainer words. Do not cut content.');
                }
            }

            var longest = '';
            var longestWords = 0;
            sentences.forEach(function(sentence) {
                var n = sentence.split(/\s+/).filter(Boolean).length;
                if (n > longestWords) { longestWords = n; longest = sentence; }
            });
            if (longestWords > target.sentence) {
                issues.push(label + ': longest sentence is ' + longestWords + ' words, limit is ' +
                    target.sentence + '. Split it into two. Sentence: "' + longest.slice(0, 90) + '"');
            }

            // v15.1.2: this was a flat 320 for every card on every route, and it was
            // arithmetically impossible on five of the six routes. A card is built from
            // per-field ranges in CC_FIELD_SPECS; sum them and mental-model alone asks for
            // 332 words at its MINIMUM on VET and Workplace, 372 on PD and 416 on General,
            // and General's competency-summary asks 344. A card written exactly to
            // specification was therefore reported as over the limit, on every generation,
            // and no wording change could ever satisfy both rules at once.
            //
            // The limit now comes from the card's own specification - the same
            // getCardWordRange() the depth and repair checks already use - plus 15% of
            // slack for the connective words that sit between fields. So the rule becomes
            // "this card is longer than its own spec allows", which is meaningful, and
            // which a compliant card can always satisfy. The flat 320 stays only as the
            // fallback for a card type with no field spec at all.
            var ceiling = 320;
            if (Prompts && typeof Prompts.getCardWordRange === 'function') {
                var cardRange = Prompts.getCardWordRange(mode, card.cardType, card);
                if (cardRange && cardRange.max) {
                    ceiling = Math.round(cardRange.max * 1.15);
                }
            }
            if (words.length > ceiling) {
                issues.push(label + ': ' + words.length + ' words on one screen, limit is ' +
                    ceiling + '. Tighten the wording; do not delete a whole field.');
            }
        });
        return issues;
    };

    /** Minimum and target visible words per card, by route. */
    // v13.96: recalibrated against the de-duplicated count above. The old floors were set
    // when the measurement was running roughly 2x, so 140 was really asking for ~70 real
    // words - a third of what the prompt specifies. These are set just under the bottom of
    // each route's summed field ranges, so a card that hits its per-field minima passes and
    // only a genuinely short card trips.
    const CC_DEPTH_TARGET = {
        // v13.96: floors sit just below the THINNEST compliant card on each route, so a
        // pack written to the per-field minima passes and only genuinely short content
        // trips. The binding card is mental-model: 4 steps x (3-6 + 35-45 words) counts
        // about 152, which is why 165 was wrong. Re-derive these if the field ranges move.
        // v13.98: these are now only a FALLBACK, used for card types that have no entry
        // in Prompts.CC_FIELD_SPECS (the legacy types below, and anything a future route
        // adds before its specs are written). Every current card type gets a floor
        // derived from its own field ranges in depthIssues() instead - see the note
        // there, and getCardWordRange() in prompts.js.
        //
        // A single route-wide floor was never able to be correct. The old value of 145
        // was set below the thinnest compliant card and the v13.97.1 pack sailed through
        // it at ~143 words a card; raising it to the middle of the stated band would
        // have failed a fully compliant concept-explainer (154-220 on VET) and
        // mental-model (152-204) on every single generation. The band the prompts state
        // and the ranges their own fields sum to have never agreed.
        vet: { floor: 145, band: '180-300' },
        workplace: { floor: 145, band: '180-300' },
        pd: { floor: 145, band: '180-300' },
        university: { floor: 150, band: '170-260' },
        // v13.92: Topics-and-Text is deliberately the SHORT route. Two paragraphs of
        // 55-70 words is 110-140 visible words a card, so the floor sits below that
        // band rather than above it. Raising this without also raising the prompt's
        // word limits would make every card fail depth and drive a pointless repair.
        topicstext: { floor: 85, band: '110-150' },
        // v15.1.8: General was missing here too and fell through to `|| CC_DEPTH_TARGET.pd`
        // below - the same silent-fallback bug as CC_READABILITY_TARGET. Its per-field
        // ranges are now VET's, so its per-card depth is VET's; stating it explicitly means
        // the next change to PD's floor cannot move General's without anyone noticing.
        general: { floor: 145, band: '180-300' },
        // v15.2.0: same six card types as General, so the same per-card depth.
        policy: { floor: 145, band: '180-300' }
    };

    /**
     * v13.87: measure how much learner-facing content each card actually carries.
     *
     * This is the check the pipeline has never had, and it is the one that matters
     * most to the people using this plugin: the recurring complaint is that packs
     * come out THIN, and until now nothing measured that. Every "N+ words" floor in
     * the prompt was a voiceoverText floor - a field the player does not read on the
     * VET, Workplace or PD routes - so no learner-facing field had a floor at all,
     * and validateCards() had no minimum-length check of any kind.
     *
     * Worse, the readability work added in v13.85 pushes the other way: a 320-word
     * ceiling, an 18-word sentence cap and a plain-words rule all reward brevity.
     * Without a floor underneath them, "readable" and "thin" are the same direction.
     * This is the counterweight.
     *
     * Reported as a soft issue, so a thin card drives one repair pass and is never
     * the reason a section falls back to placeholder cards.
     *
     * @param {Array} cards Normalised cards.
     * @param {String} mode Route mode.
     * @return {Array} Human-readable issue strings for the repair prompt.
     */
    const depthIssues = function(cards, mode) {
        const target = CC_DEPTH_TARGET[mode] || CC_DEPTH_TARGET.pd;
        const thin = [];
        let packWords = 0;
        let scored = 0;

        cards.forEach(function(card, i) {
            // decision-point is a question with four options - it is meant to be
            // short, and holding it to a prose floor would push the model to pad the
            // one card where padding actively hurts.
            if (card.cardType === 'decision-point') { return; }

            const words = ccWordCount(harvestCardText(card, 0));
            packWords += words;
            scored++;

            // v13.98: the floor for THIS card type, derived from its own field specs,
            // rather than one number for the whole route.
            //
            // A single route-wide floor cannot be right: on VET a fully compliant
            // concept-explainer is 154-220 words and a fully compliant mental-model is
            // 152-204, so any floor high enough to catch a genuinely thin hook-scenario
            // (180-252) fails those two forever. Deriving it from the specs means a card
            // written to spec always passes and a thin one never does, on every route,
            // without anyone maintaining a second set of numbers.
            let floor = target.floor;
            let band = target.band;
            if (Prompts && typeof Prompts.getCardWordRange === 'function') {
                // v13.98.3: pass the card so a spec with a variable item count
                // (mental-model is 4-5 steps, frameworks 2-3, keyTerms 3-4) is costed on
                // what this card ACTUALLY returned. Costing a 5-step card at 4 told the
                // repair pass a compliant card was ~56 words over and should be cut.
                const range = Prompts.getCardWordRange(mode, card.cardType, card);
                if (range && range.min) {
                    // Just under the summed minima: fields not covered by a spec (a
                    // heading, a card title, the key takeaway) add words on top, so the
                    // sum is a true lower bound and needs a little tolerance.
                    floor = Math.round(range.min * 0.95);
                    band = range.min + '-' + range.max;
                }
            }
            if (words < floor) {
                thin.push({ n: i + 1, type: card.cardType || 'unknown', words: words, floor: floor, band: band });
            }
        });

        if (!scored) { return []; }

        const issues = [];
        // How to expand, said once. Repeating it per card would eat the repair
        // prompt's five-issue budget with the same sentence over and over.
        const how = ' EXPAND by adding NEW short sentences carrying specifics - a named piece ' +
            'of equipment, a time of day, a form or system, a consequence with a number or a ' +
            'timeframe. Never pad with adjectives, restate what is already there, or lengthen ' +
            'existing sentences.';

        // A pack can clear every card floor and still be thin overall, which is
        // exactly what "it used to be better" looks like once measured. Report the
        // section verdict FIRST so it survives the top-five slice.
        const mean = Math.round(packWords / scored);
        // v13.98: the section verdict is measured against what THIS section's card types
        // add up to when written to spec, not against a route-wide band the field specs
        // cannot actually produce. See getCardWordRange() in prompts.js.
        let expectedTotal = 0;
        let expectedScored = 0;
        cards.forEach(function(card) {
            if (card.cardType === 'decision-point') { return; }
            let min = null;
            if (Prompts && typeof Prompts.getCardWordRange === 'function') {
                const r = Prompts.getCardWordRange(mode, card.cardType, card);
                if (r && r.min) { min = r.min; }
            }
            if (min === null) { min = parseInt(target.band.split('-')[0], 10); }
            expectedTotal += min;
            expectedScored++;
        });
        const expectedMean = expectedScored ? Math.round(expectedTotal / expectedScored) : 0;
        if (expectedMean && mean < Math.round(expectedMean * 0.95)) {
            issues.push('THE WHOLE SECTION IS TOO THIN: it averages ' + mean + ' words of visible ' +
                'content per card. Written to the specification these cards average at least ' +
                expectedMean + '. Deepen every card below its own range, shortest first.' + how);
        }

        if (thin.length > 2) {
            // Collapse to one instruction naming every offender, so the repair pass
            // sees all of them rather than the first five. v13.98: each card now
            // carries its own derived band, so it is named per card.
            issues.push(thin.length + ' cards are below the word count their own fields require ' +
                'and MUST be expanded: ' + thin.map(function(t) {
                    return 'card ' + t.n + ' (' + t.type + ', ' + t.words + ' words, needs ' + t.band + ')';
                }).join(', ') + '.' + how);
        } else {
            thin.forEach(function(t) {
                issues.push('Card ' + t.n + ' (' + t.type + '): only ' + t.words + ' words of visible ' +
                    'content. Written to spec this card is ' + t.band + ' words.' + how);
            });
        }

        return issues;
    };

    // =========================================================================
    // v13.98: PER-FIELD MEASUREMENT
    //
    // depthIssues() above measures whole cards against a floor. That cannot see
    // uniform per-field shortfall, which is the failure mode that actually ships:
    // in the v13.97.1 Sports Nutrition pack 16 of 172 learner-facing fields (9%)
    // met the word ranges the prompt states, and the mistakes card was 0 of 50 -
    // yet the cards summed close enough to the floor to pass.
    //
    // The ranges now live in ONE place, Prompts.getFieldSpecs(mode), and both the
    // prompt prose and these checks read from it.
    // =========================================================================

    /** Words in a string, whitespace-delimited. */
    /**
     * v15.4.21: word count that is not an English-only assumption.
     * v15.4.22: and whose divisors are MEASURED rather than guessed.
     *
     * This was `trim().split(/\s+/)`, and every content range in this file is compared
     * against its result - the 10-16 words an option must be, the 12-25 its feedback must
     * be, the per-card floors, the "PACK IS WRITTEN SHORT" verdict, and the before/after
     * comparison the repair guard uses to reject a repair that lost content.
     *
     * Of the 53 languages in LANGUAGE_NAMES, FIVE are written without spaces between
     * words: ja, zh, cmn, yue and th. In those, a complete well-written option is ONE
     * whitespace token, so every option measured "below the 10-16 word range" - and that
     * message matches CC_REPAIRABLE, so each of those packs also spent its one repair
     * attempt per section, on every run, correcting content that was never wrong.
     * Measured on a Japanese decision-point card written to spec: 1 repairable parity
     * issue and 1 missing-feedback issue before this change, 0 and 0 after; an English
     * card scores 0 either way.
     *
     * THE DIVISORS COME FROM THIS PLUGIN'S OWN TRANSLATION TABLE. translations.js holds
     * 669 English UI strings and their translations in all 53 languages - the same
     * sentence written twice - so the characters-per-English-word ratio can be measured
     * rather than assumed. Over every pair of 4+ English words (n = 104-113 per language):
     *
     *     Japanese   2.76 Han+kana characters per English word   (p25 2.33, p75 3.50)
     *     Chinese    1.75 Han characters per English word        (p25 1.50, p75 2.00)
     *     Thai       5.00 Thai characters per English word       (p25 4.17, p75 6.00)
     *     Korean     0.78 WHITESPACE WORDS per English word
     *
     * Three things follow, and each of them corrects a guess made in v15.4.21:
     *
     * 1. Japanese and Chinese cannot share a divisor: 2.76 against 1.75 is a 58%
     *    difference, and both are written in Han. They are told apart by kana, which is
     *    present in Japanese prose and never in Chinese.
     * 2. KOREAN MUST NOT BE TOUCHED. v15.4.21 put Hangul in the same class as Han on the
     *    assumption that Korean is unspaced. It is not - it is spaced, at 0.78 words per
     *    English word - and dividing its syllables by 2 inflated a 12-word Korean sentence
     *    to 19, which would have let genuinely short Korean content pass every floor.
     * 3. Lao, Khmer, Myanmar and Tibetan were in v15.4.21's ranges and are gone. Not one
     *    of them is in LANGUAGE_NAMES, so no pack can be generated in them and the code
     *    was covering a case that cannot arise.
     *
     * WHICH END OF THE MEASURED RANGE TO TAKE. The medians above are the honest centre,
     * and using them was wrong for what this number is FOR. Every consumer of it in this
     * file is a MINIMUM - fieldIssues reports a field below its floor, optionParityIssues
     * reports an option below the 10-16 range, ccHasRealFeedback asks for six words - and
     * a minimum enforced on an estimate whose interquartile range is +/-25% will fail
     * content that is perfectly good. Measured: a faithful 25-character Japanese rendering
     * of a 12-word English option scores 9 against a floor of 10 at the median divisor,
     * and trips a repairable issue for being well written.
     *
     * So the divisor is the p25 of each measured distribution, not the median: the count
     * is deliberately generous, and a shortfall has to be real - roughly 25% below the
     * floor rather than one word - before it is reported. The failure that costs the
     * author is a false accusation with a paid repair attached; the failure that costs a
     * learner is thin content, and the vendor's own passes and the ratio checks (which are
     * relative and unaffected by any divisor) still see that.
     *
     * The ratios are drawn from UI strings, which are shorter than card prose, so treat
     * them as calibration rather than truth - but they are calibration against real
     * paired text, and these are gates, not measurements. ENGLISH AND EVERY OTHER SPACED
     * LANGUAGE IS UNCHANGED: with no character in these ranges the function takes the
     * same path it always did and returns the same number, so every existing range,
     * floor and threshold still means exactly what it meant.
     *
     * @param {String} str Any text.
     * @return {Number} Word count, or its measured equivalent for a script without spaces.
     */
    // Han (incl. Extension A and compatibility) plus kana and CJK punctuation. Hangul is
    // deliberately absent - Korean is space-separated. See the note above.
    const CC_HAN = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3000-\u303f]/g;
    // Hiragana and katakana: present in Japanese prose, absent from Chinese. This is what
    // separates a 2.76 divisor from a 1.75 one.
    const CC_KANA = /[\u3040-\u30ff]/;
    const CC_THAI = /[\u0e00-\u0e7f]/g;
    // v15.4.26: non-global twins for .test(). A /g regex carries lastIndex BETWEEN calls,
    // so `CC_HAN.test(x)` alternates true/false on the same string depending on how many
    // times it has been called before - a bug whose symptom is "works, except sometimes,
    // depending on what ran first". match() is unaffected, which is why the /g originals
    // stay for ccWordCount. Anything asking a yes/no question uses these.
    const CC_HAN_ONE = new RegExp(CC_HAN.source);
    const CC_THAI_ONE = new RegExp(CC_THAI.source);
    // p25 of each measured distribution, not the median - see "WHICH END" above.
    // (medians for reference: ja 2.76, zh 1.75, th 5.00.)
    const CC_CHARS_PER_WORD_JA = 2.33; // re-measured at v15.7.4 (2.29 in 15.7.2-15.7.3)
    const CC_CHARS_PER_WORD_ZH = 1.50;
    const CC_CHARS_PER_WORD_TH = 4.17;
    const ccWordCount = function(str) {
        var t = String(str || '').trim();
        if (!t) { return 0; }
        var han = (t.match(CC_HAN) || []).length;
        var thai = (t.match(CC_THAI) || []).length;
        if (!han && !thai) {
            // The English path - and the Korean, Vietnamese, Arabic, Hindi and every other
            // spaced path. Untouched.
            return t.split(/\s+/).filter(Boolean).length;
        }
        // Whatever is left once the unspaced runs are removed is still words: a mixed
        // sentence ("AVETMISS の報告は 30 日以内") has both, and both count.
        var rest = t.replace(CC_HAN, ' ').replace(CC_THAI, ' ').trim();
        var restWords = rest ? rest.split(/\s+/).filter(Boolean).length : 0;
        var perWord = CC_KANA.test(t) ? CC_CHARS_PER_WORD_JA : CC_CHARS_PER_WORD_ZH;
        return restWords + Math.round(han / perWord) + Math.round(thai / CC_CHARS_PER_WORD_TH);
    };

    /**
     * Read every value a field spec path points at.
     *
     * Path grammar: dot-separated segments; a segment ending "[]" iterates an array.
     *   'keyInfo'                     -> the string
     *   'legalLink.legalObligation'   -> nested string
     *   'sceneParts[].text'           -> one entry per array element
     *   'paragraphs[]'                -> the array elements themselves
     *
     * @param {Object} card The card.
     * @param {String} path The path.
     * @return {Array} [{index, text}] for each value found (missing values omitted).
     */
    const ccReadFieldPath = function(card, path) {
        var segs = String(path || '').split('.');
        var nodes = [{ index: null, value: card }];
        for (var s = 0; s < segs.length; s++) {
            var seg = segs[s];
            var isArr = seg.slice(-2) === '[]';
            var key = isArr ? seg.slice(0, -2) : seg;
            var next = [];
            nodes.forEach(function(n) {
                if (n.value === null || n.value === undefined) { return; }
                var v = key ? n.value[key] : n.value;
                if (v === null || v === undefined) { return; }
                if (isArr) {
                    if (!Array.isArray(v)) { return; }
                    v.forEach(function(item, i) {
                        next.push({ index: (n.index === null ? i : n.index), value: item });
                    });
                } else {
                    next.push({ index: n.index, value: v });
                }
            });
            nodes = next;
        }
        return nodes
            .map(function(n) {
                return { index: n.index, text: (typeof n.value === 'string') ? n.value : '' };
            })
            .filter(function(n) { return n.text.trim().length > 0; });
    };

    /**
     * v13.98.3: the same walk, WITHOUT dropping empty values.
     *
     * ccReadFieldPath compacts empties out, which is right when you are looking for
     * content and wrong when you are checking whether content is there. Two defects
     * came from the compacted version: a field that was absent, empty or a non-string
     * could never be reported as short (so a mistakes card with five blank
     * consequences measured as perfect), and paired reads went out of alignment.
     *
     * @param {Object} card The card.
     * @param {String} path The path.
     * @return {Array} [{index, text}] for every position the path reaches, empties kept.
     */
    const ccReadFieldPathRaw = function(card, path) {
        var segs = String(path || '').split('.');
        var nodes = [{ index: null, value: card }];
        for (var s = 0; s < segs.length; s++) {
            var seg = segs[s];
            var isArr = seg.slice(-2) === '[]';
            var key = isArr ? seg.slice(0, -2) : seg;
            var next = [];
            nodes.forEach(function(n) {
                if (n.value === null || n.value === undefined) { return; }
                var v = key ? n.value[key] : n.value;
                if (isArr) {
                    if (!Array.isArray(v)) { return; }
                    v.forEach(function(item, i) {
                        next.push({ index: (n.index === null ? i : n.index), value: item });
                    });
                } else {
                    next.push({ index: n.index, value: (v === undefined ? null : v) });
                }
            });
            nodes = next;
        }
        return nodes.map(function(n) {
            return { index: n.index, text: (typeof n.value === 'string') ? n.value : '' };
        });
    };

    /**
     * Resolve a spec's values, trying the canonical path first and then the vendor
     * aliases normalizeCardSchema() retains alongside it.
     *
     * @param {Object} card The card.
     * @param {Object} spec One field spec entry.
     * @return {Array} [{index, text}]
     */
    const ccReadSpecValues = function(card, spec) {
        var vals = ccReadFieldPath(card, spec.path);
        if (vals.length) { return vals; }
        var aliases = spec.alias || [];
        for (var a = 0; a < aliases.length; a++) {
            vals = ccReadFieldPath(card, aliases[a]);
            if (vals.length) { return vals; }
        }
        return [];
    };

    /**
     * v13.98: measure every learner-facing field against its stated range.
     *
     * Only SHORT fields are reported as issues. An over-long field is left alone:
     * readabilityIssues() already caps sentence length and the card at 320 words, and
     * a repair instruction to cut is how content gets deleted.
     *
     * @param {Array} cards Normalised cards.
     * @param {String} mode Route mode.
     * @return {Array} Issue strings naming the field, its count and its target.
     */
    const fieldIssues = function(cards, mode) {
        if (!Prompts || typeof Prompts.getFieldSpecs !== 'function') { return []; }
        var specs = Prompts.getFieldSpecs(mode);
        if (!specs) { return []; }
        var issues = [];
        var shortCount = 0;
        var measured = 0;

        cards.forEach(function(card, ci) {
            var cardSpecs = specs[card.cardType];
            if (!cardSpecs) { return; }
            // v15.3.13: a decision-point returned in the vendor's schema v2 carries ONE
            // feedback per question and plain-string options, so normalizeCardSchema puts
            // that feedback on the correct answer and leaves the three distractors empty.
            // CC_FIELD_SPECS asks for 30-44 words of feedback on all four, so a card
            // written EXACTLY to the published schema scored three "option feedback N: 0
            // words" issues, on every route, permanently - noise that occupies the card's
            // ten-issue slice and pushes real findings out of it.
            //
            // Exempted narrowly: only on a v2 card, only for feedback that is entirely
            // absent, and only when the question did supply its question-level line. A
            // v2 card whose correct answer has no feedback either is still reported, and
            // v1 cards are untouched. The exemption stops applying by itself once the
            // fields are filled.
            //
            // v15.4.19: this suppresses the NOISE, not the fault. It was written when
            // per-option feedback was something the vendor had not built yet, so an empty
            // distractor was simply the shape of the data. That has not been true since 5
            // September - the vendor implemented {text, feedback} - and treating it as
            // ordinary is how three releases shipped quizzes that mark an answer wrong and
            // explain nothing. What is dropped here is nine "0 words, needs 30-44" lines
            // per card, which would fill the card's ten-issue slice and push real findings
            // out of it. The fault itself is now raised ONCE per question, high in the
            // repair queue, by optionFeedbackIssues() - which is in CC_REPAIRABLE, so it
            // is also the thing that gets a paid repair.
            var _v2NoPerOptionFeedback = (card.cardType === 'decision-point'
                && Number(card.schemaVersion) >= 2
                && Array.isArray(card.questions)
                // v15.4.20: judge the array this function actually MEASURES, not all three
                // questions. The specs read `options[].feedback`, and normalizeCardSchema
                // points card.options at questions[0] - so questions 2 and 3 are not
                // measured here at all. With `.every()` a partial repair (question 1 fixed,
                // 2 and 3 still bare - the likeliest outcome of the new repair) switched
                // the exemption OFF for the whole card and let the noise it exists to
                // suppress back in on the one question that had just been fixed.
                && (function() {
                    var o = (card.questions[0] && card.questions[0].options) || [];
                    return o.filter(function(x) { return x && x.feedback; }).length === 1;
                })());
            var _skipEmptyOptionFeedback = false;
            cardSpecs.forEach(function(spec) {
                // Per VALUE, not per spec. Skipping the whole spec also skipped the ONE
                // option that does carry feedback - so on a v2 card the correct answer's
                // explanation, the only teaching a learner gets after answering, could be
                // two words long and nothing anywhere reported or repaired it.
                _skipEmptyOptionFeedback = _v2NoPerOptionFeedback
                    && /options\[\]\.feedback/.test(spec.path || '');
                var min = spec.min;
                var max = spec.max;
                // University frameworks: the stated range depends on how many were returned.
                if (spec.byCount && Array.isArray(card.frameworks)) {
                    var byN = spec.byCount[card.frameworks.length];
                    if (byN) { min = byN[0]; max = byN[1]; }
                }
                // v13.98.3: raw read, so an absent or empty field measures 0 and is
                // reported, instead of vanishing before it can be counted.
                var values = ccReadFieldPathRaw(card, spec.path);
                if (!values.length && spec.alias) {
                    for (var ai = 0; ai < spec.alias.length && !values.length; ai++) {
                        values = ccReadFieldPathRaw(card, spec.alias[ai]);
                    }
                }
                values.forEach(function(v) {
                    var n = ccWordCount(v.text);
                    // The three distractors of a schema-v2 question legitimately carry no
                    // feedback - the vendor's shape gives one line per question, and
                    // normalizeCardSchema puts it on the correct answer. Not measured, so
                    // the "written short" ratio is not skewed by them either.
                    if (_skipEmptyOptionFeedback && !String(v.text || '').trim()) { return; }
                    measured++;
                    if (n >= min) { return; }
                    shortCount++;
                    var where = 'Card ' + (ci + 1) + ' (' + (card.cardType || 'unknown') + ') ' +
                        spec.label + (v.index === null ? '' : ' ' + (v.index + 1));
                    issues.push(where + ': ' + n + ' words, needs ' + min + '-' + max + '. ' +
                        (spec.hint || 'Add a specific that carries information: a figure, a threshold, a named example or a named consequence.') +
                        ' Keep every sentence that is already there.');
                });
            });
        });

        // The per-field list can be long. Lead with the verdict so it survives the
        // repair prompt's five-issue slice, then keep the worst offenders.
        // The verdict is for a section written short THROUGHOUT, not one with a few
        // fields a word or two under. A handful of misses is ordinary drafting and the
        // per-field lines below already name them; the verdict is what tells a repair
        // pass that length is the whole problem, so it should only fire when it is.
        if (shortCount >= 6 && measured > 0 && (shortCount / measured) >= 0.2) {
            issues.unshift('THE PACK IS WRITTEN SHORT: ' + shortCount + ' of ' + measured +
                ' learner-facing fields are under their specified word range. This is the whole ' +
                'problem with the section - every field below needs MORE CONTENT, not longer ' +
                'sentences. Add specifics; never pad, never restate, never delete.');
        }
        return issues;
    };

    /**
     * v13.98: decision-point answer-length parity.
     *
     * The parity rule is stated in prose on every route in prompts.js and was enforced
     * nowhere. v13.97.1 shipped a correct answer of 27 words against distractors of 5,
     * 4 and 7 words, with the only justification clause attached to the correct one -
     * answerable by shape, without reading a word of the subject matter. Three further
     * questions failed the opposite way, every option a 3-9 word stub.
     *
     * @param {Array} cards Normalised cards.
     * @return {Array} Issue strings.
     */
    const optionParityIssues = function(cards) {
        var spec = (Prompts && Prompts.CC_OPTION_SPEC) || { min: 10, max: 16, maxRatio: 1.4 };
        var issues = [];
        cards.forEach(function(card, ci) {
            if (card.cardType !== 'decision-point') { return; }
            // v15.3.13: EVERY question, not just the first.
            //
            // This read card.options, which normalizeCardSchema points at questions[0].
            // On a three-question card that checked one question and silently passed the
            // other two - and the prompt's own rule says parity applies to all three.
            // Both failure modes this function exists to catch (a correct answer that is
            // visibly the longest, and four-word stubs) would have shipped on questions
            // 2 and 3, and both are in CC_REPAIRABLE, so the repair that exists for them
            // could never have fired either.
            var _qs = (Array.isArray(card.questions) && card.questions.length)
                ? card.questions : [{options: card.options}];
            _qs.forEach(function(_q, _qi) {
            var options = Array.isArray(_q.options) ? _q.options : null;
            if (!options || options.length < 2) { return; }
            var lens = options.map(function(o) { return ccWordCount(o && (o.text || o.option || '')); });
            var lo = Math.min.apply(null, lens);
            var hi = Math.max.apply(null, lens);
            var prefix = 'Card ' + (ci + 1) + ' (decision-point)'
                + (_qs.length > 1 ? ' question ' + (_qi + 1) : '');

            var stubs = [];
            lens.forEach(function(n, i) {
                if (n < spec.min) { stubs.push((i + 1) + ' (' + n + ' words)'); }
            });
            if (stubs.length) {
                issues.push(prefix + ': option ' + stubs.join(', option ') + ' below the ' +
                    spec.min + '-' + spec.max + ' word range. Rewrite EVERY option as a complete, ' +
                    'specific action of ' + spec.min + '-' + spec.max + ' words. A stub like ' +
                    '"Overlook client feedback" is not an answer anyone would choose.');
            }
            if (lo > 0 && hi / lo > spec.maxRatio) {
                var longest = lens.indexOf(hi) + 1;
                var correctIdx = -1;
                options.forEach(function(o, i) { if (o && o.correct) { correctIdx = i + 1; } });
                issues.push(prefix + ': option ' + longest + ' is ' + hi + ' words and the shortest ' +
                    'is ' + lo + '. Every option must be the same length and the same level of ' +
                    'detail (' + spec.min + '-' + spec.max + ' words each)' +
                    (longest === correctIdx
                        ? ', and option ' + longest + ' is the CORRECT one - the learner can pick it ' +
                          'without knowing anything. Move its reasoning into its feedback.'
                        : '.'));
            }
            });
        });
        return issues;
    };

    /**
     * v15.4.19 FIX-CC-NO-REASON-ON-WRONG-ANSWER: a wrong answer with nothing to say.
     *
     * Reported from the demo: "if they get it wrong there should be a reason why they got
     * it wrong - it used to have a reason for every wrong answer." It did. v1 cards carry
     * {text, feedback, correct} on all four options, and the player has always shown the
     * chosen option's feedback whichever way the learner answered.
     *
     * The regression came in with the vendor's schema v2. Its first published form carried
     * plain-string options and ONE feedback per question, so normalizeCardSchema puts that
     * line on the correct answer and leaves the three distractors with `feedback: ''` -
     * nothing to render, nothing to say. The vendor implemented per-option feedback on 5
     * September (v15.3.14: "options may now be a plain string or {text, feedback}"), and
     * the prompt asked for it - but it also told the model that plain strings were
     * acceptable "if you have nothing per-option to say", which is an invitation, and
     * fieldIssues() exempted the resulting empty fields from measurement, so nothing
     * reported the loss and no repair could fire on it. Three releases of quizzes that
     * mark an answer wrong and explain nothing.
     *
     * The escape hatch is gone from the prompt. This check is what makes that stick: a
     * distractor with no feedback, or a token one, is now a first-class repairable issue
     * rather than an exemption. It sits directly under option parity in the queue for the
     * same reason parity was moved there - it is not about how well a card teaches, it is
     * about whether the card teaches at all once the learner is wrong.
     *
     * @param {Array} cards Normalised cards.
     * @return {Array} Issue strings.
     */
    /**
     * v15.4.20: is there a real explanation in this string?
     *
     * v15.4.21: the character floor this carried is gone, because the reason for it is.
     * ccWordCount() is now script-aware, so a Japanese explanation measures in word units
     * like every other language and the ordinary floor applies. The floor is kept low on
     * purpose: this is a "did the model answer at all" test, not a length test, and
     * fieldIssues() owns length.
     *
     * @param {String} text The feedback text.
     * @return {Boolean} True if something was actually written here.
     */
    const ccHasRealFeedback = function(text) {
        var t = String(text || '').trim();
        if (!t) { return false; }
        // Far below the 30-44 words fieldIssues() asks for. A short reason beats silence.
        return ccWordCount(t) >= 6;
    };

    /**
     * v15.4.19 FIX-CC-NO-REASON-ON-WRONG-ANSWER: a wrong answer with nothing to say.
     *
     * Reported from the demo: "if they get it wrong there should be a reason why they got
     * it wrong - it used to have a reason for every wrong answer." It did. v1 cards carry
     * {text, feedback, correct} on all four options, and the player has always shown the
     * chosen option's feedback whichever way the learner answered.
     *
     * The regression came in with the vendor's schema v2. Its first published form carried
     * plain-string options and ONE feedback per question, so normalizeCardSchema puts that
     * line on the correct answer and leaves the three distractors with `feedback: ''` -
     * nothing to render, nothing to say. The vendor implemented per-option feedback on 5
     * September (v15.3.14: "options may now be a plain string or {text, feedback}"), and
     * the prompt asked for it - but it also told the model that plain strings were
     * acceptable "if you have nothing per-option to say", which is an invitation, and
     * fieldIssues() exempted the resulting empty fields from measurement, so nothing
     * reported the loss and no repair could fire on it. Three releases of quizzes that
     * mark an answer wrong and explain nothing.
     *
     * v15.4.20 - TWO TIERS, and the tier is chosen by evidence rather than by hope.
     *
     * A check that fires a PAID repair on every decision-point card of every pack is the
     * exact regression v13.98.2 spent a release undoing, and that is what a one-tier
     * version of this would do for as long as the model keeps taking the string shape. So
     * the pack is asked a question first: does per-option feedback survive this pipeline
     * AT ALL - does any wrong option anywhere in these cards carry a reason?
     *
     *   YES - the shape works, this card is a model slip: REPAIRABLE. One issue per card,
     *         not per question, so three questions cannot eat three of the repair
     *         prompt's eight slots with near-identical text.
     *   NO  - every distractor in the pack is bare, so the shape is being dropped
     *         wholesale (a route whose strict schema strips it, or a model that ignored
     *         the instruction). A repair would re-buy the same card and change nothing.
     *         Reported REVIEW-ONLY: it raises needsReview so the author sees it, and
     *         spends no credits.
     *
     * It self-heals: the day the shape starts arriving, the first tier takes over on its
     * own, because the evidence test starts passing.
     *
     * @param {Array} cards Normalised cards.
     * @return {Array} Issue strings.
     */
    const optionFeedbackIssues = function(cards) {
        var issues = [];
        var bare = [];          // [{ci, questions: [n], count}]
        var shapeWorks = false;

        (cards || []).forEach(function(card, ci) {
            if (!card || card.cardType !== 'decision-point') { return; }
            var _qs = (Array.isArray(card.questions) && card.questions.length)
                ? card.questions : [{options: card.options}];
            var qsMissing = [];
            _qs.forEach(function(_q, _qi) {
                var options = (_q && Array.isArray(_q.options)) ? _q.options : null;
                if (!options || options.length < 2) { return; }
                var missing = 0;
                options.forEach(function(o) {
                    if (!o || o.correct) { return; }
                    if (ccHasRealFeedback(o.feedback)) { shapeWorks = true; } else { missing++; }
                });
                if (missing) { qsMissing.push({q: _qi + 1, n: missing, total: _qs.length}); }
            });
            if (qsMissing.length) { bare.push({ci: ci, qs: qsMissing}); }
        });

        bare.forEach(function(b) {
            var multi = b.qs.length && b.qs[0].total > 1;
            var where = 'Card ' + (b.ci + 1) + ' (decision-point)'
                + (multi ? ' question ' + b.qs.map(function(x) { return x.q; }).join(', ') : '');
            if (shapeWorks) {
                issues.push(where + ': the wrong options carry NO FEEDBACK, so a learner who '
                    + 'picks one is marked wrong and told nothing. Other options in this pack '
                    + 'do carry it, so the shape is accepted - return EVERY option as '
                    + '{"text": "...", "feedback": "..."} and give each wrong one a reason that '
                    + 'names the specific error in THAT choice: what it overlooks and what it '
                    + 'would cost here. Not "incorrect, the answer is B", and not the correct '
                    + 'answer\'s explanation reworded.');
            } else {
                // Distinct wording on purpose: this string matches CC_REVIEW_ONLY, not
                // CC_REPAIRABLE. It is a report to the author, not an instruction to a
                // model that has already declined to follow it once.
                issues.push(where + ': NO WRONG-ANSWER FEEDBACK ANYWHERE IN THIS PACK. Every '
                    + 'distractor came back bare, so a learner who answers wrong is scored and '
                    + 'told nothing. The player falls back to revealing the correct answer. '
                    + 'Regenerate the section to get per-option reasons; if it persists, the '
                    + 'route is dropping the {text, feedback} option shape and that is a '
                    + 'vendor-side question.');
            }
        });
        return issues;
    };

    /**
     * v13.98: distractors that announce their own wrongness.
     *
     * Every wrong option in the v13.97.1 pack was a self-evidently bad idea: "Use only
     * technical terms", "Assume all clients need the same advice", "Update knowledge
     * sporadically". A question whose distractors are all obviously silly measures
     * nothing, teaches nothing, and tells the learner the pack is not serious.
     *
     * This pattern catches nearly all of them: a wrong option built out of a negation
     * or an absolute rather than out of a real competing choice.
     */
    // v13.98.3: bare "only", "never" and "always" removed - they are ordinary words in a
    // legitimate distractor ("Refuel only at the four-hour mark", "Always recheck the drip
    // rate at 30 minutes"), and two such options on one card fired a paid repair. What
    // remains is the self-announcing pattern: an option that tells the learner it is wrong.
    const CC_TELL_PATTERNS = [
        /\b(focus|rely|concentrate)\s+(solely|only)\b/i, /\bsolely\s+on\b/i,
        /\bignor(e|ing)\b/i, /\boverlook(ing)?\b/i, /\bneglect(ing)?\b/i,
        /\bsporadic(ally)?\b/i, /\bassume (that )?(all|every|everyone)\b/i,
        /\bdo nothing\b/i, /\bdon'?t bother\b/i, /\bnever\s+(check|ask|record|report|review|update)\b/i,
        /\ball (clients|learners|athletes|staff|customers) (are|need) the same\b/i,
        /\buse only technical\b/i, /\bwithout (checking|asking|recording|reviewing)\b/i
    ];

    const distractorQualityIssues = function(cards) {
        var issues = [];
        cards.forEach(function(card, ci) {
            if (card.cardType !== 'decision-point') { return; }
            // v15.4.19: EVERY question, not just the first - the same defect
            // optionParityIssues() was fixed for in v15.3.13, in the check immediately
            // above it, and missed here. `card.options` is normalizeCardSchema's pointer
            // at questions[0], so on a three-question card this read one question and
            // passed the other two in silence. The live pack that prompted this release
            // has "Ignoring non-verbal cues..." and "Interrupting to provide solutions..."
            // as two of its four options - a textbook double giveaway - and if that
            // question had been the second or third it would have shipped unflagged.
            var _qs = (Array.isArray(card.questions) && card.questions.length)
                ? card.questions : [{options: card.options}];
            _qs.forEach(function(_q, _qi) {
                var options = (_q && Array.isArray(_q.options)) ? _q.options : [];
                var flagged = [];
                options.forEach(function(o, i) {
                    if (!o || o.correct) { return; }
                    var text = String(o.text || o.option || '');
                    var hit = CC_TELL_PATTERNS.some(function(re) { return re.test(text); });
                    if (hit) { flagged.push((i + 1) + ' ("' + text.slice(0, 48) + '")'); }
                });
                // One giveaway is a wording slip; two or more is the whole question.
                if (flagged.length >= 2) {
                    issues.push('Card ' + (ci + 1) + ' (decision-point)'
                        + (_qs.length > 1 ? ' question ' + (_qi + 1) : '') + ': wrong option ' +
                        flagged.join(' and option ') + ' announce their own wrongness, so the question ' +
                        'tests nothing. Replace them with choices a COMPETENT person might actually ' +
                        'make - a real misconception, or a rule applied at the wrong threshold. Draw ' +
                        'them from the beliefs the reference material corrects.');
                }
            });
        });
        return issues;
    };

    /**
     * v13.98: the concreteness gate.
     *
     * The scenario cards are asked for "the place, the time of day, the equipment, what
     * the learner can see or hear". What v13.97.1 returned was "During a team meeting,
     * the nutritionist explains how the body produces energy for exercise" - the
     * DESCRIPTION of a scenario rather than a scenario. A field with no proper noun, no
     * number and no time marker cannot be pictured, and a learner remembers a moment,
     * not a principle.
     *
     * Cheap to check, and it is the single largest memorability win available.
     */
    const CC_CONCRETE_TIME = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|morning|afternoon|evening|night|midday|noon|shift|handover|o'clock|am\b|pm\b|yesterday|today|tomorrow|last week|next week|week before|day before)\b/i;
    const CC_CONCRETE_NUM = /\b\d/;
    // A capitalised word that is not the first word of a sentence: a name, a brand, a
    // system, a place. Deliberately loose - it is a floor, not a style rule.
    const CC_CONCRETE_PROPER = /(?:[a-z,;]\s+)([A-Z][a-zA-Z''-]{2,})/;

    // Applied to every route, so no route is left without the gate: the two scenario
    // cards on VET/Workplace/PD, both case studies and the analytical lens on
    // University ("each one carrying a concrete example"), and the worked-examples
    // card on Topics-and-Text ("Name real particulars - a place, a role, a situation").
    // Each of those specs already asks for something picturable; this is what checks it.
    const CC_CONCRETE_TARGETS = {
        'hook-scenario': [{ path: 'sceneParts[].text', alias: ['keyPoints[].text'], label: 'scene panel' }],
        'applied-scenario': [{ path: 'sceneParts[].text', alias: ['keyPoints[].text'], label: 'scene panel' }],
        'case-study-1': [{ path: 'context', alias: [], label: 'case context' }],
        'case-study-2': [{ path: 'context', alias: [], label: 'case context' }],
        'analytical-lens': [{ path: 'cognitiveConsiderations[]', alias: [], label: 'consideration' }],
        'examples-application': [{ path: 'paragraphs[]', alias: [], label: 'example paragraph' }]
    };

    const concretenessIssues = function(cards) {
        var issues = [];
        cards.forEach(function(card, ci) {
            var targets = CC_CONCRETE_TARGETS[card.cardType];
            if (!targets) { return; }
            var abstractCount = 0;
            var total = 0;
            var firstExample = '';
            targets.forEach(function(t) {
                ccReadSpecValues(card, t).forEach(function(v) {
                    total++;
                    var text = v.text;
                    var concrete = CC_CONCRETE_TIME.test(text) || CC_CONCRETE_NUM.test(text) ||
                        CC_CONCRETE_PROPER.test(text);
                    if (!concrete) {
                        abstractCount++;
                        if (!firstExample) { firstExample = text.slice(0, 80); }
                    }
                });
            });
            // Half or more of the panels carrying nothing picturable is a card-level
            // failure, not a wording slip on one panel.
            if (total >= 2 && abstractCount >= Math.ceil(total / 2)) {
                issues.push('Card ' + (ci + 1) + ' (' + card.cardType + '): ' + abstractCount +
                    ' of ' + total + ' panels contain nothing a learner could picture - no name, ' +
                    'no number, no time of day. Rewrite them around a specific moment: who is ' +
                    'there, when, what they can see, what is at stake. Example of the problem: "' +
                    firstExample + '"');
            }
        });
        return issues;
    };

    /**
     * v13.98: the key takeaway, which until now was specified nowhere and validated
     * never. Four of the five slides in the v13.97.1 pack carried a 16-19 word
     * abstraction; the fifth carried none at all, and nothing noticed.
     *
     * @param {Array} cards Normalised cards.
     * @return {Array} Issue strings.
     */
    const keyTakeawayIssues = function(cards, mode) {
        var spec = (Prompts && Prompts.CC_KEY_TAKEAWAY_SPEC) || { min: 28, max: 40 };
        var banned = (Prompts && Prompts.CC_TAKEAWAY_BANNED_OPENINGS) || [];
        var issues = [];
        if (!cards.length) { return issues; }
        // v15.4.13: not on Topics and Text, which never asks for the field.
        //
        // This check read card 1 of every route unconditionally. Six routes ask their
        // first card for a keyTakeaway - VET, Workplace, General, Policy, PD and
        // University all name it in their prompts. Topics and Text does not mention it
        // ANYWHERE: its subtopic card is heading, paragraphs and keyTerms, and the
        // vendor's published required fields for it are cardType, heading, paragraphs.
        //
        // So on that one route this fired on every section, for a field the prompt never
        // asked for - and `/keyTakeaway/` is in CC_REPAIRABLE, so it did not merely add
        // noise: it spent a PAID REPAIR CALL on every Topics-and-Text section, demanding
        // a field the strict schema very likely cannot even emit. A repair that cannot
        // succeed, bought every time.
        //
        // Same shape as v13.98.2's repair that fired on every section and took a release
        // to undo, and as v15.3.4's option-parity issue sitting below the repair prompt's
        // slice. Found on 6 September while auditing v15.4.11's own work, not by a test -
        // so test-activity-fields-required.js now asserts it too.
        if (mode === 'topicstext') { return issues; }
        // The field is read off card 1 by buildSectionFromCards().
        var card = cards[0] || {};
        var text = String(card.keyTakeaway || '').trim();
        if (!text) {
            issues.push('Card 1 (' + (card.cardType || 'unknown') + '): no keyTakeaway. Every slide ' +
                'must carry one - ' + spec.min + '-' + spec.max + ' words, two sentences. Sentence ' +
                'one is the single load-bearing FACT of this slide with its number or name in it; ' +
                'sentence two says what that changes about what the learner does.');
            return issues;
        }
        var n = ccWordCount(text);
        if (n < spec.min) {
            issues.push('Card 1: keyTakeaway is ' + n + ' words, needs ' + spec.min + '-' + spec.max +
                '. Add the second sentence saying what the fact changes about what the learner does.');
        }
        var lower = text.toLowerCase();
        var opener = banned.filter(function(b) { return lower.indexOf(b) === 0; })[0];
        if (opener) {
            issues.push('Card 1: keyTakeaway opens "' + text.slice(0, 40) + '" - it asserts that the ' +
                'topic matters instead of saying the thing that matters. Rewrite it to open on the ' +
                'fact itself, with its number, threshold or name.');
        }
        return issues;
    };

    // =========================================================================
    // v13.99: CHECKS DERIVED FROM THE CONTENT QUALITY STANDARD.
    //
    // Everything above this point measures whether a card is the right SIZE. These
    // measure whether it is worth reading. They are named after the standard's own
    // criteria so a finding can be traced back to the rule it came from.
    // =========================================================================

    /**
     * v13.99: does this text carry a quantity? Digits OR words.
     *
     * The first version tested for a digit, which failed prose that spells its figures -
     * and good instructional writing spells them constantly ("ten grams per kilo",
     * "five or six feeds"). It marked a genuinely procedural card as meta-procedure.
     */
    const CC_SPELLED_NUMBER = /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)\b/i;

    const ccHasQuantity = function(text) {
        var t = String(text || '');
        if (/\b\d/.test(t)) { return true; }
        return CC_SPELLED_NUMBER.test(t);
    };

    /**
     * T1-4 / "made of things, not categories": does this card carry a teachable
     * specific - a number, a threshold, a named thing - or is it built from category
     * labels? Every card in the reviewed pack was built from category labels.
     */
    const CC_CATEGORY_LABELS = /\b(tailored|balanced|appropriate|optimal|effective|individual needs|best practice|in-depth|comprehensive understanding|staying informed|clear communication|relevant advice)\b/i;

    // =======================================================================
    // v15.3.4: PADDING - long enough, on topic, and empty
    // =======================================================================
    //
    // Found by reading the first pack that generated successfully after the 4 Sep outage.
    // Every check in this file passed it. It was still bad content, and it was bad in a
    // way none of these checks look for.
    //
    // The card met every word floor. It stayed on subject. It named a person, a place and
    // a time. And every panel had the same shape: one concrete sentence, then an abstract
    // sentence whose only job was to reach the count.
    //
    //   "...could negatively impact the outcome, the team's performance, and even the
    //    customer's perception of the service."          (25 words, no information)
    //   "...will directly influence the team's performance, the level of customer
    //    satisfaction achieved, and the team's future confidence in similar situations."
    //                                                     (26 words, no information)
    //
    // That is not a coincidence of wording, it is the cheapest way to add twenty-five
    // words to any sentence about any subject: name three abstractions and conjoin them.
    // The word floors make adding words compulsory; nothing made the added words carry
    // information; so the model pays in abstraction, every time, on every card.
    //
    // The other tell is worse because it is so literal:
    //
    //   "Alex recalls A SPECIFIC INSTANCE last month when..."
    //
    // The contract demands a specific. The model wrote the WORD "specific" and never gave
    // one. Same family: "a particular case", "a certain situation", "a recent example" -
    // the promise of a detail standing in for the detail.
    //
    // Both are mechanically detectable, which is the point. concretenessIssues() asks
    // whether specifics EXIST somewhere on the card, and they did - "3 PM on a busy
    // Saturday" satisfied it. These two ask whether a passage is padding, which is a
    // different question and the one that was going unasked.

    /**
     * Abstractions that carry no information about any particular job.
     *
     * Deliberately narrow. Each of these is a legitimate word in a sentence that also
     * says something; what is being detected is three of them conjoined, which is a
     * construction that essentially only occurs when text is being lengthened.
     */
    const CC_PADDING_ABSTRACTIONS = '(outcomes?|performance|satisfaction|confidence|perception'
        + '|effectiveness|efficiency|engagement|morale|productivity|quality|success|results?'
        + '|capabilities|expectations|standards|understanding|communication|collaboration'
        + '|relationships|reputation|credibility|wellbeing|experience|awareness)';

    /** "a specific instance", "a particular case" - the promise of a detail, never kept. */
    const CC_UNNAMED_SPECIFIC = new RegExp(
        '\\b(a|one|another|the)\\s+(specific|particular|certain|recent|previous|past)\\s+'
        + '(instance|example|case|time|occasion|moment|situation|incident|event|scenario)\\b', 'i');

    /** Three abstractions conjoined - the standard way to add twenty-five empty words. */
    const CC_ABSTRACT_TRIPLE = new RegExp(
        '\\b' + CC_PADDING_ABSTRACTIONS + '\\b[^.!?]{0,60},[^.!?]{0,60}\\b'
        + CC_PADDING_ABSTRACTIONS + '\\b[^.!?]{0,60},?\\s+and\\s+[^.!?]{0,60}\\b'
        + CC_PADDING_ABSTRACTIONS + '\\b', 'i');

    /**
     * v15.3.4: report passages that reach their word count without saying anything.
     *
     * @param {Array} cards Normalised cards.
     * @return {Array} Issue strings.
     */
    const paddingIssues = function(cards) {
        var issues = [];
        var unnamed = [];
        var triples = [];
        (cards || []).forEach(function(card, ci) {
            if (!card) { return; }
            var text;
            try { text = harvestCardTextForSentences(card, 0); } catch (e) { return; }
            splitSentences(text || '').forEach(function(sentence) {
                var where = 'Card ' + (ci + 1) + ' (' + (card.cardType || 'unknown') + ')';
                if (CC_UNNAMED_SPECIFIC.test(sentence)) {
                    unnamed.push(where + ': "' + sentence.trim().slice(0, 110) + '"');
                }
                if (CC_ABSTRACT_TRIPLE.test(sentence)) {
                    triples.push(where + ': "' + sentence.trim().slice(0, 110) + '"');
                }
            });
        });
        if (unnamed.length) {
            issues.push('A PROMISED SPECIFIC IS NEVER GIVEN: ' + unnamed.slice(0, 3).join('; ')
                + '. Naming a detail as "a specific instance" and then not supplying it is '
                + 'worse than omitting it, because it reads as though the card taught '
                + 'something. Replace the phrase with the instance itself - what happened, '
                + 'when, and what it cost - or cut the sentence.');
        }
        if (triples.length) {
            issues.push('PADDING - THREE ABSTRACTIONS IN A ROW: ' + triples.slice(0, 3).join('; ')
                + '. This construction adds words without adding information and is what a '
                + 'model reaches for when a passage is too short. Cut it and spend those '
                + 'words on one concrete thing instead: the figure, the deadline, the person '
                + 'who is standing there, what it actually cost.');
        }
        return issues;
    };

    const specificDensityIssues = function(cards, mode) {
        var issues = [];
        var specs = (Prompts && typeof Prompts.getFieldSpecs === 'function') ? Prompts.getFieldSpecs(mode) : null;
        if (!specs) { return issues; }
        cards.forEach(function(card, ci) {
            if (!specs[card.cardType]) { return; }
            var text = harvestCardText(card, 0);
            if (!text || text.split(/\s+/).length < 40) { return; }
            // A number, or a capitalised word mid-sentence (a name, a system, a method).
            var hasNumber = ccHasQuantity(text);
            var hasNamedThing = /(?:[a-z,;]\s+)([A-Z][a-zA-Z''-]{2,})/.test(text);
            if (!hasNumber && !hasNamedThing) {
                issues.push('Card ' + (ci + 1) + ' (' + card.cardType + '): carries no teachable ' +
                    'specific - no number, no threshold, no named thing anywhere on it. A card ' +
                    'built out of category labels is a card with the content taken out. Put in ' +
                    'the figure, the dose, the duration, the named method or the named study from ' +
                    'the reference material.');
            }
        });
        return issues;
    };

    /**
     * T2-6: the mistakes card is diagnostic, not moral.
     *
     * 24 of the 25 mistakes in the reviewed pack opened on this construction, which
     * turns an error a knowledgeable person makes into a character flaw anyone could
     * be accused of - and which can be written without reading the source at all.
     */
    const CC_MORAL_MISTAKE = /^\s*(?:not\s+)?(ignoring|neglecting|overlooking|failing to|rushing|assuming (?:all|every|one)|not caring|forgetting to|disregarding|underestimating)\b/i;

    const moralMistakeIssues = function(cards) {
        var issues = [];
        cards.forEach(function(card, ci) {
            if (card.cardType !== 'mistakes') { return; }
            var labels = ccReadSpecValues(card, {
                path: 'items[].mistake', alias: ['errorItems[].error']
            });
            if (labels.length < 4) { return; }
            var moral = labels.filter(function(v) { return CC_MORAL_MISTAKE.test(v.text); });
            if (moral.length >= 3) {
                issues.push('Card ' + (ci + 1) + ' (mistakes): ' + moral.length + ' of ' +
                    labels.length + ' are attitudes rather than actions  -  ' +
                    moral.slice(0, 3).map(function(v) { return '"' + v.text.slice(0, 34) + '"'; }).join(', ') +
                    '. "Neglecting to update your knowledge" is true of every job on earth and ' +
                    'can be written without reading the source. Name the SPECIFIC WRONG ACTION ' +
                    'with its number, and the specific technical result: "Loaded 900 kg on a ' +
                    'sling rated to 750 because the plate had worn smooth." These must be errors ' +
                    'a knowledgeable person makes at the edge of their competence.');
            }
        });
        return issues;
    };

    /**
     * T2-7: the mental model is the procedure of the WORK, not the procedure of talking
     * about the work. All five mental-model cards in the reviewed pack were the same
     * meta-procedure - assess, explain, tailor, monitor, keep learning - which teaches
     * nobody anything and would be identical for an unrelated subject.
     */
    const CC_META_PROCEDURE = /^\s*(assess|identify|determine|discuss|explain|describe|consider|review|monitor|observe|understand|clarify|communicate|educate|evaluate|tailor|adapt|encourage|recognise|recognize)\b/i;

    const metaProcedureIssues = function(cards) {
        var issues = [];
        cards.forEach(function(card, ci) {
            if (card.cardType !== 'mental-model') { return; }
            var steps = Array.isArray(card.steps) ? card.steps : [];
            if (steps.length < 3) { return; }
            var meta = 0;
            var withSpecific = 0;
            steps.forEach(function(st) {
                var label = String((st && (st.step || st.action)) || '');
                var detail = String((st && st.detail) || '');
                if (CC_META_PROCEDURE.test(label)) { meta++; }
                if (ccHasQuantity(label + ' ' + detail) ||
                    /(?:[a-z,;]\s+)([A-Z][a-zA-Z''-]{2,})/.test(detail)) {
                    withSpecific++;
                }
            });
            if (meta >= Math.ceil(steps.length * 0.75)) {
                issues.push('Card ' + (ci + 1) + ' (mental-model): ' + meta + ' of ' + steps.length +
                    ' steps open on assess / explain / discuss / monitor. That is the procedure of ' +
                    'TALKING ABOUT the work, not the procedure of doing it, and it would read ' +
                    'identically for an unrelated subject. Rewrite the steps so they operate on ' +
                    'something: "multiply their body weight by ten", not "assess their needs".');
            } else if (withSpecific < 3) {
                issues.push('Card ' + (ci + 1) + ' (mental-model): only ' + withSpecific + ' of ' +
                    steps.length + ' steps contain a number or a named thing. At least three must. ' +
                    'A step a learner cannot fail at is not a step.');
            }
        });
        return issues;
    };

    /**
     * T2-1: the commitment point. The hook card must hand the learner a decision, not
     * watch the characters resolve it. Across 35 cards of the reviewed pack the learner
     * was asked to commit to something exactly five times, always last, always guessable.
     */
    const commitmentPointIssues = function(cards) {
        var issues = [];
        cards.forEach(function(card, ci) {
            if (card.cardType !== 'hook-scenario') { return; }
            var panels = ccReadSpecValues(card, { path: 'sceneParts[].text', alias: ['keyPoints[].text'] });
            if (panels.length < 3) { return; }
            var last = panels[panels.length - 1].text || '';
            if (last.indexOf('?') === -1) {
                issues.push('Card ' + (ci + 1) + ' (hook-scenario): the final panel does not hand ' +
                    'the learner a decision. It ends "' + last.slice(-60).trim() + '". Panel 4 is ' +
                    'the commitment point: it must end on a question addressed to the learner, ' +
                    'about what THEY would do, before the next card answers it. If the people in ' +
                    'the scene work it out themselves, the learner has watched somebody else ' +
                    'learn and has committed to nothing.');
            }
        });
        return issues;
    };

    /**
     * T0-1: SOURCE ANCHOR RECALL - the standard calls this the most important validator
     * to build, and it is the one that would have caught the whole failure.
     *
     * The reviewed pack was generated from a 5,000-word source containing roughly forty
     * teachable specifics - 10-12 g/kg/day, 30 g/hour, a 2-3% gain, a named study,
     * beta-alanine, the carbohydrate mouth rinse, lactate threshold - and carried NONE
     * of them. Nothing measured that, so nothing said so.
     *
     * Extracts candidate anchors from the source (figures with units, and multi-word
     * capitalised terms) and asks how many reached the cards.
     */
    const ccExtractAnchors = function(text) {
        var out = {};
        // v13.99: drop ALL-CAPS heading lines before extracting. Source documents are full
        // of them ("TOPIC 1: HOW THE BODY PRODUCES ENERGY FOR EXERCISE"), and the acronym
        // rule below was reading every word in them as an acronym - so "THE", "HOW", "BODY"
        // and "FOR" became anchors, and the pack that contains none of the source's actual
        // figures scored 24 hits and passed.
        var src = String(text || '').split('\n').filter(function(line) {
            var letters = line.replace(/[^A-Za-z]/g, '');
            if (letters.length < 8) { return true; }
            var upper = line.replace(/[^A-Z]/g, '').length;
            return (upper / letters.length) < 0.7;
        }).join('\n');
        var add = function(k) {
            k = String(k).toLowerCase().replace(/\s+/g, ' ').trim();
            if (k.length > 2) { out[k] = true; }
        };
        // 1. A figure WITH a unit. A bare number is noise; "30 grams" is a specific.
        //    Ranges written with a dash or the word "to" are one anchor, not two.
        var unit = '(?:%|per cent|percent|g\\/kg|grams?|kg|kilograms?|mg|ml|litres?|minutes?|mins?|' +
            'seconds?|secs?|hours?|hrs?|days?|weeks?|months?|years?|metres?|kilometres?|km|degrees?|' +
            'calories?|kilojoules?|reps?|sets?|times|fold)';
        var reNum = new RegExp('\\b\\d+(?:[.,]\\d+)?(?:\\s*(?:-|\\u2013|to)\\s*\\d+(?:[.,]\\d+)?)?\\s*' + unit + '\\b', 'gi');
        (src.match(reNum) || []).forEach(add);
        // 2. Named things: two or more capitalised words in a row, mid-sentence.
        (src.match(/(?:[a-z,;]\s+)((?:[A-Z][a-zA-Z'\u2019-]+\s+){1,3}[A-Z][a-zA-Z'\u2019-]+)/g) || [])
            .forEach(function(m) { add(m.replace(/^[a-z,;]\s+/, '')); });
        // 3. Hyphenated technical compounds: beta-alanine, ATP-PC, low-carbohydrate.
        (src.match(/\b[A-Za-z]{3,}-[A-Za-z]{2,}(?:-[A-Za-z]{2,})?\b/g) || []).forEach(function(m) {
            if (m.length >= 8) { add(m); }
        });
        // 4. Acronyms and unit-bearing symbols the source leans on.
        (src.match(/\b[A-Z]{2,6}\b/g) || []).forEach(add);
        // v13.99: the "long words repeated three times" heuristic that used to be here is
        // GONE. It extracted "understanding", "performance", "different" and "important"
        // as though they were teachable specifics, so the reviewed pack - which contains
        // not one figure from its source - scored 20 anchors out of 34 and passed. An
        // anchor has to be a thing, not a long word.
        return Object.keys(out).filter(function(k) {
            return !/^(the|and|this|that|with|from|they|their|there|these|those|which|about|would|could|should)$/.test(k);
        });
    };

    const sourceAnchorIssues = function(cards, context) {
        var source = (context && (context.priorityContent || context.referenceMaterial)) || '';
        if (!source || String(source).length < 400) { return []; }
        var anchors = ccExtractAnchors(String(source).substring(0, 12000));
        if (anchors.length < 8) { return []; }
        var text = cards.map(function(c) {
            try { return harvestCardText(c, 0); } catch (e) { return ''; }
        }).join(' ').toLowerCase();
        var hit = anchors.filter(function(a) { return text.indexOf(a) !== -1; });
        // The standard asks for six anchors a slide. Below that the slide was not written
        // from the source, whatever else is true of it.
        if (hit.length >= 6) { return []; }
        var missed = anchors.filter(function(a) { return text.indexOf(a) === -1; })
            .filter(function(a) { return /\d/.test(a); }).slice(0, 6);
        return ['THIS SLIDE WAS NOT WRITTEN FROM THE SOURCE: only ' + hit.length + ' of ' +
            anchors.length + ' specifics in the reference material appear anywhere on it, and the ' +
            'standard is at least six. The source contains figures and named things this slide ' +
            'has thrown away' + (missed.length ? ', including: ' + missed.join(', ') : '') +
            '. Rewrite the cards around what the material actually says. A number in the source ' +
            'that is not in your output has been deleted, and it was the part worth teaching.'];
    };

    // =======================================================================
    // v15.3.0: POLICY FIDELITY - the executable half of the Policy route's promise
    // =======================================================================
    //
    // The Policy & Compliance spec named this the route's most important limitation:
    // nearly every fidelity criterion in CARD_QUALITY.policy is `check: 'judgement'`,
    // which cardQualityIssues() renders into the prompt and never verifies. The route
    // was a strong prompt for fidelity with no gate behind it.
    //
    // sourceAnchorIssues() already exists and is the OPPOSITE check: it catches a slide
    // that threw the source's specifics AWAY. The policy liability runs the other way -
    // a figure, deadline or penalty that appears in the course and NOT in the policy.
    // A learner told "report within 5 business days" by a course whose policy says no
    // such thing has been misinformed about a rule they are held to, and no existing
    // check in this codebase looks for it.
    //
    // Two things are verified here, both mechanically:
    //
    //   1. INVENTED FIGURES. Every digit-bearing token in the generated cards must
    //      appear in the source document. Digit-bearing only, deliberately: "five" in
    //      prose is usually narrative, "5 business days" is a rule. The comparison is on
    //      the digit run itself rather than the phrase, which under-reports rather than
    //      over-reports - a source saying "10 days" and a card saying "10 hours" passes.
    //      That is the right way round for a check that blocks generation.
    //
    //   2. THE QUOTATION REQUIREMENT. POL-CONCEPT-2 asks that at least one
    //      concept-explainer key point be a direct quotation or close paraphrase of the
    //      policy's operative clause. A six-word shingle shared with the source is a
    //      reasonable machine proxy for "close paraphrase" and cannot be satisfied by
    //      writing about policies in general.

    /** Words too common to make a shingle meaningful on their own. */
    const CC_FIDELITY_MIN_SHINGLE = 6;

    /**
     * Normalise text for comparison: lowercase, collapse whitespace, drop punctuation
     * that a rewrite pass moves around without changing meaning.
     *
     * @param {String} t Raw text.
     * @return {String} Comparable text.
     */
    const ccFidelityNormalise = function(t) {
        return String(t || '')
            .toLowerCase()
            // Thousands separators go FIRST, joining the digits, because the character
            // filter below turns a comma into a space and would otherwise split "5,000"
            // into the two tokens "5" and "000" - so a source stating a $5,000 penalty
            // and a card stating 5000 would read as disagreeing. ccExtractFigures() does
            // the same thing to the card side, and the two must stay in step.
            .replace(/(\d),(\d)/g, '$1$2')
            .replace(/[‘’]/g, "'")
            .replace(/[“”]/g, '"')
            // v15.3.6: ':' is in the keep-set. It was not, so the SOURCE side turned
            // "9:30" into "9 30" while the card side kept "9:30" whole - and every clock
            // time, ratio and colon-form clause reference quoted CORRECTLY from the policy
            // was reported as an invented figure and sent to the repair pass. The comment
            // below claims both sides are stripped the same way; now they are.
            .replace(/[^a-z0-9$%'":\s./-]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    };

    /**
     * Every distinct digit run in a piece of text, with the words around it kept for
     * the report so an author can find the claim rather than hunt for a bare number.
     *
     * @param {String} text Text to scan.
     * @return {Array} [{digits, phrase}]
     */
    const ccExtractFigures = function(text) {
        // Same thousands-separator join as ccFidelityNormalise() - see the note there.
        var src = String(text || '').replace(/(\d),(\d)/g, '$1$2');
        var out = [];
        var seen = Object.create(null);
        // Find the digit runs first, then slice a context window around each one.
        //
        // An earlier version tried to capture the number AND its surrounding words in a
        // single pattern. It could not: `\s*(%)?` consumed the space before the unit, so
        // the optional trailing-words group never matched and "30 business days" was seen
        // as the unitless phrase "lodged after 30" - which the noise filter below then
        // discarded, silently letting invented deadlines through. Matching the number and
        // reading its neighbourhood separately cannot have that failure mode.
        var re = /\d[\d,.:/]*/g;
        var m;
        while ((m = re.exec(src)) !== null) {
            var digits = String(m[0]).replace(/[.,:/]+$/, '');
            if (!digits) { continue; }
            var from = Math.max(0, m.index - 24);
            var to = Math.min(src.length, m.index + m[0].length + 24);
            var window = src.substring(from, to);
            var phrase = src.substring(Math.max(0, m.index - 18), to).trim();
            // A bare one- or two-digit number in ordinary prose is far more often
            // narrative than a rule ("step 3", "3 people in the room"). Only treat it as
            // a claim when something nearby makes it one - a unit, a percent sign, a
            // currency marker, a clause reference - or when it is long enough to be a
            // real figure on its own. Under-reporting is the right way round for a check
            // whose findings block a release.
            var hasUnit = /(%|per ?cent|day|week|month|year|hour|minute|business|working|\$|dollar|clause|section|paragraph|within|after|before)/i.test(window);
            if (!hasUnit && digits.replace(/\D/g, '').length < 3) { continue; }
            if (seen[digits]) { continue; }
            seen[digits] = true;
            out.push({digits: digits, phrase: phrase});
        }
        return out;
    };

    /**
     * Does this digit run appear in the source?
     *
     * Compared on the digits alone, ignoring thousands separators, because a source
     * writing "1,000" and a card writing "1000" are the same claim.
     *
     * @param {String} digits The digit run from the card.
     * @param {String} sourceDigits Every digit run in the source, space-delimited.
     * @return {Boolean} True when the source contains it.
     */
    const ccFigureInSource = function(digits, sourceDigits) {
        var bare = String(digits).replace(/[^\d]/g, '');
        if (!bare) { return true; }
        return sourceDigits.indexOf(' ' + bare + ' ') !== -1;
    };

    /**
     * Six-word shingles of a text, for the close-paraphrase test.
     *
     * @param {String} text Text to shingle.
     * @return {Array} Shingles.
     */
    const ccShingles = function(text) {
        var words = ccFidelityNormalise(text).split(' ').filter(Boolean);
        var out = [];
        for (var i = 0; i + CC_FIDELITY_MIN_SHINGLE <= words.length; i++) {
            out.push(words.slice(i, i + CC_FIDELITY_MIN_SHINGLE).join(' '));
        }
        return out;
    };

    /**
     * v15.3.0: verify a Policy pack against the document it claims to teach.
     *
     * Policy route only. Every other route legitimately invents illustrative detail -
     * that is what a training scenario IS - and running this against them would report
     * their whole design as a defect.
     *
     * @param {Array}  cards   Normalised cards.
     * @param {Object} context Generation context, carrying the source material.
     * @param {String} mode    Route mode.
     * @return {Array} Issue strings, worst first.
     */
    const policyFidelityIssues = function(cards, context, mode) {
        if (mode !== 'policy') { return []; }
        // v15.3.6: prefer the SECTION's own extract over the whole document.
        //
        // planPolicyTopics gives each subtopic the text of the clause it was built from,
        // in sourceExtract. Nothing read it - this check compared against the whole
        // document, so a figure lifted from an unrelated clause passed simply because it
        // appeared somewhere in the file. Comparing against the clause the card is
        // supposed to be teaching is the entire point of splitting the document up.
        var whole = String((context && (context.priorityContent || context.referenceMaterial)) || '');
        var extract = String((context && context.sourceExtract) || '');
        var source = extract || whole;
        // Below this there is no document worth checking against, and reporting every
        // figure as invented would be worse than reporting nothing. The builder makes the
        // upload mandatory; this is the backstop for a pack that reached here anyway.
        //
        // v15.3.6b: measured against the WHOLE DOCUMENT, never the extract. This test was
        // written when `source` was always the whole file; once per-clause extracts were
        // threaded in, a perfectly valid 35-word clause - anything under 400 characters,
        // and the planner's own fold threshold is 25 WORDS - tripped it and produced
        // "NO SOURCE DOCUMENT REACHED GENERATION ... Do not publish it." on a pack whose
        // document was present and correct. Policy fidelity leads the repair queue, so
        // that message headed the repair prompt.
        if (whole.length < 400) {
            return ['NO SOURCE DOCUMENT REACHED GENERATION. The Policy & Compliance route '
                + 'teaches what a document actually says, and none was supplied, so nothing '
                + 'in this pack can be verified against a source. Do not publish it.'];
        }

        var issues = [];
        // v15.3.6: this is exported, so it can be called with anything. paddingIssues has
        // guarded since it was written; this did not.
        if (!Array.isArray(cards)) { cards = []; }
        var normSource = ccFidelityNormalise(source);
        // The source's figures must be tokenised the SAME WAY as the cards', or the
        // comparison invents disagreements. A first version matched /\d+/g here while the
        // card side matched /\d[\d,.:/]*/g, so the source's "section 4.2" became the two
        // tokens "4" and "2" while the card's became "42" - and a card correctly citing
        // the policy's own clause number was reported as having invented it. Same regex,
        // same stripping, both sides. Padded with spaces so an indexOf for ' 5 ' cannot
        // match inside '15'.
        var sourceDigits = ' ' + (normSource.match(/\d[\d,.:/]*/g) || [])
            .map(function(t) { return t.replace(/[^\d]/g, ''); })
            .filter(Boolean)
            .join(' ') + ' ';

        // -- 1. Figures the course states and the policy does not -------------------
        var invented = [];
        cards.forEach(function(card, ci) {
            var text;
            try { text = harvestCardText(card, 0); } catch (e) { return; }
            ccExtractFigures(text).forEach(function(fig) {
                if (ccFigureInSource(fig.digits, sourceDigits)) { return; }
                invented.push('Card ' + (ci + 1) + ' (' + (card.cardType || 'unknown')
                    + '): "' + fig.phrase + '"');
            });
        });
        if (invented.length) {
            issues.push('INVENTED FIGURES - these numbers are in the course and NOT in the '
                + 'policy: ' + invented.slice(0, 8).join('; ')
                + (invented.length > 8 ? ' (and ' + (invented.length - 8) + ' more)' : '')
                + '. A learner is held to this policy, so a deadline, threshold or penalty '
                + 'the document does not state is misinformation about a rule that binds '
                + 'them. Use the figure the source states, or name the responsible role '
                + 'instead of a number.');
        }

        // -- 2. The operative clause must actually be quoted ------------------------
        var concept = cards.filter(function(c) { return c && c.cardType === 'concept-explainer'; })[0];
        if (concept) {
            var insights = concept.conceptInsights || concept.keyPoints || [];
            var quoted = false;
            (Array.isArray(insights) ? insights : []).forEach(function(kp) {
                if (quoted) { return; }
                var t = (kp && (kp.text || kp)) || '';
                quoted = ccShingles(t).some(function(sh) { return normSource.indexOf(sh) !== -1; });
            });
            if (!quoted) {
                issues.push('THE RULE IS NOT QUOTED. No key point on the "What the Policy Says" '
                    + 'card shares even a six-word run with the source document, so the card '
                    + 'describes that a rule exists rather than showing what it says. Quote or '
                    + 'closely paraphrase the policy\'s own operative clause in at least one '
                    + 'key point.');
            }
        }

        return issues;
    };

    /**
     * v14.0 CARD-QUALITY: the executable half of card-quality.js.
     *
     * card-quality.js is the single source of truth for 33 card x route quality
     * standards (192 criteria). Its `prompt` text is what tells the model the
     * standard - prompts.js appends that via getCardQualityBlock(). This function is
     * the other half: it re-reads the SAME 192 criteria and, for the ones marked
     * `check: 'regex'`, tests them against what the model actually produced. A rule
     * that lives only in the prompt (never checked) or only in a check (never told to
     * the model) is exactly the drift the two-consumer design exists to prevent -
     * both sides read card-quality.js and nothing else.
     *
     * The remaining criteria are marked `check: 'judgement'` deliberately - the
     * standard's own distinction between what a regex can verify (a pattern, a
     * banned opening, a count) and what requires human or LLM judgement (is this
     * actually memorable, does this actually teach). Those are not silently
     * skipped; they are the ones intentionally left to the audits this product has
     * already been through, and to reviewers reading generated packs.
     */
    /**
     * v14.1: capitalised-word heuristic, same family as ccExtractAnchors's named-entity
     * pass, extended to also catch a name that OPENS a sentence - which is how these hook
     * scenes are written by design ("Open on a named worker... inside the first fifteen
     * words"). Used only for the 'continuity' check below - it does not need to be
     * exhaustive, only good enough to catch the SAME name recurring or not recurring.
     */
    // v14.1: deliberately wide - this stops far more false "names" than it risks missing a
    // real one, because the cost of a false positive (continuity silently never checked,
    // as happened with "What" before this list was expanded) is worse than the cost of a
    // false negative (an occasional real name not recognised, which just skips the check
    // for that one card rather than reporting it wrongly).
    const CC_NAME_STOPWORDS = /^(The|This|That|These|Those|They|Their|There|Which|What|Who|Whom|Whose|Where|When|Why|How|About|Would|Could|Should|Will|Shall|Must|May|Might|Can|Cannot|Is|Are|Was|Were|Am|Be|Been|Being|Do|Does|Did|Done|Has|Have|Had|After|Before|During|While|While|Once|Then|Later|Meanwhile|First|Second|Third|Next|Finally|Instead|Suddenly|Together|Inside|Outside|Above|Below|Across|Around|Panel|Card|Not|Never|No|Yes|You|Your|Yours|Check|Working|Wearing|Standing|Holding|Looking|Reading|Watching|Waiting|Trying|Getting|Making|Taking|She|He|Her|Him|His|Hers|It|Its|We|Our|Ours|Someone|Something|Somewhere|Anyone|Anything|Everyone|Everything|Nobody|Nothing|If|As|Because|So|But|And|Or|Yet|Still|Also|Even|Just|Only|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|May|June|July|August|September|October|November|December)$/;
    const ccExtractNames = function(text) {
        var names = {};
        var str = String(text || '');
        (str.match(/(?:^|[.!?]\s+|[a-z,;]\s+)([A-Z][a-zA-Z-]{2,})\b/g) || []).forEach(function(m) {
            var w = m.replace(/^(?:[.!?]\s+|[a-z,;]\s+)/, '');
            if (!CC_NAME_STOPWORDS.test(w)) { names[w] = true; }
        });
        return Object.keys(names);
    };

    /**
     * v15.3.7: `context` added so a criterion can be checked AGAINST THE SOURCE.
     *
     * POL-SCOPE-4 forbids a dollar figure on the Policy route's first card, because on
     * that route a business-impact cost is normally invented and inventing one misstates
     * the policy. But it was a bare regex over the card text with no reference to the
     * source - so on a Gifts and Benefits, Expenses, Procurement or Fraud policy, which
     * states a dollar threshold in its own operative clause, it fired on the figure the
     * document actually contains. Its issue string begins "QUALITY STANDARD [", which IS
     * in CC_REPAIRABLE - so it reliably spent a paid repair call instructing the model to
     * delete a real policy figure, on the one route whose entire purpose is quoting the
     * source. The exact inversion of what this route is for, and it was the one policy
     * issue that reached repair while the two real fidelity checks did not.
     *
     * A criterion may now declare `sourceAware: true`. For a forbid rule, the match is
     * only a fault when what it matched does NOT appear in the source document. With no
     * source in hand the rule behaves exactly as it did before.
     *
     * @param {Array} cards The generated cards.
     * @param {String} mode The route.
     * @param {Object} context The generation context, for its source text.
     * @returns {Array} Issue strings.
     */
    const cardQualityIssues = function(cards, mode, context) {
        var issues = [];
        if (!CardQuality || typeof CardQuality.getCardQuality !== 'function') { return issues; }
        // The section's own clause first, then the whole document. Same precedence
        // policyFidelityIssues() uses.
        var sourceText = '';
        try {
            sourceText = String((context && (context.sourceExtract || context.priorityContent)) || '');
        } catch (e) { sourceText = ''; }
        // v15.4.31: 'subtopic', not the retired 'overview' - anchoring to a card type the
        // route no longer emits meant every continuity criterion returned early here.
        var anchorType = (mode === 'topicstext') ? 'subtopic' : 'hook-scenario';
        cards.forEach(function(card, ci) {
            var standard;
            try {
                standard = CardQuality.getCardQuality(mode, card.cardType);
            } catch (e) {
                standard = null;
            }
            if (!standard || !standard.criteria || !standard.criteria.length) { return; }
            var text;
            try { text = harvestCardText(card, 0); } catch (e) { text = ''; }
            standard.criteria.forEach(function(c) {
                if (c.check === 'continuity') {
                    // The named person/thread from an earlier card must recur later in
                    // the sequence, instead of every later card being a stand-alone item
                    // disconnected from the story. A criterion may name its own anchor
                    // card type (c.anchor) - e.g. case-study-2 anchoring to case-study-1,
                    // not the pack's opening card - falling back to the per-route opening
                    // card (hook-scenario, or overview for Topics-and-Text) when unset.
                    // Never penalised when there is no anchor card in this batch, or no
                    // extractable name on it - this only fires with real evidence.
                    var wantAnchorType = c.anchor || anchorType;
                    var anchor = cards.filter(function(a) { return a.cardType === wantAnchorType; })[0];
                    if (!anchor || anchor === card) { return; }
                    var anchorText;
                    try { anchorText = harvestCardText(anchor, 0); } catch (e) { anchorText = ''; }
                    var names = ccExtractNames(anchorText);
                    if (!names.length) { return; }
                    var found = names.some(function(n) { return text.indexOf(n) !== -1; });
                    if (!found) {
                        issues.push('QUALITY STANDARD [' + c.id + '] Card ' + (ci + 1) + ' (' + card.cardType +
                            '): ' + c.rule);
                    }
                    return;
                }
                if (c.check !== 'regex' || !c.re) { return; }

                // v15.4.31 FIX-CC-QUALITY-REGEX-SCOPE.
                //
                // Every regex criterion used to be tested against harvestCardText(card) -
                // the WHOLE card flattened into one space-joined string - regardless of
                // which field the rule names. That is wrong in both directions and it was
                // costing real money, because every issue this function raises starts
                // "QUALITY STANDARD [" and that prefix is in CC_REPAIRABLE.
                //
                // Measured on the shipped v15.4.30 criteria:
                //   VET-CONCEPT-1  required a citable instrument. Run over the whole card
                //                  it PASSED on the sentence "Act quickly when the alarm
                //                  sounds." and FAILED an honest card whose heading is the
                //                  empty string the VET prompt explicitly tells it to
                //                  return when no instrument applies. The repair was then
                //                  asked to supply an instrument - i.e. the plugin paid to
                //                  have a legal citation invented on a VET card, which
                //                  every fidelity block in prompts.js forbids.
                //   VET-HOOK-4     anchors with \?\s*$. The end of the whole card is the
                //                  keyTakeaway, which must be two statements, so a fully
                //                  compliant hook-scenario failed on every generation, on
                //                  four routes.
                //
                // Two optional properties on a criterion fix this without changing how any
                // existing rule is written:
                //   field      - a field path in ccReadFieldPathRaw syntax ('heading',
                //                'sceneParts[].text'), or an ARRAY of paths tried in order
                //                until one yields a value. The array form carries the
                //                vendor aliases, so a rule written against sceneParts also
                //                works on a card that came back as keyPoints.
                //   fieldIndex - 0-based element of a repeated field. A rule about
                //                "panel 4" is fieldIndex 3, which is what makes the \?\s*$
                //                anchor mean the end of THAT panel rather than the end of
                //                the card.
                //   allowEmpty - a 'require' rule passes when the named field is empty.
                //                For fields the prompt explicitly permits to be blank.
                // A criterion with none of these behaves exactly as it did before, so
                // rules that are genuinely about the whole card are untouched.
                var subject = text;
                if (c.field) {
                    var paths = Array.isArray(c.field) ? c.field : [c.field];
                    var parts = [];
                    for (var pi = 0; pi < paths.length; pi++) {
                        var vals;
                        try { vals = ccReadFieldPathRaw(card, paths[pi]); } catch (e) { vals = []; }
                        var got = vals.map(function(v) { return String((v && v.text) || ''); });
                        if (got.some(function(g) { return g.trim() !== ''; })) { parts = got; break; }
                        if (got.length && !parts.length) { parts = got; }
                    }
                    if (typeof c.fieldIndex === 'number') {
                        parts = parts.length > c.fieldIndex ? [parts[c.fieldIndex]] : [];
                    }
                    var nonEmpty = parts.filter(function(p) { return p.trim() !== ''; });
                    // The field is absent or blank. For a require rule that permits it,
                    // that is a pass, not a failure. A require rule that does NOT permit
                    // it, and a forbid rule, fall through and are decided against ''.
                    if (!nonEmpty.length && c.allowEmpty && c.polarity !== 'forbid') { return; }
                    // A field that is simply not present on this card cannot be judged;
                    // failing it would report every card whose vendor shape differs.
                    if (!parts.length) { return; }
                    subject = parts.join(' ');
                }

                var matched;
                try { matched = c.re.test(subject); } catch (e) { return; }
                // v15.3.7: a source-aware forbid rule only fires on content the source
                // does NOT contain. Re-run the pattern globally over the card text and
                // keep only the hits that are absent from the document; if every hit is
                // in the source, the model quoted its policy correctly and there is no
                // fault to repair.
                if (matched && c.sourceAware && c.polarity === 'forbid' && sourceText) {
                    try {
                        var gre = new RegExp(c.re.source, c.re.flags.indexOf('g') === -1
                            ? c.re.flags + 'g' : c.re.flags);
                        // v15.4.31: re-scan the SAME subject the rule matched against,
                        // not the whole card, or a field-scoped rule would be excused by
                        // a quotation somewhere else on the card.
                        var hits = subject.match(gre) || [];
                        var unsourced = hits.filter(function(h) {
                            return sourceText.toLowerCase().indexOf(String(h).toLowerCase()) === -1;
                        });
                        if (!unsourced.length) { matched = false; }
                    } catch (e) {
                        // A pattern that cannot be re-compiled is left to behave as it
                        // did before - `matched` stays true - rather than being silently
                        // switched off by a failure in the source comparison.
                        ccWarn('[QUALITY] source-aware check for ' + c.id
                            + ' could not run, falling back to the plain rule: '
                            + (e && e.message ? e.message : e));
                    }
                }
                var ok = c.polarity === 'forbid' ? !matched : matched;
                if (ok) { return; }
                issues.push('QUALITY STANDARD [' + c.id + '] Card ' + (ci + 1) + ' (' + card.cardType +
                    '): ' + c.rule);
            });
        });
        return issues;
    };

    /**
     * v13.98.3: which measured faults are worth spending an AI call on.
     *
     * Matched on the issue TYPE. An earlier version tested for the substring "option ",
     * which also matched "option feedback 3: 28 words, needs 30-44" - a pure length
     * issue - and so fired the paid repair on essentially every section of four routes.
     *
     * Length shortfall is deliberately absent: it is capped by the vendor's own
     * secondary passes today, so repairing it spends credits and wall-clock on content
     * the server flattens again. It is still measured and still recorded on the card.
     */
    const CC_REPAIRABLE = [
        /NOT WRITTEN FROM THE SOURCE/,       // T0-1 source anchor recall
        /no teachable specific/,             // T1-4 made of categories, not things
        /procedure of/,                      // T2-7 meta-procedure mental model
        /attitudes rather than actions/,     // T2-6 moral mistakes
        /steps contain a number/,            // T2-7 too few specifics in the steps
        /commitment point/,                  // T2-1 hook resolves itself
        /keyTakeaway/,                       // missing or vague takeaway
        /below the \d+-\d+ word range/,      // option stubs (parity)
        /is \d+ words and the shortest/,     // answerable by shape
        /announce their own wrongness/,      // giveaway distractors
        /carry NO FEEDBACK/,                 // v15.4.19: a wrong answer that explains nothing
        /specific to this subject/,          // subject drift
        /same small set of abstractions/,    // every consequence lands alike
        /distinct outcomes between/,         // ditto
        /awkward substitutions/,             // banned-word artefacts
        /could picture/,                     // concreteness
        /opens inside a meeting/,            // the meeting-room opening
        /^QUALITY STANDARD \[/,              // v14.0: per-card, per-route regex criteria
        // v15.3.18: a content array short of the count the card is asked for. Scoped to
        // the four arrays that render as a fixed grid, where a missing element is a hole
        // the learner can see - not to every short array, because a paid repair that
        // fires on every section is the failure v13.98.2 spent a release undoing.
        // v15.4.13: keyTerms added. It renders as a visible grid on the card AND it is the
        // entire Flip and Learn deck on two routes, so a card short of its count is a hole
        // the learner sees twice over.
        //
        // Added after a concrete near-miss. v15.4.12 raised the Topics-and-Text ask from
        // one key term per subtopic to three, because the deck holds nine and three
        // subtopics times one is a third of an activity. If the vendor's strict schema
        // caps that array lower, each card comes back with one - and the shortfall was
        // measured and then dropped: itemCountIssues raised it correctly on all three
        // cards, and none of them matched this list. activityFieldIssues() does not cover
        // it either, and correctly so: its floor is the RENDERER's (2 flip items), and
        // three items clears it. The activity builds; it is simply a third of the size it
        // should be. Reported here rather than duplicated there, because the same fault in
        // two queues means two entries in a repair prompt that only takes eight.
        /(?:sceneParts|conceptInsights|steps|items|keyTerms) came back with \d+ of the/,
        // v15.3.7 FIX-CC-FIDELITY-ISSUES-INERT: the Policy route's own fidelity checks.
        //
        // policyFidelityIssues() is the only check in this product that catches a
        // FABRICATED obligation - an invented deadline, an invented penalty, a figure
        // that appears nowhere in the uploaded document. Its output went into
        // `softIssues`, with a comment saying it leads that queue "because a fabricated
        // deadline or penalty is the only issue in this list that misinforms a learner".
        //
        // But softIssues is not the repair queue: the repair queue is the subset of
        // softIssues matching THIS list, and none of the three fidelity strings matched
        // any pattern in it. The same filter feeds `needsReview`, so the section was not
        // counted by "N sections need attention" either, and `qualityIssues` on the card
        // has no reader anywhere in builder.js or player5.js. So the check ran, found a
        // fabricated penalty, and its finding was discarded three times over: not
        // repaired, not flagged, not shown. The pack shipped telling staff they face a
        // consequence their policy does not contain.
        /INVENTED FIGURES/,                  // digits in the cards that are not in the source
        /THE RULE IS NOT QUOTED/,            // card 2 summarises instead of quoting the clause
        // v15.4.13: the Topics-and-Text activity fields. THIS LINE IS THE WHOLE FIX.
        //
        // v15.4.11 added activityFieldIssues() to stop that route losing Flip and Learn
        // and Category Sort in silence, put it high in the softIssues list, and wrote a
        // changelog entry saying "soft issues feed the repair pass, so the first
        // consequence is that the model is asked again for the missing field".
        //
        // That was FALSE, and false in exactly the way this list's own v15.3.7 comment
        // sixteen lines above warns about: softIssues is not the repair queue - the repair
        // queue is the subset of softIssues MATCHING THIS LIST. Neither of the two new
        // strings matched any pattern in it, and the same filter feeds `needsReview`, so
        // the check ran, correctly found the missing keyTerms, and had its finding thrown
        // away three times over. Not repaired, not flagged, not shown. A release whose
        // headline was "this can no longer fail silently" shipped a check that failed
        // silently.
        //
        // Found by auditing v15.4.11 against its own changelog rather than by any test,
        // which is why test-activity-fields-required.js now asserts the ROUTING as well as
        // the detection - a check nothing acts on is not a check.
        //
        // Repairable rather than review-only because a second call genuinely fixes it: the
        // fields are cheap, the model simply omitted them, and asking again is the correct
        // first move. Scoped to this exact sentence so it cannot fire on anything else.
        /activity cannot be built/,
        // v15.4.16: pack COMPOSITION - a missing or misplaced decision-point, or a pack
        // short of the subtopic count the route asks for.
        //
        // Given a stable "PACK SHAPE:" prefix, and routed by that prefix rather than by
        // the wording of each message, because this is the FOURTH time in one release that
        // a new detector has been written, wired into softIssues, and then had every
        // finding silently discarded for matching nothing in this list. Prefixing the
        // family means the next message added to it is routed by construction instead of
        // by remembering.
        //
        // Repairable rather than review-only: the missing card is cheap for the model to
        // add and the repair pass carries the same subtopicKey, so the retry is free.
        /^PACK SHAPE:/,
        // v15.4.31: paddingIssues() and duplicateSentenceIssues(). Both have been wired
        // into softIssues, and priority-ordered within it, for several releases - and both
        // matched nothing in this list, so every finding was dropped on the floor. Same
        // failure as the four the comments above describe.
        //
        // Repairable rather than review-only because both are cheap for the model to fix
        // and are squarely content-quality: a promised specific that never arrives, three
        // abstractions in a row, and a sentence copy-pasted between two cards of one pack
        // are all things a single rewrite genuinely corrects.
        //
        // Anchored to the message prefixes so they cannot fire on anything else.
        /^A PROMISED SPECIFIC IS NEVER GIVEN/,
        /^PADDING - THREE ABSTRACTIONS IN A ROW/,
        /repeats a sentence already used on card/
    ];

    /**
     * v15.3.7: faults that must reach a HUMAN but must never spend an AI call.
     *
     * CC_REPAIRABLE drives two separate things: which issues are worth a paid repair
     * pass, and which raise `needsReview` so the section is counted in "N sections need
     * attention". Those are not the same question, and one list cannot answer both.
     *
     * "NO SOURCE DOCUMENT REACHED GENERATION" is the case that proves it. It means the
     * Policy route generated with nothing to be faithful to, so the pack must not be
     * published - but a repair call cannot fix it, because the thing that is missing is
     * the source, not the wording. Putting it in CC_REPAIRABLE would spend a second
     * billed call per section to regenerate the same unanchored content. Leaving it out
     * of both lists, which is what shipped, discarded the only warning the author would
     * ever get.
     */
    const CC_REVIEW_ONLY = [
        /NO SOURCE DOCUMENT REACHED GENERATION/,
        // v15.4.20: every distractor in the pack came back bare. Raises needsReview so the
        // author sees it; deliberately NOT repairable - see optionFeedbackIssues().
        /NO WRONG-ANSWER FEEDBACK ANYWHERE IN THIS PACK/,
        // v15.4.31 FIX-CC-REPAIR-DESTROYED-CONTENT-UNFLAGGED.
        //
        // This is the fifth time a detector has been written, wired into softIssues, and
        // had every finding silently discarded for matching nothing in either list. The
        // comment on CC_REPAIRABLE below has warned about this exact failure four times
        // (v15.3.7, v15.4.11, v15.4.13, v15.4.16) and each time the fix was "add another
        // pattern" rather than "stop routing on prose". See the note at the head of
        // CC_REPAIRABLE for why that is now scheduled to change.
        //
        // Of the four that were being discarded, THIS one is the serious one. The message
        // is raised at the end of the structural-repair branch when the repaired section
        // comes back materially shorter than it went in - the adjacent comment there says
        // "this is content loss and is being recorded on the section". It was recorded on
        // `qualityIssues`, which has no reader anywhere in builder.js or player5.js, and
        // it matched neither list, so it did not raise needsReview either. A repair that
        // destroyed half a section shipped looking clean and was not counted in
        // "N sections need attention".
        //
        // Review-only rather than repairable on purpose: the content is already gone by
        // the time this fires, and spending a second paid call to regenerate a section
        // whose first repair just deleted its content is how a bad repair becomes two bad
        // repairs. A human has to look at it.
        /lost content during a structural repair/
    ];

    /**
     * v15.3.18: does this card have anything a learner would see?
     *
     * Every field a renderer can draw, and NOT voiceoverText - narration is not display,
     * and treating it as content is precisely the loophole that let two empty cards reach
     * a learner on 5 September. `title` and `heading` are also excluded on purpose: a
     * heading with nothing under it IS the empty case being detected.
     *
     * @param {Object} card A normalised card.
     * @return {Boolean} True when nothing would render.
     */
    const CC_CONTENT_ARRAYS = ['sceneParts', 'conceptInsights', 'steps', 'items', 'goodItems',
        'badItems', 'standardItems', 'errorItems', 'frameworks', 'considerations',
        'analysisPrompts', 'cognitiveConsiderations', 'keyTerms', 'paragraphs', 'options',
        'questions', 'requirements', 'keyIndicators', 'keyMetrics', 'consequences',
        'optimisationTips', 'competencies'];
    const CC_CONTENT_SCALARS = ['content', 'bodyText', 'context', 'conceptDefinition',
        'question', 'keyInfo', 'keyTakeaway', 'proTip', 'expertInsight', 'summaryLine',
        'highlightText', 'skillStatement', 'impactStatement', 'pcStatement', 'elementText',
        'turningPoint', 'consequence', 'keyPrinciple', 'significance', 'relevance',
        'didYouKnow', 'keyInsight', 'criticalReflection'];

    const ccCardIsEmpty = function(card) {
        if (!card || typeof card !== 'object') { return true; }
        for (var i = 0; i < CC_CONTENT_ARRAYS.length; i++) {
            var arr = card[CC_CONTENT_ARRAYS[i]];
            if (Array.isArray(arr) && arr.length) { return false; }
        }
        for (var j = 0; j < CC_CONTENT_SCALARS.length; j++) {
            var v = card[CC_CONTENT_SCALARS[j]];
            if (typeof v === 'string' && v.trim()) { return false; }
        }
        return true;
    };

    /**
     * v15.3.18: the content array is present but SHORT.
     *
     * Reported from the same production pack: a hook-scenario rendered three panels in a
     * four-panel grid, so the card had a visible hole in it. Nothing checked the count.
     * The word-range machinery measures the words inside each element and the structural
     * gate checks the array exists, and between the two there was no check that the right
     * NUMBER of elements arrived.
     *
     * The counts are read from Prompts.CC_EXPECTED_ITEMS - the same table that turns the
     * per-field ranges into a whole-card range - so this can never state a different
     * number from the one the card's word floor was costed against. Deriving it is the
     * point: a hand-maintained second copy of "four panels" is how the card-order defects
     * of this release cycle happened.
     *
     * Reported, not failed. An EMPTY array is the hard gate (ccCardIsEmpty); a short one
     * is content that renders and teaches, so discarding the section over it would repeat
     * the v13.90.1 mistake of destroying 1,500 good words over one soft miss. The four
     * arrays that render as a visible grid are in CC_REPAIRABLE, so one targeted repair
     * runs for those; the rest surface to the author as review.
     *
     * @param {Array} cards Normalised cards.
     * @return {Array} Issue strings.
     */
    const ccExpectedArrayCounts = function(cardType) {
        var spec = (Prompts.CC_EXPECTED_ITEMS || {})[cardType] || {};
        var out = {};
        Object.keys(spec).forEach(function(path) {
            var m = /^([A-Za-z0-9_]+)\[\]/.exec(path);
            if (!m) { return; }
            out[m[1]] = Math.max(out[m[1]] || 0, spec[path]);
        });
        return out;
    };

    /**
     * v15.4.11: the fields that ARE the Topics-and-Text activities, checked for presence.
     *
     * This route degrades in total silence and has now done so three times.
     * renderDecisionChallenge builds the three-activity block only above 2 flip items and
     * 4 sort items; below that it renders a bare decision-point. The flip items come from
     * `keyTerms` on the subtopic cards and the sort items from `goodItems`/`badItems` on
     * the decision-point - and NOTHING anywhere requires those fields to be present.
     *
     * So a pack that comes back without them is structurally valid, passes every gate,
     * logs nothing, and hands the learner one multiple-choice question where three
     * activities were designed. The `[CARD SHAPE]` diagnostic that would have shown it at
     * a glance only prints when the structural gate has already failed, which this does
     * not. That is how it survived v15.3.11 to v15.3.14 unnoticed.
     *
     * Reported as a SOFT issue deliberately. Soft issues are fed to the repair pass, so
     * the first thing that happens is the model is asked for the missing field; if it
     * still does not arrive, the issue is recorded on the card and the section appears in
     * "N sections need attention" instead of looking complete. The section is never
     * failed outright over it - prose that teaches well is worth keeping even when an
     * activity could not be built from it.
     *
     * The thresholds are the RENDERER's, not the prompt's, because what matters is
     * whether the learner gets the activity - not whether every card was perfect.
     *
     * @param {Array}  cards The section's cards.
     * @param {String} mode  The normalised route.
     * @return {Array} Issue strings.
     */
    const activityFieldIssues = function(cards, mode) {
        if (mode !== 'topicstext' || !Array.isArray(cards)) { return []; }
        var issues = [];

        // v15.4.16: the decision-point itself, and the size of the pack.
        //
        // THE MISSING DECISION-POINT. Reported live: "the latest build didn't even build an
        // activity." The pack came back as subtopic cards and nothing else. It was judged
        // completely valid - no hard issue, no soft issue, no log line - because a range
        // route's only structural check was that the TOTAL COUNT sat between 3 and 10, and
        // a count says nothing about composition. The fixed routes never had this hole:
        // they are matched against an exact ordered list, so a missing card is a count
        // mismatch. Giving this route a range removed the count check's ability to notice
        // and nothing replaced it. The whole activity block is built FROM this card, so
        // its absence costs the learner the Quiz, Flip and Learn and Category Sort at once.
        //
        // SOFT, not hard, and the distinction matters. A hard failure re-runs the section
        // and, if the model omits the card again, the learner ends up with NOTHING - worse
        // than cards with no activity. Soft means: one free repair pass asks for the
        // missing card, and if it still does not arrive the section ships and appears in
        // "N sections need attention" instead of vanishing.
        var _dp = cards.filter(function(c) { return c && c.cardType === 'decision-point'; });
        if (_dp.length === 0) {
            issues.push('PACK SHAPE: no decision-point card came back, so this section has no activity '
                + 'at all - the Quiz, Flip and Learn and Category Sort are every one of them '
                + 'built from that card. Return exactly one decision-point as the LAST card, '
                + 'after the subtopic cards, carrying questions[3], goodItems[3] and '
                + 'badItems[3].');
        } else if (_dp.length > 1) {
            issues.push('PACK SHAPE: got ' + _dp.length + ' decision-point cards. Return exactly one, as '
                + 'the LAST card; the extra ones are rendered as a second activity block.');
        } else if (cards.length && cards[cards.length - 1].cardType !== 'decision-point') {
            issues.push('PACK SHAPE: the decision-point is not the LAST card. It closes the topic and '
                + 'carries the activity block, so every subtopic card must come before it.');
        }

        // THE PACK SIZE is no longer checked here. v15.4.17 made six a HARD floor in
        // CC_CARD_COUNT_RANGE at the author's instruction, so a short pack now fails the
        // structural gate outright and never reaches this measurement pass. Reporting it
        // here as well would put one fault in two queues - the mistake itemCountIssues'
        // own comment warns about. If the floor is ever rolled back to the vendor's 3,
        // restore the soft check here so the ask is still enforced by repair.

        // What the two derived activities can actually be built from.
        var flip = 0, subtopics = 0;
        var dp = _dp[0] || null;
        var good = dp && Array.isArray(dp.goodItems) ? dp.goodItems.length : 0;
        var bad = dp && Array.isArray(dp.badItems) ? dp.badItems.length : 0;
        cards.forEach(function(card) {
            if (!card || card.cardType !== 'subtopic') { return; }
            subtopics++;
            (Array.isArray(card.keyTerms) ? card.keyTerms : []).forEach(function(t) {
                var term = (typeof t === 'string') ? t : ((t && (t.term || t.title)) || '');
                var def = (typeof t === 'string') ? '' : ((t && (t.definition || t.text)) || '');
                if (term && def) { flip++; }
            });
        });

        // 2 is renderDecisionChallenge's floor for Flip and Learn.
        if (subtopics && flip < 2) {
            issues.push('The Flip and Learn activity cannot be built: ' + flip + ' usable '
                + 'keyTerms came back across ' + subtopics + ' subtopic cards, and the '
                + 'activity needs at least 2. Every subtopic card must carry keyTerms as '
                + 'exactly one {term, definition} pair - term 1-4 words, definition 12-25 '
                + 'words that stands alone without the paragraph beside it.');
        }
        // 4 is renderDecisionChallenge's floor for the Category Sort.
        if (dp && (good + bad) < 4) {
            issues.push('The Category Sort activity cannot be built: the decision-point '
                + 'came back with ' + good + ' goodItems and ' + bad + ' badItems, and the '
                + 'activity needs at least 4 items between them. Return goodItems as '
                + 'exactly 3 and badItems as exactly 3, each {text} of 8-16 words stating '
                + 'an action that can be judged without the card it came from.');
        }
        return issues;
    };

    const itemCountIssues = function(cards) {
        var issues = [];
        cards.forEach(function(card, ci) {
            var want = ccExpectedArrayCounts(card && card.cardType);
            Object.keys(want).forEach(function(arr) {
                var got = Array.isArray(card[arr]) ? card[arr].length : 0;
                // Zero is the structural gate's business, and reporting it here too would
                // put the same card in the repair queue twice.
                if (!got || got >= want[arr]) { return; }
                issues.push('Card ' + (ci + 1) + ' (' + card.cardType + '): ' + arr
                    + ' came back with ' + got + ' of the ' + want[arr]
                    + ' this card is asked for, so the card renders with a gap in it. '
                    + 'Write the missing ' + (want[arr] - got) + ' to the same spec as the '
                    + 'ones that are there - same length, same level of detail, and carrying '
                    + 'the part of the subject the existing ones leave out.');
            });
        });
        return issues;
    };

    /**
     * v13.98.2: the meeting-room opening.
     *
     * All five hook cards of the reviewed pack opened the same way - "During a team
     * meeting, the nutritionist explains how the body produces energy for exercise" -
     * and four of the five put the learner in the audience watching a colleague explain
     * the subject rather than in the job doing it. That is the least memorable opening
     * available, and it is where a scenario card goes when the writer has not chosen a
     * situation. The prompts now ban it outright; this is what notices when it survives.
     *
     * Only the OPENING panel is judged. A meeting later in a scene is a legitimate part
     * of working life; a meeting as the frame of the whole card is not.
     */
    const CC_MEETING_OPENER = /^(?:during|in|at)\s+(?:a|an|the|your|this|today's)?\s*(?:morning|afternoon|weekly|daily|monthly|team|staff|group|regular|routine)?\s*(?:team\s+)?(?:meeting|briefing|huddle|catch-?up|stand-?up|workshop|training session|toolbox talk|discussion)\b/i;

    const scenarioOpeningIssues = function(cards) {
        var issues = [];
        cards.forEach(function(card, ci) {
            if (card.cardType !== 'hook-scenario' && card.cardType !== 'applied-scenario') { return; }
            var panels = ccReadSpecValues(card, {
                path: 'sceneParts[].text', alias: ['keyPoints[].text']
            });
            if (!panels.length) { return; }
            var first = panels[0].text || '';
            if (CC_MEETING_OPENER.test(first.trim())) {
                issues.push('Card ' + (ci + 1) + ' (' + card.cardType + '): opens inside a meeting ' +
                    '("' + first.slice(0, 52) + '..."). This puts the learner in the audience ' +
                    'watching someone explain the subject instead of in the job doing it, and it ' +
                    'is the most common and least memorable opening there is. Re-set the scene ' +
                    'where the work actually happens: a customer or client in front of them, a ' +
                    'job away from base, someone who has already been given the wrong answer. ' +
                    'Name the person, the place and what is at stake.');
            }
        });
        return issues;
    };

    /**
     * v13.98.1: SUBJECT DRIFT.
     *
     * The largest quality failure in the v13.97.1 review, and the one no length check
     * could ever have caught. Asked to teach sports nutrition to people who advise
     * customers about it, the pack taught the ADVISING: ask open-ended questions, listen
     * to client feedback, avoid technical jargon, tailor your advice, follow up, keep
     * your knowledge current. Roughly 70% of the mistakes and competency items would
     * have been identical in a pack for mortgage brokers. Every one of those statements
     * is true; none of them is the topic; together they teach a learner nothing they did
     * not already know.
     *
     * This is scoped to VET and Workplace deliberately. On the PD route these ARE the
     * subject - a PD pack about giving feedback is supposed to be full of listening and
     * questioning - so running it there would fight the route's own purpose.
     *
     * The threshold is three. One communication item on a mistakes card is reasonable
     * and both prompts now allow exactly one; three or more means the card has stopped
     * being about the subject.
     */
    const CC_GENERIC_ADVICE = [
        /\bopen[- ]ended question/i, /\bactive listening\b/i, /\blisten(ing)? to (the )?(client|customer)/i,
        /\b(technical )?jargon\b/i, /\bone[- ]size[- ]fits[- ]all\b/i,
        /\b(client|customer|athlete|learner) feedback\b/i, /\btailor(ed|ing)? (your )?advice\b/i,
        /\bbuild(ing)? (trust|rapport)\b/i, /\bcommunicat(e|ing|ion) clearly\b/i,
        /\bupdat(e|ing) (your |their )?knowledge\b/i, /\bfollow(ing)?[- ]up (with|afterwards)\b/i,
        /\boverload(ing)? .{0,20}information\b/i, /\brush(ing)? (the |through )?(consultation|appointment)/i,
        /\bpersonalis(e|ed|ing) (the )?advice\b/i, /\bcontinuous (learning|improvement)\b/i,
        /\bstay(ing)? informed\b/i, /\bassum(e|ing) (that )?(all|every|everyone)\b/i
    ];

    /** Which item lists carry the substance of a card, per card type. */
    const CC_SUBSTANCE_TARGETS = {
        'mistakes': [{
            path: 'items[].mistake', alias: ['errorItems[].error'], label: 'mistakes',
            body: { path: 'items[].consequence', alias: ['errorItems[].consequence'] }
        }],
        'competency-summary': [{
            path: 'goodItems[].text', alias: ['standardItems[].text'], label: 'standards',
            body: { path: 'goodItems[].benefit', alias: ['standardItems[].benefit'] }
        }]
    };

    /**
     * Does this item carry anything that belongs only to its own subject?
     *
     * A number, a unit, a technical term (a long word, or a hyphenated/capitalised one
     * mid-sentence) all count. Generic advice has none of these: "Neglecting Client
     * Feedback - misses cues for adjusting advice, leaving clients feeling unheard"
     * contains no fact that could be checked against anything.
     *
     * @param {String} text Label plus consequence.
     * @return {Boolean} True when the item is anchored in its subject.
     */
    const ccHasSubjectAnchor = function(text) {
        if (/[\d\uff10-\uff19]/.test(text)) { return true; }   // ASCII or full-width digits.
        // A capitalised word that is not sentence-initial: a name, a system, a method.
        if (/(?:[a-z,;]\s+)([A-Z][a-zA-Z'’-]{2,})/.test(text)) { return true; }
        // v15.4.26: DO NOT ACCUSE TEXT THIS TEST CANNOT READ.
        //
        // Both signals above are English orthography: Arabic digits, and a capital letter
        // mid-sentence standing for a name or a system. Japanese, Chinese and Thai have
        // neither - they have no letter case at all - so a perfectly specific Japanese
        // consequence ("第四条が定める提出期限を超えるため、監査で不適合として指摘されます")
        // scored zero anchors, and a properly written card was reported as "4 of 4 carry
        // nothing specific to this subject".
        //
        // Measured before this fix: that card raised 1 issue on vet and 1 on workplace, and
        // the message matches /specific to this subject/ in CC_REPAIRABLE - so every VET or
        // Workplace pack in those languages bought its one repair attempt per section, on
        // every run, to fix content that was never wrong. The identical failure the word
        // count had in v15.4.21, in a check nobody had looked at.
        //
        // Not "improved" for those scripts - SKIPPED. Kanji compounds and katakana runs are
        // everywhere in ordinary Japanese prose, so any rule built on them would pass
        // everything and detect nothing, while pretending to measure. A check that cannot
        // read a language should stay silent about it: the cost of a false accusation is a
        // paid repair and a needsReview flag, the cost of silence is that packs in five of
        // the 53 languages are not screened for generic filler. That is the right way round,
        // and it is written here so the next person knows it was a decision.
        if (CC_HAN_ONE.test(text) || CC_THAI_ONE.test(text)) { return true; }
        return false;
    };

    const subjectDriftIssues = function(cards, mode) {
        if (mode !== 'vet' && mode !== 'workplace') { return []; }
        var issues = [];
        cards.forEach(function(card, ci) {
            var targets = CC_SUBSTANCE_TARGETS[card.cardType];
            if (!targets) { return; }
            targets.forEach(function(t) {
                var labels = ccReadSpecValues(card, t);
                if (labels.length < 4) { return; }
                // v13.98.3: read the bodies POSITIONALLY, not compacted.
                //
                // ccReadSpecValues drops empty values, so a card with two blank
                // consequences returned a bodies[] that was index-shifted against
                // labels[] - every item after the first blank was judged against a
                // different item's explanation, and the repair instruction then named
                // the wrong items to rewrite.
                var bodies = ccReadFieldPathRaw(card, t.body.path);
                if (!bodies.length && t.body.alias) {
                    for (var ai = 0; ai < t.body.alias.length && !bodies.length; ai++) {
                        bodies = ccReadFieldPathRaw(card, t.body.alias[ai]);
                    }
                }
                var empty = [];
                var generic = 0;
                labels.forEach(function(v, i) {
                    var text = v.text + ' ' + ((bodies[i] && bodies[i].text) || '');
                    var isGeneric = CC_GENERIC_ADVICE.some(function(re) { return re.test(text); });
                    var anchored = ccHasSubjectAnchor(text);
                    if (isGeneric) { generic++; }
                    // An item is empty when it is generic advice OR carries nothing
                    // specific to the subject at all.
                    if (isGeneric || !anchored) { empty.push('"' + v.text.slice(0, 42) + '"'); }
                });
                if (empty.length >= 3) {
                    issues.push('Card ' + (ci + 1) + ' (' + card.cardType + '): ' + empty.length +
                        ' of ' + labels.length + ' ' + t.label + ' carry nothing specific to this ' +
                        'subject  -  ' + empty.slice(0, 3).join(', ') + '. Written this way they ' +
                        'would read identically in a pack about an unrelated subject in an ' +
                        'unrelated industry, which means the content has been taken out. Keep at ' +
                        'most ONE communication or process habit; rewrite the rest as errors of ' +
                        'SUBSTANCE from the reference material - the wrong figure, the wrong ' +
                        'threshold, the missed step, the rule applied to the wrong case. Each one ' +
                        'must name something only this subject contains.');
                }
            });
        });
        return issues;
    };

    /**
     * v13.98.1: five consequences that all finish on the same outcome.
     *
     * Across the whole v13.97.1 pack, fifty mistake consequences shared roughly six
     * endings between them - "leading to dissatisfaction and a loss of trust", "which
     * can result in confusion and a reluctance to return", "leading to client
     * dissatisfaction and a lack of trust". The right-hand column carries no
     * information after the second item and the learner correctly stops reading it.
     *
     * Measured on the closing content words, so it catches the pattern regardless of
     * how the sentence opens. Route-neutral: this is bad writing everywhere.
     */
    const CC_OUTCOME_STOPWORDS = /^(the|a|an|and|or|to|of|in|on|for|with|their|its|his|her|your|our|that|this|which|can|may|might|will|be|is|are|was|were|it|them|they|as|at|by|from|not|no|has|have|had|do|does|did|lead|leads|leading|result|results|resulting|cause|causes|causing)$/;

    /**
     * The handful of abstractions every weak consequence falls back on.
     *
     * The v13.97.1 pack's fifty consequences shared about six endings between them, but
     * lexically they all differed - "a loss of trust", "a lack of trust", "reducing
     * their trust", "client dissatisfaction", "dissatisfaction and poor results". Tail
     * matching cannot see that; naming the concepts can. Applied to the CLOSE of the
     * sentence, which is where a consequence either lands somewhere real or dissolves.
     */
    const CC_GENERIC_OUTCOME = /(trust|dissatisf|satisfaction|confus|credibilit|reputation|disengag|engagement|unheard|undervalued|morale|rapport|loyalty|relationships?\b|less likely to follow|seek advice elsewhere)/i;

    const repeatedOutcomeIssues = function(cards) {
        var issues = [];
        cards.forEach(function(card, ci) {
            var targets = CC_SUBSTANCE_TARGETS[card.cardType];
            if (!targets) { return; }
            targets.forEach(function(t) {
                var bodies = ccReadSpecValues(card, t.body);
                if (bodies.length < 4) { return; }
                var seen = {};
                bodies.forEach(function(v) {
                    var words = String(v.text).toLowerCase().replace(/[^a-z\s]/g, ' ')
                        .split(/\s+/).filter(function(x) { return x && !CC_OUTCOME_STOPWORDS.test(x); });
                    // The closing idea: the last three content words, order-independent.
                    var tail = words.slice(-3).sort().join(' ');
                    if (!tail) { return; }
                    seen[tail] = (seen[tail] || 0) + 1;
                });
                var repeated = Object.keys(seen).filter(function(k) { return seen[k] > 1; });
                var distinct = Object.keys(seen).length;

                // How many of them dissolve into the same handful of abstractions at
                // the end of the sentence - trust, dissatisfaction, confusion.
                var vague = 0;
                bodies.forEach(function(v) {
                    var words = String(v.text).split(/\s+/);
                    var close = words.slice(-12).join(' ');
                    if (CC_GENERIC_OUTCOME.test(close)) { vague++; }
                });

                if (distinct && distinct <= Math.ceil(bodies.length / 2) && repeated.length) {
                    issues.push('Card ' + (ci + 1) + ' (' + card.cardType + '): the ' + bodies.length +
                        ' ' + t.label + ' finish on only ' + distinct + ' distinct outcomes between ' +
                        'them. Written this way the second column carries no information after the ' +
                        'first item or two and the learner stops reading it. Give each one a ' +
                        'different consequence, and make it land somewhere specific: who is standing ' +
                        'there, what they do next, what it costs.');
                } else if (vague >= 3) {
                    issues.push('Card ' + (ci + 1) + ' (' + card.cardType + '): ' + vague + ' of ' +
                        bodies.length + ' ' + t.label + ' end on the same small set of abstractions ' +
                        '(lost trust, dissatisfaction, confusion, credibility). Differently worded, ' +
                        'they are one consequence written ' + vague + ' times, and the learner stops ' +
                        'reading the column at the second item. End each one somewhere DIFFERENT and ' +
                        'concrete: the thing that has to be redone, the person who carries it, the ' +
                        'number that moves, what happens next shift.');
                }
            });
        });
        return issues;
    };

    /**
     * v13.98: banned-word substitution artefacts.
     *
     * The old BANNED_WORDS list included ordinary English (overall, ensure, appropriate),
     * and the model answered by substituting a synonym rather than rewriting: 19
     * instances of "in total" and 22 of "makes sure" in one pack, producing "for in total
     * health" and "the most right nutritional support". The list is fixed in prompts.js;
     * this check makes sure the damage cannot come back unnoticed.
     */
    const artefactIssues = function(cards) {
        if (!Prompts || typeof Prompts.validateSubstitutionArtefacts !== 'function') { return []; }
        var found = [];
        try { found = Prompts.validateSubstitutionArtefacts(cards) || []; } catch (e) { return []; }
        if (!found.length) { return []; }
        return ['This section contains awkward substitutions that read as broken English: "' +
            found.slice(0, 4).join('", "') + '". These come from swapping a synonym into a sentence ' +
            'instead of rewriting it. Rewrite each sentence around the specific it was standing in ' +
            'for; "in total" is never a replacement for "overall".'];
    };

    /**
     * Find sentences repeated verbatim across two cards in the same section.
     *
     * @param {Array} cards Normalised cards.
     * @return {Array} Human-readable issue strings.
     */
    const duplicateSentenceIssues = function(cards) {
        var seen = {};
        var issues = [];
        cards.forEach(function(card, i) {
            splitSentences(harvestCardTextForSentences(card, 0)).forEach(function(sentence) {
                var norm = sentence.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
                // Short lines are headings and boilerplate, not duplicated prose.
                if (norm.split(' ').length < 8) { return; }
                if (Object.prototype.hasOwnProperty.call(seen, norm)) {
                    if (seen[norm] !== i) {
                        issues.push('Card ' + (i + 1) + ' (' + (card.cardType || 'unknown') +
                            '): repeats a sentence already used on card ' + (seen[norm] + 1) +
                            '. Rewrite it with new wording: "' + sentence.slice(0, 90) + '"');
                    }
                } else {
                    seen[norm] = i;
                }
            });
        });
        return issues;
    };

    /**
     * v13.88: a repair pass must never return LESS content than it was given.
     *
     * Found by the 24 Aug v13.87 proof run. The depth gate added in v13.87 fires on
     * almost every section, so the repair pass - which before v13.85 fired only on a
     * structural failure, i.e. almost never - now runs on 100% of sections. That
     * turned a rare, latent fault into a total one: the repaired cards came back with
     * their content arrays missing (keyPoints null, sceneParts/conceptInsights/items
     * absent), and the pack dropped from the 10,166 learner-facing words of the
     * baseline to 6,162, with 41 of 48 cards under the floor.
     *
     * Two earlier changes removed the accidental protection that had been masking it:
     * v13.86 made the field mapping destructive (delete card.keyPoints once mapped),
     * so there was no second copy to fall back on, and the repair prompts were
     * switched to the internal field names.
     *
     * The durable fix is not to guess which field name a repair will answer in. It is
     * to treat a repair as a set of PROPOSED EDITS rather than a replacement: take the
     * repaired value only where it actually carries content, and otherwise keep what
     * was already there. A repair can then improve a card, and can never empty one.
     *
     * @param {Array} previous Cards as they stood before the repair attempt.
     * @param {Array} repaired Cards returned by the repair pass.
     * @return {Array} Repaired cards with any lost content restored.
     */
    const mergePreservingContent = function(previous, repaired) {
        if (!Array.isArray(previous) || !Array.isArray(repaired)) { return repaired; }
        if (previous.length !== repaired.length) {
            // Card count changed: the repair is not a card-for-card edit, so there is
            // no safe way to merge. Keep whichever set actually carries content.
            ccWarn('[REPAIR GUARD] card count changed ' + previous.length + ' -> ' + repaired.length);
            return repaired;
        }

        const hasContent = function(v) {
            if (v === null || v === undefined) { return false; }
            if (typeof v === 'string') { return v.trim().length > 0; }
            if (Array.isArray(v)) { return v.length > 0; }
            if (typeof v === 'object') { return Object.keys(v).length > 0; }
            return true;
        };

        let restored = 0;
        const merged = repaired.map(function(next, i) {
            const prev = previous[i] || {};
            const out = {};
            // Start from every key either side knows about.
            const keys = {};
            Object.keys(prev).forEach(function(k) { keys[k] = true; });
            Object.keys(next || {}).forEach(function(k) { keys[k] = true; });

            Object.keys(keys).forEach(function(k) {
                const nv = next ? next[k] : undefined;
                const pv = prev[k];
                if (hasContent(nv)) { out[k] = nv; return; }
                if (hasContent(pv)) {
                    out[k] = pv;
                    restored++;
                    return;
                }
                // Neither side has content: keep whatever the repair said, so the
                // card's field skeleton is unchanged.
                out[k] = (nv !== undefined) ? nv : pv;
            });
            return out;
        });

        if (restored > 0) {
            ccWarn('[REPAIR GUARD] restored ' + restored + ' field(s) the repair pass had emptied');
        }
        return merged;
    };

    const validateCards = (cards, context) => {
        var issues = [];
        if (!Array.isArray(cards) || cards.length === 0) {
            return { valid: false, issues: ['No cards returned from AI'] };
        }
        // Card count
        // FIX-CC-ROUTE-CARDCOUNT (v13.65): the previous rule was
        //   (context.mode === 'vet') ? 7 : 6
        // but prompts.js instructs the model to return SEVEN cards for vet, workplace
        // AND pd — WORKPLACE_SYSTEM_PROMPT and PD_SYSTEM_PROMPT both end with
        // "exactly 7 cards. If fewer or more than 7 cards are returned, the output is
        // invalid." Only UNIVERSITY_SYSTEM_PROMPT asks for 6. So on the Workplace and PD
        // routes the model returned exactly what it was told to and the validator
        // rejected it with "Expected 6 cards, got 7" — on attempt 1 AND on the attempt-2
        // repair pass — so generateFiveCardSequence() always fell through to
        // getFailedCardSequence(). That is a 100% failure rate on those two routes:
        // every section rendered placeholder cards while burning full generation credits.
        //
        // prompts.js already exports getCardCountForMode() (university => 6, else => 7),
        // which is the single source of truth the prompt builders themselves use. Deferring
        // to it means the validator can never drift out of step with the prompt again.
        var genMode = ccNormaliseGenerationRoute((context && context.mode) || 'general');
        var expectedCount = (Prompts && typeof Prompts.getCardCountForMode === 'function')
            ? Prompts.getCardCountForMode(genMode)
            // v13.98.3: university is 7 since it gained a decision-point. This branch is
            // unreachable while Prompts loads, but if it ever fired it would reproduce the
            // v13.65 100%-failure mode where every section rendered placeholders.
            : 7;
        // v13.90.1 FIX-ACTIVITIES-OFF: this used to hard-require expectedCount - 1 when
        // activities were disabled, which made the whole feature unusable.
        //
        // Nothing tells the MODEL about activitiesEnabled - prompts.js does not reference
        // it anywhere, and all three unified system prompts still say "exactly 7 cards.
        // If fewer or more than 7 cards are returned, the output is invalid". So the AI
        // correctly returned 7, the validator demanded 6, every section failed structural
        // validation on both attempts, and the author got a pack of "AI generation failed"
        // placeholders after paying for two AI calls per section.
        //
        // The decision-point card is dropped at render time from getExpectedCardOrder(),
        // so an extra card in the payload is harmless. Accept either count and let the
        // renderer do the dropping.
        // v13.92: topicstext DOES have a decision-point now (it drives the 3-activity
        // block), so the toggle applies to it as it does to vet/workplace/pd. Only
        // university is exempt.
        // v13.98.1: university is no longer exempt - it has a decision-point now.
        var activitiesOff = (context && context.activitiesEnabled === false);
        // v15.3.11: a route may declare a RANGE instead of a fixed count.
        //
        // Topics and Text produces one card per subtopic, and a topic has as many
        // subtopics as it has - six is not a broken eight. Every other route keeps the
        // exact-count check, because there "Expected 7, got 6" means a card doing a
        // specific job is missing.
        var countRange = (Prompts && typeof Prompts.getCardCountRange === 'function')
            ? Prompts.getCardCountRange(genMode)
            : null;
        if (countRange) {
            var lo = countRange.min;
            var hi = countRange.max + (activitiesOff ? 0 : 1); // +1 for the decision-point
            if (cards.length < lo || cards.length > hi) {
                // v15.4.17: a SHORT pack gets the guidance, because short is the case that
                // actually happens and "Expected between 6 and 11, got 4" tells the repair
                // pass a number without telling it what to do about it.
                issues.push('Expected between ' + lo + ' and ' + hi + ' cards, got '
                    + cards.length
                    + (cards.length < lo
                        ? '. Returning ' + cards.length + ' is a claim that the topic has '
                          + 'that many distinct parts. Split on the distinctions a specialist '
                          + 'would make - mechanism against application, the general rule '
                          + 'against the case where it does not hold, the method against how '
                          + 'you know it worked - and write the parts that were folded '
                          + 'together. Do not invent parts the subject does not have.'
                        : '.'));
            }
        } else if (cards.length !== expectedCount
            && !(activitiesOff && cards.length === expectedCount - 1)) {
            issues.push('Expected ' + expectedCount + ' cards, got ' + cards.length);
        }
        // FIX-CC-TITLE-GATE (v13.73): the validator demanded a top-level `title` on EVERY
        // card, but the prompt builders in prompts.js only ask the model for one on a
        // minority of card types. Reading the four card specs:
        //
        //   VET / WORKPLACE / PD  ->  only card 6, competency-summary, is asked for title(...)
        //   UNIVERSITY            ->  only cards 5 and 6, case-study-1 and case-study-2
        //
        // On every other card type `title` is specified as a field of a NESTED object
        // (sceneParts[]{title,...}, conceptInsights[]{title,...}), never on the card itself,
        // so the model correctly returned no top-level title and the validator flagged
        // "missing title" on 6 of 7 cards. Six issues on attempt 1 and again on the repair
        // pass meant the validity gate could never pass, generateFiveCardSequence() always
        // fell through to getFailedCardSequence(), and every section rendered placeholder
        // cards reading "AI generation failed for ..." while consuming full generation
        // credits. That is a 100% failure rate on all four routes.
        //
        // This is the same class of drift as FIX-CC-ROUTE-CARDCOUNT (v13.65, expected card
        // count) and v11.79 (voiceover field name): the validator asserting something the
        // prompt never asked for. The requirement is now scoped to exactly the card types
        // the prompt requests a title for, and `heading` is accepted as an equivalent since
        // several card builders populate that instead.
        //
        // v16: General is now mode-scoped here too. Its GENERAL_SYSTEM_PROMPT asks EVERY
        // one of its 6 cards for a top-level `title` (the AI-generated learner-facing
        // heading - see CC_FIELD_SPECS.general in prompts.js), but VET/Workplace/PD/
        // Topics-and-Text share 5 of those 6 cardTypes and must NOT require title on them -
        // requiring it there would reproduce FIX-CC-TITLE-GATE's exact 100%-failure mode
        // for those routes.
        //
        // IMPORTANT: this checks the RAW context.mode, NOT the normalised genMode above.
        // ccNormaliseGenerationRoute() folds 'pd' onto 'general' for card-count/prompt
        // lookup purposes, but 'pd' has its own PD_SYSTEM_PROMPT (prompts.js) which still
        // asks for title only on competency-summary - it was never switched to the new
        // GENERAL_SYSTEM_PROMPT. Using genMode here would demand a title PD's model was
        // never asked for, on 5 of its 6 cards, on every PD-route generation.
        // v15.3.7: POLICY joins General here. POLICY_SYSTEM_PROMPT asks for
        // `title(4-10 words)` on all six of its cards - it is written that way in the
        // prompt, card by card - so requiring it cannot reproduce the FIX-CC-TITLE-GATE
        // failure mode, which came from demanding a title the model was never asked for.
        // Without this, five of six policy card titles were unchecked by the structural
        // gate and unmeasured by CC_FIELD_SPECS (also fixed in 15.3.7), and a card that
        // came back untitled rendered headingless instead of being repaired.
        var _titleMode = context && context.mode;
        var TITLED_CARD_TYPES = (_titleMode === 'general' || _titleMode === 'policy')
            ? ['hook-scenario', 'concept-explainer', 'mistakes', 'mental-model', 'decision-point', 'competency-summary']
            : ['competency-summary', 'case-study-1', 'case-study-2'];

        // Per-card structure
        cards.forEach(function(card, i) {
            var prefix = 'Card ' + (i + 1) + ' (' + (card.cardType || 'unknown') + ')';
            if (!card.cardType) { issues.push(prefix + ': missing cardType'); }
            if (TITLED_CARD_TYPES.indexOf(card.cardType) !== -1 && !card.title && !card.heading) {
                issues.push(prefix + ': missing title');
            }
            // decision-point specific
            if (card.cardType === 'decision-point') {
                // v15.3.13: this is the STRUCTURAL gate, and it is the only thing standing
                // between a broken question 2 or 3 and a learner. It used to read
                // card.question / card.options, which are question one.
                //
                // The "exactly one correct option" check is new and is the important one:
                // nothing anywhere verified it, and a question with no correct option is
                // not a weak question - the player's gate never unlocks, so the learner
                // cannot finish the section at all. A bad correctIndex from the server
                // produces exactly that, silently.
                var _dpQs = (Array.isArray(card.questions) && card.questions.length)
                    ? card.questions : [{question: card.question, options: card.options}];
                _dpQs.forEach(function(_q, _qi) {
                    var _qp = prefix + (_dpQs.length > 1 ? ' question ' + (_qi + 1) : '');
                    if (!_q.question) { issues.push(_qp + ': missing question'); }
                    var _opts = Array.isArray(_q.options) ? _q.options : [];
                    if (_opts.length < 2) {
                        issues.push(_qp + ': must have at least 2 options');
                        return;
                    }
                    var _right = _opts.filter(function(o) { return o && o.correct; }).length;
                    if (_right === 0) {
                        issues.push(_qp + ': no option is marked correct, so the learner can '
                            + 'never answer it and the activity never unlocks');
                    } else if (_right > 1) {
                        issues.push(_qp + ': ' + _right + ' options are marked correct - a '
                            + 'multiple-choice question must have exactly one');
                    }
                });
            }
            // v13.92: Topics-and-Text prose cards. Two paragraphs is the spec; one is
            // acceptable output, none is a broken card and worth a repair pass.
            if (CC_PROSE_TYPES.indexOf(card.cardType) !== -1) {
                if (!Array.isArray(card.paragraphs) || !card.paragraphs.length) {
                    issues.push(prefix + ': missing paragraphs');
                }
            }
            // mental-model specific
            if (card.cardType === 'mental-model') {
                if (!card.steps || card.steps.length < 3) { issues.push(prefix + ': requires at least 3 steps'); }
            }
            // v15.3.18: A CARD WITH NOTHING ON IT.
            //
            // Reported from production on 5 September: a General section rendered its
            // concept-explainer and its mental-model as a flow badge and a title with an
            // empty body beneath. The vendor returned both cards with their content array
            // absent, and every gate here let them through to a learner.
            //
            // The nearest thing to a check was the voiceover rule below, which fires on
            // "no voiceover AND no structural content" - so it did catch this, but under a
            // message about narration, which is not what is wrong and is not what a person
            // reading the log needs to act on. It also could not be used by the salvage
            // path at the bottom of generateFiveCardSequence(), which needs to know WHICH
            // cards are empty, not that the section has an issue somewhere.
            //
            // This says it plainly, per card, and is the signal the salvage rule now reads.
            if (ccCardIsEmpty(card)) {
                issues.push(prefix + ': the card is empty - it has a title and a card type '
                    + 'and no content at all. Nothing would render under the heading.');
            }
            // voiceover present and not trivially short
            // v11.79 FIX: card.voiceoverText is the canonical field (normalizeCardSchema maps
            // card.voiceover  ->  card.voiceoverText and deletes card.voiceover at line ~1019).
            // Checking card.voiceover here always returned undefined, causing every generated
            // card to fail the voiceover check  -  forcing an unnecessary repair pass on every
            // single generation since v11.73 introduced this gate.
            // FIX-CC-DP-VOICEOVER-EXEMPT (v13.53): decision-point cards intentionally have NO
            // voiceoverText — the system prompt says "NO voiceoverText" and buildVoiceoverText()
            // clears it to '' anyway. Checking voiceover on decision-point always failed, which
            // triggered the repair prompt. The repair AI then tried to add a voiceover AND often
            // dropped question/options, causing attempt 2 to fail with all three issues.
            // FIX-CC-VO-STRUCTURAL (v13.65): normaliseAllVoiceovers() DELIBERATELY leaves
            // voiceoverText empty for every _7CARD_TYPES_SET card — player5.js
            // buildFullVoiceoverText() builds the narration script from the structural
            // display fields (sceneParts / conceptInsights / steps / items / goodItems).
            // Demanding a 30-char voiceoverText on those cards contradicted that design and
            // sent perfectly good cards into the repair pass, where the repair model
            // frequently dropped other required fields. A structural card is now valid if it
            // carries renderable content, whether or not voiceoverText is populated.
            if (card.cardType !== 'decision-point') {
                var vo = card.voiceoverText || card.voiceover || '';
                var hasStructuralContent = !!(
                    (card.sceneParts && card.sceneParts.length) ||
                    (card.conceptInsights && card.conceptInsights.length) ||
                    (card.steps && card.steps.length) ||
                    (card.items && card.items.length) ||
                    (card.goodItems && card.goodItems.length) ||
                    (card.badItems && card.badItems.length) ||
                    (card.frameworks && card.frameworks.length) ||
                    (card.considerations && card.considerations.length) ||
                    (card.analysisPrompts && card.analysisPrompts.length) ||
                    (card.cognitiveConsiderations && card.cognitiveConsiderations.length) ||
                    (card.keyTerms && card.keyTerms.length) ||
                    // v13.92: Topics-and-Text carries its content in paragraphs[].
                    (card.paragraphs && card.paragraphs.length) ||
                    card.content || card.bodyText || card.context || card.conceptDefinition
                );
                if ((!vo || String(vo).length < 30) && !hasStructuralContent) {
                    issues.push(prefix + ': missing or too-short voiceover');
                }
            }
        });

        // v15.1.3 FIX-CC-BLIND-STRUCTURAL-FAILURE. When a card fails the structural gate the
        // log said only WHICH card, never WHAT came back, and CC_VERBOSE_LOG is a hardcoded
        // false so no site can turn diagnostics on without a new release. Diagnosing the
        // General outage of 4 Sep 2026 therefore came down to guessing which fields the
        // vendor had returned - twice wrongly - because the one fact that would have settled
        // it in seconds was never printed.
        //
        // This prints the shape, never the content: card type, the top-level keys actually
        // present, and the length of each. No learner text, no source material, nothing
        // billable - safe to leave on permanently, and it goes through ccWarn so it appears
        // without a verbose build. A card returning `standardItems` where the prompt asked
        // for `goodItems` is then obvious on the first read of a support log.
        if (issues.length) {
            try {
                cards.forEach(function(card, i) {
                    if (!card || typeof card !== 'object') { return; }
                    var shape = Object.keys(card).map(function(k) {
                        var v = card[k];
                        if (Array.isArray(v)) { return k + '[' + v.length + ']'; }
                        if (v && typeof v === 'object') { return k + '{}'; }
                        if (typeof v === 'string') { return k + ':' + v.length + 'ch'; }
                        return k;
                    }).join(' ');
                    ccWarn('[CARD SHAPE] card ' + (i + 1) + ' (' + (card.cardType || 'unknown')
                        + ') returned: ' + (shape || '(no keys)'));
                });
            } catch (e) {
                ccWarn('[CARD SHAPE] could not summarise cards: ' + e.message);
            }
        }
        // v15.4.11: say which decision-point shape Topics and Text actually got back.
        //
        // This route is the one route whose strict schema, as the vendor published it in
        // `decisionPointByRoute`, has no `schemaVersion: 2` + `questions[3]` member - its
        // union is title / question / options[4] / goodItems / badItems. Structured
        // outputs cannot emit a field the schema does not declare, so on this route the
        // prompt's three-question ask can only ever come back as one question, and the
        // route-specific fallback in getDecisionPointBlock is what the model takes.
        //
        // That is a server-side limit and nothing here can lift it. What was missing was
        // any way to TELL, from a support log, whether the learner got one question
        // because the schema refused three or because something in this client dropped
        // them. Printed unconditionally on this route, and deliberately NOT raised as a
        // soft issue: a repair pass cannot add a field the schema forbids, so flagging it
        // would put every Topics-and-Text section in "needs attention" forever, and a
        // guard that cries wolf is one people stop reading.
        try {
            if (ccNormaliseGenerationRoute((context && context.mode) || 'general') === 'topicstext') {
                var _dp = cards.filter(function(c) { return c && c.cardType === 'decision-point'; })[0];
                if (_dp) {
                    var _qn = Array.isArray(_dp.questions) ? _dp.questions.length : 0;
                    if (_qn >= 2) {
                        ccLog('[CC QUIZ] Topics and Text decision-point returned '
                            + _qn + ' questions.');
                    } else {
                        ccWarn('[CC QUIZ] Topics and Text decision-point returned the '
                            + 'SINGLE-question shape, so the learner gets 1 question, not 3. '
                            + 'This route\'s strict schema has no `questions` member - the '
                            + 'client asked for three and the server cannot emit them. Not '
                            + 'fixable in the plugin: the vendor must add `schemaVersion` + '
                            + '`questions[3]` to the Topics-and-Text decision-point union.');
                    }
                }
            }
        } catch (e) {
            // A diagnostic must never affect a generation.
        }
        // v13.85: soft issues do not invalidate the section. They are fed to the
        // repair pass on the first attempt and recorded on the card on the last.
        var softissues = [];
        try {
            var mode = ccNormaliseGenerationRoute((context && context.mode) || 'general');
            // v13.98: ordered by what a repair pass should fix FIRST, because the repair
            // prompt takes the top slice. The key takeaway and the decision options are
            // both cheap to fix and are the two things a learner notices immediately;
            // the per-field verdict then leads the length work.
            softissues = sourceAnchorIssues(cards, context)
                // v15.3.0: FIRST for the policy route, because a fabricated deadline or
                // penalty is the only issue in this list that misinforms a learner about a
                // rule they are actually held to. Everything else below is about how well
                // the content teaches; this is about whether it is true. Returns [] on
                // every other route.
                .concat(policyFidelityIssues(cards, context, mode))
                // v15.4.11: high in the queue because it is the only issue in this list
                // that costs the learner a WHOLE ACTIVITY rather than degrading one card,
                // and because the repair prompt takes the top slice - placed low it would
                // routinely never be sent. Returns [] on every route but Topics and Text.
                .concat(activityFieldIssues(cards, mode))
                .concat(cardQualityIssues(cards, mode, context))
                .concat(specificDensityIssues(cards, mode))
                .concat(paddingIssues(cards))
                .concat(metaProcedureIssues(cards))
                .concat(moralMistakeIssues(cards))
                .concat(commitmentPointIssues(cards))
                // v15.3.4: option parity moved to the top of the repair queue.
                //
                // A decision-point whose correct answer is the longest option is not a
                // weak question, it is a broken one: the learner scores full marks by
                // picking the longest line without reading a word of it, so the card
                // measures nothing. Seen in production on 4 Sep - distractors of 5, 6 and
                // 5 words against a correct answer of 13.
                //
                // It was eighth in this list, and the repair prompt takes the top slice,
                // so in a pack with several issues it was routinely never sent for repair
                // at all. Everything above it now is about how WELL a card teaches; this
                // is about whether the assessment works.
                .concat(optionParityIssues(cards))
                // v15.4.19: directly under parity, and for the same reason. Parity asks
                // whether the question can be answered without reading it; this asks
                // whether being wrong teaches the learner anything. Both are about the
                // assessment working at all, so both sit above every how-well check.
                .concat(optionFeedbackIssues(cards))
                .concat(keyTakeawayIssues(cards, mode))
                // v13.98.1: subject drift sits high because it is the one issue where
                // the content is not thin or malformed - it is about the wrong thing.
                // No amount of length repair fixes a card that is off-subject.
                .concat(subjectDriftIssues(cards, mode))
                .concat(scenarioOpeningIssues(cards))
                .concat(repeatedOutcomeIssues(cards))
                .concat(fieldIssues(cards, mode))
                .concat(itemCountIssues(cards))
                .concat(concretenessIssues(cards))
                .concat(distractorQualityIssues(cards))
                .concat(artefactIssues(cards))
                .concat(depthIssues(cards, mode))
                .concat(readabilityIssues(cards, mode))
                .concat(duplicateSentenceIssues(cards));
        } catch (e) {
            // A measurement fault must never block a generation.
            ccWarn('[QUALITY] measurement failed: ' + e.message);
        }

        return { valid: issues.length === 0, issues: issues, softIssues: softissues };
    };

    // ===================================================================
    // v7.9.65: Generate 5-Card Sequence via AI
    // v11.73: Replaced dual scoring gate (scoreQualityGate + scoreAuditDefensibility
    //         + EnterpriseQA) with validateCards() structural validity check.
    //         ChatGPT analysis: prompt already enforces quality; gate was retrying
    //         good content and causing hard failures. Now: generate once, validate
    //         structure, repair only if broken. Near-zero validation overhead.
    // Card counts: VET = 7, workplace/university/pd = 6.
    // Function name kept to avoid breaking call sites.
    // ===================================================================
    const generateFiveCardSequence = async(topic, context, cmid) => {
        ccLog('%c[CC v' + CC_VERSION + '] =======================================================', 'color: #8b5cf6; font-weight: bold;');
        ccLog('%c[CC v' + CC_VERSION + '] generateFiveCardSequence STARTING (v12.24  -  VALIDITY GATE: Generate  ->  Structural Check  ->  Repair if broken)', 'color: #8b5cf6; font-weight: bold;');
        ccLog('%c[CC v' + CC_VERSION + '] Topic:', 'color: #8b5cf6;', topic?.title || 'NO TITLE');
        ccLog('%c[CC v' + CC_VERSION + '] Context:', 'color: #8b5cf6;', JSON.stringify(context || {}, null, 2).substring(0, 500));
        ccLog('%c[CC v' + CC_VERSION + '] CMID:', 'color: #8b5cf6;', cmid);
        
        // v11.73: Simplified  -  scoring constants removed. Only structural validity matters.
        const MAX_ATTEMPTS = 2; // Attempt 1: generate. Attempt 2: repair - structural, or quality.
        let attemptCount = 0;
        let lastScore = null; // holds { cards } for repair prompt
        let lastIssues = []; // structural issues fed to repair prompt
        // v15.7.11 FIX-CC-BLANK-FAIL-REASON: why the last attempt produced no cards at all
        // (the AI call threw, or its reply could not be parsed). Kept apart from lastIssues,
        // which is fed to the repair prompt and must only hold card faults. Without this the
        // report read "Structural validation failed after 2 attempt(s): " with nothing after
        // the colon, and blamed the card's shape for what was a failed or unreadable reply.
        let lastFailure = '';
        // v13.98: the best structurally-valid version seen across attempts, so a quality
        // repair that comes back worse or shorter can be thrown away rather than shipped.
        let bestCandidate = null;
        const topicTitle = topic?.title || topic?.name || '';
        
        // v11.68: Attempt labels for debugging (2-attempt system)
        const attemptLabel = (n) => {
            if (n === 1) return 'INITIAL GENERATION';
            if (n === 2) return 'TARGETED REPAIR';
            return `ATTEMPT ${n}`;
        };
        
        while (attemptCount < MAX_ATTEMPTS) {
            attemptCount++;
            ccLog('%c[QUALITY GATE] ============================================', 'color: #f59e0b; font-weight: bold;');
            ccLog('%c[QUALITY GATE] ' + attemptLabel(attemptCount) + ' (' + attemptCount + '/' + MAX_ATTEMPTS + ') for: ' + topicTitle, 
                'background: #8b5cf6; color: white; font-weight: bold; padding: 4px 12px; border-radius: 6px;');
            
            try {
                let prompt;
                let contentType;
                
                // v9.12 FIX: currentMode must be accessible on ALL attempts (not just attempt 1)
                // Previously scoped inside if(attemptCount===1) causing ReferenceError on attempts 2/3
                // when quality gate passed and Enterprise QA tried to access it
                const currentMode = ccNormaliseGenerationRoute(context?.mode || 'general');
                const promptContext = (context?.mode === currentMode) ? context : Object.assign({}, context || {}, {mode: currentMode});
                
                const hasScoreData = lastScore && lastScore.cards && lastScore.cards.length > 0;

                if (attemptCount === 1 || !hasScoreData) {
                    // v11.68: Cache system prompt to skip rebuilding legislation/spelling/language on retries.
                    // v11.69 Fix 3 (ChatGPT): Keyed by mode+country+language to prevent cross-topic
                    // contamination in batch runs where context is reused across topics.
                    // v12.71 FIX-CC-REPAIR-LANG: use context.language first (set by ManifestBuilder to the
                    // target content language) rather than context.voiceLanguage (teacher's primary TTS
                    // voice, carried over via Object.assign). If voiceLanguage resolved first the cache key
                    // would always be 'en-AU' for additional-language batches, causing the English system
                    // prompt to be reused for Spanish/French/etc. generation.
                    // v15.3.7: the RELEASE is part of the key.
                    //
                    // This cache is a within-run memo, but it rode into the saved
                    // manifest on `context` and came back out through "Regenerate
                    // Failed". mode_country_language is identical across releases, so an
                    // upgraded site regenerated a section against the system prompt from
                    // the release that first built the pack - silently reverting every
                    // contract fix since. serialize() now strips the cache, which handles
                    // manifests saved from here on; stamping the version handles the ones
                    // already in the database, because a key from another release can
                    // never match.
                    const cacheKey = CC_VERSION + '_' + (currentMode || 'vet') + '_' + (context?.country || context?.countryCode || 'AU') + '_' + (context?.language || context?.voiceLanguage || 'en-AU');
                    if (!context._promptCache) context._promptCache = {};
                    let systemPrompt;
                    if (context._promptCache[cacheKey]) {
                        systemPrompt = context._promptCache[cacheKey];
                        ccLog('%c[PROMPT] Reusing cached system prompt (key: ' + cacheKey + ', ' + systemPrompt.length + ' chars)', 'color: #3b82f6;');
                    } else {
                        ccLog('%c[PROMPT] Building FIVE_CARD_SYSTEM_PROMPT for mode: ' + currentMode, 'color: #3b82f6;');
                        // v13.13 FIX-CC-MULTILANG-CONFLICT: Determine language block first.
                        // Previously: base prompt → legislation → spelling (Australian English) → language.
                        // The spelling block "MANDATORY: Australian English — non-negotiable" directly
                        // contradicts "Generate ALL content in German" and the AI resolves the tie in
                        // favour of English every time.
                        // Fix: (1) prepend the lang block BEFORE the base VET prompt so it has highest
                        // precedence, (2) skip the spelling injection entirely for non-English content
                        // since it is both irrelevant and contradictory, (3) append lang block again at
                        // the very end for belt-and-suspenders coverage.
                        //
                        // v15.3.13: step (1) is REVERSED. The stable route prompt is now the prefix on
                        // every path, English or not.
                        //
                        // Two reasons, and the first is worth more than the second.
                        //
                        // The vendor confirmed on 5 Sep that no prompt caching is configured on their
                        // side and that they intend to turn it on. Asked what ordering helps, they
                        // asked for: route prompt, legislation, spelling, language instruction,
                        // variable context - largest and most stable content first - and said
                        // explicitly that moving the non-English language block off the front "would
                        // improve prefix reuse between languages". Prepending it means a German course
                        // and a French course share no cacheable prefix at all, even though 52k of the
                        // 55k characters that follow are byte-identical. Within one course it costs
                        // nothing; across a site running several languages it costs everything.
                        //
                        // The second reason is that step (1)'s own justification has expired. It was
                        // added because the SPELLING block contradicted the language override - and
                        // step (2), in the same change, stopped sending the spelling block on
                        // non-English content. There has been nothing for the language block to
                        // out-rank since. What actually carries the requirement is the copy at the END
                        // (see v13.10: the model attends hardest to the last instruction before
                        // generating), plus getLangPrefixForUserPrompt and getLangSuffixForUserPrompt,
                        // which bracket every user prompt on all seven routes. Three placements
                        // remain; the redundant fourth is the one being dropped.
                        const langBlockLang = context?.language || context?.voiceLanguage || 'en-AU';
                        const langBlock = Prompts.getLanguageInstructions(langBlockLang);
                        const isNonEnglish = !!langBlock;
                        systemPrompt = Prompts.getFiveCardSystemPromptForMode(currentMode);
                        // v10.97: Inject country-specific legislation rules and spelling instructions
                        const countryCode = context?.country || context?.countryCode || 'AU';
                        // Legislation stays off the University route: an academic pack is not
                        // written against a jurisdiction's WHS instruments.
                        // v13.91: and off Topics-and-Text, which is a general explanatory
                        // article about any subject on earth - a WHS legislation block would
                        // be actively wrong on an article about Renaissance painting.
                        if (ccLegislationRelevant(currentMode, promptContext, topic)) {
                            const stateCode = promptContext?.state || '';
                            const legislationBlock = Prompts.Legislation.buildPromptInjection(countryCode, stateCode, 'content');
                            if (legislationBlock) {
                                systemPrompt += '\n' + legislationBlock;
                            }
                        }
                        // v13.85: spelling now applies to EVERY route. It used to sit inside
                        // the block above, so University was the only route generated with no
                        // spelling instruction at all - which is why the 24 Aug run shipped
                        // nine US spellings in the University pack alone.
                        // v13.13: Skip spelling for non-English - "MANDATORY Australian English
                        // spelling, non-negotiable" directly conflicts with "write in German/Spanish/etc."
                        if (!isNonEnglish) {
                            const spellingBlock = Prompts.getSpellingInstructions(countryCode);
                            if (spellingBlock) {
                                systemPrompt += '\n' + spellingBlock;
                            }
                        }
                        // The language instruction, last - which is both where the model
                        // attends hardest and where the vendor asked for it. v15.3.13: this
                        // is no longer the second of two copies; it is the only one in the
                        // system prompt.
                        if (isNonEnglish) {
                            systemPrompt += '\n' + langBlock;
                        }
                        // Cache under key  -  safe across topics/modes/countries in same batch
                        context._promptCache[cacheKey] = systemPrompt;
                    }
                    // v13.94.3: the "belt-and-suspenders" language gate that used to be
                    // prepended here was emitting the 5-line LANGUAGE OVERRIDE block
                    // TWICE, back to back, at the top of every non-English user prompt -
                    // all five route builders in prompts.js already start with
                    // getLangPrefixForUserPrompt(context) as their first token. Removed;
                    // if a future refactor drops the internal prefix, restore it there
                    // rather than duplicating it here.
                    prompt = {
                        system: systemPrompt,
                        user: Prompts.buildFiveCardUserPrompt(promptContext, topic)
                    };
                    contentType = attemptCount === 1 ? 'five-card-sequence' : 'five-card-retry';
                } else {
                    // ATTEMPT 2: v11.68 - Single targeted repair path (ChatGPT: no branching between audit/hard-reset/micro-fix)
                    // Always use content repair with top 5 issues  -  focused repair beats noisy repair.
                    const repairMode = currentMode;
                    const topIssues = lastIssues.slice(0, 5);
                    ccLog('%c[REPAIR] TARGETED REPAIR with top ' + topIssues.length + '/' + lastIssues.length + ' issues (mode: ' + repairMode + '):', 'color: #ef4444; font-weight: bold;');
                    ccLog('%c[REPAIR] Top issues:', 'color: #ef4444;', topIssues);
                    // v15.4.31 FIX-CC-REPAIR-LOSES-HALF-THE-CONTRACT.
                    //
                    // Generation builds its system prompt as
                    //   route prompt + card-quality block + legislation + spelling + language
                    // (see the cache block above). The repair path called
                    // getContentRepairPromptForMode() and stopped, so a repair pass ran with
                    // NO spelling instruction and NO legislation context - and a repair
                    // rewrites the very fields those blocks govern.
                    //
                    // Concretely: a US pack repaired with no American-spelling block has its
                    // keyPoints rewritten into whatever the model defaults to, undoing the
                    // v13.85 fix on exactly the fields the repair touched. An AU VET pack
                    // loses the verified instrument list at the moment it is most likely to
                    // invent one.
                    //
                    // The card-quality block goes on for the same reason: every
                    // "QUALITY STANDARD [...]" issue is repairable, so the model is regularly
                    // asked to fix a criterion whose full standard - intent, per-card
                    // guidance, sibling criteria - it has never been shown. It only ever got
                    // the one-line `rule` string inside the issue text.
                    //
                    // Built from the same helpers, in the same order, as generation. This is
                    // the same class of defect the v15.4.4 note records for the naming block
                    // at this call site; two more blocks were still missing.
                    let repairSystem = Prompts.getContentRepairPromptForMode(repairMode, promptContext);
                    const repairLang = context?.language || context?.voiceLanguage || 'en-AU';
                    const repairIsNonEnglish = !!Prompts.getLanguageInstructions(repairLang);
                    const repairCountry = context?.country || context?.countryCode || 'AU';

                    const repairQuality = Prompts.getCardQualityBlock(repairMode);
                    if (repairQuality) { repairSystem += '\n' + repairQuality; }

                    if (ccLegislationRelevant(repairMode, promptContext, topic)) {
                        const repairLegislation = Prompts.Legislation.buildPromptInjection(
                            repairCountry, promptContext?.state || '', 'content');
                        if (repairLegislation) { repairSystem += '\n' + repairLegislation; }
                    }
                    if (!repairIsNonEnglish) {
                        const repairSpelling = Prompts.getSpellingInstructions(repairCountry);
                        if (repairSpelling) { repairSystem += '\n' + repairSpelling; }
                    }

                    prompt = {
                        system: repairSystem,
                        // v15.7.3: the repair is told THIS section's industry, the same one its
                        // first attempt was written in (ccSectionContext). Given the whole
                        // pack's context it said "Industry: Construction, Health" - or a
                        // sub-industry from the other industry - and could move a repaired
                        // slide's scenario out of the industry it was assigned.
                        user: Prompts.buildContentRepairPromptForMode(lastScore?.cards || [], topIssues, topicTitle,
                            Prompts.ccSectionContext(promptContext, topic))
                    };
                    contentType = 'five-card-targeted-repair';
                }
                
                ccLog('%c[PROMPT] System prompt length:', 'color: #3b82f6;', prompt.system?.length || 0, 'chars');
                ccLog('%c[PROMPT] User prompt length:', 'color: #3b82f6;', prompt.user?.length || 0, 'chars');
                
                ccLog('%c[API] Calling AI...', 'color: #10b981; font-weight: bold;');
                const startTime = Date.now();
                // v15.3.9: this attempt's own out-object for the server quality verdict.
                // Declared inside the retry loop so each attempt gets a fresh one.
                const _qualityOut = {};
                const rawResponse = await callAI(prompt, cmid, contentType, 0, currentMode, promptContext?.language || 'en-AU', topic?.billingKey || '', _qualityOut); // v11.42: pass route | v12.99 FIX-CC-LANG-EXPLICIT: pass language
                const _serverVerdict = _qualityOut.verdict || null;
                const elapsed = Date.now() - startTime;
                ccLog('%c[API] Response received in ' + elapsed + 'ms', 'color: #10b981;');
                ccLog('%c[API] Raw response length:', 'color: #10b981;', rawResponse?.length || 0, 'chars');
                
                ccLog('%c[PARSE] Parsing JSON response...', 'color: #6366f1;');
                const parsed = parseJsonResponse(rawResponse);
                ccLog('%c[PARSE] Parsed result:', 'color: #6366f1;', Array.isArray(parsed) ? 'Array of ' + parsed.length + ' items' : typeof parsed);
                
                if (!parsed || !Array.isArray(parsed)) {
                    ccLog('%c[PARSE] x FAILED - Invalid JSON response', 'color: #ef4444; font-weight: bold;');
                    (function() {
                        var raw = String(rawResponse || '');
                        var preview = raw.replace(/\s+/g, ' ').trim().substring(0, 160);
                        lastFailure = raw.length
                            ? 'The AI reply could not be read as card data (' + raw.length
                                + ' characters returned). Start of reply: "' + preview
                                + (raw.length > 160 ? '...' : '') + '"'
                            : 'The AI service returned an empty reply.';
                    })();
                    // v7.9.65: Capture failed parse for debugging
                    pushDebugLogEntry({
                        type: 'PARSE_FAIL',
                        attemptCount,
                        attemptLabel: attemptLabel(attemptCount),
                        topicTitle,
                        rawResponseLength: rawResponse?.length || 0,
                        rawResponsePreview: (rawResponse || '').substring(0, 2000),
                        issues: lastIssues
                    });
                    if (attemptCount >= MAX_ATTEMPTS) {
                        // v13.98.3: fall through to the salvage block rather than returning
                        // placeholders from here.
                        //
                        // Before v13.98 this early return was safe, because attempt 2 only
                        // ever ran when attempt 1 was structurally broken. v13.98 also runs
                        // attempt 2 when attempt 1 PASSED and merely had a quality issue, so
                        // this path could throw away a perfectly good section because the
                        // REPAIR reply came back as prose or truncated JSON - and bill for
                        // two calls to do it. bestCandidate holds the good version; use it.
                        ccLog('%c[PARSE] All attempts exhausted - checking for a valid earlier attempt', 'color: #ef4444;');
                        break;
                    }
                    continue;
                }
                
                // v8.4.32: Normalize card schema BEFORE any processing
                const normalized = normalizeCardSchema(parsed, currentMode);
                
                // Log each parsed card
                ccLog('%c[PARSE] OK Successfully parsed ' + normalized.length + ' cards:', 'color: #22c55e; font-weight: bold;');
                normalized.forEach((card, i) => {
                    ccLog('%c[CARD ' + (i+1) + '] Type: ' + card.cardType + ', Description: ' + (card.description || '').substring(0, 80) + '...', 'color: #6366f1;');
                });
                
                // ===============================================================
                // v7.9.65: APPLY ALL LOCAL FIXES BEFORE SCORING (ChatGPT Approved)
                // Score the FIXED version, not raw AI output!
                // ===============================================================
                ccLog('%c[LOCAL FIX] Applying local fixes BEFORE scoring...', 'color: #a855f7; font-weight: bold;');
                const localFixed = localFixFiveCards(normalized, promptContext, topicTitle);
                let fixedCards = Prompts.normalizeCards(localFixed, promptContext);

                // v13.88: on a REPAIR attempt, never accept a card that came back with
                // less content than it went in with. See mergePreservingContent().
                if (attemptCount > 1 && lastScore && Array.isArray(lastScore.cards)) {
                    fixedCards = mergePreservingContent(lastScore.cards, fixedCards);
                }
                ccLog('%c[LOCAL FIX] OK Local fixes + normalizeCards applied (banned phrases, verb ladder, voiceover, markdown, slang, field objects)', 'color: #a855f7;');
                
                // ===============================================================
                // v11.73: VALIDITY GATE (replaces dual scoring system)
                // Only checks structure  -  prompt already guarantees quality.
                // ===============================================================
                ccLog('%c[VALIDITY GATE] ============================================', 'color: #10b981; font-weight: bold;');
                const validation = validateCards(fixedCards, context);
                ccLog('%c[VALIDITY GATE] ' + (validation.valid ? 'OK PASSED  -  structure valid' : 'x FAILED  -  ' + validation.issues.length + ' issue(s)'),
                    'background: ' + (validation.valid ? '#22c55e' : '#ef4444') + '; color: white; font-weight: bold; padding: 4px 12px; border-radius: 6px;');

                const softIssues = validation.softIssues || [];
                if (softIssues.length) {
                    ccLog('%c[QUALITY] ' + softIssues.length + ' measured issue(s) on attempt ' + attemptCount + ':',
                        'color: #f59e0b; font-weight: bold;');
                    softIssues.forEach(function(issue, i) { ccLog('%c  ' + (i + 1) + '. ' + issue, 'color: #f59e0b;'); });
                }

                // v13.89: the measured quality checks are REPORT-ONLY.
                //
                // v13.85-13.87 used them to trigger a repair pass. The 24 Aug proof run
                // showed why that was wrong: the depth gate fired on essentially every
                // section, and the repair pass it triggered returned cards with their
                // content arrays missing, taking a VET pack from 10,166 learner-facing
                // words down to 6,162. That loss is measured and real.
                //
                // The reason the gate fired everywhere is NOT established. An earlier
                // version of this comment blamed thin first-pass generation ("108-118
                // words per card against 182"); that figure came from a probe whose
                // fixture omitted topic.elementText, topic.criterionText,
                // topic.knowledgeEvidence and topic.keyPoints - all interpolated by the
                // VET prompt - so it measured a starved prompt. The claim is RETRACTED.
                // The gate's CC_DEPTH_TARGET may simply be set too high; it is
                // report-only now, so it can be calibrated against real runs safely.
                //
                // The prompts are back to 13.83. These checks now only MEASURE, and are
                // recorded on the card. Nothing they find changes what is generated, so
                // they cannot make content worse - they exist to tell you when it has
                // drifted, which is the thing this pipeline never had.
                //
                // A repair pass still runs for genuine STRUCTURAL failure, exactly as it
                // did in 13.83 - see the validation.valid check below.

                if (validation.valid) {
                    // ===========================================================
                    // v13.98: QUALITY REPAIR, RE-ENABLED AND GUARDED.
                    //
                    // v13.89 made the measured checks report-only because the v13.87
                    // repair pass returned cards with their content arrays missing and
                    // took a VET pack from 10,166 learner-facing words to 6,162. That
                    // was the right call AT THE TIME. It is no longer necessary, and
                    // leaving it means the ranges in the prompt are enforced by nothing
                    // at all - which is exactly what the v13.97.1 review measured: 9%
                    // of fields inside their stated range, and not one repair pass run.
                    //
                    // Two guards now make a quality repair safe, and both are load-bearing:
                    //   1. mergePreservingContent() (v13.88, above) takes a repair as a
                    //      set of proposed EDITS, so a repair can improve a card and can
                    //      never empty one.
                    //   2. The candidate comparison below: a repair that comes back
                    //      shorter than what it was given is DISCARDED, whatever it says
                    //      about its own quality. The v13.87 failure could not happen
                    //      twice without tripping this.
                    //
                    // The worst case is now one extra AI call on a section that was
                    // already acceptable, and the original content is kept.
                    // ===========================================================
                    const _candidateWords = fixedCards.reduce(function(sum, c) {
                        try { return sum + ccWordCount(harvestCardText(c, 0)); }
                        catch (e) { return sum; }
                    }, 0);
                    const candidate = {
                        cards: fixedCards,
                        soft: softIssues,
                        words: _candidateWords,
                        attempt: attemptCount,
                        // v15.3.9: the server's verdict belongs to the ATTEMPT that
                        // produced these cards, not to the loop. bestCandidate can keep
                        // attempt 1's cards while the loop goes on to attempt 3, so a
                        // verdict read from the enclosing scope at emit time could
                        // describe content we threw away - or, worse, mark clean kept
                        // content as flagged because a later attempt was warned about.
                        serverVerdict: _serverVerdict
                    };
                    // v13.98.3: the word-count guard must also arm on the STRUCTURAL repair
                    // path. bestCandidate is only ever set inside this valid branch, so when
                    // attempt 1 failed structurally there was nothing to compare attempt 2
                    // against and it was accepted unconditionally - the one path where the
                    // v13.87 content loss could still happen. lastScore holds what attempt 1
                    // produced, so compare against that when there is no bestCandidate yet.
                    if (!bestCandidate && attemptCount > 1 && lastScore && Array.isArray(lastScore.cards)) {
                        const _priorWords = lastScore.cards.reduce(function(sum, c) {
                            try { return sum + ccWordCount(harvestCardText(c, 0)); }
                            catch (e) { return sum; }
                        }, 0);
                        if (_priorWords > 0 && candidate.words < _priorWords * 0.95) {
                            ccWarn('[REPAIR GUARD] the structural repair returned ' + candidate.words +
                                ' words against ' + _priorWords + ' - keeping the repaired cards ' +
                                'because the earlier ones were structurally invalid, but this is ' +
                                'content loss and is being recorded on the section.');
                            candidate.soft = candidate.soft.concat(['This section lost content during ' +
                                'a structural repair (' + _priorWords + ' words in, ' + candidate.words +
                                ' words out). Review it.']);
                        }
                    }
                    if (!bestCandidate) {
                        bestCandidate = candidate;
                    } else {
                        // Never accept a repair that lost content. 5% of slack absorbs
                        // ordinary rewording; anything beyond it is loss.
                        const lostContent = candidate.words < bestCandidate.words * 0.95;
                        const fewerIssues = candidate.soft.length < bestCandidate.soft.length;
                        const sameIssuesMoreContent = candidate.soft.length === bestCandidate.soft.length &&
                            candidate.words > bestCandidate.words;
                        if (!lostContent && (fewerIssues || sameIssuesMoreContent)) {
                            ccLog('%c[QUALITY REPAIR] accepted: ' + bestCandidate.soft.length + ' issues / ' +
                                bestCandidate.words + ' words  ->  ' + candidate.soft.length + ' issues / ' +
                                candidate.words + ' words', 'color: #22c55e; font-weight: bold;');
                            bestCandidate = candidate;
                        } else {
                            ccLog('%c[QUALITY REPAIR] DISCARDED (' +
                                (lostContent ? 'lost content: ' + bestCandidate.words + '  ->  ' + candidate.words + ' words'
                                             : 'no improvement: ' + bestCandidate.soft.length + '  ->  ' + candidate.soft.length + ' issues') +
                                '), keeping the earlier version', 'color: #f59e0b; font-weight: bold;');
                        }
                    }

                    // v13.98.2: ONE quality repair, and only for issues a repair can
                    // actually fix.
                    //
                    // v13.98.0 fired a repair whenever ANY measured issue was present.
                    // Measuring a pack generated on that build showed why that was wrong:
                    // every field asking for more than about 30 words comes back at 28-31
                    // whatever range is requested, because the vendor runs its own
                    // expansion and rewrite passes over the output after ours. Length
                    // issues are therefore present on essentially every section, so the
                    // repair fired on essentially every section - a second full
                    // generation call, its own credits, and roughly a third added to the
                    // wall-clock time of a run, to produce content the server flattens
                    // again on the way back.
                    //
                    // A repair is worth an AI call when the fault is one the MODEL owns
                    // and can fix in one pass: a missing or vague key takeaway, options a
                    // learner can answer by shape, distractors that announce their own
                    // wrongness, a card that has drifted off its subject, five
                    // consequences that all land on the same abstraction. Pure length
                    // shortfall is recorded on the card and reported, and does not spend
                    // a second call until the server-side ceiling is lifted.
                    // v13.98.3: match on the ISSUE TYPE, not on loose words.
                    //
                    // The first version tested for the substring "option ", which also
                    // matched "Card 7 (decision-point) option feedback 3: 28 words, needs
                    // 30-44" - a pure length issue. Because a field asking for more than
                    // about 30 words comes back at 28-31 until the server-side floors are
                    // raised, that made four repairable issues on essentially every section
                    // of four routes, and the paid repair fired on all of them: exactly the
                    // behaviour this filter was added to stop.
                    var repairable = softIssues.filter(function(issue) {
                        return CC_REPAIRABLE.some(function(re) { return re.test(issue); });
                    });
                    if (repairable.length && attemptCount < MAX_ATTEMPTS) {
                        ccLog('%c[QUALITY REPAIR] ' + repairable.length + ' repairable issue(s) of ' +
                            softIssues.length + ' measured  -  running one targeted quality repair',
                            'color: #f59e0b; font-weight: bold;');
                        // Send the repairable ones FIRST so the repair prompt's slice cannot
                        // be filled with length issues the server will overwrite anyway.
                        lastIssues = repairable.slice(0, 8);
                        lastScore = { cards: fixedCards };
                        continue;
                    }

                    // Structure valid and nothing left to fix (or attempts exhausted):
                    // emit whichever version measured best.
                    const _final = bestCandidate || candidate;
                    const fixedCardsOut = _final.cards;
                    const softIssuesOut = _final.soft;
                    // v15.3.9: whichever attempt actually won, its own verdict.
                    const _finalVerdict = _final.serverVerdict || null;
                    const language = context?.language || 'en-AU';
                    const cards = fixedCardsOut.map((card, index) => ({
                        ...normalizeContent(card, language),
                        id: `${topic.id || 'topic'}_card_${index + 1}`,
                        topicId: topic.id,
                        topicTitle: topicTitle,
                        cardIndex: index,
                        generated: true,
                        generatedAt: Date.now(),
                        attemptCount: _final.attempt,
                        qualityAction: softIssuesOut.length ? 'QUALITY_FLAGGED' : 'VALIDITY_GATE_PASS',
                        // v13.98.3: when a REPAIRABLE fault survives its repair pass, say so
                        // on the card. needsReview is counted by triggerFailedRegeneration()
                        // in builder.js alongside failed cards, so the section appears in
                        // "N sections need attention" and the author can retry it deliberately.
                        //
                        // This is the deliberate answer to "force a retry": one repair is
                        // automatic, and a fault that survives it surfaces to a human rather
                        // than spending more credits on its own. A pure length shortfall does
                        // not raise it, because that is currently capped server-side and would
                        // flag every section forever.
                        needsReview: (function() {
                            try {
                                // v15.3.7: a fault that survived its repair pass, OR one
                                // that was never repairable in the first place and needs
                                // a person to look at it.
                                // v15.3.9: the SERVER's own verdict raises this too.
                                // It ran its repair passes, could not resolve the
                                // problem, and named the fields - a stronger signal
                                // than any local measurement, and the case a human
                                // most needs to see.
                                if (_finalVerdict) { return true; }
                                return softIssuesOut.some(function(issue) {
                                    return CC_REPAIRABLE.some(function(re) { return re.test(issue); })
                                        || CC_REVIEW_ONLY.some(function(re) { return re.test(issue); });
                                }) || undefined;
                            } catch (e) { return undefined; }
                        })(),
                        // v13.88: measured visible-word count, stamped on every card.
                        // The v13.87 proof run could not tell whether thin output came
                        // from generation or from the repair pass, because nothing
                        // recorded the size of what was produced. Now it does.
                        contentWords: (function() {
                            try {
                                return ccWordCount(harvestCardText(card, 0));
                            } catch (e) { return null; }
                        })(),
                        // v13.85: carried on the card so a QA panel, an export or the next
                        // proof-run harvest can read what was measured, instead of the
                        // finding existing only in a console log nobody sees in production.
                        qualityIssues: (function() {
                            // v15.3.9: lead with the server's verdict where there is one.
                            // It names the exact fields its own repair could not lift, so
                            // it is the most actionable line a reviewing teacher can get.
                            var out = softIssuesOut.slice(0, 10);
                            if (_finalVerdict) {
                                var bits = [];
                                if (_finalVerdict.underFloorFields.length) {
                                    bits.push('still under the required length: '
                                        + _finalVerdict.underFloorFields.join(', '));
                                }
                                if (_finalVerdict.finalBannedWords.length) {
                                    bits.push('wording the server could not replace: '
                                        + _finalVerdict.finalBannedWords.join(', '));
                                }
                                out.unshift('THE SERVER FLAGGED THIS SECTION FOR REVIEW'
                                    + (bits.length ? ' - ' + bits.join('; ') : '')
                                    + '. Its own repair passes could not resolve it, so it '
                                    + 'needs a human read before this goes to learners.');
                            }
                            return out.length ? out : undefined;
                        }())
                    }));
                    if (language === 'en-AU') {
                        ccLog('[AU SPELLING] Applied Australian spelling normalization to', cards.length, 'cards');
                    }
                    return cards;
                }

                // Structural issues  -  store for repair on attempt 2
                lastIssues = validation.issues.slice(0, 5);
                lastFailure = ''; // this attempt reached the validator; its issues are the latest news
                lastScore = { cards: fixedCards };
                ccLog('%c[VALIDITY GATE] Structural issues (top ' + lastIssues.length + '):', 'color: #ef4444;');
                lastIssues.forEach(function(issue, i) { ccLog('%c  ' + (i + 1) + '. ' + issue, 'color: #ef4444;'); });
                if (attemptCount >= MAX_ATTEMPTS) {
                    ccLog('%c[VALIDITY GATE] All attempts exhausted  -  returning failed sequence', 'color: #ef4444; font-weight: bold;');
                }
                // Falls through: if attemptCount < MAX_ATTEMPTS the while loop continues to repair.
                
            } catch (error) {
                ccError('generateFiveCardSequence() EXCEPTION on ' + attemptLabel(attemptCount) + ': ' + error.message);
                // Verbatim, so ccClassifyFailure() in builder.js can recognise a timeout,
                // rate limit or HTTP error and show the matching cause and advice.
                lastFailure = 'The AI request failed: ' + ((error && error.message) ? error.message : String(error));
                ccError('generateFiveCardSequence() Stack:', error.stack);
                ccLog('%c[ERROR] ============================================', 'color: #ef4444; font-weight: bold;');
                ccLog('%c[ERROR] Exception on ' + attemptLabel(attemptCount) + ':', 'color: #ef4444; font-weight: bold;');
                ccLog('%c[ERROR] Message:', 'color: #ef4444;', error.message);
                ccLog('%c[ERROR] Stack:', 'color: #ef4444;', error.stack);
                
                // v7.9.65: Capture error for debugging
                pushDebugLogEntry({
                    type: 'EXCEPTION',
                    attemptCount,
                    attemptLabel: attemptLabel(attemptCount),
                    topicTitle,
                    errorMessage: error.message,
                    errorStack: error.stack
                });
                
                // v9.12 FIX: Don't immediately return failed sequence - fall through to
                // bestCards check below. Previously this discarded valid content from earlier
                // attempts when a later attempt threw an exception (e.g. ReferenceError).
                if (attemptCount >= MAX_ATTEMPTS) {
                    ccLog('%c[ERROR] All attempts exhausted - checking for best available content', 'color: #ef4444;');
                    break;
                }
            }
        }
        
        // v11.73: All attempts exhausted  -  validity gate never passed.
        // The last generated cards (lastScore.cards) are structurally broken.
        // Return a failed sequence so the "Regenerate Failed" auto-redo loop retries.
        // v15.7.11: name what actually went wrong. Structural issues when the validator
        // found some; otherwise the transport or parse failure that stopped the cards
        // reaching the validator at all.
        // The LAST attempt's failure wins: lastFailure is cleared whenever an attempt
        // reaches the validator, so it is only set here if the final attempt never did.
        const failReason = lastFailure
            || (lastIssues.length
                ? 'Structural validation failed after ' + MAX_ATTEMPTS + ' attempt(s): ' + lastIssues.join('; ')
                : 'Generation did not complete after ' + MAX_ATTEMPTS + ' attempt(s) and gave no reason.');

        // v13.98: a QUALITY repair can come back structurally broken, and when it does the
        // loop falls through to here carrying the broken attempt in lastScore. But attempt
        // 1 passed the structural gate - that is the only reason a quality repair ran at
        // all - so there is a known-good version in hand. Ship it rather than salvaging
        // the broken one or, worse, returning placeholders for a section that generated
        // perfectly well the first time.
        if (bestCandidate && Array.isArray(bestCandidate.cards) && bestCandidate.cards.length) {
            ccWarn('[QUALITY REPAIR] the repair attempt failed structural validation; ' +
                'returning the structurally valid version from attempt ' + bestCandidate.attempt);
            const _language = context?.language || 'en-AU';
            return bestCandidate.cards.map(function(card, index) {
                return Object.assign({}, normalizeContent(card, _language), {
                    id: (topic.id || 'topic') + '_card_' + (index + 1),
                    topicId: topic.id,
                    topicTitle: topicTitle,
                    cardIndex: index,
                    generated: true,
                    generatedAt: Date.now(),
                    attemptCount: bestCandidate.attempt,
                    qualityAction: bestCandidate.soft.length ? 'QUALITY_FLAGGED' : 'VALIDITY_GATE_PASS',
                    contentWords: (function() {
                        try { return ccWordCount(harvestCardText(card, 0)); }
                        catch (e) { return null; }
                    })(),
                    qualityIssues: bestCandidate.soft.length ? bestCandidate.soft.slice(0, 10) : undefined
                });
            });
        }

        // v13.90.1 FIX-DISCARD-ON-EXHAUST: the loop above breaks out saying "checking for
        // best available content", and then there was no such check - lastScore.cards was
        // thrown away unconditionally.
        //
        // A single soft miss (mental-model returning 2 steps instead of 3, say) on both
        // attempts destroyed roughly 1,500 words of generated, billed, RENDERABLE content
        // for that section and replaced it with placeholder cards. That trade is only
        // right when the content is genuinely unusable.
        //
        // Keep the cards when they carry real content, and mark the section so the author
        // can see it needs review and can still hit Regenerate Failed. Fall back to the
        // placeholder sequence only when there is nothing worth keeping.
        const _salvage = (lastScore && Array.isArray(lastScore.cards)) ? lastScore.cards : null;
        const _salvageWords = _salvage
            ? _salvage.reduce(function(sum, c) {
                try { return sum + ccWordCount(harvestCardText(c, 0)); } catch (e) { return sum; }
            }, 0)
            : 0;

        // v15.3.18 ROOT CAUSE, 5 September: this is where two blank cards reached a
        // learner.
        //
        // The chain was: the vendor returned a General section whose concept-explainer and
        // mental-model had a title and no content array; validateCards correctly failed the
        // section on every attempt; the loop fell through to here; and the salvage test is
        // the SECTION total. Five good cards out of seven is well over 200 words, so the
        // section was kept whole - and salvaged cards are deliberately stamped
        // failed:false so they render, which is right for the five and catastrophic for
        // the two. The only trace was needsReview, i.e. a line in "N sections need
        // attention" that a learner never sees and an author can miss.
        //
        // A whole-section measure cannot answer a per-card question. The test is now: is
        // every card in this section worth keeping? One empty card means the section is
        // not salvageable, because these seven cards are a sequence - a learner who hits a
        // blank "What this means" has lost the explanation the next four cards build on,
        // and no amount of words elsewhere in the section replaces it.
        //
        // The cost of getting this wrong in the other direction is a regeneration, which
        // getFailedCardSequence() below asks for. That is the right trade: a paid retry
        // against shipping a blank card.
        var _emptyCards = _salvage
            ? _salvage.filter(function(c) { return ccCardIsEmpty(c); })
            : [];
        if (_emptyCards.length) {
            ccError('[VALIDITY GATE] NOT salvaging: ' + _emptyCards.length + ' of '
                + _salvage.length + ' cards are empty ('
                + _emptyCards.map(function(c) { return c.cardType || 'unknown'; }).join(', ')
                + '). The section holds ' + _salvageWords + ' words, which under the old '
                + 'section-level test was enough to ship it with the blank cards in place. '
                + 'Forcing a redo instead.');
        }

        if (_salvage && _salvage.length && !_emptyCards.length && _salvageWords >= 200) {
            ccError('[VALIDITY GATE] All attempts exhausted  -  KEEPING ' + _salvageWords
                + ' words of generated content across ' + _salvage.length
                + ' card(s) rather than discarding it. Flagged for review: ' + failReason);
            return _salvage.map(function(card) {
                return Object.assign({}, card, {
                    // failed:false keeps the card RENDERABLE - player5.js:4795 and
                    // cc-card-slots hide a card flagged failed, which would defeat the
                    // whole point of salvaging it.
                    failed: false,
                    // ...but the author must still be told. needsReview is counted by
                    // triggerFailedRegeneration() in builder.js alongside failed cards,
                    // so the section still appears in "N sections need attention" and can
                    // still be retried with Regenerate Failed. Without this the content
                    // was kept but the validation failure became invisible, which is a
                    // quieter kind of bad than losing it.
                    needsReview: true,
                    qualityAction: 'STRUCTURAL_REVIEW',
                    failureReason: failReason
                });
            });
        }

        ccError('[VALIDITY GATE] All attempts exhausted and nothing salvageable ('
            + _salvageWords + ' words). Returning failed sequence to force redo.');
        return getFailedCardSequence(topic, context?.mode || 'vet', failReason);
    };

    // ===================================================================
    // v10.26: ChatGPT prompt-file fast-parse
    // When context.priorityContent matches the prompt-file output format,
    // convert it directly to card JSON  -  zero AI calls, zero latency.
    //
    // parseChatGPTBlocks()      ->  legacy text-label format (v10.26 - v10.42):
    //   ={10,} block separators + [CARD N  -  TYPE] markers
    // parseChatGPTJSONBlocks()  ->  current JSON format (v10.43+):
    //   === PC [N.X] === separators + {"cards":[...]} JSON blocks
    //   (also handles single-section paste with no separator)
    // parseBlockIntoCards()     ->  converts one legacy text block to card objects
    // ===================================================================

    // Split pasted ChatGPT output into raw per-section content blocks.
    // Returns string[] ordered by appearance in the text.
    // LEGACY format only  -  handles old text-label prompt output.
    const parseChatGPTBlocks = (text) => {
        if (!text || typeof text !== 'string') return [];
        if (!/={10,}/.test(text) || !/\[CARD\s+\d/i.test(text)) return [];
        const normalised = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        return normalised.split(/={10,}[=]*/).filter(p => /\[CARD\s+\d/i.test(p));
    };

    // v10.52: Parse pasted ChatGPT JSON output (current prompt-file format v10.43+).
    // Prompt files instruct ChatGPT to output one {"cards":[...]} JSON object per
    // section, separated by "=== PC [N.X] ===" lines.  Users may also paste a
    // single block with no separator.  Returns card[][] ordered by section.
    const parseChatGPTJSONBlocks = (text) => {
        if (!text || typeof text !== 'string') return [];
        const norm = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
        // Must look like JSON card content
        if (!/"cardType"/.test(norm) && !/"cards"\s*:/.test(norm)) return [];

        // Bracket-matching JSON extractor: finds the outermost {...} containing
        // a "cards" key and returns parsed cards[], or null on failure.
        // v15.5.1 FIX-CC-PASTE-BLOCKS-DROPPED
        //
        // Reported from a live VET build: a teacher pasted three PCs of ChatGPT output and
        // got one. PC 1.2 and PC 1.3 were discarded in silence, and the plugin then
        // regenerated both with paid AI calls - the exact opposite of what the prompt file
        // promises ("Your slides are built from it directly - no second AI call").
        //
        // The cause was the separator. This function split the paste on a line of three or
        // more equals signs, then took the FIRST "{" in each segment and bracket-matched to
        // its close. ChatGPT had separated its blocks with a bare "1.2" and "1.3" rather
        // than the "=== NEXT ===" the prompt asked for, so the whole paste was one segment
        // and everything after the first object was never looked at. No error, no warning,
        // no count: the only way to notice was to compare the built cards against what you
        // had read in ChatGPT.
        //
        // Depending on a separator the model may or may not emit is the defect. The paste
        // is now scanned for EVERY top-level object carrying a "cards" array, in order,
        // whatever sits between them - equals signs, a bare PC number, a heading, or
        // nothing at all.
        //
        // Two things the old brace counter got wrong and this one does not:
        //   - It counted braces inside strings. Card text legitimately contains "{" and
        //     "}", and one of them closed the object early and truncated the block.
        //   - A stray "{" in a preamble swallowed the rest of the paste. A candidate that
        //     fails to parse now resumes the search one character in rather than skipping
        //     past everything it had tentatively matched.

        /**
         * Find the matching close brace, respecting strings and escapes.
         *
         * @param {String} text The text to scan.
         * @param {Number} from Index of the opening brace.
         * @return {Number} Index of the matching close brace, or -1 if unbalanced.
         */
        const matchBrace = (text, from) => {
            let depth = 0;
            let inString = false;
            let escaped = false;
            for (let i = from; i < text.length; i++) {
                const ch = text[i];
                if (inString) {
                    if (escaped) { escaped = false; } else if (ch === '\\') { escaped = true; } else if (ch === '"') { inString = false; }
                    continue;
                }
                if (ch === '"') { inString = true; continue; }
                if (ch === '{') { depth++; } else if (ch === '}') {
                    depth--;
                    if (depth === 0) { return i; }
                }
            }
            return -1;
        };

        /**
         * Parse one candidate object and return its cards, or null.
         *
         * @param {String} str Candidate JSON text.
         * @return {Array|null} The cards array, carrying ccSubtopicLabel when the envelope
         *                      declared one.
         */
        const tryParse = (str) => {
            try {
                const parsed = JSON.parse(str);
                if (parsed && Array.isArray(parsed.cards) && parsed.cards.length >= 1) {
                    // v15.5.0 FIX-CC-ENVELOPE-AMBIGUITY: carry the envelope's label through
                    // with the cards. Set as a property on the returned array rather than
                    // changing the return shape: every caller indexes these as card arrays,
                    // and an array is an object, so .length and [i] are untouched.
                    if (typeof parsed.subtopicLabel === 'string' && parsed.subtopicLabel.trim()) {
                        parsed.cards.ccSubtopicLabel = parsed.subtopicLabel.trim();
                    }
                    return parsed.cards;
                }
            } catch (e) {
                // Expected: a speculative parse on a candidate that may not be JSON at all,
                // or may be a truncated tail. The caller moves on.
            }
            return null;
        };

        /**
         * Recover a block's label from the text sitting above it.
         *
         * v15.5.1. Output produced before the envelope defined "subtopicLabel" puts the
         * label on a heading line instead - "PC 1.2: Duty of care requirements are
         * identified." - which this function used to discard along with everything else
         * outside the JSON. Reading it back turns block-to-subtopic matching from an
         * assumption about ordering into something that can be checked and logged.
         *
         * Only recognised shapes are accepted. Arbitrary prose above a block is not a
         * label, and guessing one would be worse than having none.
         *
         * @param {String} preamble Text between the previous block and this one.
         * @return {String} The label, or '' when the preamble carries none.
         */
        const labelFromPreamble = (preamble) => {
            const lines = String(preamble || '').split('\n')
                .map(function(l) { return l.trim(); })
                .filter(Boolean);
            // Nearest line wins: the heading immediately above the object is its own.
            for (let i = lines.length - 1; i >= 0; i--) {
                const line = lines[i];
                if (line.length > 200) { continue; }
                const pc = line.match(/^(PC\s*\d+(?:\.\d+)*)\s*[:.-]?/i);
                if (pc) { return pc[1].replace(/\s+/g, ' ').trim(); }
                const el = line.match(/^(Element\s*\d+)\s*[:.-]?/i);
                if (el) { return el[1].replace(/\s+/g, ' ').trim(); }
                // A bare "1.2" or "A" on its own line, which is how a model separates
                // blocks when it does not use the separator it was given.
                if (/^\d+(\.\d+)+$/.test(line) || /^[A-Z]$/.test(line)) { return line; }
            }
            return '';
        };

        const result = [];
        let cursor = 0;
        // Index of the first brace that had no matching close, or -1. It is NOT necessarily
        // a truncated response: a stray "{" in prose above the JSON - "use { to open" -
        // leaves every real block after it unbalanced from that point, and breaking there
        // would discard the whole paste over one character of commentary. So the scan keeps
        // going, and this is only reported at the end if nothing parsed after it.
        let unmatchedAt = -1;
        while (cursor < norm.length) {
            const open = norm.indexOf('{', cursor);
            if (open === -1) { break; }
            const close = matchBrace(norm, open);
            if (close === -1) {
                if (unmatchedAt === -1) { unmatchedAt = open; }
                cursor = open + 1;
                continue;
            }
            const candidate = norm.slice(open, close + 1);
            const cards = tryParse(candidate)
                || tryParse(candidate.replace(/,\s*([}\]])/g, '$1'));
            if (cards) {
                if (!cards.ccSubtopicLabel) {
                    const preamble = norm.slice(
                        result.length ? result[result.length - 1].ccEndIndex || 0 : 0,
                        open
                    );
                    const recovered = labelFromPreamble(preamble);
                    if (recovered) { cards.ccSubtopicLabel = recovered; }
                }
                cards.ccStartIndex = open;
                cards.ccEndIndex = close + 1;
                result.push(cards);
                cursor = close + 1;
            } else {
                // Not a card envelope - a stray brace in a preamble, or prose. Resume one
                // character in rather than skipping the whole tentatively matched span.
                cursor = open + 1;
            }
        }

        // Only a genuine truncation: an unmatched brace with no complete block after it,
        // in text that was trying to be a card envelope.
        const _reallyTruncated = unmatchedAt !== -1
            && !result.some(function(c) { return c.ccStartIndex >= unmatchedAt; })
            && /"cards"\s*:/.test(norm.slice(unmatchedAt));
        if (_reallyTruncated) {
            ccWarn('[FAST-PARSE-JSON] the paste ends inside an unclosed JSON object. '
                + 'The last block was cut off - ' + result.length + ' complete block(s) were '
                + 'read. Ask ChatGPT to continue, and paste the rest.');
        }

        // v15.5.0: say what came back. A teacher who followed the labelling instruction and
        // still sees blocks land on the wrong subtopic has, until now, had nothing in the
        // console to look at.
        const _labelled = result.filter(function(c) { return c.ccSubtopicLabel; });
        if (result.length) {
            ccLog('[FAST-PARSE-JSON] ' + result.length + ' block(s): '
                + result.map(function(c, i) {
                    return (i + 1) + '=' + (c.ccSubtopicLabel || '(unlabelled)')
                        + ' (' + c.length + ' cards)';
                }).join(', '));
        }
        if (!_labelled.length && result.length > 1) {
            ccWarn('[FAST-PARSE-JSON] ' + result.length + ' blocks and not one carries a '
                + 'label. Blocks will be matched to subtopics by ORDER alone.');
        }

        return result;
    };

    // Parse a single raw block (VET: 7 cards, WP/Uni/PD: 6 cards) into card objects.
    // Returns card[] or null if the block cannot be meaningfully parsed.
    const parseBlockIntoCards = (blockText, section, mode) => {
        // fld(): extract the value of a labeled field.
        // Value extends from after "LABEL:" to the start of the next uppercase label.
        const fld = (text, label) => {
            const esc = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const re = new RegExp('(?:^|\\n)' + esc + '\\s*:\\s*', 'i');
            const m = re.exec(text);
            if (!m) return '';
            const pos = m.index + m[0].length;
            const rest = text.slice(pos);
            const nm = /\n[A-Z][A-Z0-9 ]*(?:\s+\d+)?\s*:/.exec(rest);
            return (nm ? rest.slice(0, nm.index) : rest).trim();
        };
        // blts(): parse "  - text" bullet lines into string[]
        const blts = (text) =>
            text.split('\n')
                .map(l => l.replace(/^\s*[-\u2013\u2022]\s*/, '').trim())
                .filter(l => l.length > 0 && !/^[A-Z][A-Z0-9 ]*(?:\s+\d+)?\s*:/.test(l));
        // sgs(): parse STEP GROUP N HEADING + "  - STEP:" bullets into [{heading, bullets[]}]
        const sgs = (bt) => {
            const groups = [];
            const gRe = /(?:^|\n)STEP GROUP (\d+) HEADING\s*:\s*([^\n]*)/gi;
            let gm;
            while ((gm = gRe.exec(bt)) !== null) {
                const heading = gm[2].trim();
                const rest = bt.slice(gm.index + gm[0].length);
                const nextG = /\nSTEP GROUP \d+ HEADING/i.exec(rest.slice(1));
                const gc = nextG ? rest.slice(0, nextG.index + 1) : rest;
                const stepList = [];
                const sRe = /^\s*-\s*STEP\s*:\s*(.+)$/gim;
                let sm;
                while ((sm = sRe.exec(gc)) !== null) { if (sm[1].trim()) stepList.push(sm[1].trim()); }
                if (stepList.length === 0) {
                    const pRe = /^\s*-\s*(?!STEP\s*:)(.+)$/gim;
                    while ((sm = pRe.exec(gc)) !== null) { if (sm[1].trim()) stepList.push(sm[1].trim()); }
                }
                groups.push({ heading, bullets: stepList });
            }
            return groups;
        };
        // stamp(): card identity fields
        const stamp = (cardType, idx) => ({
            cardType,
            id: (section.id || 'topic') + '_card_' + (idx + 1),
            topicId: section.id,
            topicTitle: section.title || section.name || '',
            cardIndex: idx,
            generated: true,
            generatedAt: Date.now(),
            fromChatGPTParse: true
        });

        // Split block into per-card segments using [CARD N  -  TYPE] markers
        const CARD_RE = /\[CARD\s+\d+\s*[ - \-\u2013]\s*([^\]]+)\]/gi;
        const allMatches = [...blockText.matchAll(CARD_RE)];
        if (allMatches.length === 0) return null;

        const cards = allMatches.map((m, idx) => {
            const start = m.index;
            const end = idx + 1 < allMatches.length ? allMatches[idx + 1].index : blockText.length;
            const t = blockText.slice(start, end);
            const lbl = m[1].trim().toUpperCase();

            if (lbl.includes('PERFORMANCE ANCHOR'))
                return { ...stamp('performance-anchor', idx), pcStatement: fld(t, 'PC STATEMENT'), elementText: fld(t, 'ELEMENT CONTEXT'), summaryLine: fld(t, 'SUMMARY LINE'), voiceoverText: fld(t, 'VOICEOVER') };
            if (lbl.includes('PLAIN ENGLISH'))
                return { ...stamp('plain-english', idx), heading: fld(t, 'HEADING'), bodyText: fld(t, 'BODY'), voiceoverText: fld(t, 'VOICEOVER') };
            if (lbl.includes('ACTION BREAKDOWN'))
                return { ...stamp('action-breakdown', idx), heading: fld(t, 'HEADING'), actions: sgs(t), voiceoverText: fld(t, 'VOICEOVER') };
            if (lbl.includes('COMPETENCE STANDARD')) {
                const raw = fld(t, 'STANDARD ITEMS');
                return { ...stamp('competence-standard', idx), heading: fld(t, 'HEADING'), standardItems: blts(raw).length > 0 ? blts(raw) : raw.split('\n').map(l => l.trim()).filter(Boolean), voiceoverText: fld(t, 'VOICEOVER') };
            }
            if (lbl.includes('SCENARIO 1') || (lbl.includes('SCENARIO') && !lbl.includes('2') && idx >= 4))
                return { ...stamp('scenario-1', idx), title: fld(t, 'TITLE'), context: fld(t, 'CONTEXT'), consequence: fld(t, 'CONSEQUENCE'), keyPoints: blts(fld(t, 'KEY POINTS')), voiceoverText: fld(t, 'VOICEOVER') };
            if (lbl.includes('SCENARIO 2') || (lbl.includes('SCENARIO') && (lbl.includes('2') || idx >= 5)))
                return { ...stamp('scenario-2', idx), title: fld(t, 'TITLE'), context: fld(t, 'CONTEXT'), turningPoint: fld(t, 'TURNING POINT'), consequence: fld(t, 'CONSEQUENCE'), voiceoverText: fld(t, 'VOICEOVER') };
            if (lbl.includes('COMMON ERROR'))
                return { ...stamp('common-errors', idx), heading: fld(t, 'HEADING'), errorItems: [{ error: fld(t, 'ERROR 1'), consequence: fld(t, 'CONSEQUENCE 1') }, { error: fld(t, 'ERROR 2'), consequence: fld(t, 'CONSEQUENCE 2') }, { error: fld(t, 'ERROR 3'), consequence: fld(t, 'CONSEQUENCE 3') }].filter(e => e.error), voiceoverText: fld(t, 'VOICEOVER') };
            if (lbl.includes('COMMON PITFALL'))
                return { ...stamp('common-pitfalls', idx), heading: fld(t, 'HEADING'), pitfallItems: [{ pitfall: fld(t, 'PITFALL 1'), consequence: fld(t, 'CONSEQUENCE 1') }, { pitfall: fld(t, 'PITFALL 2'), consequence: fld(t, 'CONSEQUENCE 2') }, { pitfall: fld(t, 'PITFALL 3'), consequence: fld(t, 'CONSEQUENCE 3') }].filter(e => e.pitfall), voiceoverText: fld(t, 'VOICEOVER') };
            if (lbl.includes('BUSINESS IMPACT'))
                return { ...stamp('business-impact', idx), heading: fld(t, 'HEADING'), impactStatement: fld(t, 'IMPACT STATEMENT'), bodyText: fld(t, 'BODY'), voiceoverText: fld(t, 'VOICEOVER') };
            if (lbl.includes('ACTION FRAMEWORK')) {
                const groups = sgs(t);
                return { ...stamp('action-framework', idx), heading: fld(t, 'HEADING'), steps: groups.flatMap(g => [{ action: g.heading }, ...g.bullets.map(b => ({ action: b }))]), voiceoverText: fld(t, 'VOICEOVER') };
            }
            if (lbl.includes('RISK') && !lbl.includes('SCENARIO'))
                return { ...stamp('risk-card', idx), heading: fld(t, 'HEADING'), risks: [{ risk: fld(t, 'RISK 1'), likelihood: fld(t, 'LIKELIHOOD 1'), impact: fld(t, 'IMPACT 1'), mitigation: fld(t, 'MITIGATION 1') }, { risk: fld(t, 'RISK 2'), likelihood: fld(t, 'LIKELIHOOD 2'), impact: fld(t, 'IMPACT 2'), mitigation: fld(t, 'MITIGATION 2') }, { risk: fld(t, 'RISK 3'), likelihood: fld(t, 'LIKELIHOOD 3'), impact: fld(t, 'IMPACT 3'), mitigation: fld(t, 'MITIGATION 3') }].filter(r => r.risk), voiceoverText: fld(t, 'VOICEOVER') };
            if (lbl.includes('POLICY'))
                return { ...stamp('policy-alignment', idx), heading: fld(t, 'HEADING'), policyItems: [{ policy: fld(t, 'POLICY 1'), requirement: fld(t, 'REQUIREMENT 1'), consequence: fld(t, 'CONSEQUENCE 1') }, { policy: fld(t, 'POLICY 2'), requirement: fld(t, 'REQUIREMENT 2'), consequence: fld(t, 'CONSEQUENCE 2') }, { policy: fld(t, 'POLICY 3'), requirement: fld(t, 'REQUIREMENT 3'), consequence: fld(t, 'CONSEQUENCE 3') }].filter(p => p.policy), voiceoverText: fld(t, 'VOICEOVER') };
            if (lbl.includes('CONCEPT ANCHOR'))
                return { ...stamp('concept-anchor', idx), heading: fld(t, 'HEADING'), conceptDefinition: fld(t, 'CONCEPT DEFINITION'), significance: fld(t, 'SIGNIFICANCE'), bodyText: fld(t, 'BODY'), voiceoverText: fld(t, 'VOICEOVER') };
            if (lbl.includes('THEORETICAL FRAMEWORK'))
                return { ...stamp('theoretical-framework', idx), heading: fld(t, 'HEADING'), frameworks: [{ name: fld(t, 'FRAMEWORK 1'), originator: fld(t, 'ORIGINATOR 1'), principle: fld(t, 'PRINCIPLE 1'), limitation: fld(t, 'LIMITATION 1') }, { name: fld(t, 'FRAMEWORK 2'), originator: fld(t, 'ORIGINATOR 2'), principle: fld(t, 'PRINCIPLE 2'), limitation: fld(t, 'LIMITATION 2') }, { name: fld(t, 'FRAMEWORK 3'), originator: fld(t, 'ORIGINATOR 3'), principle: fld(t, 'PRINCIPLE 3'), limitation: fld(t, 'LIMITATION 3') }].filter(f => f.name), voiceoverText: fld(t, 'VOICEOVER') };
            if (lbl.includes('ANALYTICAL LENS'))
                return { ...stamp('analytical-lens', idx), heading: fld(t, 'HEADING'), bodyText: [fld(t, 'KEY INSIGHT'), fld(t, 'BODY')].filter(Boolean).join('\n\n'), analysisPrompts: blts(fld(t, 'ANALYSIS PROMPTS')), voiceoverText: fld(t, 'VOICEOVER') };
            if (lbl.includes('ETHICS'))
                return { ...stamp('ethics-considerations', idx), heading: fld(t, 'HEADING'), considerations: [{ dimension: fld(t, 'CONSIDERATION 1'), description: fld(t, 'DIMENSION 1') }, { dimension: fld(t, 'CONSIDERATION 2'), description: fld(t, 'DIMENSION 2') }, { dimension: fld(t, 'CONSIDERATION 3'), description: fld(t, 'DIMENSION 3') }].filter(c => c.dimension), voiceoverText: fld(t, 'VOICEOVER') };
            if (lbl.includes('CASE STUDY 1') || (lbl.includes('CASE STUDY') && !lbl.includes('2') && idx >= 4))
                return { ...stamp('case-study-1', idx), title: fld(t, 'TITLE'), context: fld(t, 'CONTEXT'), bodyText: fld(t, 'CONSEQUENCE'), keyPoints: blts(fld(t, 'KEY POINTS')), voiceoverText: fld(t, 'VOICEOVER') };
            if (lbl.includes('CASE STUDY 2') || (lbl.includes('CASE STUDY') && (lbl.includes('2') || idx >= 5)))
                return { ...stamp('case-study-2', idx), title: fld(t, 'TITLE'), context: fld(t, 'CONTEXT'), turningPoint: fld(t, 'TURNING POINT'), bodyText: fld(t, 'CONSEQUENCE'), voiceoverText: fld(t, 'VOICEOVER') };
            if (lbl.includes('SKILL ANCHOR'))
                return { ...stamp('skill-anchor', idx), heading: fld(t, 'HEADING'), skillStatement: fld(t, 'SKILL STATEMENT'), relevance: fld(t, 'RELEVANCE'), bodyText: fld(t, 'BODY'), voiceoverText: fld(t, 'VOICEOVER') };
            if (lbl.includes('CORE FRAMEWORK')) {
                const fs = [];
                for (let n = 1; n <= 4; n++) { const s = fld(t, 'FRAMEWORK STEP ' + n); if (s) fs.push({ step: s, explanation: fld(t, 'EXPLANATION ' + n), example: fld(t, 'EXAMPLE ' + n) }); }
                return { ...stamp('core-framework', idx), heading: fld(t, 'HEADING'), frameworkSteps: fs, voiceoverText: fld(t, 'VOICEOVER') };
            }
            if (lbl.includes('APPLICATION GUIDE')) {
                const groups = sgs(t);
                return { ...stamp('application-guide', idx), heading: fld(t, 'HEADING'), applications: groups.map(g => ({ situation: g.heading, action: g.bullets.join(' '), rationale: '' })), voiceoverText: fld(t, 'VOICEOVER') };
            }
            // -- v10.27 unified 7-card format parsers -------------------------
            if (lbl.includes('HOOK SCENARIO')) {
                // v10.43: parse PART N TITLE/ICON/TEXT if present; fall back to CONTENT
                const sceneParts = [];
                for (let n = 1; n <= 6; n++) {
                    const pTitle = fld(t, 'PART ' + n + ' TITLE');
                    const pIcon  = fld(t, 'PART ' + n + ' ICON');
                    const pText  = fld(t, 'PART ' + n + ' TEXT');
                    if (pTitle || pText) sceneParts.push({ title: pTitle, icon: pIcon, text: pText });
                }
                return { ...stamp('hook-scenario', idx),
                    title: fld(t, 'TITLE'),
                    sceneParts: sceneParts.length ? sceneParts : undefined,
                    content: sceneParts.length ? '' : fld(t, 'CONTENT'),
                    highlightText: fld(t, 'HIGHLIGHT') || undefined,
                    voiceoverText: fld(t, 'VOICEOVER')
                };
            }
            if (lbl.includes('CONCEPT EXPLAINER')) {
                // v10.43: parse INSIGHT N TITLE/ICON/TEXT if present; fall back to CONTENT
                const conceptInsights = [];
                for (let n = 1; n <= 5; n++) {
                    const iTitle = fld(t, 'INSIGHT ' + n + ' TITLE');
                    const iIcon  = fld(t, 'INSIGHT ' + n + ' ICON');
                    const iText  = fld(t, 'INSIGHT ' + n + ' TEXT');
                    if (iTitle || iText) conceptInsights.push({ title: iTitle, icon: iIcon, text: iText });
                }
                return { ...stamp('concept-explainer', idx),
                    title: fld(t, 'TITLE'),
                    conceptInsights: conceptInsights.length ? conceptInsights : undefined,
                    content: conceptInsights.length ? '' : fld(t, 'CONTENT'),
                    voiceoverText: fld(t, 'VOICEOVER')
                };
            }
            if (lbl.includes('MENTAL MODEL')) {
                const steps = [];
                for (let n = 1; n <= 6; n++) {
                    const stepTitle = fld(t, 'STEP ' + n + ' TITLE');
                    const stepDetail = fld(t, 'STEP ' + n + ' DETAIL');
                    const stepIcon  = fld(t, 'STEP ' + n + ' ICON');
                    if (stepTitle) steps.push({ step: stepTitle, detail: stepDetail, icon: stepIcon || '' });
                }
                return { ...stamp('mental-model', idx),
                    title: fld(t, 'TITLE'),
                    steps: steps,
                    voiceoverText: fld(t, 'VOICEOVER')
                };
            }
            if (lbl.includes('APPLIED SCENARIO')) {
                // v10.43: parse PART N TITLE/ICON/TEXT if present; fall back to CONTENT
                const sceneParts = [];
                for (let n = 1; n <= 6; n++) {
                    const pTitle = fld(t, 'PART ' + n + ' TITLE');
                    const pIcon  = fld(t, 'PART ' + n + ' ICON');
                    const pText  = fld(t, 'PART ' + n + ' TEXT');
                    if (pTitle || pText) sceneParts.push({ title: pTitle, icon: pIcon, text: pText });
                }
                return { ...stamp('applied-scenario', idx),
                    title: fld(t, 'TITLE'),
                    sceneParts: sceneParts.length ? sceneParts : undefined,
                    content: sceneParts.length ? '' : fld(t, 'CONTENT'),
                    highlightText: fld(t, 'HIGHLIGHT') || undefined,
                    voiceoverText: fld(t, 'VOICEOVER')
                };
            }
            if (lbl.includes('DECISION POINT')) {
                const letters = ['A', 'B', 'C', 'D'];
                const correctLetter = (fld(t, 'CORRECT') || '').trim().toUpperCase().replace(/[^A-D]/, '');
                const options = letters.map(function(L) {
                    const text = fld(t, 'OPTION ' + L);
                    if (!text) return null;
                    return {
                        text: text,
                        feedback: fld(t, 'FEEDBACK ' + L),
                        correct: (L === correctLetter)
                    };
                }).filter(Boolean);
                return { ...stamp('decision-point', idx),
                    title: fld(t, 'TITLE'),
                    question: fld(t, 'QUESTION'),
                    options: options,
                    voiceoverText: fld(t, 'VOICEOVER')
                };
            }
            if (lbl.includes('COMMON MISTAKE') || (lbl.includes('MISTAKE') && !lbl.includes('SCENARIO'))) {
                const items = [];
                for (let n = 1; n <= 5; n++) {
                    const mistake = fld(t, 'MISTAKE ' + n);
                    if (!mistake) break;
                    items.push({ mistake: mistake, consequence: fld(t, 'CONSEQUENCE ' + n) });
                }
                return { ...stamp('mistakes', idx),
                    title: fld(t, 'TITLE'),
                    items: items,
                    voiceoverText: fld(t, 'VOICEOVER')
                };
            }
            if (lbl.includes('COMPETENCY SUMMARY')) {
                // v10.39: parse GOOD 1..GOOD 8 and BAD 1..BAD 8 labels
                const goodItems = [];
                for (let n = 1; n <= 8; n++) {
                    const g = fld(t, 'GOOD ' + n);
                    if (!g) break;
                    goodItems.push(g);
                }
                const badItems = [];
                for (let n = 1; n <= 8; n++) {
                    const b = fld(t, 'BAD ' + n);
                    if (!b) break;
                    badItems.push(b);
                }
                // backward compat: fall back to ITEM 1..8 if no GOOD/BAD present
                const legacyItems = [];
                if (!goodItems.length && !badItems.length) {
                    for (let n = 1; n <= 8; n++) {
                        const item = fld(t, 'ITEM ' + n);
                        if (!item) break;
                        legacyItems.push(item);
                    }
                }
                return { ...stamp('competency-summary', idx),
                    title: fld(t, 'TITLE'),
                    goodItems: goodItems.length ? goodItems : undefined,
                    badItems:  badItems.length  ? badItems  : undefined,
                    items:     legacyItems.length ? legacyItems : undefined,
                    voiceoverText: fld(t, 'VOICEOVER')
                };
            }
            // -- end v10.27 parsers --------------------------------------------
            ccWarn('[FAST-PARSE] Unrecognised card label at index ' + idx + ': ' + lbl);
            return null;
        }).filter(Boolean);

        return cards.length > 0 ? cards : null;
    };

    // ===================================================================
    // MAIN GENERATION FUNCTION - v7.8.7: 5-Card Model (ChatGPT Best Practice)
    // Generates: 5 learning cards per PC (pure 5-card model)
    // Options:
    //   - regenerateFailedOnly: if true, skip slides with generated:true
    //   - existingManifest: the saved manifest with generated content to preserve
    // ===================================================================
    /**
     * Remove the no-longer-used takeaway fields from newly generated learner content.
     *
     * This runs only when content is generated; simply opening a saved course does not
     * alter it. The player omits standalone key-takeaways cards, so filtering them here
     * prevents newly generated manifests from storing a card learners never see.
     *
     * @param {Object} section A newly generated section.
     * @return {Object} A copy without takeaway fields or cards.
     */
    const stripGeneratedTakeaways = function(section) {
        if (!section || typeof section !== 'object') { return section; }
        const cleaned = Object.assign({}, section);
        ['keyTakeaway', 'key_takeaway', 'takeaway'].forEach(function(key) {
            delete cleaned[key];
        });
        if (Array.isArray(cleaned.cards)) {
            cleaned.cards = cleaned.cards
                .filter(function(card) {
                    return !card || card.cardType !== 'key-takeaways';
                })
                .map(function(card) {
                    if (!card || typeof card !== 'object') { return card; }
                    const withoutTakeaway = Object.assign({}, card);
                    ['keyTakeaway', 'key_takeaway', 'takeaway'].forEach(function(key) {
                        delete withoutTakeaway[key];
                    });
                    return withoutTakeaway;
                });
        }
        return cleaned;
    };

    const generate = async(plannedManifest, cmid, progressCallback, options = {}) => {
        ccDiag('===========================================================');
        ccDiag('GENERATE() ENTRY POINT | v' + CC_VERSION);
        ccDiag('Mode: ' + (plannedManifest?.mode || plannedManifest?.context?.mode || 'UNKNOWN'));
        ccDiag('Topics: ' + (plannedManifest?.topics?.length || 0));
        ccDiag('CMID: ' + cmid);
        ccDiag('Voice: ' + (plannedManifest?.voiceSettings?.language || 'en-AU') + ' | enabled=' + (plannedManifest?.voiceSettings?.enabled ?? true));
        ccDiag('Images: enabled=' + (plannedManifest?.imageSettings?.enabled || false));
        ccDiag('Activities: enabled=' + (plannedManifest?.activitySettings?.enabled ?? true));
        ccDiag('Options: ' + JSON.stringify(options));
        if (plannedManifest?.topics) {
            plannedManifest.topics.forEach(function(t, i) {
                var secs = t.sections || t.subtopics || [];
                ccDiag('  Topic ' + (i+1) + ': "' + (t.title || t.name || 'UNTITLED') + '" | sections=' + secs.length);
                secs.forEach(function(s, j) {
                    ccDiag('    Section ' + (j+1) + ': "' + (s.title || s.name || 'UNTITLED') + '" | id=' + (s.id || 'NO ID'));
                });
            });
        }
        ccDiag('===========================================================');
        ccLog('%c[CC v' + CC_VERSION + '] ===================================================================', 'color: #8b5cf6; font-weight: bold; font-size: 16px;');
        ccLog('%c[CC v' + CC_VERSION + '] MAIN GENERATE FUNCTION CALLED (3-ATTEMPT QUALITY SYSTEM)', 'color: #8b5cf6; font-weight: bold; font-size: 16px;');
        ccLog('%c[CC v' + CC_VERSION + '] Topics count:', 'color: #8b5cf6;', plannedManifest?.topics?.length || 0);
        ccLog('%c[CC v' + CC_VERSION + '] CMID:', 'color: #8b5cf6;', cmid);
        ccLog('%c[CC v' + CC_VERSION + '] Options:', 'color: #8b5cf6;', JSON.stringify(options));
        ccLog('%c[CC v' + CC_VERSION + '] Voice Language:', 'color: #8b5cf6;', plannedManifest?.voiceSettings?.language || 'en-AU (default)');
        ccLog('%c[CC v' + CC_VERSION + '] ===================================================================', 'color: #8b5cf6; font-weight: bold;');
        const { regenerateFailedOnly = false, existingManifest = null } = options;
        const getSections = (t) => t.sections || t.subtopics || [];
        const depthMode = plannedManifest.context?.depthMode || DEPTH_MODES.RTO_COMPLIANT;
        
        // v6.5.8: Merge language from voiceSettings into context for multi-language support
        const voiceLanguage = plannedManifest.voiceSettings?.language || 'en-AU';
        if (plannedManifest.context) {
            plannedManifest.context.language = voiceLanguage;
        } else {
            plannedManifest.context = { language: voiceLanguage };
        }
        
        // v16.0.9: Images are required on every learning slide. Activity slides
        // are filtered at the per-section image stage below.
        const imageGenEnabled = true;
        
        // v11.11: Activities setting  -  when false, decision-point cards are excluded
        let activitiesEnabled = plannedManifest.activitySettings?.enabled !== false;
        // v13.98.1: university packs saved before this build carry six cards and no
        // decision-point. getExpectedCardOrder() now returns seven for that route, so
        // "Regenerate Failed" will treat those older sections as incomplete and rebuild
        // them. That is the intended behaviour - the seventh card is the retrieval
        // practice the route was missing - but it is worth knowing why an old academic
        // pack suddenly offers to regenerate.
        // FIX-CC-ACTIVITIES-CONTEXT (v13.65): validateCards() only ever receives `context`,
        // never the manifest, so it had no way to know activities were disabled and always
        // demanded the full card count. Surface the flag on context so the card-count check
        // and the prompt path agree.
        if (plannedManifest.context) {
            plannedManifest.context.activitiesEnabled = activitiesEnabled;
        }
        
        // v7.8.7: Validate topics array exists
        const topics = plannedManifest.topics || [];
        if (topics.length === 0) {
            return { ...plannedManifest, topics: [], totalCards: 0, error: 'No topics provided' };
        }

        // v7.5.2: Progress now shows PC count (not AI call count)
        // User sees "Generating PC 1/8" instead of confusing "1/24"
        const sectionCount = topics.reduce((sum, t) => sum + getSections(t).length, 0);
        let currentPC = 0;



        // v10.26: Pre-split any pasted ChatGPT prompt-file output into per-section
        // raw blocks. Index matches allJobs order (section 0  ->  block 0, etc.).
        // v10.52: JSON path added  -  current prompt-file format (v10.43+) outputs JSON.
        // v15.3.7 FIX-CC-POLICY-PASTE-DISCARDED: look in pastedContent too.
        //
        // On every other route priorityContent IS the author's paste, so reading only it
        // was correct. The Policy route is the exception: gatherContext overrides
        // priorityContent to the uploaded DOCUMENT - which is right, the document is the
        // fidelity source - and leaves anything the author pasted in pastedContent. So a
        // policy author who followed the downloaded prompt file's own step 5 ("Copy the
        // whole reply and paste it into the box ... Your slides are built from it
        // directly - no second AI call") had their paste silently ignored and every
        // section generated from scratch, paying for AI calls the file told them they
        // would not make.
        //
        // Both are searched, document first: the block parsers are marker-guarded
        // (=== NEXT === / the JSON envelope), so a policy document cannot false-positive,
        // and on the other routes pastedContent is the same string as priorityContent.
        const _priorityContent = plannedManifest.context?.priorityContent || '';
        const _pastedContent = plannedManifest.context?.pastedContent || '';
        const _fastParseSource = parseChatGPTBlocks(_priorityContent).length
            || parseChatGPTJSONBlocks(_priorityContent).length
            ? _priorityContent
            : (_pastedContent || _priorityContent);
        const chatGPTRawBlocks = parseChatGPTBlocks(_fastParseSource);
        const genMode = plannedManifest.context?.mode || 'vet';
        // v10.52: Try JSON fast-parse only when legacy text-label format not detected
        const chatGPTJSONBlocks = chatGPTRawBlocks.length === 0 ? parseChatGPTJSONBlocks(_fastParseSource) : [];
        // v16.4.0: the ChatGPT prompt file asks for slides only - no decision-point card,
        // because activities are now written afterwards by the plugin's own AI from the
        // finished slides. A pasted pack with no decision-point anywhere in it is that
        // file's output, so the old three-activity block is switched off for this build
        // rather than left on with nothing to build it from (which would also make
        // "Regenerate failed" treat every pasted section as one card short and pay to
        // redo it). A pack that still carries decision-points - an older prompt file -
        // keeps its activities exactly as before.
        if (chatGPTJSONBlocks.length > 0) {
            const _packHasDp = chatGPTJSONBlocks.some(function(blk) {
                return Array.isArray(blk) && blk.some(function(c) { return c && c.cardType === 'decision-point'; });
            });
            if (!_packHasDp) {
                activitiesEnabled = false;
                if (plannedManifest.context) { plannedManifest.context.activitiesEnabled = false; }
                plannedManifest.activitySettings = Object.assign({}, plannedManifest.activitySettings, {enabled: false});
                ccLog('[FAST-PARSE-JSON] pasted pack has no decision-point: slides-only build, old activities off.');
            }
        }
        if (chatGPTRawBlocks.length > 0) {
            ccLog('%c[CC v' + CC_VERSION + '] [FAST-PARSE] ' + chatGPTRawBlocks.length + ' ChatGPT block(s) detected in priorityContent  -  will bypass AI for matched sections.', 'color: #10b981; font-weight: bold;');
        } else if (chatGPTJSONBlocks.length > 0) {
            ccLog('%c[CC v' + CC_VERSION + '] [FAST-PARSE-JSON] ' + chatGPTJSONBlocks.length + ' ChatGPT JSON block(s) detected in priorityContent  -  will bypass AI for matched sections.', 'color: #10b981; font-weight: bold;');
        }

        // Helper to find existing section by ID
        const findExistingSection = (sectionId, topicId) => {
            if (!existingManifest || !existingManifest.topics) return null;
            const topic = existingManifest.topics.find(t => t.id === topicId);
            if (!topic) return null;
            const sections = topic.sections || topic.subtopics || [];
            return sections.find(s => s.id === sectionId);
        };

        const generatedTopics = [];

        // v10.23: Reduced from 5 -> 2 concurrent sections.
        // Production timeouts (curl 28, OPENAI_TIMEOUT) showed that 5 simultaneous 180-second
        // OpenAI requests saturate the server connection pool. 2 workers keep throughput
        // acceptable while dramatically reducing server-side timeout pressure. If OpenAI
        // latency improves this can be raised again.
        const CONCURRENCY_LIMIT = 2;

        /**
         * v13.97: report a single stage of one section so the builder can render a row
         * per subtopic rather than one bar for the whole run.
         *
         * The existing progressCallback fires once per section, AFTER everything for that
         * section is done, which is enough for a percentage and nothing else. These events
         * carry the section identity and which stage just finished, so the progress table
         * can tick Content, Image and Voiceover independently and show what is in flight.
         *
         * Emitted alongside the original event, never instead of it - the percentage
         * behaviour is unchanged for any caller that ignores `stage`.
         *
         * @param {Object} section The section being generated.
         * @param {Number} jobIdx Its index in the flattened job list.
         * @param {String} stage 'start' | 'content' | 'image' | 'section'.
         * @param {String} state 'running' | 'ok' | 'skipped' | 'failed'.
         */
        const reportStage = (section, jobIdx, stage, state) => {
            if (!progressCallback) { return; }
            try {
                progressCallback({
                    current: currentPC,
                    total: sectionCount,
                    phase: 'Generating',
                    itemType: 'stage',
                    itemTitle: section?.title || '',
                    sectionId: section?.id || ('section_' + jobIdx),
                    sectionIndex: jobIdx,
                    stage: stage,
                    state: state
                });
            } catch (e) {
                // A progress listener must never be able to stop generation.
                ccWarn('[PROGRESS] stage listener threw: ' + e.message);
            }
        };

        const generateOneSection = async(section, topic, jobIdx) => {
            const existingSection = regenerateFailedOnly ? findExistingSection(section.id, topic.id) : null;
            reportStage(section, jobIdx, 'start', 'running');

            const expectedCardCount = getExpectedCardOrder(plannedManifest.context?.mode || 'vet', activitiesEnabled).length;
            // v15.7.13 FIX-CC-REGEN-FAILED-REDOES-GOOD-SECTIONS: only a section with a
            // FAILED (placeholder) card, or too few cards, is regenerated. needsReview is not
            // a reason to regenerate.
            //
            // v13.90.1 added needsReview here so the generator matched the builder's count.
            // v15.6.3 then removed needsReview from that count in builder.js
            // (triggerFailedRegeneration) - a needsReview section is salvaged, complete,
            // renderable content - but left it here. So the banner said "Only regenerating 1
            // slides" while every needsReview section in the module was regenerated too: the
            // author's complete (and possibly hand-edited) cards were overwritten, each paid
            // for again, and needsCards=true clears the section's voiceover below, so all of
            // its audio was re-bought at 5 credits a card. Seen live on a 7-section module
            // with one failed section: the run started regenerating all of them.
            // The two lists must stay identical; tests/js/test-regen-failed-scope.js checks it.
            const needsCards = !(regenerateFailedOnly && existingSection?.cards && existingSection.cards.length >= expectedCardCount && !existingSection.cards.some(c => c.failed));
            const isActivitySection = section?.slideType === 'activity';
            const needsImage = imageGenEnabled && !isActivitySection
                && !(regenerateFailedOnly && existingSection?.image?.url);

            // -----------------------------------------------------------------
            // BUG-IMAGE-CONTEXT (v9.97): When cards and image are generated
            // together, the image used to fire in parallel with card generation
            // using the bare planned section  -  often just a topic title with no
            // description or key points  -  producing images unrelated to the
            // actual generated content.
            //
            // Fix: when new cards are needed, generate cards first, then enrich
            // the image request with firstCard.description + firstCard.requirements
            // so the image matches the actual AI-generated slide content.
            //
            // When only the image is needed (cards already exist), use the
            // existing first card's content as context instead of the bare plan.
            //
            // BUG-VO-STALE-AUDIO (v9.97): When content is regenerated (new
            // topic/text pasted), the old voiceoverUrl was preserved in the
            // returned section via the ...section spread. If the old and new
            // word counts happened to be within the 3-word staleness threshold,
            // the old audio was served over the new slide content  -  the exact
            // "reads words not in slides" bug reported.
            //
            // Fix: when needsCards=true (new content generated), explicitly
            // clear voiceoverUrl / voiceoverWordCount / voiceoverSchemaVersion
            // from the returned section so the preloader regenerates fresh audio.
            // -----------------------------------------------------------------

            let learningCards = needsCards ? null : (existingSection?.cards || null);
            let topicImage    = (!isActivitySection && imageGenEnabled && !needsImage)
                ? (existingSection?.image || null) : null;

            if (needsCards) {
                // v10.26: ChatGPT fast-parse bypass  -  try before any AI call
                let fastParsed = null;
                if (chatGPTRawBlocks.length > 0 && jobIdx !== undefined && chatGPTRawBlocks[jobIdx]) {
                    try {
                        const raw = parseBlockIntoCards(chatGPTRawBlocks[jobIdx], section, genMode);
                        if (raw && raw.length >= 1) {
                            fastParsed = normalizeCardSchema(localFixFiveCards(raw, plannedManifest.context, section.title || ''), genMode);
                            ccLog('%c[CC v' + CC_VERSION + '] [FAST-PARSE] "' + (section.title || 'UNTITLED') + '"  ->  ' + fastParsed.length + ' cards from ChatGPT output (no AI call)', 'color: #10b981; font-weight: bold;');
                        }
                    } catch (fpErr) {
                        ccWarn('[FAST-PARSE] Block ' + jobIdx + ' parse failed, falling back to AI: ' + fpErr.message);
                    }
                }
                // v10.52: JSON fast-parse bypass  -  current ChatGPT prompt-file format
                // Cards are pre-parsed by parseChatGPTJSONBlocks() at the start of
                // generate(). Stamp identity fields and normalise through the same
                // pipeline as AI-generated cards.
                if (!fastParsed && chatGPTJSONBlocks.length > 0 && jobIdx !== undefined && chatGPTJSONBlocks[jobIdx]) {
                    try {
                        const rawCards = chatGPTJSONBlocks[jobIdx].map((c, ci) => ({
                            ...c,
                            id: (section.id || 'topic') + '_card_' + (ci + 1),
                            topicId: section.id,
                            topicTitle: section.title || section.name || '',
                            cardIndex: ci,
                            generated: true,
                            generatedAt: Date.now(),
                            fromChatGPTParse: true
                        }));
                        if (rawCards.length >= 1) {
                            fastParsed = normalizeCardSchema(localFixFiveCards(rawCards, plannedManifest.context, section.title || ''), genMode);
                            ccLog('%c[CC v' + CC_VERSION + '] [FAST-PARSE-JSON] "' + (section.title || 'UNTITLED') + '"  ->  ' + fastParsed.length + ' cards from JSON output (no AI call)', 'color: #10b981; font-weight: bold;');
                        }
                    } catch (fpErr) {
                        ccWarn('[FAST-PARSE-JSON] Block ' + jobIdx + ' failed, falling back to AI: ' + fpErr.message);
                    }
                }
                if (fastParsed) {
                    learningCards = fastParsed;
                    reportStage(section, jobIdx, 'content', 'ok');
                } else {
                    ccDiag('generate() Launching card generation for section "' + (section?.title || 'UNTITLED') + '"');
                    try {
                        // v15.3.6: give the Policy route's fidelity check the clause this
                        // section was built from, not the whole document. planPolicyTopics
                        // puts it on the subtopic as sourceExtract and nothing read it, so
                        // a figure lifted from an unrelated clause passed simply because it
                        // appeared somewhere in the file. A no-op on every other route and
                        // on any policy pack whose document had no usable structure.
                        let _sectionContext = plannedManifest.context;
                        if (section && section.sourceExtract) {
                            _sectionContext = Object.assign({}, plannedManifest.context,
                                { sourceExtract: section.sourceExtract });
                            // v15.3.6b: the system-prompt cache lives ON the context object,
                            // so a fresh copy per section quietly disabled it - every policy
                            // section rebuilt the whole prompt (language block, route prompt,
                            // legislation, spelling) instead of reusing it. Proxy the cache
                            // back to the shared object so the copy carries the extract and
                            // nothing else.
                            try {
                                Object.defineProperty(_sectionContext, '_promptCache', {
                                    get: function() { return plannedManifest.context._promptCache; },
                                    set: function(v) { plannedManifest.context._promptCache = v; },
                                    configurable: true
                                });
                            } catch (e) {
                                // Sealed or frozen context; the copy simply misses the cache.
                            }
                        }
                        const cards = await generateFiveCardSequence(section, _sectionContext, cmid);
                        ccDiag('generate() Cards COMPLETED for "' + (section?.title || '') + '" | cards=' + (cards?.length || 0) + ' | failed=' + (cards?.some(c => c.failed) || false));
                        learningCards = cards;
                        reportStage(section, jobIdx, 'content',
                            (cards && cards.some(function(c) { return c.failed; })) ? 'failed' : 'ok');
                    } catch (err) {
                        ccError('generate() Cards FAILED for "' + (section?.title || '') + '": ' + err.message);
                        learningCards = getFailedCardSequence(section, plannedManifest.context?.mode || 'vet', err.message, activitiesEnabled);
                        reportStage(section, jobIdx, 'content', 'failed');
                    }
                }
            } else {
                ccDiag('generate() SKIPPING cards for "' + (section?.title || '') + '" (already generated)');
            }

            if (needsImage) {
                reportStage(section, jobIdx, 'image', 'running');
                // Build a richer image context from the actual generated (or existing) card content.
                // v10.27: Use hook-scenario card (card[0]) content as scenarioContext so the image
                // depicts the actual job story, not just a generic description.
                const imageFirstCard = learningCards?.[0] || existingSection?.cards?.[0] || {};
                // For unified 7-card format, hook-scenario content is in card.content
                // For legacy format, it's in card.description
                // v13.91: Topics-and-Text cards carry neither `content` nor `description` -
                // their prose lives in paragraphs[]. Without this the image request went out
                // with an empty scenarioContext and an empty description, and the only signal
                // left was the section title. Feed it the card heading plus its opening
                // paragraph, which is exactly the equivalent material.
                const _ttParas = Array.isArray(imageFirstCard.paragraphs) ? imageFirstCard.paragraphs : null;
                const _ttProse = _ttParas
                    ? _ttParas.map(function(p) { return typeof p === 'string' ? p : (p && (p.text || p.paragraph)) || ''; })
                        .filter(Boolean).slice(0, 2).join(' ')
                    : '';
                // v15.4.3 FIX-CC-IMAGE-LOST-THE-SCENARIO: read the SCENE PANELS.
                //
                // Reported live: a hook scenario set in a cafe, illustrated with a
                // small-engine workshop and hi-vis. The scenario never reached the image
                // request at all.
                //
                // A hook-scenario card has not carried `content` or `description` since the
                // four-panel scene was introduced. Its narrative lives in the panels -
                // `keyPoints[]` as the model writes them, `sceneParts[]` once a renderer has
                // promoted them - and this line asks for exactly the two fields the card
                // does not have. Verified by normalising a real card and printing its keys:
                // cardType, title, keyPoints, keyTakeaway. Nothing else.
                //
                // So `scenarioContent` was the empty string and `scenarioContext` collapsed
                // to the card TITLE alone. "When Details Are Missing" says nothing about a
                // cafe, a barista or a customer, so the vendor composed from the only other
                // signals it had - route and industry - and produced the workshop.
                //
                // This is the third time this same harvester has been left behind by a card
                // shape that moved: v13.91 for Topics-and-Text paragraphs, v13.94.4 for its
                // missing titles, and now the scene panels that every scenario route uses.
                // The panels are read first, because on the routes that have them they ARE
                // the scenario; `content`/`description` stay behind them for the legacy
                // cards still sitting in saved courses.
                const _scenePanels = Array.isArray(imageFirstCard.sceneParts)
                    ? imageFirstCard.sceneParts
                    : (Array.isArray(imageFirstCard.keyPoints) ? imageFirstCard.keyPoints : null);
                const _sceneProse = _scenePanels
                    ? _scenePanels.map(function(p) {
                        if (typeof p === 'string') { return p; }
                        return (p && (p.text || p.content || p.description)) || '';
                    }).filter(Boolean).join(' ')
                    : '';
                const scenarioContent = _sceneProse
                    || imageFirstCard.content || imageFirstCard.description || _ttProse || '';
                // v13.94.4: Topics-and-Text prose cards carry NO title or heading - the four
                // headings are supplied by the platform and deliberately stripped from the
                // card (see CcState.PROSE_HEADINGS). So scenarioTitle was always empty here
                // and scenarioContext came out byte-identical to description, sending the
                // vendor the same paragraph twice under two names. The section title is the
                // real subject line on this route, so use it.
                const scenarioTitle   = imageFirstCard.title || imageFirstCard.heading
                    || (_ttParas ? (section.title || '') : '');
                const scenarioContext = scenarioTitle ? (scenarioTitle + '. ' + scenarioContent).trim() : scenarioContent;

                // v13.91.2: send the route's TRUE value.
                //
                // v13.91.1 mapped topicstext -> university here, because the vendor's prompt
                // builder had a single branch - university got academic wording and every
                // other value, including any unknown one, fell through to the VET/workplace
                // branch that mandates "safety helmets, gloves, eye and hearing protection,
                // high-visibility clothing". A Topics-and-Text article about Renaissance
                // painting would have been illustrated with hard hats.
                //
                // The vendor now has dedicated 'pd' and 'topicstext' branches, verified live:
                // topicstext produces an editorial lead image chosen "solely from the subject
                // matter", does not assume a person is present, and explicitly excludes PPE
                // and industrial equipment unless the subject calls for it. The workaround is
                // therefore removed so the correct branch is actually reached.
                const _imageRoute = ccNormaliseGenerationRoute(plannedManifest.context?.mode || section.route || 'general');

                // v13.94.4: pass the PARENT TOPIC as topicTitle.
                //
                // generateTopicImage() resolves topicTitle as
                // `section.topicTitle || context.unitTitle || section.title`. Nothing sets
                // section.topicTitle, and Topics and Text has no unitTitle - so it fell all
                // the way through to section.title and the vendor received the same string
                // twice, as both slideTitle and topicTitle, with the parent topic never
                // sent at all. On a route whose images are editorial rather than workplace
                // that parent topic is the single most useful piece of framing there is:
                // a subtopic called "Sleep stages and what each one does" is a very
                // different picture under "Foundations of Sleep Science" than it would be
                // under "Shift Rostering". Verified missing by capturing the outgoing
                // request payload, not by reading.
                const _parentTopicTitle = topic?.title || topic?.name || '';

                const enrichedSection = {
                    ...section,
                    // v15.4.3: the same gap, one line down. `description` is a second
                    // signal the vendor reads, and on a scene-panel card it was falling
                    // through to the section description - the planner's one-line summary -
                    // or to nothing.
                    description:     imageFirstCard.description || imageFirstCard.content
                        || _sceneProse || _ttProse || section.description || '',
                    keyPoints:       (imageFirstCard.requirements || imageFirstCard.keyPoints || section.keyPoints || []).slice(0, 3),
                    route:           _imageRoute,
                    // Only override when it adds something: an identical parent and section
                    // title is no more use than the fallback it replaces.
                    topicTitle:      (_parentTopicTitle && _parentTopicTitle !== section.title)
                        ? _parentTopicTitle
                        : (section.topicTitle || ''),
                    scenarioContext: scenarioContext.substring(0, 600),
                };
                ccDiag('generate() Launching image generation for section "' + (section?.title || 'UNTITLED') + '" | enriched desc=' + (enrichedSection.description || '').substring(0, 80));
                try {
                    // v15.7.3: this section's industry, not the joined list of all of them.
                    const img = await generateTopicImage(enrichedSection,
                        Prompts.ccSectionContext(plannedManifest.context, section), cmid);
                    ccDiag('generate() Image COMPLETED for "' + (section?.title || '') + '" | hasImage=' + !!img);
                    topicImage = img;
                    reportStage(section, jobIdx, 'image', img ? 'ok' : 'failed');
                } catch (err) {
                    ccError('generate() Image FAILED for "' + (section?.title || '') + '": ' + err.message);
                    topicImage = null;
                    reportStage(section, jobIdx, 'image', 'failed');
                }
            } else if (isActivitySection) {
                reportStage(section, jobIdx, 'image', 'skipped');
            } else if (imageGenEnabled) {
                ccDiag('generate() SKIPPING image for "' + (section?.title || '') + '" (already exists)');
                reportStage(section, jobIdx, 'image', 'ok');
            } else {
                ccDiag('generate() Images DISABLED for this generation');
                reportStage(section, jobIdx, 'image', 'skipped');
            }

            // v16.3.45: a picture for every text card, made now, not when a teacher first opens the course.
            if (imageGenEnabled && !isActivitySection && Array.isArray(learningCards) && learningCards.length > 1) {
                try {
                    reportStage(section, jobIdx, 'image', 'running');
                    const _madeCards = await generateCardImagesForSection(section, learningCards,
                        Prompts.ccSectionContext(plannedManifest.context, section), cmid);
                    ccDiag('generate() Card images for "' + (section?.title || '') + '": ' + _madeCards);
                    reportStage(section, jobIdx, 'image', (topicImage || _madeCards) ? 'ok' : 'failed');
                } catch (_cardImgErr) {
                    ccWarn('generate() Card images failed for "' + (section?.title || '') + '": ' + _cardImgErr.message);
                }
            }

            const firstCard = learningCards?.[0] || {};

            // BUG-VO-STALE-AUDIO fix: strip stale voiceover fingerprint when
            // new cards were generated, so the preloader always re-synthesises
            // fresh audio that matches the new slide content.
            const { voiceoverUrl: _dropUrl, voiceoverWordCount: _dropWc, voiceoverSchemaVersion: _dropSv, ...sectionWithoutVoiceover } = section;
            const baseSection = needsCards ? sectionWithoutVoiceover : section;

            // v10.17 FIX-VO-OVERVIEW-DUPLICATE: Only promote firstCard.voiceoverText to
            // section.voiceoverText (which renders as the Overview box) when the first card has
            // NO structural display fields. When structural fields exist (heading, skillStatement,
            // bodyText, etc.), ChatGPT often adds a voiceoverText that is a verbatim repeat of
            // those fields. Promoting it creates a visible duplicate of Card 1 content in the
            // Overview box. Leave section.voiceoverText empty in that case  -  the voiceover will
            // narrate the structured fields directly from the multi-card path.
            const _fcHasStructure = !!(
                // v10.44 FIX-VO-7CARD: if first card is ANY 7-card type, always treat it as
                // having structure  -  section.voiceoverText must stay empty so buildFullVoiceoverText
                // narrates ALL cards via structural fields (sceneParts, conceptInsights, steps, etc.)
                _7CARD_TYPES_SET.has(firstCard.cardType) ||
                // v10.27 unified 7-card fields (kept for completeness)
                firstCard.sceneParts?.length || firstCard.conceptInsights?.length ||
                firstCard.content || firstCard.steps?.length || firstCard.options?.length ||
                firstCard.items?.length || firstCard.question ||
                // v13.92: Topics-and-Text card 1 carries its content in paragraphs[].
                // Without this the card's voiceoverText was promoted to
                // section.voiceoverText, which renders as the Overview box ABOVE the
                // cards - a verbatim duplicate of card 1 on every prose section.
                firstCard.paragraphs?.length ||
                // legacy card fields
                firstCard.heading || firstCard.skillStatement || firstCard.bodyText ||
                firstCard.impactStatement || firstCard.conceptDefinition ||
                firstCard.pcStatement || firstCard.frameworkSteps?.length ||
                firstCard.applications?.length || firstCard.pitfallItems?.length
            );
            return stripGeneratedTakeaways({
                ...baseSection,
                description: firstCard.description || section.description || '',
                voiceoverText: _fcHasStructure ? '' : (firstCard.voiceoverText || ''),
                keyFacts: firstCard.keyFacts || [],
                requirements: firstCard.requirements || [],
                positiveList: firstCard.positiveList || firstCard.doList || [],
                negativeList: firstCard.negativeList || firstCard.dontList || [],
                doList: firstCard.positiveList || firstCard.doList || [],
                dontList: firstCard.negativeList || firstCard.dontList || [],
                terminology: firstCard.terminology || [],
                proTip: firstCard.proTip || '',
                keyInfo: firstCard.keyInfo || '',
                expertInsight: firstCard.expertInsight || '',
                cards: learningCards,
                image: isActivitySection ? null : topicImage,
                generated: !(needsCards && learningCards && learningCards.length > 0 && learningCards.every(c => c.failed)),
                generatedAt: Date.now()
            });
        };

        const allJobs = [];
        // v15.7.2: one running position across the WHOLE pack, for prompts.js
        // ccSectionContext(), which gives each section one of the author's chosen
        // industries in turn. _sectionIndex restarts in every topic, so using it would put
        // the first slide of every topic in the same industry.
        let _industrySlot = 0;
        for (const topic of topics) {
            const sections = getSections(topic);
            // v13.98 CROSS-SLIDE DEDUPE: stamp every section with the full list of its
            // sibling titles and its own position, BEFORE any worker starts.
            //
            // Sections generate in parallel, so there is no "what has been written so
            // far" to hand a prompt. What is knowable up front is the shape of the whole
            // pack, and that is enough for the failure actually observed: a five-slide
            // Sports Nutrition pack in which all five slides re-taught the same three
            // energy systems, because no slide was told the other four existed. Their
            // TITLES were correct and distinct the whole time; only the prompts were blind.
            //
            // ccSiblingBlock() in prompts.js renders these into the user message.
            const _siblingTitles = sections.map(function(s) {
                return (s && (s.title || s.name)) || '';
            });
            sections.forEach(function(s, i) {
                if (!s) { return; }
                s._siblingTitles = _siblingTitles;
                s._sectionIndex = i;
                s._industrySlot = _industrySlot++;
            });
            for (const section of sections) {
                allJobs.push({ section, topic });
            }
        }

        ccLog('%c[CC v' + CC_VERSION + '] Parallel generation: ' + allJobs.length + ' sections with concurrency=' + CONCURRENCY_LIMIT, 'color: #8b5cf6; font-weight: bold;');

        const sectionResults = new Array(allJobs.length);
        let nextJob = 0;

        const runWorker = async() => {
            while (nextJob < allJobs.length) {
                const jobIndex = nextJob++;
                const job = allJobs[jobIndex];
                ccLog("generate: Generating section", currentPC + 1, "/", sectionCount, "-", job.section?.title);
                sectionResults[jobIndex] = await generateOneSection(job.section, job.topic, jobIndex);
                currentPC++;
                if (progressCallback) {
                    progressCallback({
                        current: currentPC,
                        total: sectionCount,
                        phase: 'Generating',
                        itemType: 'pc',
                        itemTitle: job.section.title
                    });
                }
            }
        };

        const workers = [];
        for (let w = 0; w < Math.min(CONCURRENCY_LIMIT, allJobs.length); w++) {
            workers.push(runWorker());
        }
        await Promise.all(workers);

        let jobIdx = 0;
        for (const topic of topics) {
            const sections = getSections(topic);
            const generatedSections = [];
            for (let s = 0; s < sections.length; s++) {
                generatedSections.push(sectionResults[jobIdx++]);
            }
            generatedTopics.push({
                ...topic,
                sections: generatedSections
            });
        }

        // Calculate total cards (with null-safe access)
        let totalCards = 0;
        generatedTopics.forEach(topic => {
            (topic.sections || []).forEach(section => {
                totalCards += (section.cards?.length || 0);
            });
        });


        return {
            ...plannedManifest,
            topics: generatedTopics,
            totalCards: totalCards,
            depthMode: depthMode,
            generationModel: 'route-cards-v9.15',
            locked: true,
            generatedAt: new Date().toISOString()
        };
    };


    /**
     * v7.8.7: Generate Full Topic Pack (5-Card Model Only)
     * Creates complete learning sequence: 5 cards only (no document generation)
     * All on ONE slide per topic
     * @param {Object} topic - Topic object
     * @param {Object} context - Scenario profile context
     * @param {number} cmid - Course module ID
     * @returns {Promise<Object>} { learningCards, fullSequence }
     */
    const generateFullTopicPack = async(topic, context, cmid) => {

        const learningCards = await generateFiveCardSequence(topic, context, cmid);


        return {
            learningCards,
            fullSequence: learningCards
        };
    };

    /**
     * FIX-CC-MULTILANG-TRANSLATE (v13.15): Translate already-generated primary-language
     * topics into a target language instead of re-generating from English source material.
     *
     * The previous approach called ManifestBuilder.build() with context.language='de-DE'
     * but supplied the same English topicPlan + English criteria, so the AI generated
     * English content regardless of the language instruction — the English input context
     * (12,000+ chars of TGA data, workplace docs, scenario seeds) overwhelmed the language
     * gate and the model defaulted to English output.
     *
     * This function deep-clones the primary topics and sends each section to the AI as a
     * focused translation task. Translation is far more reliable because the AI's entire
     * input is already English text — there is no competing English reference material to
     * pull output back to English.
     *
     * @param {Array}    primaryTopics - Already-generated primary language topics array
     * @param {string}   targetLang    - BCP-47 language code e.g. 'de-DE', 'fr-FR'
     * @param {string}   cmid          - Course module ID
     * @param {Function} onProgress    - Optional callback({current, total, itemLabel})
     * @returns {Promise<Array>} Translated topics (same structure, text values in target lang)
     */
    // v13.94.3: routeMode added. The callAI route argument below was hard-coded 'vet',
    // so every route's translation pass was attributed to VET server-side.
    const translateTopicsForLanguage = async(primaryTopics, targetLang, cmid, onProgress, routeMode) => {
        const langName = (typeof Prompts.getLanguageName === 'function')
            ? Prompts.getLanguageName(targetLang)
            : targetLang;

        ccLog('[CC-ML TRANSLATE] Starting translation | lang=' + targetLang + ' | langName=' + langName + ' | topics=' + (primaryTopics || []).length);

        const TRANSLATE_SYSTEM =
            'You are a professional translator specialising in workplace and vocational training content.\n' +
            'Translate all readable text string values from English to ' + langName + '.\n\n' +
            'STRICT RULES:\n' +
            '- Preserve ALL JSON field names (keys) exactly — do NOT translate them\n' +
            '- Preserve ALL numeric values, boolean values, and null values exactly\n' +
            '- Preserve ALL IDs (e.g. "1.1", "2.3", "topic_card_1") exactly — do NOT translate\n' +
            '- Preserve ALL cardType values (e.g. "hook-scenario", "mental-model", "applied-scenario", "performance-anchor") exactly\n' +
            '- Preserve ALL slideType values exactly\n' +
            '- Preserve ALL icon names (e.g. "alert-triangle", "check-circle", "users", "zap") exactly\n' +
            '- Preserve ALL color hex codes exactly\n' +
            '- Preserve ALL URL values exactly\n' +
            '- ONLY translate readable text a learner would see or hear (titles, descriptions, voiceoverText, context, steps, etc.)\n' +
            '- Adapt any personal names in the scenarios to culturally appropriate ' + langName + ' equivalents\n' +
            '- Keep WHS/workplace safety subject matter accurate — translate text, do not change facts\n' +
            '- Return ONLY valid JSON with exactly the same structure — no markdown fences, no explanation';

        // Deep-clone so we never mutate the primary topics
        const topics = JSON.parse(JSON.stringify(primaryTopics || []));

        // Collect all sections with translatable content (skip activity slides)
        const allEntries = [];
        topics.forEach(function(topic) {
            (topic.sections || []).forEach(function(section) {
                if (section.slideType !== 'activity') {
                    allEntries.push({ section: section });
                }
            });
        });

        ccLog('[CC-ML TRANSLATE] Sections to translate: ' + allEntries.length);

        let completed = 0;
        const total = allEntries.length;
        // v13.86: every failure path below used to log through a logger that is
        // SILENT in production, set no flag, surface nothing to onProgress and
        // return no error. A customer building a Spanish pack whose sections failed
        // to translate received an English pack and a success message. Failures are
        // now counted, marked on the section, and reported to the caller.
        const failures = [];

        const translateOne = async(entry) => {
            const section = entry.section;

            // Build lean copy — strip runtime voiceover fields so AI does not try to "translate" URLs
            const slim = JSON.parse(JSON.stringify(section));
            delete slim.voiceoverUrl;
            delete slim.voiceoverStatus;
            delete slim.voiceoverTextHash;
            delete slim.voiceoverWordCount;
            delete slim.voiceoverSchemaVersion;
            delete slim._preloadFallbackUrl;
            delete slim.generatedAt;
            // v15.4.2: the CARDS carry audio now too, and it is English audio.
            //
            // v15.4.0 moved narration onto the cards and this strip was never widened, so
            // two things went wrong at once. The model was handed seven base64 or HTTPS
            // audio URLs and asked to translate the object, which is thousands of wasted
            // tokens and an invitation to mangle them; and whatever came back was written
            // straight onto the translated section, so a German pack inherited the English
            // clips, `voiceoverPerCard` stayed true, and every card played English while
            // the language's own narration was never generated. The clips do not survive
            // translation because the words do not.
            (slim.cards || []).forEach(function(c) {
                if (!c) { return; }
                delete c.voiceoverUrl;
                delete c.voiceoverStatus;
                delete c.voiceoverTextHash;
                delete c.voiceoverWordCount;
                delete c.voiceoverSchemaVersion;

                // v15.6.6: the same strip, one level deeper.
                //
                // v15.4.2 above widened this to the cards when narration moved onto them,
                // and stopped there. Decision-point OPTIONS carry audio too -
                // feedbackAudioUrl, the clip of that option's feedback - and it was never
                // stripped, for the simple reason that nothing had ever generated quiz
                // feedback for an additional language, so nobody met the consequence.
                //
                // This release generates it, which makes the omission live: a translated
                // option would arrive carrying the ENGLISH clip's URL and, since v15.6.4,
                // the feedbackVerdictSpoken marker saying that clip is current. The
                // builder skips an option that has both - so a German learner would answer
                // a German question and hear the English feedback, and the build would
                // report success. Exactly the failure v15.4.2 describes for cards.
                //
                // The clips do not survive translation because the words do not.
                var questions = (Array.isArray(c.questions) && c.questions.length)
                    ? c.questions : [c];
                questions.forEach(function(q) {
                    ((q && q.options) || []).forEach(function(o) {
                        if (!o) { return; }
                        delete o.feedbackAudioUrl;
                        delete o.feedbackVerdictSpoken;
                    });
                });
            });

            const userPrompt =
                'Translate all readable text values in this training section from English to ' + langName + '.\n' +
                'Return ONLY the translated JSON object — no markdown fences, no explanation.\n\n' +
                JSON.stringify(slim);

            try {
                const rawResponse = await callAI(
                    { system: TRANSLATE_SYSTEM, user: userPrompt },
                    cmid,
                    'ml_translate_' + String(section.id || 'sec'),
                    0,
                    routeMode || 'vet',
                    targetLang,
                    // FIX-CC-SUBTOPIC-BILLING-KEY (v13.95.2): a translation pass is priced per
                    // subtopic per language, so it carries the subtopic's key and the vendor
                    // scopes the grant by language. Without it a retried translation would be
                    // charged again at the full per-subtopic rate.
                    section?.billingKey || ''
                );

                const cleaned = (rawResponse || '').replace(/```json/gi, '').replace(/```/g, '').trim();
                let translated = null;
                try {
                    translated = JSON.parse(cleaned);
                } catch (parseErr) {
                    ccWarn('[CC-ML TRANSLATE] JSON parse failed sec=' + section.id + ' - keeping English: ' + parseErr.message);
                }

                if (translated && typeof translated === 'object' && !Array.isArray(translated)) {
                    // Re-anchor structural identity and voiceover fields from original
                    translated.id = section.id;
                    translated.slideType = section.slideType;
                    translated.voiceoverUrl = section.voiceoverUrl;
                    translated.voiceoverStatus = section.voiceoverStatus;
                    translated.voiceoverTextHash = section.voiceoverTextHash;
                    translated.voiceoverWordCount = section.voiceoverWordCount;
                    translated.voiceoverSchemaVersion = section.voiceoverSchemaVersion;
                    // Write translated content into the cloned section
                    Object.assign(entry.section, translated);
                    // v15.4.2: no card in this language has narration yet.
                    //
                    // Belt as well as braces. The strip above keeps the English clips out of
                    // the prompt; this keeps them out of the RESULT, including on the path
                    // where the model helpfully echoes back a field it was never given. The
                    // shape flag stays - this section is still narrated card by card - so the
                    // language's own pre-generation pass makes the clips it needs.
                    (entry.section.cards || []).forEach(function(c) {
                        if (!c) { return; }
                        delete c.voiceoverUrl;
                        delete c.voiceoverStatus;
                        delete c.voiceoverTextHash;
                        delete c.voiceoverWordCount;
                        delete c.voiceoverSchemaVersion;
                    });
                    entry.section.voiceoverPerCard = (section.voiceoverPerCard === true)
                        || !!(section.cards && section.cards.length);
                    ccLog('[CC-ML TRANSLATE] OK sec=' + section.id + ' → ' + langName);
                } else {
                    ccWarn('[CC-ML TRANSLATE] No valid JSON for sec=' + section.id + ' - English kept as fallback');
                    entry.section.translationFailed = true;
                    entry.section.translationFailedLang = targetLang;
                    failures.push(section.title || String(section.id));
                }
            } catch (e) {
                ccWarn('[CC-ML TRANSLATE] callAI error sec=' + section.id + ': ' + e.message + ' - English kept');
                entry.section.translationFailed = true;
                entry.section.translationFailedLang = targetLang;
                entry.section.translationFailedReason = e.message;
                failures.push(section.title || String(section.id));
            }

            completed++;
            if (onProgress) {
                onProgress({
                    current: completed,
                    total: total,
                    itemLabel: section.title || String(section.id),
                    // v13.86: the caller can now see a partial translation as it happens.
                    translationFailures: failures.length
                });
            }
        };

        // Process with concurrency limit of 3 (mirrors primary generation pattern)
        const _mlTrInFlight = [];
        let _mlTrIdx = 0;
        while (_mlTrIdx < allEntries.length) {
            while (_mlTrInFlight.length < 3 && _mlTrIdx < allEntries.length) {
                (function(_entry) {
                    const _p = translateOne(_entry).then(function() {
                        const _i = _mlTrInFlight.indexOf(_p);
                        if (_i >= 0) _mlTrInFlight.splice(_i, 1);
                    });
                    _mlTrInFlight.push(_p);
                })(allEntries[_mlTrIdx++]);
            }
            if (_mlTrInFlight.length >= 3) {
                await Promise.race(_mlTrInFlight.slice());
            }
        }
        await Promise.all(_mlTrInFlight);

        const translatedOk = total - failures.length;
        ccLog('[CC-ML TRANSLATE] Complete | lang=' + targetLang + ' | translated=' + translatedOk + '/' + total);

        // v13.86: a partial translation must not be reported as a success. The sections
        // are flagged above so the player and any export can see which ones fell back,
        // and the caller is told plainly so it can warn the author.
        if (failures.length) {
            ccError('[CC-ML TRANSLATE] ' + failures.length + ' of ' + total +
                ' section(s) could not be translated to ' + langName + ' and were left in English: ' +
                failures.slice(0, 5).join(', ') + (failures.length > 5 ? ', ...' : ''));
            if (onProgress) {
                onProgress({
                    current: total,
                    total: total,
                    itemLabel: '',
                    translationFailures: failures.length,
                    translationFailureTitles: failures.slice(0, 20),
                    translationLanguage: langName
                });
            }
        }
        return topics;
    };

    return {
        generate: generate,
        DEPTH_MODES: DEPTH_MODES,
        // v7.8.7: 5-Card Model exports only (document generation removed)
        generateFiveCardSequence: generateFiveCardSequence,
        generateFullTopicPack: generateFullTopicPack,
        // FIX-CC-MULTILANG-TRANSLATE (v13.15)
        translateTopicsForLanguage: translateTopicsForLanguage,
        // v13.75: exposed so the vendor-schema aliasing can be verified directly
        // against real API payloads. Not used by the plugin at runtime.
        normalizeCardSchema: normalizeCardSchema,
        stripGeneratedTakeaways: stripGeneratedTakeaways,
        // v15.5.0: exported so the suite can assert the envelope contract directly -
        // that a labelled block carries its label through, that an unlabelled one still
        // parses, and that a heading line above the JSON (what a model produced when the
        // instruction had no field to name) is still tolerated rather than fatal.
        parseChatGPTJSONBlocks: parseChatGPTJSONBlocks,
        // v15.3.11: exported so builder.js can put SUGGESTED TOPIC TITLES through the
        // same regional-spelling pass the card content already gets. Until now the
        // country selector reached the generation prompt and the card normaliser, but
        // nothing normalised the topic and subtopic titles the vendor returns - so an
        // Australian course could show "Behavior Program" in its contents list and
        // "behaviour programme" inside the cards.
        normalizeContent: normalizeContent,
        COMMONWEALTH_ENGLISH: COMMONWEALTH_ENGLISH,
        // v13.98: the measurement functions, exposed so a pack can be measured
        // outside a generation run - against a saved manifest, an exported pack, or a
        // fixture in a test. Not used by the plugin at runtime. The v13.97.1 review
        // had to re-implement all of this by hand against a text export; it should
        // never have to be done twice.
        validateCards: validateCards,
        fieldIssues: fieldIssues,
        // v15.4.21: exported so the suite can assert the script-aware measure directly -
        // every content range in this file is compared against its result.
        ccWordCount: ccWordCount,
        // v15.4.26: exported so the suite can hit the anchor test DIRECTLY. Asserting
        // it through subjectDriftIssues was not enough - a /g regex's lastIndex leak
        // averages out over eight calls per card, so the mutation that reintroduced it
        // passed the indirect test. A hazard that only shows on the raw helper needs a
        // test on the raw helper.
        ccHasSubjectAnchor: ccHasSubjectAnchor,
        optionParityIssues: optionParityIssues,
        optionFeedbackIssues: optionFeedbackIssues,
        distractorQualityIssues: distractorQualityIssues,
        concretenessIssues: concretenessIssues,
        keyTakeawayIssues: keyTakeawayIssues,
        subjectDriftIssues: subjectDriftIssues,
        sourceAnchorIssues: sourceAnchorIssues,
        cardQualityIssues: cardQualityIssues,
        // v15.4.11: exported so a test can prove the Topics-and-Text activity fields are
        // measured at the RENDERER's thresholds, and prove the detector stays silent on
        // the six routes that never carry those fields.
        activityFieldIssues: activityFieldIssues,
        // v15.3.9: exported so the server-verdict path is testable.
        ccQuality: ccQuality,
        // v15.3.7: exported so a test can assert WHICH faults are worth a paid repair
        // call and which only flag a human. Getting an issue into softIssues is not the
        // same as getting it acted on, and that gap silently discarded the Policy
        // route's fidelity checks for two releases.
        CC_REPAIRABLE: CC_REPAIRABLE,
        CC_REVIEW_ONLY: CC_REVIEW_ONLY,
        // v15.3.6c: exported so test-field-ranges can assert the order table and the
        // prompt agree on how many cards a route has. That has now drifted three
        // times - University v13.65, Route 5 v13.94.3, Policy v15.3.0 - each time
        // because a route was added to the prompts and not to this table.
        getExpectedCardOrder: getExpectedCardOrder,
        paddingIssues: paddingIssues,
        policyFidelityIssues: policyFidelityIssues,
        harvestCardText: harvestCardText,
        ccExtractNames: ccExtractNames,
        specificDensityIssues: specificDensityIssues,
        metaProcedureIssues: metaProcedureIssues,
        moralMistakeIssues: moralMistakeIssues,
        commitmentPointIssues: commitmentPointIssues,
        scenarioOpeningIssues: scenarioOpeningIssues,
        repeatedOutcomeIssues: repeatedOutcomeIssues,
        artefactIssues: artefactIssues,
        depthIssues: depthIssues,
        readabilityIssues: readabilityIssues,
        duplicateSentenceIssues: duplicateSentenceIssues,
        ccLegislationRelevant: ccLegislationRelevant
    };
});
