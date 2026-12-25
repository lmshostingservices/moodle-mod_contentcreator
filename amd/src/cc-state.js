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
 * Content Creator  -  Shared version constant, logger factory, and voiceover utilities.
 *
 * Eliminates the CC_VERSION / ccLog / ccWarn / ccError duplication that
 * previously existed independently in builder.js and player5.js.
 * v11.02: Also provides the canonical voiceover text construction so builder
 * and player produce byte-identical text  ->  no staleness on first play.
 *
 * Usage (inside any AMD module that lists 'mod_contentcreator/cc-state'):
 *
 *   var CC_VERSION = CcState.CC_VERSION;
 *   var _log = CcState.createLogger(false);   // false = production (silent log)
 *   var ccLog = _log.log, ccWarn = _log.warn, ccError = _log.error;
 *   var voText = CcState.buildVoiceoverText(section, manifest);
 *
 * @module     mod_contentcreator/cc-state
 * @package    mod_contentcreator
 * @copyright  2025 AI Grader
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
define([], function() {
    'use strict';

    /** Current plugin version  -  single source of truth for builder.js and player5.js. */
    // v13.94.3: this had been left at '13.65' while the plugin shipped 13.94.x, so every
    // diagnostic line in a support log claimed to come from a version 29 releases old.
    // Keep it in step with $plugin->release in version.php.
    // v15.0.0: same bug recurred - this was left at '13.94.8' through every release from
    // 13.95.0 up to 15.0.0 (roughly 20 releases), so every console log and every staleness
    // check in builder.js's compareVersions() (which compares this constant against the
    // version stamped on a saved manifest) silently thought the plugin was still on 13.94.8.
    // That breaks the "stale voiceover, re-apply?" prompt for every one of those releases,
    // since compareVersions(currentVersion, manifestVersion) never sees an increase.
    // v15.1.1: recurred a THIRD time. 15.1.0 bumped version.php to '15.1.0' and its own
    // CHANGELOG entry claimed this constant had been "bumped to match $plugin->release" -
    // but the constant was left on '15.0.0', so 15.1.0 shipped stale exactly like the two
    // releases before it. Manual sync discipline has now failed three times; tests/js/
    // test-version-mirror.js asserts this equals $plugin->release and runs with the suite,
    // so a fourth recurrence fails a test instead of reaching production.
    // v15.4.31: recurred a FOURTH time. 15.4.18 shipped, and this constant then sat
    // unchanged through 15.4.19 .. 15.4.30 - twelve releases. Confirmed against the
    // live Octec database on 17 Sep 2026: six manifests carried
    // "builtWithVersion":"15.4.18", two of them written that same day, on a site
    // running 15.4.30.
    //
    // The v15.1.1 note above says test-version-mirror.js makes a fourth recurrence
    // impossible. That test is not in the shipped package, which is why it recurred.
    // tests/js/test-version-mirror.js is restored in this release and runs from
    // tests/js/run-all.js, so `npm test` now fails on a mismatch.
    //
    // The cost is not cosmetic. generator.js keys its system-prompt cache on this
    // constant precisely so a regeneration cannot reuse a prompt from an older
    // release; frozen, a pack regenerated on 15.4.30 could hit the cached prompt
    // built under 15.4.18 and silently lose twelve releases of prompt fixes, at full
    // price. builder.js's stale-build prompt compares it against the manifest stamp,
    // so that never fired either.
    //
    // CHECK THIS ON EVERY RELEASE: it must match $plugin->release in version.php exactly.
    // 16.3.73: found stuck at '16.3.69' through 16.3.70, 16.3.71 and 16.3.72 - a whole-plugin
    // audit prompted by a client report (console logs tagged [CC v16.3.69] on a site that was
    // actually running newer code) caught it. This is not cosmetic: generator.js keys its
    // system-prompt cache on this exact value, so every regeneration run under 16.3.70-16.3.72
    // was silently reusing prompt-cache entries keyed to 16.3.69, masking any prompt-affecting
    // fix shipped in those three releases until a cache miss happened for an unrelated reason.
    var CC_VERSION = '16.4.20';

    // v11.02: Moved from player5.js  -  single source of truth for both builder and player.
    // Any stored voiceover whose voiceoverSchemaVersion !== VOICEOVER_SCHEMA_VERSION was
    // synthesised under an older text-construction algorithm and must be re-generated.
    // Bump this constant whenever buildVoiceoverText logic changes.
    // v11.37: Bumped from '11.02' to '11.37' to force teacher-side TTS regeneration on all
    // sections that still carry the old "1.1. Topic Name" audio. After a teacher opens the
    // activity with canEdit=true, all sections are regenerated without the numeric prefix and
    // the new voiceoverUrls are saved to the manifest so students immediately hear clean audio.
    // v12.29 FIX (BUG-VO-TRUNCATION): Bumped from '11.37' to '12.29' to force regeneration
    // of ALL existing stored voiceovers that were generated under the old 4000-char PHP limit
    // (ajax.php v11.93). Those audio files silently cut off mid-sentence inside card 4 because
    // the sentence-boundary trim landed halfway through the applied-scenario card text.
    // Teachers who open any activity in edit mode will have all voiceovers automatically
    // re-synthesised at the new 8000-char limit; students receive corrected audio immediately
    // after the teacher's first open (voiceoverUrl saved back to manifest via persistVoiceover).
    // v12.30 FIX (BUG-VO-COMPETENCY-HEADING): Bumped from '12.29' to '12.30' to force
    // re-generation of all voiceovers that have wrong sub-headings on competency-summary
    // cards. The old code path used AI-generated voiceoverText (which may say "Watch out
    // for" instead of "What to avoid") via early-return, bypassing the structured
    // goodItems/badItems path that voices the correct "What good looks like" / "What to
    // avoid" sub-headings. Teachers who open any activity will have all voiceovers
    // re-synthesised with correct headings; students receive corrected audio immediately.
    // v12.32 FIX (BUG-VO-VET-TRUNCATION): Bumped from '12.30' to '12.32' to force
    // regeneration of ALL existing Vocational, Workplace, and University voiceovers that were
    // generated at schema '12.30' under the old 8000-char or 12000-char PHP limit. Root cause:
    // v12.31 raised the PHP limit from 8000 -> 12000 (for PD) but did NOT bump this schema
    // version, so VET/Workplace/University audio stored as schema='12.30' was never detected
    // as stale and kept playing the truncated version. This bump ensures every section across
    // all four routes (Vocational, Workplace, University, PD) re-synthesises at the new
    // 20000-char limit on the teacher's next activity open.
    // v13.92: bumped from '12.32'. Topics-and-Text sections are now narrated PARAGRAPH
    // BY PARAGRAPH, verbatim, because the player syncs the card reveal and the in-focus
    // paragraph lift to the audio timeline. Any audio synthesised from the old
    // voiceoverText-summary script has the wrong content AND the wrong segment lengths,
    // so it must be regenerated.
    var VOICEOVER_SCHEMA_VERSION = '13.92';

    /**
     * Create a namespaced logger triple for a module.
     *
     * @param {boolean} verbose  When true, log() emits to console.log.
     *                           When false, log() is a silent no-op (zero cost in prod).
     * @returns {{ log: Function, warn: Function, error: Function }}
     */
    function createLogger(verbose) {
        var prefix = '[CC v' + CC_VERSION + ']';
        // This factory is the plugin's single sanctioned console boundary. Every
        // other module logs through the triple it returns, which is why the
        // no-console rule is disabled here and nowhere else.
        /* eslint-disable no-console */
        var log = verbose
            ? function() {
                console.log.apply(console, [prefix].concat(Array.prototype.slice.call(arguments)));
            }
            : function() {};
        var warn = function() {
            console.warn.apply(console, [prefix].concat(Array.prototype.slice.call(arguments)));
        };
        var error = function() {
            console.error.apply(console, [prefix].concat(Array.prototype.slice.call(arguments)));
        };
        /* eslint-enable no-console */
        return {log: log, warn: warn, error: error};
    }

    // v11.02: Moved from player5.js  -  DJB2a hash of voiceover text for staleness detection.
    function voiceoverTextHash(str) {
        var h = 5381;
        for (var i = 0; i < str.length; i++) {
            h = ((h << 5) + h) ^ str.charCodeAt(i);
            h = h & 0xffffffff;
        }
        return (h >>> 0).toString(36);
    }

    // Private fixGrammar used exclusively inside buildVoiceoverText.
    // Must match player5.js's fixGrammar exactly so hashes are identical.
    function _fg(str) {
        if (!str) return str;
        if (typeof str !== 'string') str = String(str);
        var s = str;
        // v13.94.6: this function stripped MARKDOWN and nothing else, so a field
        // holding HTML - a <br> between two sentences, a <strong> around a term, an
        // <em> the AI wrapped a definition in - reached Chirp 3 HD as literal tag
        // text and was read out as "less than b r greater than". The renderer escapes
        // those tags for display, which is why nobody saw them on screen; narration
        // has to delete them instead. <br> and closing block tags become a space so
        // the sentences either side do not fuse into one word; everything else is
        // removed outright. Done FIRST so the markdown passes below see clean text.
        // NOTE: player5.js fixGrammar needs the identical three lines - see report.
        s = s.replace(/<br\s*\/?>/gi, ' ');
        s = s.replace(/<\/(?:p|div|li|ul|ol|h[1-6]|tr|td|th|blockquote)>/gi, ' ');
        s = s.replace(/<[^>]+>/g, '');
        s = s.replace(/\*\*([^*]+)\*\*/g, '$1');
        s = s.replace(/__([^_]+)__/g, '$1');
        s = s.replace(/\*([^*]+)\*/g, '$1');
        s = s.replace(/_([^_]+)_/g, '$1');
        // v12.57 FIX-VO-SYMBOLS: Strip markdown horizontal rules and heading markers that
        // TTS reads as "dash dash dash dot" or "hash". Must match player5.js fixGrammar exactly.
        s = s.replace(/-{3,}/g, '');
        s = s.replace(/\*{3,}/g, '');
        s = s.replace(/#{1,6}\s*/g, '');
        s = s.replace(/\bso you don['\u2019]?t\s+(?=[a-z]+\b)(?!have|get|need|make|miss|lose|fall|cause|end|skip|forget|ignore|rush|start|put|leave|let|take|break|use|risk|create|become|repeat|face|allow|go|run|do|know|see|feel|think|try|keep|come|give|find|want|work|stop|set|move|turn|hold|bring|begin|carry|follow|overlook|expose|compromise|violate|exceed|delay|suffer|experience|injure|damage|endanger|contaminate|drop|wear|hit|cut|catch|pass|sit|stand|add|open|check|provide|handle|manage|ensure|maintain|avoid|prevent|reduce|increase|improve|receive|complete)/gi, 'so you avoid ');
        s = s.replace(/\bso you\s+your\b/gi, 'so you protect your');
        s = s.replace(/\bso you\s+safety\b/gi, 'so you maintain safety');
        s = s.replace(/\bso you\s+the\s+safety\b/gi, 'so you ensure the safety');
        s = s.replace(/\bso you\s+the\s+/gi, 'so you understand the ');
        s = s.replace(/\bso you\s+(?:optimal|proper|adequate|sufficient|full|complete|clear|immediate|minimal|consistent|accurate|appropriate|correct|comfortable|effective|efficient|maximum|minimum|good|better|best|safe|total|reliable|thorough|reasonable|necessary|successful|secure|healthy|stable|strong|smooth|timely|rapid|quick|clean|standard|suitable|regular|balanced|controlled|steady|uniform)\b/gi, function(match) {
            return 'so you ensure ' + match.replace(/^so you\s+/i, '');
        });
        s = s.replace(/\b(is|are|was|were)\s+because\s+because\b/gi, '$1 because');
        s = s.replace(/\b(\w{4,})\s+\1\b/g, '$1');
        s = s.replace(/\.\s*\.\s*/g, '. ');
        // v15.3.18: a sentence-ending period that follows a period-inside-a-quote.
        //
        // Reported from a live pack: the narration said the word "dot". The source read
        // `For example, 'So what you're saying is.'.` - the model closes the quoted
        // example with its own full stop, then the sentence adds another outside the
        // quote mark. The `. .` collapse above cannot see it, because the two periods are
        // separated by the quote character rather than by whitespace. Chirp reads the
        // orphan aloud, and it is just as wrong on screen: both the renderer and the
        // narrator run every field through this function.
        //
        // Handles straight and curly, single and double quotes, and a closing bracket.
        s = s.replace(/([.!?])\s*(['\u2019"\u201d)\]])\s*\./g, '$1$2 ');
        s = s.replace(/\s{2,}/g, ' ');
        return s.trim();
    }

    // Contrast-pair label lookup  -  simplified version of player5.js getContrastPair.
    // Used only for legacy sections without cards.
    var _CONTRAST_LABELS = {
        'dos-donts':                    { positive: "Do's",                  negative: "Don'ts" },
        'safe-unsafe':                  { positive: "Safe Practice",         negative: "Unsafe Practice" },
        'great-poor-service':           { positive: "Great Customer Service",negative: "Poor Customer Service" },
        'compliant-noncompliant':       { positive: "Compliant",             negative: "Non-Compliant" },
        'above-below-line':             { positive: "Above the Line",        negative: "Below the Line" },
        'professional-unprofessional':  { positive: "Professional",          negative: "Unprofessional" },
        'effective-ineffective':        { positive: "Effective",             negative: "Ineffective" },
        'best-avoid':                   { positive: "Best Practice",         negative: "Avoid" },
        'correct-incorrect':            { positive: "Correct",               negative: "Incorrect" },
        'acceptable-unacceptable':      { positive: "Acceptable",            negative: "Unacceptable" }
    };

    // v13.94.3: the table above was read straight into the narration stream, so a legacy
    // section in any of 52 languages had "Do's" / "Don'ts" spoken in English by the
    // target-language voice. Every key below already existed in translations.js and was
    // simply never consulted from here. The English table stays as the fallback - it is
    // reachable, because no resolver is registered until the player inits.
    // v13.94.3: the eleven keys cc-icons.js CONTRAST_PAIRS actually defines. Kept here
    // so sectionContrastType() can reject anything that is not one of them.
    var CONTRAST_PAIR_KEYS = [
        'dos-donts', 'safe-unsafe', 'great-poor-service', 'compliant-noncompliant',
        'above-below-line', 'professional-unprofessional', 'effective-ineffective',
        'best-avoid', 'correct-incorrect', 'tick-cross', 'acceptable-unacceptable'
    ];

    /**
     * v13.94.3: contrast type for a SECTION - the do/don't and drag-sort column pair.
     *
     * Six sites in player5.js plus buildVoiceoverText below read section.contrastType.
     * NOTHING WRITES IT. prompts.js normalizeCards() writes a field of the same name
     * onto each CARD, but that is a different thing entirely - its values are card
     * LAYOUT types ('translation', 'checklist', 'action-grid', 'error-list',
     * 'workplace-scenario'), not contrast pairs. Copying a card's value up to the
     * section would put 'checklist' into a lookup that expects 'safe-unsafe', so the
     * two must not be conflated however similar the field names look.
     *
     * The practical consequence is that every contrast pair resolves to 'dos-donts'
     * today, and the other ten entries in CONTRAST_PAIRS are unreachable. That is now a
     * documented state rather than a silent one: this function is the single place a
     * producer needs to feed, and it validates whatever it is given so a layout value
     * can never leak into the pair lookup again.
     *
     * @param {Object} section A section object.
     * @return {String} A valid CONTRAST_PAIRS key, never empty.
     */
    function sectionContrastType(section) {
        var candidate = section && (section.contrastType || section.contrastPairType);
        if (candidate && CONTRAST_PAIR_KEYS.indexOf(candidate) !== -1) { return candidate; }
        return 'dos-donts';
    }

    var _CONTRAST_LABEL_KEYS = {
        'dos-donts':                    { positive: 'dos_donts_pos',    negative: 'dos_donts_neg' },
        'safe-unsafe':                  { positive: 'safe_pos',         negative: 'safe_neg' },
        'great-poor-service':           { positive: 'service_pos',      negative: 'service_neg' },
        'compliant-noncompliant':       { positive: 'compliant_pos',    negative: 'compliant_neg' },
        'above-below-line':             { positive: 'aboveTheLine',     negative: 'belowTheLine' },
        'professional-unprofessional':  { positive: 'professional_pos', negative: 'professional_neg' },
        'effective-ineffective':        { positive: 'effective_pos',    negative: 'effective_neg' },
        'best-avoid':                   { positive: 'best_pos',         negative: 'best_neg' },
        'correct-incorrect':            { positive: 'correct_pos',      negative: 'correct_neg' },
        'acceptable-unacceptable':      { positive: 'acceptable_pos',   negative: 'acceptable_neg' }
    };

    /**
     * Build the canonical voiceover text for a section.
     * v11.02: Extracted from player5.js buildFullVoiceoverText so builder.js
     * can produce byte-identical text during pre-generation.
     *
     * @param {Object} section  The section object (with optional .cards[])
     * @param {Object} manifest The full manifest (used for slide-number prefix)
     * @returns {string} The complete voiceover text ready for TTS synthesis
     */
    // =======================================================================
    // v13.92: TOPICS-AND-TEXT prose narration.
    //
    // These cards are read VERBATIM, one paragraph at a time, and the player uses the
    // very same segment list to drive the sequential card reveal and the in-focus
    // paragraph lift. Both come from _proseCardSegments() so the audio and the animation
    // can never drift apart: change the narration here and the timing map follows.
    // =======================================================================
    // FIX-CC-TOPICSTEXT-NARRATION (v15.4.10): 'subtopic' IS a prose card, and its absence
    // here is why Topics and Text narrated the wrong thing entirely.
    //
    // Reported: "the voiceover is all wrong - it reads the heading, then reads text that is
    // not even on the card." Measured, that is exactly what happened. A subtopic card shows
    // a heading and two or three paragraphs. The narration read the heading and then the
    // card's keyTerms glossary - which the renderer does not put on the card at all - and
    // never read a single paragraph.
    //
    // The cause is this list. Without 'subtopic' in it:
    //   - isProseSection() returns false, so the prose narration path never engages;
    //   - _voEmitCard() matches neither the prose branch nor the seven-card branch and
    //     falls through to the generic tail, which emits title + terminology;
    //   - proseParagraphs() - the function that reads the visible body - is never called.
    //
    // 'subtopic' was added as a card type in v15.3.11 and became reachable in v15.4.7 when
    // the route stopped being folded onto General. cc-card-slots.js was updated for it and
    // the flip harvester was updated for it in v15.4.2; this list was not. Same defect
    // class as every other stale card-type list in this codebase.
    var PROSE_CARD_TYPES = ['subtopic',
        'overview', 'key-concepts', 'examples-application', 'key-takeaways',
        // v13.91 slot names, still present in saved modules.
        'orientation', 'foundations', 'mechanism', 'in-practice', 'boundaries'];

    // The four headings are FIXED and universal - never topic-specific, and never
    // "Overview - Colonisation". The v13.91 slots map onto the nearest of the four.
    var PROSE_HEADINGS = {
        'overview':             'Overview',
        'key-concepts':         'Key Concepts',
        'examples-application': 'Examples & Application',
        'key-takeaways':        'Key Takeaways',
        'orientation':          'Overview',
        'foundations':          'Key Concepts',
        'mechanism':            'How It Works',
        'in-practice':          'Examples & Application',
        'boundaries':           'Key Takeaways'
    };

    /**
     * Paragraphs of a prose card as clean plain strings.
     *
     * Tolerates every shape a saved manifest might hold, and strips the literal "\n"
     * escape sequences that v13.91 output shipped on screen.
     *
     * @param {Object} card A prose card.
     * @return {Array} Plain-text paragraphs.
     */
    function proseParagraphs(card) {
        // Character-for-character identical to cc-card-slots.js proseParagraphsOf().
        // See the comment on the emptiness test below for why that matters.
        var raw = card && card.paragraphs;
        if (typeof raw === 'string') { raw = [raw]; }
        // The emptiness test and the fallback chain here MUST match
        // cc-card-slots.js proseParagraphsOf() exactly. The reveal animation and the
        // paragraph highlight are addressed by index into this list, so a list one
        // element longer or shorter than the rendered <p> list silently lifts the wrong
        // paragraph for the rest of the section.
        if (!Array.isArray(raw) || !raw.length) {
            var fb = (card && (card.bodyText || card.text || card.content || card.description)) || '';
            raw = fb ? [fb] : [];
        }
        var out = [];
        raw.forEach(function(item) {
            var t = typeof item === 'string' ? item : ((item && (item.text || item.paragraph || item.body)) || '');
            if (!t) { return; }
            t.replace(/\\r\\n|\\n|\\r/g, '\n').replace(/<br\s*\/?>/gi, '\n').split(/\n+/).forEach(function(part) {
                var c = part.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
                            .replace(/\*\*(.+?)\*\*/g, '$1')
                            .replace(/\s{2,}/g, ' ')
                            .trim();
                if (c) { out.push(c); }
            });
        });
        return out;
    }

    /**
     * True when this section is a Topics-and-Text prose pack.
     *
     * Detected from the cards themselves rather than a route flag, so a saved manifest
     * behaves correctly even when its route metadata is missing.
     *
     * @param {Object} section A manifest section.
     * @return {Boolean} Whether the section renders as prose cards.
     */
    function isProseSection(section) {
        var cards = section && section.cards;
        if (!Array.isArray(cards) || !cards.length) { return false; }
        var prose = 0;
        for (var i = 0; i < cards.length; i++) {
            var t = cards[i] && cards[i].cardType;
            if (PROSE_CARD_TYPES.indexOf(t) >= 0) { prose++; }
            else if (t !== 'decision-point') { return false; }
        }
        return prose > 0;
    }

    // v13.94.3: PROSE_HEADINGS is an English table, and the heading it produced was
    // pushed into the narration stream verbatim - so a module generated in, say, Arabic
    // had an English "Key Concepts" read aloud over translated prose. cc-state has no
    // access to the label bundle, so the player registers a resolver at init and this
    // table becomes the fallback rather than the answer.
    var PROSE_HEADING_LABEL_KEYS = {
        'overview':             'proseOverview',
        'key-concepts':         'proseKeyConcepts',
        'examples-application': 'proseExamplesApplication',
        'key-takeaways':        'proseKeyTakeaways',
        'orientation':          'proseOverview',
        'foundations':          'proseKeyConcepts',
        'mechanism':            'proseHowItWorks',
        'in-practice':          'proseExamplesApplication',
        'boundaries':           'proseKeyTakeaways'
    };

    var _proseLabelResolver = null;

    /**
     * Register the label lookup this module uses. Called once by the player.
     * @param {Function} fn getLabel-compatible resolver.
     */
    function setLabelResolver(fn) {
        _proseLabelResolver = (typeof fn === 'function') ? fn : null;
    }

    // =======================================================================
    // v15.1.5: PRONUNCIATION LIST
    //
    // A site admin lists words the voice reads wrongly and how they should sound -
    // company names, product names, acronyms, place names. The respelling replaces the
    // word in the NARRATION ONLY, on its way to Chirp 3 HD. Nothing on screen changes:
    // this runs inside buildVoiceoverText(), which builds the audio script and is never
    // used to render a card.
    //
    // Staleness comes free. voiceoverTextHash() is computed over the string this
    // function returns, and the player already compares that hash against the one
    // stored on each section (player5.js ~15064). Change the list and the hash changes,
    // so affected sections are flagged stale by the mechanism that already exists -
    // teachers get the usual "apply updates" prompt and choose when to spend credits.
    // No new staleness machinery, and no surprise re-synthesis.
    //
    // SUBSTITUTION SAFETY. generator.js's BANNED_PHRASE_RULES is the cautionary tale:
    // blanket replacements produced "so you accuracy" and turned landscape painting into
    // environment painting, and the corruption ran through every card before anyone
    // noticed. So:
    //   - ONE pass over one combined pattern, longest term first. Replacing each term in
    //     its own pass looks equivalent and is not: with "New South Wales=New South Wales"
    //     and "Wales=Wayls" both listed, the second pass re-reads what the first produced
    //     and gives "New South Wayls". A single pass consumes each match and moves past it.
    //   - whole words only - "AI" must never rewrite the middle of "AIDS". The boundary is
    //     `(^|[^\w])` ... `(?!\w)` rather than \b, because \b needs a word character on the
    //     inside edge and a term like "C++" has none, so \b would never fire for it.
    //     Written without lookbehind, which older Safari does not support.
    //   - the term is escaped, so a list entry containing . or ( or + is a literal
    //   - the respelling is used exactly as the admin typed it. An earlier version
    //     preserved the capitalisation of the matched word, which turned every acronym
    //     into Title Case ("SWMS" -> "Swims"). It was also pointless: this string is read
    //     aloud by Chirp 3 HD and never displayed, and case does not change pronunciation.
    //   - a malformed line is skipped, never guessed at
    //   - the list applies ONLY to the language it was written for. An admin writes English
    //     respellings ("Moo-dul"); feeding those to a Japanese or French voice on an
    //     additional-language pack produces worse pronunciation than leaving the word alone,
    //     because the respelling is English phonetics. The base language is the site's
    //     configured voice language; the active language is set per pack as narration is
    //     built. Compared on the primary subtag, so en-AU and en-GB are the same language.
    var _pronunciations = [];
    var _pronRe = null;
    var _pronSay = null;
    var _pronBaseLang = '';
    var _pronActiveLang = '';

    /** Primary subtag: 'en-AU' -> 'en'. */
    function _primaryLang(code) {
        return String(code || '').trim().toLowerCase().split('-')[0];
    }

    /**
     * Set the language the narration currently being built is in.
     *
     * @param {String} lang BCP-47 code.
     */
    function setNarrationLanguage(lang) {
        _pronActiveLang = _primaryLang(lang);
    }

    /**
     * Set the site's pronunciation list. Called once at init from the page config.
     *
     * @param {Array|String} list Either [{term, say}] or raw "term=say" lines.
     */
    function setPronunciations(list, baseLanguage) {
        _pronBaseLang = _primaryLang(baseLanguage);
        // v15.1.5: a term this list must refuse. The list is site-wide and the substitution
        // is whole-word but otherwise unconstrained, so a single careless entry - "a=uh",
        // "is=izz" - rewrites narration on essentially every module on the site AND, because
        // staleness is the hash of the substituted script, flags every one of those sections
        // for regeneration at once. On a plugin that bills per AI call, one typo in an admin
        // textarea should not be able to do that. Single characters and the commonest
        // function words are therefore skipped: nobody needs to respell "the", and the cost
        // of being wrong here is asymmetric.
        var REFUSED = (
            'a an and are as at be but by for from had has have he her his i if in is it its '
            + 'me my no not of on or our she so that the their them then there these they this '
            + 'to too us was we were what when which who will with you your'
        ).split(' ');
        var entries = [];
        var seen = {};
        var add = function(term, say) {
            term = String(term || '').trim();
            say = String(say || '').trim();
            if (!term || !say) { return; }
            if (term.length < 2) { return; }
            if (REFUSED.indexOf(term.toLowerCase()) !== -1) { return; }
            // A term listed twice in different cases (AI= and ai=) matched the same words but
            // silently resolved to whichever sorted last. First entry wins, deterministically.
            var key = term.toLowerCase();
            if (seen[key]) { return; }
            seen[key] = true;
            entries.push({term: term, say: say});
        };
        if (typeof list === 'string') {
            list.split(/\r?\n/).forEach(function(line) {
                if (!line || line.trim().charAt(0) === '#') { return; }
                var at = line.indexOf('=');
                if (at < 1) { return; }
                add(line.slice(0, at), line.slice(at + 1));
            });
        } else if (Array.isArray(list)) {
            list.forEach(function(e) { if (e) { add(e.term, e.say); } });
        }
        // Longest term first. JS alternation takes the FIRST branch that matches at a
        // position, so ordering the branches longest-first is what makes the longest term
        // win: "New South Wales" is tried, and matches, before "Wales" is reached.
        entries.sort(function(a, b) { return b.term.length - a.term.length; });
        _pronunciations = entries;
        _pronRe = null;
        _pronSay = null;
        if (!entries.length) { return; }
        // Object.create(null): a term that lowercases to "__proto__" would otherwise assign
        // nothing (silently) yet still resolve on lookup to Object.prototype, so the
        // `say === undefined` guard below would miss it and the narration would receive the
        // literal string "[object Object]". A prototype-less map cannot do that.
        _pronSay = Object.create(null);
        var alternatives = entries.map(function(e) {
            _pronSay[e.term.toLowerCase()] = e.say;
            return e.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        }).join('|');
        _pronRe = new RegExp('(^|[^\\w])(' + alternatives + ')(?!\\w)', 'gi');
    }

    /**
     * Apply the pronunciation list to a narration string.
     *
     * @param {String} text Narration text.
     * @return {String} The same text with listed terms respelled.
     */
    function applyPronunciations(text) {
        if (!_pronRe || !text) { return text; }
        // Skip additional-language packs. Only gate when BOTH languages are known - if the
        // caller never told us either, applying the list is the old, expected behaviour.
        if (_pronBaseLang && _pronActiveLang && _pronBaseLang !== _pronActiveLang) { return text; }
        // lastIndex is reset because the regex is /g and is reused across calls.
        _pronRe.lastIndex = 0;
        return String(text).replace(_pronRe, function(match, before, term) {
            var say = _pronSay[String(term).toLowerCase()];
            // `before` is the boundary character the pattern had to consume (there is no
            // lookbehind here), so it is put back untouched.
            return (say === undefined) ? match : before + say;
        });
    }

    // v13.94.3: the resolver was introduced for prose headings only, but the SAME
    // English literals were being pushed into the narration stream from a dozen other
    // places in buildVoiceoverText() - card headings, sub-headings, the "Now, complete
    // the activity below." CTA, the Key Terms / Key Takeaway / Pro Tip prefixes. Those
    // strings are sent to Chirp 3 HD and baked into the audio file, so a Japanese module
    // had an English phrase read mid-sentence in a Japanese voice. One resolver now
    // serves all of them. The old name is kept as a working alias because player5.js
    // still calls it by that name at init.
    var setProseHeadingResolver = setLabelResolver;

    /**
     * Translated label with an English fallback.
     *
     * The fallback is REACHABLE here, unlike the equivalent in cc-card-slots.js: the
     * resolver is null until the player registers one, and buildVoiceoverText() is also
     * called from build-time paths that never init the player at all.
     *
     * @param {String} key      Label key.
     * @param {String} fallback English text to use when no resolver is registered.
     * @return {String} The label.
     */
    function _lbl(key, fallback) {
        if (key && _proseLabelResolver) {
            try {
                var v = _proseLabelResolver(key);
                // getLabel() returns the key itself when the key is undefined, which is
                // NOT a usable narration string - a TTS engine would read "keyTakeaway"
                // out loud. Treat a value identical to the key as a miss.
                if (v && typeof v === 'string' && v !== key) { return v; }
            } catch (e) {
                // FIX-CC-ESLINT-NO-CONSOLE (v13.95.4): this called console.warn directly, which
                // is a no-console error under the plugin's ESLint config and would fail
                // moodle-plugin-ci. createLogger() above is documented as the plugin's single
                // sanctioned console boundary - "disabled here and nowhere else" - so this is
                // routed through it rather than earning a second exemption.
                createLogger(false).warn('label resolver failed for ' + key + ': ' +
                    (e && e.message ? e.message : e));
            }
        }
        return fallback;
    }

    /**
     * Translated label with {placeholder} substitution.
     *
     * v13.94.3: 'X means Y' and 'You are X' are sentence splices, not concatenations of
     * a label and a value. Translating the fragment ' means ' on its own is meaningless
     * in a language that puts the copula last, so the whole sentence is one key and the
     * term/definition are substituted into it.
     *
     * @param {String} key      Label key holding {placeholders}.
     * @param {String} fallback English pattern.
     * @param {Object} params   Placeholder values.
     * @return {String} The formatted phrase.
     */
    function _lblf(key, fallback, params) {
        var s = _lbl(key, fallback);
        Object.keys(params || {}).forEach(function(p) {
            s = s.split('{' + p + '}').join(params[p]);
        });
        return s;
    }

    /**
     * v13.94.6: narrate the "What the law says" panel.
     *
     * generator.js builds card.legalLink from the card's heading, keyInfo and
     * summaryLine, and cc-card-slots.js renders legislationName, legalObligation and
     * scenarioConnection in a prominent panel under the concept insights. NONE of it
     * was narrated: the concept-explainer branch below read conceptInsights[] and
     * stopped. On VET and Workplace that panel IS the compliance payload of the route -
     * the learner saw the legislation and the obligation on screen and heard nothing
     * about it. Led by the panel's own label so the audio names what it is naming on
     * screen, and using the same labelKey the renderer uses, because PD carries
     * 'whatThePrincipleRequires' there rather than 'whatTheLawSays'.
     *
     * @param {Array}  arr  The parts array being assembled for this card.
     * @param {Object} card The card carrying legalLink.
     * @return {void}
     */
    function _pushLegalLinkFields(arr, card) {
        var ll = card && card.legalLink;
        if (!ll || !ll.legislationName) { return; }
        var key = ll.labelKey || 'whatTheLawSays';
        var fallback = (key === 'whatThePrincipleRequires')
            ? 'What the principle requires'
            : 'What the law says';
        arr.push(_lbl(key, fallback) + '. ' + _fg(ll.legislationName));
        if (ll.legalObligation) { arr.push(_fg(ll.legalObligation)); }
        if (ll.scenarioConnection) { arr.push(_fg(ll.scenarioConnection)); }
    }

    /**
     * v13.94.6: append the card-6 call to action exactly once.
     *
     * The prompts REQUIRE card 6's voiceoverText to end with "Now, complete the
     * activity below." (prompts.js lines 356/456/512/1356/1441/1484/1807), and both
     * call sites below then appended the label again - so the learner heard the
     * sentence twice, back to back, at the end of every competency-summary card whose
     * authored script was used. Strip a trailing occurrence from the last part before
     * appending. The comparison is against the RESOLVED label as well as the English
     * one: a translated module's script ends with the translated sentence, and an
     * English-only check would leave that doubled too.
     *
     * @param {Array} arr The parts array being assembled for this card.
     * @return {void}
     */
    function _pushActivityCta(arr) {
        var cta = _lbl('nowCompleteActivityBelow', 'Now, complete the activity below.');
        var variants = [cta];
        if (variants.indexOf('Now, complete the activity below.') < 0) {
            variants.push('Now, complete the activity below.');
        }
        if (arr.length) {
            var last = String(arr[arr.length - 1]);
            variants.forEach(function(v) {
                var core = v.replace(/[\s.!?。！？]+$/, '');
                if (!core) { return; }
                var esc = core.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                last = last.replace(
                    new RegExp('[\\s.!?。！？]*' + esc + '[\\s.!?。！？]*$', 'i'), '');
            });
            last = last.replace(/\s+$/, '');
            if (last) { arr[arr.length - 1] = last; } else { arr.pop(); }
        }
        arr.push(cta);
    }

    /**
     * Translated heading for a prose card type, falling back to English.
     * @param {String} cardType Prose card type.
     * @return {String} Heading text, or '' when the type has none.
     */
    function proseHeadingFor(cardType) {
        // v13.94.3: folded into the shared _lbl() helper - same behaviour, one code path.
        return _lbl(PROSE_HEADING_LABEL_KEYS[cardType], PROSE_HEADINGS[cardType] || '');
    }

    /**
     * Narration segments for one prose card: the fixed heading, then each paragraph.
     *
     * @param {Object} card      A prose card.
     * @param {Number} cardIndex Its index among the section's prose cards.
     * @return {Array} Segments of { cardIndex, cardType, kind, paraIndex, text }.
     */
    function proseCardSegments(card, cardIndex) {
        var segs = [];
        var paras = proseParagraphs(card);
        // v13.94.6: a prose card with no paragraphs was still narrated as a bare
        // heading - the voice announced "Key Concepts." and moved on - while the
        // renderer showed the noContentYet message in its place. Announcing a heading
        // over an empty card tells the learner nothing and hides the fault. The card
        // now contributes no segment at all, which is also correct for the timing map:
        // revealProseCard() reveals every card up to the one being narrated, so the
        // empty card still appears, and its own Next Card button still works.
        if (!paras.length) { return segs; }
        // v15.4.10: a 'subtopic' card is CONTENT-DRIVEN - it carries its own heading, which
        // the model wrote, rather than filling one of the four fixed slots. Reading it out
        // of PROSE_HEADINGS would speak an empty string; reading the card's own title is
        // what the renderer displays, and narration must match the screen. Mirrors the
        // `isSubtopic ? section.title : <slot label>` branch in cc-card-slots.js
        // renderProseSection().
        var heading = (card.cardType === 'subtopic')
            ? String((card.title || card.heading || '')).trim()
            : proseHeadingFor(card.cardType);
        if (heading) {
            segs.push({ cardIndex: cardIndex, cardType: card.cardType, kind: 'heading', paraIndex: -1, text: heading });
        }
        paras.forEach(function(p, i) {
            segs.push({ cardIndex: cardIndex, cardType: card.cardType, kind: 'para', paraIndex: i, text: p });
        });
        return segs;
    }

    /**
     * Card-level narration segments for ANY route.
     *
     * v13.92: the Topics-and-Text card reveal and paragraph highlight proved out on prose
     * cards; this is the same idea generalised so every route can show WHICH CARD is being
     * narrated. It is deliberately card-level only. The other routes narrate structural
     * sub-elements (scene parts, insights, steps, mistake rows), and highlighting those
     * would mean timing four-to-eight-word fragments off a proportional split - visibly
     * loose, and wrong outright on the cards where an authored voiceoverText is narrated
     * instead of the structural fields. A card is 60-110 words, which the split handles
     * well.
     *
     * The segments come from buildVoiceoverText()'s own traversal, so the audio script is
     * unchanged - no regeneration, no schema bump. That is asserted rather than assumed:
     * if the out-param ever altered the text, this returns nothing and the highlight
     * simply does not run, rather than running out of step with the audio.
     *
     * @param {Object} section  A manifest section.
     * @param {Object} manifest The manifest.
     * @return {Array} [{ cardIndex, text, words }] in spoken order; empty when unavailable.
     */
    function buildCardVoiceoverSegments(section, manifest) {
        if (!section) { return []; }
        var ranges = [];
        var withOut = buildVoiceoverText(section, manifest, ranges);
        if (!withOut || !ranges.length) { return []; }
        if (withOut !== buildVoiceoverText(section, manifest)) { return []; }

        var segs = [];
        ranges.forEach(function(r) {
            var text = r.text || '';
            var words = text.split(/\s+/).filter(Boolean).length;
            // A card that contributed no narration - decision-point always, and any card
            // whose fields were all empty - gets no segment. It is never highlighted, which
            // is correct: nothing is being said about it.
            if (!words) { return; }
            segs.push({ cardIndex: r.cardIndex, text: text, words: words });
        });
        return segs;
    }

    /**
     * v15.4.0: ONE NARRATION SCRIPT PER CARD, with the hash that identifies it.
     *
     * This is the read side of per-card audio, and it is deliberately built on top of
     * buildCardVoiceoverSegments rather than beside it. That function's whole design is
     * that the segment map and the narration come from ONE traversal of the section - it
     * asserts as much before returning - so deriving the per-card scripts from it means
     * the audio a card is given and the text the player checks it against cannot come
     * apart. A second traversal written "just for the audio" is how they would.
     *
     * The hash is what makes a clip disposable. A teacher edits card 3; the script for
     * card 3 changes; its hash no longer matches the one stored beside its clip, so that
     * ONE clip is regenerated. Before this, editing any card invalidated the whole
     * section's audio and every card was re-synthesised and re-billed.
     *
     * A card that contributes no narration - decision-point always, and any card whose
     * fields are empty - gets no entry. There is nothing to say about it, so there is
     * nothing to synthesise, and it must not appear as a card awaiting audio forever.
     *
     * @param {Object} section  A manifest section.
     * @param {Object} manifest The manifest, for the contrast labels.
     * @return {Array} [{cardIndex, text, words, hash}] in spoken order.
     */
    function cardNarrationParts(section, manifest) {
        var segs = buildCardVoiceoverSegments(section, manifest) || [];
        return segs.map(function(seg) {
            return {
                cardIndex: seg.cardIndex,
                text: seg.text,
                words: seg.words,
                hash: voiceoverTextHash(seg.text)
            };
        });
    }

    /**
     * v15.4.0: is this card's stored clip still the right clip?
     *
     * The same three-part test the section-level playback has used since v11.02 - schema
     * version, a URL that is really there, and a text hash that still matches - applied
     * one card at a time. Anything unstamped is treated as stale rather than trusted: an
     * unstamped entry predates the fix that added the stamp, and cannot be vouched for.
     *
     * @param {Object} card The card.
     * @param {String} hash The hash of the script the card would be given today.
     * @return {Boolean} True when the stored clip can be played as-is.
     */
    function cardVoiceoverIsFresh(card, hash) {
        if (!card || !hash) { return false; }
        if (card.voiceoverSchemaVersion !== VOICEOVER_SCHEMA_VERSION) { return false; }
        var url = card.voiceoverUrl;
        if (typeof url !== 'string' || !url) { return false; }
        if (url !== 'pregenerated' && url.indexOf('http') !== 0 && url.indexOf('data:') !== 0) {
            return false;
        }
        return card.voiceoverTextHash === hash;
    }

    /**
     * The whole section's narration, segment by segment, in spoken order.
     *
     * The player divides the audio duration across these segments in proportion to
     * their word counts to know which card to reveal and which paragraph to lift.
     *
     * @param {Object} section A manifest section.
     * @return {Array} Ordered segments.
     */
    function buildProseVoiceoverSegments(section) {
        if (!isProseSection(section)) { return []; }
        var segs = [];
        var proseIdx = 0;
        (section.cards || []).forEach(function(card) {
            if (!card || PROSE_CARD_TYPES.indexOf(card.cardType) < 0) { return; }
            segs = segs.concat(proseCardSegments(card, proseIdx));
            proseIdx++;
        });
        return segs;
    }

    /**
     * v13.94.6: the SECTION-level display fields - Key Terms, the four accent cards and
     * the workplace scenario block.
     *
     * These were narrated ONLY from inside the `else` of "does this section have
     * cards?", i.e. only on legacy sections that have no cards[] at all. But
     * generator.js copies terminology, keyTakeaway, proTip, keyInfo and expertInsight
     * from the first card up onto EVERY card-based section it builds (see the return
     * of the section assembler), and player5.js renders the Key Terms list and
     * renderAccentCards() unconditionally on every learning slide. So on every VET,
     * Workplace, PD and University section the learner saw a green Key Takeaway card,
     * an amber Pro Tip, a blue Key Information card, a purple Expert Insight and the
     * Key Terms list, and heard none of them.
     *
     * @param {Array}  parts   The narration parts array.
     * @param {Object} section The section.
     * @return {void}
     */
    function _pushSectionLevelFields(parts, section) {
        var terms = section.terminology || [];
        if (terms.length) {
            var voTermParts = [];
            terms.forEach(function(term) {
                var name = (term.term || '').trim();
                var def = (term.definition || '').trim();
                // v13.94.3: ' means ' was spliced between two translated
                // strings, producing a half-English sentence in the audio. The
                // whole sentence is one key so a language that orders the
                // copula differently can express it correctly.
                if (name && def) {
                    voTermParts.push(_lblf('termMeansDefinition', '{term} means {definition}',
                        {term: name, definition: def}));
                }
            });
            // v13.94.3: spoken prefix, was English-only. keyTerms already exists.
            if (voTermParts.length) parts.push(_lbl('keyTerms', 'Key Terms') + '. ' + voTermParts.join('. '));
        }
        // v16.0.13: the Key Takeaway, Pro Tip, Key Information and Expert Insight cards are no
        // longer shown to learners (they took 80 to 124 px on every slide), so they are no longer
        // spoken either. The text stays in the saved course and in the teacher editor. Audio made
        // before this release still contains them until a teacher opens the course and the
        // voiceover is regenerated.
        if (section.scenario) {
            var scenario = section.scenario;
            var scenTitle = scenario.title || scenario.scenarioTitle;
            if (scenTitle) parts.push(_fg(scenTitle));
            // v13.94.3: English fallback title spoken aloud; workplaceScenario
            // already existed in translations.js and was unused here.
            else parts.push(_lbl('workplaceScenario', 'Workplace Scenario'));
            if (scenario.role) {
                var roleText = _fg(scenario.role);
                // v13.94.3: 'You are ' + role is a sentence splice, so it is a
                // whole parameterised phrase rather than a translated prefix
                // concatenated onto a translated noun. The startsWith() guard
                // stays English-only on purpose: it only exists to stop the
                // English prompt output "You are a supervisor..." being doubled,
                // and a translated role never matches it anyway.
                if (!roleText.toLowerCase().startsWith('you are')) {
                    roleText = _lblf('youAreRole', 'You are {role}', {role: roleText});
                }
                parts.push(roleText);
            }
            if (scenario.context) parts.push(_fg(scenario.context));
            if (scenario.complication) parts.push(_fg(scenario.complication));
        }
    }

    /**
     * v15.4.0: the finishing pass applied to a narration script before it is spoken.
     *
     * Extracted so that the whole-section script and every per-card range get byte-for-byte
     * the same treatment. They did not before: the ranges were only ever word-counted, so
     * skipping this was invisible. Per-card audio makes each range its own TTS request, and
     * an artefact left in one is an artefact a learner hears.
     *
     * @param {String} text Joined narration parts.
     * @return {String} The script as it should be spoken.
     */
    function _finishNarration(text) {
        var out = String(text || '');
        out = out.replace(/\.\. /g, '. ').replace(/\.\.$/g, '.');
        // v12.57 FIX-VO-SYMBOLS: strip any residual markdown horizontal rules that
        // survived field extraction (e.g. came through card.voiceoverText verbatim).
        out = out.replace(/-{3,}/g, '').replace(/\*{3,}/g, '').replace(/#{1,6}\s*/g, '');
        out = out.replace(/\s{2,}/g, ' ');
        return out;
    }

    function buildVoiceoverText(section, manifest, cardRangesOut) {
        var parts = [];
        // v13.92: optional out-param. When an array is passed, this records
        // { cardIndex, text } for each card - the narration that card contributed.
        // It is written as a SIDE EFFECT of the one function that builds the audio
        // script, which is the whole point: the segment map and the narration cannot
        // drift apart, because there is only one traversal. Nothing about the returned
        // text changes when the out-param is present - buildCardVoiceoverSegments()
        // asserts exactly that.
        var _ranges = Array.isArray(cardRangesOut) ? cardRangesOut : null;

        // -- TITLE PREFIX --------------------------------------------------
        // v11.36 FIX-VO-NUMBERING: Removed automatic "X.Y: " slide-number prefix.
        // Tester bug: VoiceOver was prepending "1.1" to every topic name even
        // when the title contained no such number. Expected: title announced
        // exactly as written, with no auto-generated numbering.
        // v13.36 FIX-CC-TITLE-VO: Section title removed from TTS voiceover script.
        // The title is already displayed visually in the slide header; reading it
        // aloud was redundant and reported as undesirable ("male voice reads section
        // title before content"). Commented out rather than deleted for reference.
        // if (section.title) {
        //     var _voTitleClean = section.title.replace(/^\d+\.\d+[.\s:]+/, '');
        //     parts.push(_fg(_voTitleClean) + '.');
        // }

        // -- CARD-BASED SECTIONS -------------------------------------------
        if (section.cardType && !(section.cards && section.cards.length > 0)) {
            // Single-card legacy section (promoted cardType, no cards[])
            var _singleStart = parts.length;
            var hasVoiceoverScript = false;
            if (section.voiceoverText) {
                parts.push(_fg(section.voiceoverText));
                hasVoiceoverScript = true;
            }
            if (!hasVoiceoverScript) {
                // v13.36 FIX-CC-TITLE-VO: skipTitle=true suppresses section title
                // in voiceover output (title was removed from the push above).
                _pushLegacyCardFields(parts, section, true);
            }
            if (_ranges) { _ranges.push({ cardIndex: 0, text: parts.slice(_singleStart).join('. ') }); }
        } else {
            if (section.cards && section.cards.length > 0) {
                // Multi-card (route-card) section
                var _vo7CardTypes = ['hook-scenario','concept-explainer','mental-model',
                    'applied-scenario','mistakes','competency-summary','decision-point',
                    'concept-anchor','theoretical-framework','analytical-lens',
                    'ethics-considerations','case-study-1','case-study-2'];
                var _voFirstCard = section.cards[0];
                var _voIs7CardSection = _voFirstCard && _vo7CardTypes.indexOf(_voFirstCard.cardType) >= 0;
                var _voCards = section.cards;
                var _voIsProse = isProseSection(section);
                if (!_voIs7CardSection && !_voIsProse && section.voiceoverText && section.voiceoverText.trim()) {
                    var _promotedStart = parts.length;
                    parts.push(_fg(section.voiceoverText));
                    _voCards = section.cards.slice(1);
                    // The promoted section.voiceoverText stands IN PLACE OF card 0 - which
                    // is exactly why card 0 is sliced off the loop below. It is card 0's
                    // narration, so it gets card 0's segment; without this the first card
                    // is never highlighted while its own script is being read.
                    if (_ranges) {
                        _ranges.push({ cardIndex: 0, text: parts.slice(_promotedStart).join('. ') });
                    }
                }
                var _voEmitCard = function(card) {
                    if (!card) return;
                    // v13.92: Topics-and-Text - read the visible prose verbatim, heading
                    // first, so the audio timeline maps one-to-one onto what is on screen.
                    if (PROSE_CARD_TYPES.indexOf(card.cardType) >= 0) {
                        proseCardSegments(card, 0).forEach(function(seg) {
                            parts.push(_fg(seg.text));
                        });
                        return;
                    }
                    var _7CARD_TYPES = ['hook-scenario','concept-explainer','mental-model',
                        'applied-scenario','mistakes','competency-summary','decision-point'];
                    if (_7CARD_TYPES.indexOf(card.cardType) >= 0) {
                        // -- 7-CARD TYPE HANDLING --------------------------
                        // v13.94.3: these seven were hard-coded English literals pushed
                        // straight into the TTS script, so every 7-card slide in a
                        // non-English module opened with an English phrase spoken in the
                        // target-language voice. They are the same seven headings the
                        // flow badge renders in cc-card-slots.js and now share its keys.
                        var _7CARD_HEADINGS = {
                            'hook-scenario':     ['sceneSetting',            'Scene Setting'],
                            'concept-explainer': ['whatThisMeans',           'What This Means'],
                            'mental-model':      ['howToHandleIt',           'How to Handle It'],
                            'applied-scenario':  ['onTheJob',                'On the Job'],
                            'mistakes':          ['watchOutFor',             'Watch Out For'],
                            'competency-summary':['youAreReadyWhenYouCan',   'You Are Ready When You Can'],
                            'decision-point':    ['yourDecision',            'Your Decision']
                        };
                        // v15.4.6: Policy speaks its OWN headings, the same six the card
                        // renderer now shows. The comment above records that these keys
                        // are deliberately shared with the flow badge in cc-card-slots.js
                        // - which is precisely why this table had to move when that one
                        // did. Left alone, the badge would read "Scope & Purpose" while
                        // the voice said "Scene Setting" over the same card: the two
                        // halves of one contract, one of them moved. Every other route
                        // falls through to the table above, unchanged.
                        var _POLICY_HEADINGS = {
                            'hook-scenario':     ['policyCardScope',       'Scope & Purpose'],
                            'concept-explainer': ['policyCardSays',        'What the Policy Says'],
                            'mental-model':      ['policyCardDo',          'What You Must Do'],
                            'mistakes':          ['policyCardMisreadings', 'Common Misreadings'],
                            'competency-summary':['policyCardGlance',      'Compliance at a Glance'],
                            'decision-point':    ['policyCardCheck',       'Check Your Understanding']
                        };
                        var _voRoute = String((manifest && (manifest.mode || manifest.routeMode))
                            || (section && section.routeMode) || '').trim();
                        var _7parts = [];
                        var _7head = (_voRoute === 'policy' && _POLICY_HEADINGS[card.cardType])
                            || _7CARD_HEADINGS[card.cardType];
                        var _7headLabel = _7head ? _lbl(_7head[0], _7head[1]) : '';
                        var _7headText = '';
                        if (_7headLabel) {
                            // v12.28 FIX-CC-VO-HEADINGS: Use card.heading when present
                            // (7-card VET content stores the teacher-authored per-card
                            // heading in card.heading, not card.title). Previously only
                            // card.title was checked so cards whose heading was stored in
                            // card.heading produced no voiced heading text.
                            var _cardHeading = card.heading || card.title || '';
                            // v13.94.3: the dupe check now compares against BOTH the
                            // resolved label and the English one. Stripping non-Latin
                            // characters reduces a translated label to '', which would
                            // have matched any heading that is also non-Latin - every
                            // heading in a Japanese module - and silently dropped it.
                            var _norm = function(s) { return (s || '').replace(/[^a-zA-Z]/g, '').toLowerCase(); };
                            var _titleNorm = _norm(_cardHeading);
                            var _titleIsDupe = (_titleNorm !== '' &&
                                    (_titleNorm === _norm(_7headLabel) || _titleNorm === _norm(_7head && _7head[1])))
                                || _cardHeading === _7headLabel
                                || _titleNorm === 'youhavethisskillwhenyoucan';
                            // v16.3.85 FIX-VO-SCENE-SETTING-PREFIX (bible, Jamie 25 Dec 2026):
                            // this used to speak "Scene Setting: <the title>." - the flow
                            // badge's own on-screen label glued onto the card's title - so the
                            // very first thing a learner heard on a hook-scenario card was two
                            // things, not one: the label, then the title. Jamie wants only the
                            // title read out. The label still renders visually as the on-screen
                            // flow badge (cc-card-slots.js); it is just never spoken. When there
                            // is no heading at all, falling back to the label is still better
                            // than silence, so that case is unchanged.
                            _7headText = (_cardHeading && !_titleIsDupe) ? _fg(_cardHeading) : _7headLabel;
                            _7parts.push(_7headText + '.');
                        }
                        // v12.25: Explicit voiceover script takes priority over structural
                        // field extraction. When a teacher types a custom narration in the
                        // Edit Slide modal's "Voiceover Script" field, that script is used
                        // directly for TTS instead of being re-derived from sceneParts /
                        // conceptInsights / steps etc. This also ensures the hash check in
                        // saveSlideEdit detects the change and triggers auto-regen.
                        // v12.30 FIX (BUG-VO-COMPETENCY-HEADING): Skip early-return for
                        // competency-summary when goodItems or badItems are populated.
                        // AI-generated voiceoverText for this card type often uses ad-hoc
                        // phrases like "Watch out for" instead of the canonical sub-headings
                        // "What good looks like" and "What to avoid". The structured
                        // goodItems/badItems branch (below) always voices the correct
                        // sub-headings. When neither goodItems nor badItems exist the
                        // fallback inside competency-summary still uses voiceoverText.
                        // v13.94.6: _compGoodItems mirrors renderCompetencySummary()
                        // exactly - when goodItems AND badItems are both empty the
                        // renderer promotes items[] (or standardItems[]) into the
                        // visible checklist, and the narrator never read either, so a
                        // legacy card-6 showed five criteria on screen and narrated a
                        // summary that mentioned none of them. Computed before
                        // _skipForCompetency so the promoted list also suppresses the
                        // voiceoverText early-return, for the same reason v12.30 made
                        // goodItems/badItems suppress it: the structured branch voices
                        // the checklist the learner is actually looking at.
                        var _compGoodItems = [];
                        if (card.cardType === 'competency-summary') {
                            if (card.goodItems && card.goodItems.length) {
                                _compGoodItems = card.goodItems;
                            } else if (!(card.badItems && card.badItems.length)) {
                                _compGoodItems = card.items || card.standardItems || [];
                            }
                        }
                        var _skipForCompetency = (card.cardType === 'competency-summary' &&
                            (_compGoodItems.length ||
                             (card.badItems  && card.badItems.length)));
                        // v13.41 FIX-VO-VERBATIM: When structural content fields exist
                        // (sceneParts, conceptInsights, steps, items), skip the voiceoverText
                        // early-return so the verbatim structural content is always read aloud.
                        // voiceoverText is often an AI-generated summary; structural fields hold
                        // the exact displayed text. Only fall back to voiceoverText when no
                        // structural fields are populated.
                        var _hasStructuralContent =
                            ((card.cardType === 'hook-scenario' || card.cardType === 'applied-scenario') &&
                             card.sceneParts && card.sceneParts.length > 0) ||
                            (card.cardType === 'concept-explainer' &&
                             card.conceptInsights && card.conceptInsights.length > 0) ||
                            (card.cardType === 'mental-model' &&
                             card.steps && card.steps.length > 0) ||
                            (card.cardType === 'mistakes' &&
                             card.items && card.items.length > 0);
                        if (card.cardType !== 'decision-point' && card.voiceoverText && card.voiceoverText.trim() && !_skipForCompetency && !_hasStructuralContent) {
                            _7parts.push(_fg(card.voiceoverText.trim()));
                            // v13.94.6: the authored script for this card is REQUIRED by
                            // the prompt to end with the CTA, and this pushed it again -
                            // "Now, complete the activity below. Now, complete the
                            // activity below." Deduped in _pushActivityCta().
                            if (card.cardType === 'competency-summary') {
                                _pushActivityCta(_7parts);
                            }
                            // v13.94.6: the legal-link panel renders on concept-explainer
                            // regardless of which narration path is taken, so it has to be
                            // narrated on this path too - see _pushLegalLinkFields().
                            if (card.cardType === 'concept-explainer') {
                                _pushLegalLinkFields(_7parts, card);
                            }
                            if (_7parts.length) parts.push(_7parts.join('. '));
                            return;
                        }
                        if (card.cardType === 'decision-point') {
                            _7parts = [];
                        } else {
                            if (card.cardType === 'hook-scenario' || card.cardType === 'applied-scenario') {
                                if (card.sceneParts && card.sceneParts.length) {
                                    card.sceneParts.forEach(function(part) {
                                        if (part.title) _7parts.push(_fg(part.title));
                                        // v13.94.6: the renderer resolves a scene part's
                                        // body through six aliases and this read three, so
                                        // a part carrying detail/body/narrative rendered on
                                        // screen and was skipped by the narrator entirely -
                                        // a silent panel in the middle of the scene. Chain
                                        // copied verbatim from renderHookScenario() /
                                        // renderAppliedScenario() in cc-card-slots.js.
                                        var pText = part.text || part.content || part.description ||
                                            part.detail || part.body || part.narrative || '';
                                        if (pText) _7parts.push(_fg(pText));
                                    });
                                    if (card.highlightText) _7parts.push(_fg(card.highlightText));
                                } else {
                                    var _hookFallback = card.content || card.bodyText || card.description || '';
                                    if (_hookFallback.trim()) _7parts.push(_fg(_hookFallback));
                                    if (card.highlightText) _7parts.push(_fg(card.highlightText));
                                }
                            } else if (card.cardType === 'concept-explainer') {
                                if (card.conceptInsights && card.conceptInsights.length) {
                                    card.conceptInsights.forEach(function(insight) {
                                        if (insight.title) _7parts.push(_fg(insight.title));
                                        var iText = insight.text || insight.content || insight.description || '';
                                        if (iText) _7parts.push(_fg(iText));
                                    });
                                }
                                if (!(card.conceptInsights && card.conceptInsights.length)) {
                                    var _ciFallback = card.content || card.bodyText || card.description || '';
                                    if (_ciFallback.trim()) _7parts.push(_fg(_ciFallback));
                                }
                                // v13.94.6: narrated after the insights because that is
                                // where the panel sits on screen - see
                                // _pushLegalLinkFields() for what was silent and why.
                                _pushLegalLinkFields(_7parts, card);
                            } else if (card.cardType === 'mental-model') {
                                if (card.steps && card.steps.length) {
                                    card.steps.forEach(function(s) {
                                        var _mmStep = s.step || s.action || s.title || '';
                                        if (_mmStep)  _7parts.push(_fg(_mmStep));
                                        // v13.94.6: renderMentalModel() resolves the step
                                        // body as detail||description||explanation; this
                                        // read s.detail alone, so a step whose body arrived
                                        // as description or explanation was displayed and
                                        // never spoken. generator.js normalises the three
                                        // into detail, but only on cards it generated -
                                        // hand-edited and imported cards keep the alias.
                                        var _mmDetail = s.detail || s.description || s.explanation || '';
                                        if (_mmDetail) _7parts.push(_fg(_mmDetail));
                                    });
                                }
                            } else if (card.cardType === 'mistakes') {
                                if (card.items && card.items.length) {
                                    card.items.forEach(function(item) {
                                        if (typeof item === 'string') { _7parts.push(_fg(item)); }
                                        else {
                                            // v13.94.6: renderMistakesCard() takes
                                            // mistake||error||pitfall; this took mistake
                                            // alone, so a mistakes card built from an
                                            // errorItems-shaped or pitfallItems-shaped list
                                            // rendered its rows and narrated only the
                                            // consequences - the "Result" halves, with no
                                            // mistake in front of them.
                                            var _msText = item.mistake || item.error || item.pitfall || '';
                                            if (_msText)          _7parts.push(_fg(_msText));
                                            if (item.consequence) _7parts.push(_fg(item.consequence));
                                        }
                                    });
                                }
                            } else if (card.cardType === 'competency-summary') {
                                // v13.94.6: _compGoodItems, not card.goodItems - the
                                // renderer's items[]/standardItems[] promotion is now
                                // mirrored here. See where it is computed above.
                                if (_compGoodItems.length) {
                                    // v13.94.3: spoken sub-heading, was English-only. Same
                                    // key as the rendered column header in cc-card-slots.js.
                                    _7parts.push(_lbl('whatGoodLooksLike', 'What Good Looks Like') + '.');
                                    _compGoodItems.forEach(function(gi) {
                                        // v13.94.6: the renderer reads text||behaviour||
                                        // criterion; reading text alone narrated an empty
                                        // string for every promoted legacy item that used
                                        // one of the other two names.
                                        if (typeof gi === 'string') { _7parts.push(_fg(gi)); return; }
                                        // v13.95.8: goodItems now carry a benefit, the
                                        // mirror of the consequence on badItems below.
                                        // Narrating text alone would have made narration
                                        // LESS symmetric than the page, not more.
                                        var _giLine = _fg(gi.text || gi.behaviour || gi.criterion || '');
                                        if (gi.benefit) { _giLine += '. ' + _fg(gi.benefit); }
                                        _7parts.push(_giLine);
                                    });
                                }
                                if (card.badItems && card.badItems.length) {
                                    // v13.94.3: spoken sub-heading, was English-only.
                                    _7parts.push(_lbl('whatToAvoid', 'What to Avoid') + '.');
                                    card.badItems.forEach(function(bi) {
                                        if (typeof bi === 'string') { _7parts.push(_fg(bi)); return; }
                                        // v13.94.6: the prompt asks for a 10+ word
                                        // consequence on every bad item, the normaliser
                                        // keeps it and renderCompetencySummary() prints it
                                        // under the item - but narration pushed bi.text and
                                        // dropped it, so the half that explains why the
                                        // mistake matters was generated, billed, displayed
                                        // and never spoken. Same shape as
                                        // patchMissingCardVoiceoverTexts() in player5.js.
                                        var _biLine = _fg(bi.text || '');
                                        if (bi.consequence) { _biLine += '. ' + _fg(bi.consequence); }
                                        _7parts.push(_biLine);
                                    });
                                }
                                // v12.22 FIX BUG-VO-COMPETENCY-FALLBACK: When goodItems and badItems
                                // are both absent (common in PD courses where voiceoverText is the
                                // primary narration source), use card.voiceoverText before the CTA.
                                // Previously "Now, complete..." was pushed unconditionally BEFORE the
                                // outer _7parts.length <= 1 check, making length = 2 and bypassing
                                // the voiceoverText fallback  -  card 6 produced only the heading + CTA
                                // (~3s audio) instead of full competency-summary narration, causing
                                // the voiceover to appear to stop at card 4-5 for PD/non-VET content.
                                if (_7parts.length <= 1 && card.voiceoverText && card.voiceoverText.trim()) {
                                    _7parts.push(_fg(card.voiceoverText));
                                }
                                // v13.94.6: second doubling site - the voiceoverText
                                // fallback directly above ends with the CTA by prompt
                                // contract, and this appended it again.
                                _pushActivityCta(_7parts);
                            }
                            if (_7parts.length <= 1 && card.cardType !== 'decision-point') {
                                var _7ultimateFallback = (card.voiceoverText && card.voiceoverText.trim())
                                    ? card.voiceoverText
                                    : (card.description || card.bodyText || card.content || '');
                                if (_7ultimateFallback && _7ultimateFallback.trim()) {
                                    _7parts = (_7headText ? [_7headText + '.'] : []).concat([_fg(_7ultimateFallback)]);
                                }
                            }
                        }
                        if (_7parts.length) parts.push(_7parts.join('. '));
                        return;
                    }
                    // Legacy card field extraction (non-7-card types)
                    var cardParts = [];
                    _pushLegacyCardFields(cardParts, card);
                    if (cardParts.length === 0 && card.voiceoverText && card.voiceoverText.trim()) {
                        cardParts.push(_fg(card.voiceoverText));
                    }
                    if (cardParts.length) {
                        parts.push(cardParts.join('. '));
                    }
                };
                // The body above is untouched and keeps its early returns; this wrapper
                // brackets each call so the range is recorded on every path.
                //
                // NOTE the index: it is the index into section.cards, NOT into _voCards,
                // which may have had card 0 sliced off when section.voiceoverText was
                // promoted. The player maps these onto rendered cards by that index.
                var _voOffset = section.cards.length - _voCards.length;
                // v13.94.6: the section-level fields are narrated BEFORE the card loop,
                // not after it. The brief for this change asked for "after", but the
                // renderer settles it: player5.js renders the Introduction card, the
                // description, the requirements grid, the contrast columns, the Key
                // Terms list and renderAccentCards() and ONLY THEN iterates
                // section.cards. Speaking them after the cards would put the audio out
                // of step with the page in the other direction. See
                // _pushSectionLevelFields() for what was silent.
                //
                // They are emitted INSIDE the first card's bracket rather than before
                // the loop, so their words land in a _ranges entry. Every word of the
                // narration has to belong to some segment or buildCardVoiceoverSegments'
                // proportional split drifts - the highlight would run ahead of the audio
                // by exactly the length of the accent cards. The first card is the
                // nearest thing on screen to where these render.
                var _voSectionFieldsDone = false;
                _voCards.forEach(function(card, _vi) {
                    var _cardStart = parts.length;
                    if (!_voSectionFieldsDone) {
                        _pushSectionLevelFields(parts, section);
                        _voSectionFieldsDone = true;
                    }
                    _voEmitCard(card);
                    if (_ranges) {
                        _ranges.push({
                            cardIndex: _vi + _voOffset,
                            text: parts.slice(_cardStart).join('. ')
                        });
                    }
                });
                // A one-card section whose only card was consumed by the promoted
                // section.voiceoverText leaves the loop with nothing to hang these on.
                //
                // v15.4.2: "nothing to hang them on" used to mean they were pushed into the
                // script and into no range at all. Under whole-section audio that was
                // harmless - the words were in the file, only the highlight was off. Under
                // per-card audio a word outside every range is a word in no clip, so the
                // description, the requirements grid and the contrast columns of a
                // single-card section were simply never spoken. They belong to the one card
                // there is, so they are appended to its range.
                if (!_voSectionFieldsDone) {
                    var _sfStart = parts.length;
                    _pushSectionLevelFields(parts, section);
                    var _sfText = parts.slice(_sfStart).join('. ');
                    if (_ranges && _sfText) {
                        if (_ranges.length) {
                            var _sfLast = _ranges[_ranges.length - 1];
                            _sfLast.text = _sfLast.text ? (_sfLast.text + '. ' + _sfText) : _sfText;
                        } else {
                            _ranges.push({ cardIndex: 0, text: _sfText });
                        }
                    }
                }
            } else {
                // Legacy section (no cards array)  -  simplified handling
                if (section.voiceoverText) {
                    parts.push(_fg(section.voiceoverText));
                } else {
                    if (section.description) {
                        var stripped = section.description.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
                        parts.push(_fg(stripped));
                    }
                    if (section.requirements && section.requirements.length) {
                        section.requirements.forEach(function(r) {
                            var t = typeof r === 'string' ? r : (r.text || r.requirement || '');
                            if (t) parts.push(_fg(t));
                        });
                    }
                    var positiveItems = section.positiveList || section.doList || [];
                    var negativeItems = section.negativeList || section.dontList || [];
                    if (positiveItems.length || negativeItems.length) {
                        var cType = sectionContrastType(section);
                        var cLabels = _CONTRAST_LABELS[cType] || _CONTRAST_LABELS['dos-donts'];
                        // v13.94.3: route the spoken contrast headings through the label
                        // bundle - see _CONTRAST_LABEL_KEYS.
                        var cKeys = _CONTRAST_LABEL_KEYS[cType] || _CONTRAST_LABEL_KEYS['dos-donts'];
                        if (positiveItems.length) {
                            parts.push(_lbl(cKeys.positive, cLabels.positive) + '. ' + positiveItems.map(function(item) { return _fg(item); }).join('. '));
                        }
                        if (negativeItems.length) {
                            parts.push(_lbl(cKeys.negative, cLabels.negative) + '. ' + negativeItems.map(function(item) { return _fg(item); }).join('. '));
                        }
                    }
                    // v13.94.6: body moved to _pushSectionLevelFields() so the card-based
                    // path can call it too. Behaviour on THIS path is unchanged, including
                    // the fact that it stays inside the no-voiceoverText else.
                    _pushSectionLevelFields(parts, section);
                }
            }
        }

        var text = _finishNarration(parts.join('. '));
        // v15.1.5: the pronunciation list is applied LAST, to the finished script, and to
        // every range entry with the same function.
        //
        // Both matter. _ranges carries {cardIndex, text} - text, not character offsets -
        // and buildCardVoiceoverSegments() turns each entry into a word count to drive
        // card highlighting during playback. Substituting the returned string but not the
        // ranges would leave the highlight counting words that are no longer spoken;
        // substituting both keeps them in step even when a respelling changes the word
        // count ("Moodle" -> "Moo dul"). And because the substitution is deterministic,
        // buildCardVoiceoverSegments()'s own `withOut !== buildVoiceoverText(...)`
        // assertion still holds - both calls apply the same list.
        text = applyPronunciations(text);
        if (_ranges) {
            // v15.4.0: each range gets the SAME finishing pass as the whole script, not
            // just the pronunciation list.
            //
            // Until per-card audio this did not matter much: the ranges only drove a word
            // count. Now each range IS a TTS request, so a range that skipped the ".."
            // collapse and the horizontal-rule strip would be SPOKEN with the artefacts
            // the section-level script had removed - the "dot" defect, one card at a time.
            _ranges.forEach(function(r) {
                if (r && typeof r.text === 'string') {
                    r.text = applyPronunciations(_finishNarration(r.text)).trim();
                }
            });
        }
        return text.trim();
    }

    // Shared helper  -  pushes all legacy/generic card display fields into parts[].
    // Used for both single-card (promoted cardType) and legacy multi-card sections.
    // skipTitle: when true, omit the title push (for single-card sections where the
    //   section title was already announced as the "X.Y: Title." prefix).
    //
    // v13.94.6: THE ORDER OF THE PUSHES BELOW IS THE ORDER THE CARD RENDERS IN.
    // It was not. bodyText/description were pushed second, ahead of every structured
    // list, while every legacy renderer in cc-card-slots.js emits bodyText LAST (or,
    // on case-study, immediately after context). The result on case-study-1 was that
    // the learner was asked three analysis questions about a case they had not yet
    // been told, heard the key insight and the critical reflection, and only then
    // heard the case itself - the audio ran the card backwards. The same inversion hit
    // concept-anchor, theoretical-framework, analytical-lens, ethics-considerations,
    // business-impact, action-framework, risk-card, policy-alignment, skill-anchor,
    // core-framework, application-guide, common-pitfalls, common-errors,
    // action-breakdown and competence-standard - i.e. the whole University route and
    // every legacy VET/Workplace/PD card type.
    //
    // The order below was read off the renderers one at a time, not assumed. Three
    // fields genuinely render AFTER bodyText somewhere: keyPoints (plain-english),
    // summaryLine (performance-anchor) and the case-study trio analysisPrompts /
    // keyInsight / criticalReflection - so those come after it here. analysisPrompts
    // is the one field whose position differs between two card types (before bodyText
    // on analytical-lens, after it on case-study), so it is placed by cardType rather
    // than by a single guess. consequence and optimisationTips follow PD-scenario's
    // order, where they precede bodyText; route-scenario prints bodyText one line
    // earlier, which is a beat of difference and not a reversal.
    function _pushLegacyCardFields(parts, obj, skipTitle) {
        var _isCaseStudy = (obj.cardType === 'case-study-1' || obj.cardType === 'case-study-2');
        if (obj.heading) parts.push(_fg(obj.heading));
        if (!skipTitle && !obj.heading && obj.title) parts.push(_fg(obj.title));
        // -- skill-anchor ---------------------------------------------------
        if (obj.skillStatement) parts.push(_fg(obj.skillStatement));
        if (obj.relevance) parts.push(_fg(obj.relevance));
        if (obj.keyIndicators && obj.keyIndicators.length) {
            parts.push(obj.keyIndicators.map(function(ind) {
                return _fg(typeof ind === 'string' ? ind : (ind.text || ''));
            }).join('. '));
        }
        // -- business-impact ------------------------------------------------
        if (obj.impactStatement) parts.push(_fg(obj.impactStatement));
        if (obj.keyMetrics && obj.keyMetrics.length) {
            parts.push(obj.keyMetrics.map(function(m) { return _fg(m); }).join('. '));
        }
        // v13.94.6: renderBusinessImpact() prints consequences[] as its own list under
        // the key metrics, and nothing narrated it - a generated, billed, displayed
        // list that was silent on every University business-impact card.
        if (obj.consequences && obj.consequences.length) {
            parts.push(obj.consequences.map(function(c) {
                return _fg(typeof c === 'string' ? c : (c.text || c.description || ''));
            }).join('. '));
        }
        // -- concept-anchor -------------------------------------------------
        if (obj.conceptDefinition) parts.push(_fg(obj.conceptDefinition));
        if (obj.significance) parts.push(_fg(obj.significance));
        if (obj.keyTerms && obj.keyTerms.length) {
            obj.keyTerms.forEach(function(t) {
                // v13.94.3: second ' means ' splice, same defect and same key as the
                // terminology loop in buildVoiceoverText().
                if (t.term && t.definition) {
                    parts.push(_lblf('termMeansDefinition', '{term} means {definition}',
                        {term: _fg(t.term), definition: _fg(t.definition)}));
                }
                else if (typeof t === 'string') parts.push(_fg(t));
            });
        }
        // -- analytical-lens / ethics-considerations -------------------------
        // v13.94.6: renderAnalyticalLens() renders cognitiveConsiderations OR
        // considerations - `section.cognitiveConsiderations || section.considerations`,
        // one list, never both. The narrator pushed BOTH unconditionally, so a card
        // carrying both fields (the generator writes considerations and some vendor
        // payloads also send cognitiveConsiderations) had one visible list read out
        // twice in a row. Mirror the renderer's `||`.
        var _considerations = (obj.cognitiveConsiderations && obj.cognitiveConsiderations.length)
            ? obj.cognitiveConsiderations
            : (obj.considerations || []);
        if (_considerations.length) {
            _considerations.forEach(function(c) {
                if (typeof c === 'string') { parts.push(_fg(c)); }
                else if (c.dimension && c.description) { parts.push(_fg(c.dimension) + '. ' + _fg(c.description)); }
                else { parts.push(_fg(c.text || c.description || '')); }
            });
        }
        if (!_isCaseStudy && obj.analysisPrompts && obj.analysisPrompts.length) {
            parts.push(obj.analysisPrompts.map(function(p) { return _fg(p); }).join('. '));
        }
        // -- performance-anchor ---------------------------------------------
        if (obj.pcStatement) parts.push(_fg(obj.pcStatement));
        if (obj.elementText) parts.push(_fg(obj.elementText));
        // -- scenario / case-study set-up ------------------------------------
        if (obj.context) parts.push(_fg(obj.context));
        if (obj.turningPoint) parts.push(_fg(obj.turningPoint));
        if (obj.consequence) parts.push(_fg(obj.consequence));
        if (obj.optimisationTips && obj.optimisationTips.length) {
            parts.push(obj.optimisationTips.map(function(t) { return _fg(t); }).join('. '));
        }
        if (obj.reflection) {
            var _ref = obj.reflection;
            if (typeof _ref === 'string') { parts.push(_fg(_ref)); }
            else if (_ref.question) {
                parts.push(_fg(_ref.question));
                if (_ref.sampleAnswers && Array.isArray(_ref.sampleAnswers) && _ref.sampleAnswers.length) {
                    parts.push(_ref.sampleAnswers.map(function(a) { return _fg(a); }).join('. '));
                }
            }
        }
        // -- core-framework --------------------------------------------------
        if (obj.keyPrinciple) parts.push(_fg(obj.keyPrinciple));
        // -- structured lists, all of which render ABOVE bodyText -------------
        if (obj.standardItems && obj.standardItems.length) {
            parts.push(obj.standardItems.map(function(s) { return _fg(typeof s === 'string' ? s : (s.text || '')); }).join('. '));
        }
        if (obj.actions && obj.actions.length) {
            obj.actions.forEach(function(a) {
                if (a.heading) parts.push(_fg(a.heading));
                if (a.bullets && a.bullets.length) parts.push(a.bullets.map(function(b) { return _fg(b); }).join('. '));
            });
        }
        if (obj.steps && obj.steps.length) {
            obj.steps.forEach(function(s) {
                if (typeof s === 'string') { parts.push(_fg(s)); }
                else {
                    var _legStep = s.step || s.action || '';
                    if (_legStep) parts.push(_fg(_legStep));
                    if (s.detail) parts.push(_fg(s.detail));
                    if (s.timeframe) parts.push(_fg(s.timeframe));
                }
            });
        }
        if (obj.errorItems && obj.errorItems.length) {
            obj.errorItems.forEach(function(e) {
                if (e.error) parts.push(_fg(e.error));
                if (e.consequence) parts.push(_fg(e.consequence));
            });
        }
        if (obj.risks && obj.risks.length) {
            obj.risks.forEach(function(r) {
                if (r.risk || r.text) parts.push(_fg(r.risk || r.text));
                if (r.likelihood) parts.push(_fg(r.likelihood));
                if (r.impact) parts.push(_fg(r.impact));
                if (r.mitigation) parts.push(_fg(r.mitigation));
                if (r.consequence) parts.push(_fg(r.consequence));
            });
        }
        var _voPolItems = obj.policyItems || obj.policies || [];
        if (_voPolItems.length) {
            _voPolItems.forEach(function(p) {
                if (typeof p === 'string') { parts.push(_fg(p)); }
                else {
                    if (p.policy) parts.push(_fg(p.policy + (p.requirement ? ': ' + p.requirement : '')));
                    if (p.consequence) parts.push(_fg(p.consequence));
                }
            });
        }
        if (obj.frameworks && obj.frameworks.length) {
            obj.frameworks.forEach(function(fw) {
                if (fw.name) parts.push(_fg(fw.name));
                if (fw.originator) parts.push(_fg(fw.originator));
                if (fw.principle) parts.push(_fg(fw.principle));
                else if (fw.description) parts.push(_fg(fw.description));
                // v13.94.6: renderTheoreticalFramework() has printed fw.application
                // under an "In practice" label since v9.88, and narration never read
                // it. It is the sentence that connects the theory to the learner's
                // work - the single most useful line on the card - and it was silent
                // on every University theoretical-framework card.
                if (fw.application) {
                    parts.push(_lbl('application', 'Application') + '. ' + _fg(fw.application));
                }
                if (fw.limitation) parts.push(_fg(fw.limitation));
            });
        }
        if (obj.frameworkSteps && obj.frameworkSteps.length) {
            obj.frameworkSteps.forEach(function(s) {
                if (s.step) parts.push(_fg(s.step));
                if (s.explanation) parts.push(_fg(s.explanation));
                if (s.example) parts.push(_fg(s.example));
            });
        }
        if (obj.applications && obj.applications.length) {
            obj.applications.forEach(function(a) {
                if (a.situation) parts.push(_fg(a.situation));
                if (a.action) parts.push(_fg(a.action));
                if (a.rationale) parts.push(_fg(a.rationale));
            });
        }
        if (obj.pitfallItems && obj.pitfallItems.length) {
            obj.pitfallItems.forEach(function(p) {
                if (p.pitfall) parts.push(_fg(p.pitfall));
                if (p.consequence) parts.push(_fg(p.consequence));
                if (p.correction) parts.push(_fg(p.correction));
            });
        }
        // -- the body prose, which every legacy renderer prints here ----------
        if (obj.bodyText) parts.push(_fg(obj.bodyText));
        if (!obj.bodyText && obj.description) parts.push(_fg(obj.description));
        // -- the few fields that really do render after the body -------------
        if (obj.keyPoints && obj.keyPoints.length) {
            parts.push(obj.keyPoints.map(function(p) { return _fg(typeof p === 'string' ? p : (p.text || '')); }).join('. '));
        }
        if (_isCaseStudy && obj.analysisPrompts && obj.analysisPrompts.length) {
            parts.push(obj.analysisPrompts.map(function(p) { return _fg(p); }).join('. '));
        }
        if (obj.keyInsight) parts.push(_fg(obj.keyInsight));
        if (obj.criticalReflection) parts.push(_fg(obj.criticalReflection));
        if (obj.summaryLine) parts.push(_fg(obj.summaryLine));
    }

    /**
     * Build the URL of the plugin's AJAX endpoint.
     *
     * @return {String} Absolute URL of ajax.php.
     */
    function ajaxUrl() {
        return M.cfg.wwwroot + '/mod/contentcreator/ajax.php';
    }

    /**
     * v13.93.2 FIX-CC-VENDOR-NO-TIMEOUT: fetch with a deadline.
     *
     * vendorFetch, vendorUpload and vendorDownload are the shared transport for every
     * server call that is not generation or TTS - the TGA unit fetch, topic suggestion,
     * document extraction, the Excel mapping export, the community gallery. None of them
     * had an AbortController.
     *
     * A browser applies no default timeout to fetch. If the upstream never answers, the
     * promise never settles: no then, no catch, no finally. Every one of these callers
     * disables a button and shows a spinner before awaiting, so an unanswered request
     * leaves that UI disabled permanently, with no error and no way back but a page
     * reload. This is the mechanism behind the builder sitting on "Preparing... 0%" for
     * 23 minutes with two POSTs in flight that never returned.
     *
     * 210s is deliberately looser than the 180s ajax.php allows the vendor
     * (CURLOPT_TIMEOUT), so the browser never abandons work the server is still doing.
     *
     * @param {Object} init Fetch init, merged with the abort signal.
     * @param {String} label Named in the timeout error so the caller's message is useful.
     * @param {Number} [ms] Deadline in milliseconds, default 210000.
     * @return {Promise<Response>} The response, or a rejection naming the timeout.
     */
    function fetchWithDeadline(url, init, label, ms) {
        var limit = ms || 210000;
        label = label || 'The request';
        var ctrl = new AbortController();
        var timer = setTimeout(function() { ctrl.abort(); }, limit);
        init = init || {};
        // A caller that already manages its own AbortController keeps it - overwriting
        // the signal would silently disarm their abort (the player's voiceover path has
        // its own deadline, for one). Their timer is the deadline in that case.
        if (init.signal) {
            clearTimeout(timer);
            return fetch(url, init);
        }
        init.signal = ctrl.signal;
        return fetch(url, init)
            .then(function(response) {
                clearTimeout(timer);
                return response;
            })
            .catch(function(err) {
                clearTimeout(timer);
                if (err && err.name === 'AbortError') {
                    throw new Error(label + ' timed out after '
                        + Math.round(limit / 1000) + 's with no response from the server');
                }
                throw err;
            });
    }

    /**
     * v15.4.31 FIX-CC-RATELIMIT-INVISIBLE-ON-VENDOR-PATHS.
     *
     * v15.4.3 made the server's refusal machine-readable: ajax.php answers a rate limit
     * with {success:false, errorcode:'ratelimited', bucket, scope, retryafter, ceiling}
     * precisely so a client need not match English prose in a plugin shipping 53
     * languages. builder.js and player5.js both have a ccRateLimitInfo() reader for it.
     *
     * But the three vendor helpers below threw `new Error(data.error)` and dropped the
     * envelope on the floor, so ONLY data.error - a translated sentence - survived.
     * Every caller of vendorFetch was therefore blind to a rate limit: a refused unit
     * fetch surfaced as "training.gov.au is unavailable, upload the PDF instead", advice
     * that cannot work, and a refused topic suggestion fell through to a hardcoded
     * placeholder pack.
     *
     * Attaching the fields to the Error keeps every existing `catch (e) { e.message }`
     * working unchanged while letting a caller that cares read e.errorcode.
     *
     * @param {Object} data Decoded response envelope.
     * @param {String} fallback Message to use when the server sent none.
     * @return {Error} Error carrying the machine-readable fields.
     */
    function vendorError(data, fallback) {
        var err = new Error((data && data.error) || fallback);
        if (data && data.errorcode) { err.errorcode = data.errorcode; }
        if (data && data.bucket) { err.bucket = data.bucket; }
        if (data && data.scope) { err.scope = data.scope; }
        if (data && data.retryafter !== undefined) { err.retryafter = parseInt(data.retryafter, 10) || 0; }
        if (data && data.ceiling !== undefined) { err.ceiling = data.ceiling; }
        err.rateLimited = !!(data && data.errorcode === 'ratelimited');
        return err;
    }

    /**
     * Call the vendor API through the Moodle server-side proxy.
     *
     * The site's API credentials never reach the browser. The client names an
     * allowlisted endpoint key and the server injects the credentials and the
     * real URL. See the endpoint allowlist in ajax.php.
     *
     * @param {Number} cmid Course module id.
     * @param {String} endpoint Allowlisted endpoint key, e.g. 'suggesttopics'.
     * @param {Object} [options] Optional settings.
     * @param {Object} [options.payload] Request body, JSON encoded by this helper.
     * @param {String} [options.unitcode] Unit code substituted into {unit} paths.
     * @return {Promise} Resolves with the vendor's decoded JSON payload.
     */
    function vendorFetch(cmid, endpoint, options) {
        var opts = options || {};
        var body = new FormData();
        body.append('sesskey', M.cfg.sesskey);
        body.append('action', 'vendor_proxy');
        body.append('cmid', cmid);
        body.append('endpoint', endpoint);
        if (opts.unitcode) {
            body.append('unitcode', opts.unitcode);
        }
        if (opts.payload) {
            body.append('payload', JSON.stringify(opts.payload));
        }
        return fetchWithDeadline(ajaxUrl(),
            {method: 'POST', body: body, credentials: 'same-origin'}, 'The request to ' + endpoint)
            .then(function(response) {
                // v15.6.2: this is the GENERATOR's transport. v15.4.31 built the HTML guard
                // and v15.5.1 moved it here so both callers could use it - and then routed
                // builder.js through it and left this one reading raw. Every "Unexpected
                // token '<'" a generation produced came through this line.
                return readJson(response, 'The request to ' + endpoint);
            })
            .then(function(data) {
                if (!data || data.success !== true) {
                    throw vendorError(data, 'Request failed');
                }
                return data.data;
            });
    }

    /**
     * Upload a file to the vendor through the server-side proxy.
     *
     * @param {Number} cmid Course module id.
     * @param {String} endpoint Allowlisted endpoint key.
     * @param {File} file The file to upload. PDF only, 20 MB maximum.
     * @param {Object} [options] Optional settings.
     * @param {String} [options.unitcode] Unit code substituted into {unit} paths.
     * @return {Promise} Resolves with the vendor's decoded JSON payload.
     */
    function vendorUpload(cmid, endpoint, file, options) {
        var opts = options || {};
        var body = new FormData();
        body.append('sesskey', M.cfg.sesskey);
        body.append('action', 'vendor_upload');
        body.append('cmid', cmid);
        body.append('endpoint', endpoint);
        if (opts.unitcode) {
            body.append('unitcode', opts.unitcode);
        }
        body.append('file', file);
        return fetchWithDeadline(ajaxUrl(),
            {method: 'POST', body: body, credentials: 'same-origin'}, 'The upload to ' + endpoint)
            .then(function(response) {
                // v15.6.2: a 20 MB document upload is the request most likely to hit a
                // web-server body limit, so this is where naming HTTP 413 matters most.
                return readJson(response, 'The upload to ' + endpoint);
            })
            .then(function(data) {
                if (!data || data.success !== true) {
                    throw vendorError(data, 'Upload failed');
                }
                return data.data;
            });
    }

    /**
     * Fetch a binary vendor response through the server-side proxy.
     *
     * @param {Number} cmid Course module id.
     * @param {String} endpoint Allowlisted endpoint key.
     * @param {Object} [options] Optional settings.
     * @param {Object} [options.payload] Request body, JSON encoded by this helper.
     * @return {Promise} Resolves with the response Blob.
     */
    function vendorDownload(cmid, endpoint, options) {
        var opts = options || {};
        var body = new FormData();
        body.append('sesskey', M.cfg.sesskey);
        body.append('action', 'vendor_download');
        body.append('cmid', cmid);
        body.append('endpoint', endpoint);
        if (opts.payload) {
            body.append('payload', JSON.stringify(opts.payload));
        }
        return fetchWithDeadline(ajaxUrl(),
            {method: 'POST', body: body, credentials: 'same-origin'}, 'The download from ' + endpoint)
            .then(function(response) {
                var type = response.headers.get('Content-Type') || '';
                if (type.indexOf('application/json') !== -1) {
                    // v15.6.2: the last raw read in the plugin, and it stays a read of an
                    // ERROR body - a download that succeeds returns a blob and never gets
                    // here. Routed through readJson anyway, so that a server which answers
                    // with an HTML page while claiming application/json produces the named
                    // transport error rather than a parse exception inside the error path.
                    return readJson(response, 'The download from ' + endpoint).then(function(data) {
                        throw vendorError(data, 'Download failed');
                    });
                }
                return response.blob();
            });
    }

    /**
     * Mint a billing key for one subtopic.
     *
     * FIX-CC-SUBTOPIC-BILLING-KEY (v13.95.2): the vendor prices a SUBTOPIC at a flat rate that
     * covers its content, its first voiceover per section and its first image per slide, with
     * regeneration charged separately. The server cannot work any of that out from the HTTP
     * calls alone: one subtopic is one /prompt call PLUS a structural repair call when the
     * first response comes back malformed, PLUS an unpredictable number of /tts and image
     * calls. Every one of those carries this key, so the server can charge the subtopic once
     * and recognise every later asset as belonging to something already paid for.
     *
     * Deliberately NOT derived from the subtopic id: planner.js emits ids like
     * 'subtopic_0_0', which repeat across every module ever built. A collision here would
     * hand a customer a free subtopic, so the key must be unique per build.
     *
     * Kept to [a-z0-9_] so it survives PARAM_ALPHANUMEXT on the way through ajax.php.
     *
     * @return {string} A key unique to one subtopic in one build.
     */
    function newBillingKey() {
        var rand = '';
        // crypto.randomUUID is not available on every browser Moodle supports, and the
        // hyphens it produces would not survive PARAM_ALPHANUMEXT anyway.
        for (var i = 0; i < 4; i++) {
            rand += Math.random().toString(36).slice(2, 10);
        }
        return 'cck_' + Date.now().toString(36) + '_' + rand.slice(0, 24);
    }

    // =======================================================================
    // v15.5.1 FIX-CC-VOICE-HTML-BODY
    //
    // A server that answers an AJAX POST with an HTML page and HTTP 200 breaks every
    // caller that goes straight to response.json(). It is not hypothetical: a live site
    // sat behind bot protection that returned a "One moment, please" interstitial with a
    // 200, and the plugin read it as a transient JSON fault and retried.
    //
    // v15.4.31 fixed that for the GENERATION path, in generator.js, with a private copy
    // of this predicate. The VOICEOVER path in builder.js never got it: ten .json() calls
    // with no guard, inside a three-attempt retry loop, per card. One misconfigured proxy
    // produced forty identical "Unexpected token '<'" lines and no usable diagnosis.
    //
    // The predicate lives here now, in the module both of them already depend on, so
    // there is one copy rather than two that can drift apart. tests/js/test-transport-fatal.js
    // asserts that neither builder.js nor generator.js has grown a private one again.
    // =======================================================================

    /**
     * Constrain a manifest section or topic id to characters that are safe everywhere it is used.
     *
     * V15.5.2 FIX-CC-UNSAFE-SECTION-ID. A subtopic's id is taken verbatim from AI output
     * when the vendor supplies one (planner.js: `aiSubtopic?.id || ...`). It was never
     * constrained, and it then travels to three places that assume it is tame:
     *
     *   1. `data-section-id="..."` in the rendered markup. Escaped, so not an XSS, but a
     *      quote still ends the attribute early and mangles the element.
     *   2. Ten jQuery selectors built by string concatenation -
     *      `.find('[data-section-id="' + sid + '"]')`. A quote, a bracket or a backslash
     *      makes that an invalid selector, which THROWS and takes the surrounding handler
     *      down with it. One of the ten already carried a `.replace(/"/g, '')` band-aid,
     *      which is the tell.
     *   3. A web service parameter. Moodle's PARAM_ types exist to stop exactly this, and
     *      an id that needs PARAM_RAW to survive the trip is an id that should never have
     *      been allowed to contain those characters in the first place.
     *
     * The character set is the one PARAM_ALPHANUMEXT accepts, so an id that has been
     * through here survives the transport unchanged. Empty input, or input with nothing
     * usable in it, returns '' and the caller keeps its own generated id.
     *
     * @param {String} id Candidate id.
     * @return {String} The id reduced to [A-Za-z0-9_-], or '' when nothing survives.
     */
    function safeSectionId(id) {
        return String(id === undefined || id === null ? '' : id)
            .trim()
            .replace(/[^A-Za-z0-9_-]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 190);
    }

    /**
     * Is this response body an HTML document rather than the JSON we asked for?
     *
     * Anchored at the start of the body, after a BOM and leading whitespace. A JSON
     * payload that merely CONTAINS markup inside a string - which generated card content
     * legitimately does - starts with { or [ and is not matched.
     *
     * @param {String} body Raw response text.
     * @return {Boolean} True when the body is an HTML or XML document.
     */
    function looksLikeHtml(body) {
        var head = String(body || '').replace(/^\uFEFF/, '').trimStart().slice(0, 200).toLowerCase();
        return head.indexOf('<!doctype') === 0
            || head.indexOf('<html') === 0
            || head.indexOf('<head') === 0
            || head.indexOf('<?xml') === 0;
    }

    /**
     * Build the fatal error raised when a server answers with a page instead of JSON.
     *
     * Tagged ccFatal so retry loops can tell it apart from a genuine transient fault.
     * Retrying is not merely useless here - it is harmful. Three attempts per card
     * against an interstitial is how one misconfigured proxy generated sixty requests,
     * each of them looking to the proxy like more of the traffic it was blocking.
     *
     * @param {String} label What was being fetched, for the message.
     * @param {String} body The raw body, for the excerpt.
     * @param {Number} status HTTP status the server sent.
     * @return {Error} The tagged error.
     */
    function htmlBodyError(label, body, status) {
        var excerpt = String(body || '').replace(/\s+/g, ' ').trim().slice(0, 160);
        var err = new Error(
            label + ': the server returned an HTML page instead of JSON, with HTTP ' + status
            + '. This is not a plugin fault - something in front of Moodle answered the '
            + 'request. Usual causes are bot protection, a web application firewall, or a '
            + 'reverse-proxy error page. First 160 characters: ' + excerpt
        );
        err.ccFatal = true;
        err.ccHtmlBody = true;
        return err;
    }

    /**
     * Prefix a feedback line with its verdict: "Correct. ..." or "Incorrect. ...".
     *
     * v15.6.4 FIX-CC-VERDICT-MISSING-FROM-FEEDBACK. The activity used to say it. The word
     * came from the VENDOR, inside the feedback string - "Correct! Construction guidance
     * requires..." - so when the generation prompts were tightened and that lead-in stopped
     * coming back, the verdict silently disappeared from every route at once. Nothing in
     * the plugin had ever owned it, so nothing noticed.
     *
     * It is the plugin's now. A learner should not have to infer from a border colour
     * whether they got it right, and a learner using a screen reader or listening to the
     * narration never saw the border at all.
     *
     * Shared rather than written twice because the SAME string is both displayed and
     * spoken: builder.js synthesises the feedback clip from this, player5.js renders it.
     * Two copies would drift, and the drift would be a clip that says one thing while the
     * screen says another - the kind of fault nobody reports because each half looks right.
     *
     * @param {String} label The resolved verdict word, already in the right language.
     * @param {String} feedback The option's feedback text.
     * @return {String} The feedback with its verdict in front, or unchanged when it
     *                  already opens with one.
     */
    function withVerdict(label, feedback) {
        var text = String(feedback === undefined || feedback === null ? '' : feedback).trim();
        var word = String(label || '').trim();
        if (!text || !word) { return text; }
        // Older packs, and any vendor that still sends the lead-in, already open with the
        // verdict. Doubling it - "Correct. Correct! ..." - reads and sounds worse than
        // never having added it, so an existing one is left alone. Matched on the leading
        // word only: the vendor's separator has been a full stop, an exclamation mark, a
        // colon and a dash at various times.
        var head = text.slice(0, word.length + 1).toLowerCase();
        if (head === word.toLowerCase() || head === word.toLowerCase() + '.'
            || head === word.toLowerCase() + '!' || head === word.toLowerCase() + ':'
            || head === word.toLowerCase() + ',' || head === word.toLowerCase() + ' ') {
            return text;
        }
        // "Incorrect" starts with "In", and a label of "Correct" must not match the
        // "Incorrect" a pack may already carry. Checked explicitly rather than relying on
        // the prefix test above, which would pass "correct" against "Correct answer...".
        if (/^(correct|incorrect)\b/i.test(text)) { return text; }
        return word + '. ' + text;
    }

    /**
     * Build the fatal error raised when the transport rejects a request outright.
     *
     * v15.6.2 FIX-CC-413-LOOKS-LIKE-A-CONTENT-FAILURE. A live site's web server answered
     * `generate_slide` with HTTP 413 and an EMPTY body. Empty is not HTML, so
     * htmlBodyError() did not fire; it is not JSON either, so the read threw a generic
     * "response was not JSON" which nothing recognised as fatal. The card retried, at the
     * same size, three times, failed, and the section fell through to
     * getFailedCardSequence() - which stamps "One or more cards failed generation - open
     * the module and check this topic" on a topic whose content was never the problem and
     * which the author cannot fix by looking at it.
     *
     * So these statuses are named, and named as NOT the plugin's fault, with the thing to
     * actually change. Retrying any of them is useless by definition: the request that was
     * refused is byte-for-byte the request a retry sends.
     *
     * @param {String} label What was being fetched, for the message.
     * @param {Number} status HTTP status the server sent.
     * @param {String} body The raw body, for the excerpt when there is one.
     * @return {Error} The tagged error, ccFatal when retrying cannot help.
     */
    function transportStatusError(label, status, body) {
        var excerpt = String(body || '').replace(/\s+/g, ' ').trim().slice(0, 160);
        var tail = excerpt ? ' First 160 characters: ' + excerpt : ' The body was empty.';
        var advice = {
            413: 'the request was rejected as too large before it reached Moodle. This is a '
                + 'web-server limit, not a plugin fault: raise the request body limit '
                + '(nginx `client_max_body_size`, or LimitRequestBody on Apache) to at '
                + 'least 24m and reload. Generation cannot succeed until that is changed, '
                + 'so it has been stopped rather than retried.',
            401: 'the request was rejected as unauthenticated before it reached Moodle. '
                + 'Something in front of the site is asking for credentials.',
            403: 'the request was refused. This is usually bot protection or a web '
                + 'application firewall rule, not a plugin fault.',
            404: 'the endpoint was not found. The plugin may be partially installed, or a '
                + 'rewrite rule in front of Moodle is swallowing the request.',
            405: 'the method was not allowed. Something in front of Moodle is rewriting or '
                + 'restricting the request.',
            431: 'the request headers were rejected as too large before reaching Moodle.',
            501: 'the server does not implement what was asked of it.'
        };
        var known = advice[status];
        var err = new Error(
            label + ': HTTP ' + status + ' - '
            + (known || 'the server refused the request before Moodle could answer it.')
            + tail
        );
        err.ccStatus = status;
        if (known) {
            // Retrying cannot change the outcome, and on 413 in particular it is actively
            // harmful: the same oversized body is sent again, and the operator sees a
            // burst of identical refusals instead of one clear message.
            err.ccFatal = true;
            err.ccTransport = true;
        }
        return err;
    }

    /**
     * Read a fetch Response as JSON, refusing an HTML body rather than choking on it.
     *
     * Reads the body as text first. That costs nothing - the bytes have already arrived -
     * and it is the only way to see what actually came back, because response.json()
     * throws away the body along with the parse error.
     *
     * @param {Object} response A fetch Response.
     * @param {String} label What was being fetched, for error messages.
     * @return {Promise<Object>} The parsed JSON.
     */
    async function readJson(response, label) {
        var text = await response.text();
        if (looksLikeHtml(text)) {
            throw htmlBodyError(label || 'request', text, response.status);
        }
        try {
            return JSON.parse(text);
        } catch (e) {
            // v15.6.2: an unparseable body on a FAILED status is a transport refusal, not
            // a malformed answer. Checked here rather than before the parse on purpose -
            // several endpoints return a perfectly good JSON error payload with a non-2xx
            // status, and pollJob() reads it. Only when the body is not JSON at all does
            // the status get to decide what this was.
            if (!response.ok) {
                throw transportStatusError(label || 'request', response.status, text);
            }
            var excerpt = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 160);
            var err = new Error(
                (label || 'request') + ': the response was not JSON (HTTP ' + response.status
                + '). First 160 characters: ' + excerpt
            );
            err.ccBadJson = true;
            throw err;
        }
    }

    /**
     * v15.7.2: the ONE place the Excel mapping export payload is assembled.
     *
     * The mapping workbook used to be reachable only from the builder, on step 3, before
     * generation - and once a pack was generated the builder clears its draft, so the
     * teacher could never download it again. The player now offers it beside the PDF and
     * text exports. Two callers building the same vendor payload by hand is how the two
     * halves of a feature drift apart (see MANIFEST_SETTINGS in manifest.builder.js), so
     * both call this, and tests/js/test-mapping-export.js asserts that a payload built
     * from the builder's state and one rebuilt from the saved manifest are identical.
     *
     * The shape is exactly what builder.js sent to export-mapping-excel up to v15.7.1,
     * field for field, including both KE/PE spellings (v6.5.19) - the vendor contract is
     * unchanged.
     *
     * Topics may carry their children as `subtopics` (the topic plan, before generation)
     * or `sections` (the saved manifest, after). The generator spreads each subtopic into
     * its section (`...section`), so coversMappings, keyPoints, mappings and description
     * survive generation and are read from either.
     *
     * @param {Object} src
     * @param {String} src.unitCode Unit code.
     * @param {String} src.unitTitle Unit title.
     * @param {Object} src.context The generation context (manifest.context).
     * @param {Array} src.topics Topics, with `subtopics` or `sections`.
     * @param {Object} src.tgaData Unit data: elements, KE, PE, foundation skills.
     * @param {String} [src.jobLevel] Display label for the job level(s).
     * @param {String} [src.generatedDate] ISO date; defaults to now.
     * @returns {Object} The export-mapping-excel payload.
     */
    function buildMappingPayload(src) {
        var context = (src && src.context) || {};
        var tga = (src && src.tgaData) || {};
        var knowledgeEvidence = tga.requiredKnowledge || tga.knowledgeEvidence || [];
        var performanceEvidence = tga.requiredSkills || tga.performanceEvidence || [];
        var industries = Array.isArray(context.industries) && context.industries.length
            ? context.industries : null;
        var industryText = industries ? industries.join(', ')
            : (context.industry || context.industrySector || '');
        return {
            unitCode: src.unitCode || tga.unitCode || tga.code || context.unitCode || 'Unknown',
            unitTitle: src.unitTitle || tga.unitTitle || tga.title || context.unitTitle || 'Untitled Unit',
            generationContext: {
                generatedDate: src.generatedDate || new Date().toISOString(),
                mode: 'vet',
                industry: industryText,
                industrySector: context.industrySector || '',
                jobTitle: context.jobTitle || '',
                jobLevel: (src.jobLevel !== undefined && src.jobLevel !== null)
                    ? src.jobLevel : (context.jobLevel || ''),
                jobTasks: context.jobTasks || [],
                taskEquipment: context.taskEquipment || {},
                country: context.country || 'AU',
                state: context.state || ''
            },
            topics: (src.topics || []).map(function(topic) {
                var children = topic.subtopics || topic.sections || [];
                return {
                    title: topic.title,
                    description: topic.description || '',
                    subtopics: children.map(function(sub) {
                        var cm = sub.coversMappings;
                        if (!cm || typeof cm !== 'object' || Array.isArray(cm)) {
                            cm = {pc: [], ke: [], pe: [], fs: []};
                        }
                        return {
                            title: sub.title,
                            description: sub.description || '',
                            keyPoints: sub.keyPoints || [],
                            coversMappings: cm,
                            mappings: Array.isArray(sub.mappings) ? sub.mappings : []
                        };
                    })
                };
            }),
            tgaData: {
                elements: tga.elements || [],
                requiredKnowledge: knowledgeEvidence,
                requiredSkills: performanceEvidence,
                knowledgeEvidence: knowledgeEvidence,
                performanceEvidence: performanceEvidence,
                foundationSkills: tga.foundationSkills || []
            },
            aiContext: nonEmptyObject(src && src.aiContext) || nonEmptyObject(context.aiContext) || null
        };
    }

    /**
     * v15.7.2 self-audit: an empty object is "no AI context", not an AI context.
     *
     * builder.js stores `aiContext: CC_AI_CONTEXT || {}` in manifest.context, and nothing in
     * the current builder ever assigns CC_AI_CONTEXT, so every saved pack carries `{}`. The
     * builder's own export has always sent `CC_AI_CONTEXT || null` - i.e. null. A plain
     * `||` treats `{}` as truthy, so the player would have sent `{}` where the builder sends
     * null, and any vendor branch of the form `if (payload.aiContext)` would take the
     * Practical Mapping path on nothing. Found by the independent review of this release.
     *
     * @param {*} v Candidate.
     * @returns {Object|null} v when it is an object with at least one key, else null.
     */
    function nonEmptyObject(v) {
        if (!v || typeof v !== 'object') { return null; }
        if (Array.isArray(v)) { return v.length ? v : null; }
        return Object.keys(v).length ? v : null;
    }

    /**
     * v15.7.2 self-audit: job-level slugs saved by packs built before v15.3.7.
     *
     * v15.3.7 started storing context.jobLevel as display labels. Older packs hold the raw
     * slugs ("entry, worker"), which the builder's export used to translate through
     * JOB_LEVELS before sending. The player has no JOB_LEVELS, so the mapping downloaded
     * from an old pack would have read "entry, worker" in the workbook. Labels pass through
     * untouched; only an exact slug is replaced, with the English label from lang/en.
     *
     * @param {String} value context.jobLevel.
     * @returns {String}
     */
    function jobLevelLabel(value) {
        var map = {entry: 'Entry Level / Trainee', worker: 'Worker / Operator',
            supervisor: 'Supervisor / Team Leader', manager: 'Manager / Senior',
            executive: 'Executive / Director'};
        if (!value) { return ''; }
        return String(value).split(', ').map(function(v) {
            return Object.prototype.hasOwnProperty.call(map, v) ? map[v] : v;
        }).join(', ');
    }

    /**
     * v15.7.2: the unit data the mapping needs, cut down to what the export reads.
     *
     * Saved into the manifest at generation as `mappingSource`, so the player can build
     * the workbook later without asking training.gov.au again.
     *
     * @param {Object} tga The builder's tgaData.
     * @returns {Object|null} The snapshot, or null when there is no unit.
     */
    function mappingSourceFromTga(tga) {
        if (!tga || !Array.isArray(tga.elements)) { return null; }
        return {
            unitCode: tga.unitCode || tga.code || '',
            unitTitle: tga.unitTitle || tga.title || '',
            elements: tga.elements || [],
            knowledgeEvidence: tga.requiredKnowledge || tga.knowledgeEvidence || [],
            performanceEvidence: tga.requiredSkills || tga.performanceEvidence || [],
            foundationSkills: tga.foundationSkills || []
        };
    }

    // 16.4.0: browser print headers and footers pasted in with the source text ("5/5/26, 2:45 PM Excavator Operations
    // Preparation" and "https://chatgpt.com/c/... 7/49" on every page of a web page printed to PDF). The generator
    // copied them into titles, cards and voiceover scripts, 143 times in one course. Same patterns as the server's
    // classes/local/printjunk.php, which cleans courses built before this.
    var PRINT_HEADER = /[ \t]*\d{1,2}\/\d{1,2}\/\d{2,4},\s*\d{1,2}:\d{2}(?:\s*[AaPp]\.?[Mm]\.?)?[ \t]+[^\n]{0,160}?\s*https?:\/\/\S+(?:\s[a-z]{2,6}\/\S*)?(?:\s+\d{1,4}\s*\/\s*\d{1,4})?[ \t]*\n?/g;
    var PRINT_TAIL = /\s*\d{1,2}\/\d{1,2}\/\d{2,4},\s*\d{1,2}:\d{2}(?:\s*[AaPp]\.?[Mm]\.?)?[ \t]+[^\n]{0,160}?\s*https?:\/\/\S*(?:\s[a-z]{2,6}\/\S*)?\s*$/;

    /**
     * Remove pasted print headers and footers from one string.
     *
     * @param {string} s
     * @return {string}
     */
    // 16.4.2: ChatGPT's document chrome copied with the text: the document title, the same title cut short with "(…",
    // then "Document" (found live in a Harbourline card, 25 Dec 2026), and stray "ChatGPT-Name (1)" file names.
    var CHAT_CHROME = /(^|\s)(\S[^\n]{2,80}?)[ \t]*\n[ \t]*\2[ \t]*\((?:…|\.\.\.)[^\n]*\n[ \t]*Document\b[ \t]*/g;
    var CHAT_FILE = /[ \t]*\bChatGPT-[A-Za-z0-9][\w-]*(?: \(\d+\))?(?:\((?:…|\.\.\.))?/g;
    // 16.4.2: page numbers from a PDF ("Page 3 of 12", "7/49", "Page 4") on a line of their own.
    var PAGE_LINE = /^[ \t]*(?:page[ \t]+)?\d{1,4}[ \t]*(?:\/|of)[ \t]*\d{1,4}[ \t]*$|^[ \t]*page[ \t]+\d{1,4}[ \t]*$/gim;

    function stripPrintJunk(s) {
        if (typeof s !== 'string') {
            return s;
        }
        var out = s;
        if (out.indexOf('://') >= 0 && /\d{1,2}:\d{2}/.test(out)) {
            out = out.replace(PRINT_HEADER, ' ').replace(PRINT_TAIL, '');
        }
        if (out.indexOf('ChatGPT-') >= 0 || /\n[ \t]*Document\b/.test(out)) {
            out = out.replace(CHAT_CHROME, '$1');
            if (out.indexOf('ChatGPT-') >= 0) {
                out = out.replace(CHAT_FILE, '').replace(/(^|\n)[ \t]*Document[ \t]*(?=\n|$)/g, '$1');
            }
        }
        if (/\d/.test(out) && /\n/.test(out)) {
            out = out.replace(PAGE_LINE, '');
        }
        return out === s ? s : out.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    }

    /**
     * Remove pasted print headers and footers from every string in a value (a generation context).
     *
     * @param {*} v
     * @return {*}
     */
    function stripPrintJunkDeep(v) {
        if (typeof v === 'string') {
            return stripPrintJunk(v);
        }
        if (Array.isArray(v)) {
            return v.map(stripPrintJunkDeep);
        }
        if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
            var o = {};
            Object.keys(v).forEach(function(k) {
                o[k] = stripPrintJunkDeep(v[k]);
            });
            return o;
        }
        return v;
    }

    /**
     * 16.4.19: sentences of a scene's flat text, each keeping its own closing quote or bracket.
     * The old split, /[^.!?]+[.!?]\s* /, ended a sentence at the full stop and pushed the closing quote onto the
     * front of the next one (Jamie, 25 Dec 2026: "closing quotation mark split onto the next paragraph").
     *
     * @param {String} text
     * @return {Array}
     */
    function sceneSentences(text) {
        var t = String(text || '').trim();
        if (!t) {
            return [];
        }
        var out = [];
        var re = /[^.!?]+(?:[.!?]+["'\u201d\u2019)\]]*|$)\s*/g;
        var m;
        while ((m = re.exec(t)) !== null) {
            if (!m[0]) {
                re.lastIndex++;
                continue;
            }
            var piece = m[0].trim();
            if (!piece) {
                continue;
            }
            // A piece that is only a closing mark belongs to the sentence before it.
            if (/^["'\u201d\u2019)\]]+$/.test(piece) && out.length) {
                out[out.length - 1] += piece;
                continue;
            }
            out.push(piece);
        }
        return out.length ? out : [t];
    }

    /**
     * Number of quotations a piece of text leaves open: curly opening quotes not yet closed, plus one for an odd
     * number of straight double quotes.
     *
     * @param {String} text
     * @return {Number}
     */
    function openQuotes(text) {
        var t = String(text || '');
        var open = (t.match(/\u201c/g) || []).length - (t.match(/\u201d/g) || []).length;
        var straight = (t.match(/"/g) || []).length % 2;
        return Math.max(0, open) + straight;
    }

    /**
     * 16.4.19: group sentences into n panels in order, never ending a panel inside an open quotation, so a speaker's
     * words are never split across two cards. Fewer panels come back when there is not enough text.
     *
     * @param {Array} sents
     * @param {Number} n
     * @return {Array} Strings, one per panel.
     */
    function groupSceneSentences(sents, n) {
        var parts = [];
        var count = Math.min(n, sents.length);
        var i = 0;
        for (var k = 0; k < count && i < sents.length; k++) {
            var end = k === count - 1 ? sents.length : Math.max(i + 1, Math.floor((k + 1) * sents.length / count));
            var txt = sents.slice(i, end).join(' ');
            while (end < sents.length && openQuotes(txt) > 0) {
                txt += ' ' + sents[end];
                end++;
            }
            parts.push(txt.trim());
            i = end;
        }
        return parts.filter(Boolean);
    }

    /**
     * 16.4.19: repair stored scene panels whose quotation runs across two panels (older courses were split before the
     * fix). Sentences move from the start of the next panel to the end of the panel that opened the quote, and a lone
     * closing mark at the start of a panel moves back to the panel before. The words and their order never change.
     *
     * @param {Array} parts [{title, icon, text}]
     * @return {Array} The same array, repaired in place.
     */
    function balanceSceneQuotes(parts) {
        if (!Array.isArray(parts)) {
            return parts;
        }
        for (var k = 0; k < parts.length - 1; k++) {
            var cur = parts[k];
            var nxt = parts[k + 1];
            if (!cur || !nxt || typeof cur.text !== 'string' || typeof nxt.text !== 'string') {
                continue;
            }
            var lead = /^\s*(["'\u201d\u2019]+)(?=\s|$)/.exec(nxt.text);
            if (lead && openQuotes(cur.text) > 0) {
                cur.text = cur.text.replace(/\s+$/, '') + lead[1];
                nxt.text = nxt.text.slice(lead[0].length).replace(/^\s+/, '');
            }
            var guard = 0;
            while (openQuotes(cur.text) > 0 && nxt.text && guard++ < 20) {
                var ss = sceneSentences(nxt.text);
                if (!ss.length) {
                    break;
                }
                cur.text = (cur.text.replace(/\s+$/, '') + ' ' + ss[0]).trim();
                nxt.text = ss.slice(1).join(' ');
            }
        }
        return parts;
    }

    return {
        CC_VERSION: CC_VERSION,
        stripPrintJunk: stripPrintJunk,
        stripPrintJunkDeep: stripPrintJunkDeep,
        // v15.5.1: one copy of the HTML-body guard, shared by builder.js and
        // generator.js. Two copies is how the voiceover path went three releases
        // without the fix the generation path already had.
        safeSectionId: safeSectionId,
        looksLikeHtml: looksLikeHtml,
        transportStatusError: transportStatusError,
        withVerdict: withVerdict,
        // v15.6.4: the verdict word in the language the caller has registered, so
        // builder.js can narrate the same string player5.js renders. _lbl carries the
        // English fallback, which is what a build-time path gets before a resolver exists.
        verdictLabel: function(isCorrect) {
            return isCorrect ? _lbl('correct_pos', 'Correct') : _lbl('correct_neg', 'Incorrect');
        },
        htmlBodyError: htmlBodyError,
        readJson: readJson,
        createLogger: createLogger,
        newBillingKey: newBillingKey,
        fetchWithDeadline: fetchWithDeadline,
        VOICEOVER_SCHEMA_VERSION: VOICEOVER_SCHEMA_VERSION,
        voiceoverTextHash: voiceoverTextHash,
        buildVoiceoverText: buildVoiceoverText,
        // v13.92: Topics-and-Text prose helpers, shared with player5.js so the reveal
        // animation and the narration are built from one source.
        PROSE_CARD_TYPES: PROSE_CARD_TYPES,
        PROSE_HEADINGS: PROSE_HEADINGS,
        sectionContrastType: sectionContrastType,
        CONTRAST_PAIR_KEYS: CONTRAST_PAIR_KEYS,
        proseHeadingFor: proseHeadingFor,
        // v13.94.3: setLabelResolver is the real name now that the resolver feeds every
        // narration label, not just prose headings. setProseHeadingResolver is kept as an
        // alias so player5.js's existing init call keeps working unchanged.
        setLabelResolver: setLabelResolver,
        setProseHeadingResolver: setProseHeadingResolver,
        // v15.1.5: site pronunciation list. setPronunciations() is called once at init by
        // builder.js and player5.js from the page config; applyPronunciations() is exported
        // for tests/js/test-pronunciations.js.
        setPronunciations: setPronunciations,
        setNarrationLanguage: setNarrationLanguage,
        applyPronunciations: applyPronunciations,
        proseParagraphs: proseParagraphs,
        isProseSection: isProseSection,
        buildProseVoiceoverSegments: buildProseVoiceoverSegments,
        sceneSentences: sceneSentences,
        groupSceneSentences: groupSceneSentences,
        balanceSceneQuotes: balanceSceneQuotes,
        buildCardVoiceoverSegments: buildCardVoiceoverSegments,
        // v15.4.0: per-card narration.
        cardNarrationParts: cardNarrationParts,
        cardVoiceoverIsFresh: cardVoiceoverIsFresh,
        ajaxUrl: ajaxUrl,
        vendorFetch: vendorFetch,
        vendorUpload: vendorUpload,
        vendorDownload: vendorDownload,
        // v15.7.2: Excel mapping export, shared by builder.js and player5.js.
        buildMappingPayload: buildMappingPayload,
        mappingSourceFromTga: mappingSourceFromTga,
        jobLevelLabel: jobLevelLabel
    };
});
