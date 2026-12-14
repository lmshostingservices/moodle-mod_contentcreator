/* eslint-env node */
/**
 * Regression coverage for the legacy-course fixes in player16/player5.
 */
'use strict';

const fs = require('fs');
const path = require('path');
let JSDOM;
let jqueryFactory;
try {
    JSDOM = require('jsdom').JSDOM;
    jqueryFactory = require('jquery');
} catch (error) {
    console.log('SKIP: jsdom/jquery not installed - DOM assertions not run');
}

const ROOT = path.resolve(__dirname, '..', '..');
const shellSrc = fs.readFileSync(path.join(ROOT, 'amd', 'src', 'cc-player-shell.js'), 'utf8');
const playerSrc = fs.readFileSync(path.join(ROOT, 'amd', 'src', 'player5.js'), 'utf8');
const cardSlotsSrc = fs.readFileSync(path.join(ROOT, 'amd', 'src', 'cc-card-slots.js'), 'utf8');
const builderSrc = fs.readFileSync(path.join(ROOT, 'amd', 'src', 'builder.js'), 'utf8');
const generatorSrc = fs.readFileSync(path.join(ROOT, 'amd', 'src', 'generator.js'), 'utf8');
const manifestBuilderSrc = fs.readFileSync(path.join(ROOT, 'amd', 'src', 'manifest.builder.js'), 'utf8');
const playerCss = fs.readFileSync(path.join(ROOT, 'styles', 'player5.css'), 'utf8');
const cardSyncStart = playerSrc.indexOf('setupCardVoiceoverSync: function(audio, section) {');
const voiceoverSyncStart = playerSrc.indexOf('setupVoiceoverSync: function(audio, section) {', cardSyncStart);
const cardSyncSrc = playerSrc.slice(cardSyncStart, voiceoverSyncStart);
let failures = 0;
let checks = 0;

function check(label, ok) {
    checks++;
    if (ok) {
        console.log('  ok   ' + label);
    } else {
        failures++;
        console.log('  FAIL ' + label);
    }
}

function extractMethod(source, name) {
    const marker = name + ': function';
    const start = source.indexOf(marker);
    if (start < 0) {
        throw new Error('Missing method ' + name);
    }
    const end = source.indexOf('\n        },\n', start);
    if (end < 0) {
        throw new Error('Could not find end of method ' + name);
    }
    return source.slice(start + name.length + 2, end + '\n        }'.length);
}

if (JSDOM && jqueryFactory) {
    const dom = new JSDOM('<div id="player"><div class="cc5-slide-body">' +
        '<p id="long">First sentence. Second sentence! Third sentence? Fourth sentence.</p>' +
        '<p id="short">One. Two. Three.</p>' +
        '<div class="cc5-activity"><p id="activity">One. Two. Three. Four.</p></div>' +
        '</div></div>');
    const $ = jqueryFactory(dom.window);
    const escapeHtml = function(value) {
        return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    };
    const breakLongParagraphs = new Function('escapeHtml', 'return ' +
        extractMethod(playerSrc, 'breakLongParagraphs'))(escapeHtml);
    const original = dom.window.document.getElementById('long').textContent;
    breakLongParagraphs.call({container: $(dom.window.document.getElementById('player'))});
    const long = dom.window.document.getElementById('long');
    check('four-sentence paragraphs gain two visual breaks', long.querySelectorAll('br').length === 2);
    check('the paragraph words and punctuation stay unchanged', long.textContent === original);
    check('short paragraphs remain untouched', !dom.window.document.getElementById('short').querySelector('br'));
    check('activity copy is not reformatted', !dom.window.document.getElementById('activity').querySelector('br'));

    const cardRows = new Function('esc', 'fa', 'return ' + extractMethod(shellSrc, 'cardRows'))(
        function(value) { return String(value); },
        function() { return '<svg aria-hidden="true"></svg>'; }
    );
    const menuDom = new JSDOM('<div id="screen"><div class="cc5-prose-grid" data-prose-seq="1">' +
        '<div data-prose-index="0" class="cc5-prose-active"><h4>First</h4></div>' +
        '<div data-prose-index="1"><h4>Second</h4></div></div></div>');
    const menu = cardRows.call({
        S: {cardsOnScreen: 'Cards', cardN: 'Card {$a}', done: 'Done', youAreHere: 'Here', locked: 'Locked'},
        screenIn: menuDom.window.document.getElementById('screen'),
        state: {peek: null}
    }, true);
    check('finished screen cards are open from the menu',
        /data-card="1"(?![^>]*aria-disabled)/.test(menu));
} else {
    console.log('SKIP: jsdom/jquery not installed - paragraph and menu DOM assertions not run');
}

let paused = false;
let removedPlayingClass = false;
let pauseControlHidden = false;
const pauseVoiceover = new Function('return ' + extractMethod(shellSrc, 'pauseVoiceoverForNavigation'))();
pauseVoiceover.call({
    player: {
        currentAudio: {paused: false, pause: function() { paused = true; }},
        container: {
            find: function(selector) {
                return {
                    removeClass: function() {
                        if (selector === '.cc5-voiceover-btn-large') {
                            removedPlayingClass = true;
                        }
                        return this;
                    },
                    hide: function() {
                        if (selector === '.cc5-voiceover-pause-btn') {
                            pauseControlHidden = true;
                        }
                        return this;
                    }
                };
            }
        }
    }
});
check('navigation pauses active narration', paused);
check('navigation clears the playing control state', removedPlayingClass && pauseControlHidden);

const reachable = new Function('return ' + extractMethod(shellSrc, 'reachable'))();
const masteryMenu = {
    isStaff: function() { return false; },
    mastery: function() { return true; },
    isDone: function(item) { return item.completed === true; },
    extras: {config: {linear: true}}
};
const masteryItems = [
    {kind: 'start'},
    {kind: 'check', topicId: 'topic-1', completed: false},
    {kind: 'content', topicId: 'topic-2', completed: true},
    {kind: 'content', topicId: 'topic-3', completed: false}
];
check('a ticked slide stays clickable when a mastery check blocks later progress',
    reachable.call(masteryMenu, 2, masteryItems, 0));
check('an unticked slide remains locked behind the mastery check',
    !reachable.call(masteryMenu, 3, masteryItems, 0));

const bulkImages = new Function(
    'Notification', 'getLabel', '$', 'setTimeout',
    'return ' + extractMethod(playerSrc, 'bulkGenerateImages')
)(
    {addNotification: function() {}},
    function(key) {
        return key === 'autoLegacyImagesSkippedNoSectionId'
            ? '{count} skipped because section ID is missing.'
            : key;
    },
    function() { return {remove: function() {}}; },
    function(callback) { callback(); }
);
let requestedSection = '';
let requestedLegacyFreeFirst = false;
let completed = false;
const imageManifest = {
    topics: [{
        id: 'topic-1',
        sections: [
            {id: 'pictured', slideType: 'learning', image: {url: '/pictured.png'}},
            {id: 'unkeyed', slideType: 'learning'},
            {slideType: 'learning'},
            {id: 'activity', slideType: 'activity'}
        ]
    }]
};
bulkImages.call({
    manifest: imageManifest,
    generateSlideImageBulk: function(id, callback, options) {
        requestedSection = id;
        requestedLegacyFreeFirst = !!options.legacyFreeFirst;
        callback(true);
    },
    render: function() {}
}, {
    automatic: true,
    legacyOnly: true,
    onComplete: function() { completed = true; }
});
check('automatic image generation includes missing legacy slides with a section ID',
    requestedSection === 'unkeyed' && completed);
check('unkeyed legacy slides use the one-time free-first-image grant',
    requestedLegacyFreeFirst);
check('missing section IDs and activity slides are excluded from automatic generation',
    requestedSection !== 'activity' && requestedSection !== undefined);

let keyedRequest = '';
bulkImages.call({
    manifest: {
        topics: [{
            id: 'topic-1',
            sections: [
                {id: 'pictured', slideType: 'learning', image: {url: '/pictured.png'}},
                {id: 'missing-free-image', slideType: 'learning', billingKey: 'included-first-image'},
                {id: 'activity', slideType: 'activity', billingKey: 'activity-key'}
            ]
        }]
    },
    generateSlideImageBulk: function(id, callback) {
        keyedRequest = id;
        callback(true);
    },
    render: function() {}
}, {automatic: true, legacyOnly: true});
check('automatic generation still fills the included first image',
    keyedRequest === 'missing-free-image');
check('activity slides stay out of automatic image generation',
    keyedRequest !== 'activity');
check('activity slide markup remains excluded from the lesson-image renderer',
    /if\s*\(!isActivitySlide\)\s*\{\s*var sectionImage\s*=\s*section\.image/.test(playerSrc));

const legacyKey = new Function('return ' +
    extractMethod(playerSrc, 'legacyFirstImageBillingKey'))();
const firstLegacyKey = legacyKey.call({cmid: 42}, {id: 'slide-3'});
const repeatedLegacyKey = legacyKey.call({cmid: 42}, {id: 'slide-3'});
check('legacy free-image billing keys stay stable for the same course slide',
    firstLegacyKey === repeatedLegacyKey);
check('legacy billing keys are unique to the course module and slide',
    firstLegacyKey === 'cc_legacy_42_slide_3' &&
        legacyKey.call({cmid: 42}, {id: 'slide-4'}) !== firstLegacyKey);
check('existing billing keys are preserved for the normal first-image grant',
    legacyKey.call({cmid: 42}, {id: 'slide-3', billingKey: 'existing-key'}) === 'existing-key');
check('only the automatic legacy path substitutes a stable key for an unkeyed slide',
    /subtopicKey:\s*section\.billingKey\s*\|\|\s*\(options\.legacyFreeFirst\s*\?\s*this\.legacyFirstImageBillingKey\(section\)\s*:\s*''\)/.test(playerSrc) &&
        /legacyFreeFirst:\s*!!\(options\.automatic && !section\.billingKey\)/.test(playerSrc));
check('new lessons require images and the wizard cannot turn them off',
    /<input type="checkbox" id="cc-images-enabled" checked disabled/.test(builderSrc) &&
        /const imagesEnabled = true;/.test(builderSrc) &&
        /imageSettings: function\(\) \{ return \{ enabled: true \}; \}/.test(manifestBuilderSrc) &&
        /planned\.imageSettings = Object\.assign\(\{\}, planned\.imageSettings \|\| \{\}, \{enabled: true\}\)/.test(manifestBuilderSrc));
check('new learning slides always request an image, but activity slides do not',
    /const imageGenEnabled = true;/.test(generatorSrc) &&
        /const needsImage = imageGenEnabled && !isActivitySection/.test(generatorSrc) &&
        /image: isActivitySection \? null : topicImage/.test(generatorSrc));
check('legacy course cards and list items are included in the stagger animation',
    playerSrc.includes('.cc5-card, .cc5-accent-card, .cc5-requirement-card') &&
        playerSrc.includes('.cc5-standard-checklist > li'));
check('section-level key takeaways are absent from the learner card renderer',
    !cardSlotsSrc.includes('section.keyTakeaway'));
check('saved key-takeaway cards are filtered from both section card layouts',
    /card\.cardType !== 'key-takeaways'/.test(playerSrc) &&
        /section\.cardType !== 'key-takeaways'/.test(playerSrc));
check('named lesson cards reveal and scroll as the section voice reaches them',
    /var newCard = step > state\.maxRevealedStep/.test(cardSyncSrc) &&
        /self\.revealProseCard\(\$stepGrid, step, newCard\)/.test(cardSyncSrc) &&
        !/audio\.pause\(\)/.test(cardSyncSrc));
check('per-card voiceover reveals and plays the next lesson card automatically',
    /section\.slideType !== 'activity' && self\._narrationActive !== false/.test(playerSrc) &&
        /self\.revealProseCard\(\$nextGrid, _nextStep, true\)/.test(playerSrc) &&
        /self\.playPreparedCardNarration\(section, _next\)/.test(playerSrc));
check('automatic card playback uses saved audio without generating paid replacements',
    /playPreparedCardNarration: function\(section, cardIndex\)/.test(playerSrc) &&
        /url === 'pregenerated'/.test(playerSrc) &&
        /Autoplay must not create a paid clip/.test(playerSrc));
check('separate Activity slides stay out of card voiceover animation',
    /section\.slideType === 'activity'/.test(cardSyncSrc) &&
        playerCss.includes('.cc5-prose-grid.cc5-step-grid > .cc5-step-card {\n    animation: cc5-prose-rise'));
check('hidden saved takeaway cards are skipped by per-card voiceover',
    /isNarratedCardRendered: function\(cardIndex\)/.test(playerSrc) &&
        /this\.isNarratedCardRendered\(parts\[i\]\.cardIndex\)/.test(playerSrc));

console.log('\n' + (checks - failures) + '/' + checks + ' passed');
process.exit(failures ? 1 : 0);
