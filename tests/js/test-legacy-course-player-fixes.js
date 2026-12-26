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
const player16Css = fs.readFileSync(path.join(ROOT, 'styles', 'player16.css'), 'utf8');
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
        '<p id="long">First sentence explains how to prepare the materials before beginning the task, including any checks needed to confirm they are safe and ready. Second sentence identifies the correct equipment and explains how the learner can confirm that every item meets the required standard. Third sentence describes the actions that the learner should follow carefully and the order they should happen. Fourth sentence explains how to record the result, report a concern and make sure the next person understands what has happened.</p>' +
        '<p id="short">One. Two. Three.</p>' +
        '<p id="medium">First, this is a long instruction with enough detail for a learner to understand the normal process, notice an important difference and apply the correct action when it matters in their work. Second, this additional sentence explains how to check the result, record the outcome and share it clearly with the next person who needs to continue the task.</p>' +
        '<p id="cjk">' + ('学習者は安全な作業手順を確認し必要な道具を準備してから作業を始めます。'.repeat(2) +
            '作業が終わったら結果を記録し問題があれば担当者に報告して次の対応を確認します。'.repeat(2)) + '</p>' +
        '<div class="cc5-activity"><p id="activity">One. Two. Three. Four.</p></div>' +
        '</div></div>');
    const $ = jqueryFactory(dom.window);
    const breakLongParagraphs = new Function('return ' +
        extractMethod(playerSrc, 'breakLongParagraphs'))();
    const original = dom.window.document.getElementById('long').textContent;
    const mediumOriginal = dom.window.document.getElementById('medium').textContent;
    const cjkOriginal = dom.window.document.getElementById('cjk').textContent;
    breakLongParagraphs.call({container: $(dom.window.document.getElementById('player'))});
    const long = dom.window.document.getElementById('long');
    check('long legacy text becomes two separate paragraphs',
        long.tagName === 'P' && long.nextElementSibling.tagName === 'P');
    check('splitting preserves all original words, punctuation and spacing',
        long.textContent + long.nextElementSibling.textContent === original);
    check('short paragraphs remain untouched',
        dom.window.document.getElementById('short').textContent === 'One. Two. Three.' &&
            Array.from(dom.window.document.querySelector('.cc5-slide-body').children)
                .filter(function(child) { return child.tagName === 'P'; }).length === 7);
    const medium = dom.window.document.getElementById('medium');
    check('two-sentence legacy blocks split when they are long enough to need it',
        medium.nextElementSibling.tagName === 'P' &&
            medium.textContent + medium.nextElementSibling.textContent === mediumOriginal);
    const cjk = dom.window.document.getElementById('cjk');
    check('long Japanese text also splits at sentence boundaries',
        cjk.nextElementSibling.tagName === 'P' &&
            cjk.textContent + cjk.nextElementSibling.textContent === cjkOriginal);
    check('activity copy is not split into extra paragraphs',
        dom.window.document.getElementById('activity').parentElement.querySelectorAll('p').length === 1);

    let activityObserver;
    dom.window.IntersectionObserver = function(callback) {
        this.callback = callback;
        this.observe = function() {};
        this.disconnect = function() {};
        activityObserver = this;
    };
    const activityDom = new JSDOM('<div id="player"><div class="cc5-slide-content">' +
        '<div class="cc5-slide-image-container"></div><div class="cc5-slide-body">' +
        '<div class="cc5-decision-challenge"></div></div></div></div>');
    activityDom.window.IntersectionObserver = dom.window.IntersectionObserver;
    const $activityDom = jqueryFactory(activityDom.window);
    const observeActivity = new Function('return ' +
        extractMethod(playerSrc, 'setupActivityImageVisibility'))();
    const activityPlayer = {
        container: $activityDom(activityDom.window.document.getElementById('player'))
    };
    observeActivity.call(activityPlayer);
    const challenge = activityDom.window.document.querySelector('.cc5-decision-challenge');
    const slide = challenge.closest('.cc5-slide-content');
    const slideImage = slide.querySelector('.cc5-slide-image-container');
    activityObserver.callback([{target: challenge, isIntersecting: true, intersectionRatio: 0.2}]);
    check('the slide image is hidden while Challenge Mode is on screen',
        slide.classList.contains('cc5-activity-in-view') &&
            slideImage.getAttribute('aria-hidden') === 'true');
    activityObserver.callback([{target: challenge, isIntersecting: false, intersectionRatio: 0}]);
    check('the learning image returns when Challenge Mode leaves the screen',
        !slide.classList.contains('cc5-activity-in-view') &&
            !slideImage.hasAttribute('aria-hidden'));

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
let navigationPauseDelegated = false;
pauseVoiceover.call({
    player: {
        pauseNarrationRun: function() { navigationPauseDelegated = true; },
        currentAudio: {paused: false, pause: function() {}}
    }
});
check('Next and left-menu navigation use the same narration pause handler',
    navigationPauseDelegated);

// FIX-CC-PKG-ZIP-JSDOM-GUARD (2026-12-25): these DOM-driven checks ran unconditionally even
// though JSDOM/jquery may not be installed (as inside a release zip, which intentionally ships
// without node_modules). That crashed `node tests/js/run-all.js` with "JSDOM is not a
// constructor" whenever the release-verification gate (tools/package.sh) ran this suite from
// inside the built zip - it never actually failed in the working tree because jsdom/jquery were
// always present there. Guarded the same way the two DOM blocks above already are.
if (JSDOM && jqueryFactory) {
    const pauseDom = new JSDOM('<div id="player"><button class="cc5-voiceover-btn-large cc5-playing cc5-loading" data-section-id="slide-1"></button>' +
        '<button class="cc5-voiceover-pause-btn" data-section-id="slide-1" style="display:block"></button></div>');
    const $pauseDom = jqueryFactory(pauseDom.window);
    const pausePlayer = {
        _narrationActive: true,
        _narrationSectionId: 'slide-1',
        _narrationToken: 10,
        voiceoverLoading: {'slide-1': true},
        currentAudio: null,
        container: $pauseDom(pauseDom.window.document.getElementById('player'))
    };
    const pauseNarrationRun = new Function('$', 'return ' +
        extractMethod(playerSrc, 'pauseNarrationRun'))(jqueryFactory(pauseDom.window));
    check('Play/Pause can stop a voiceover while its clip is still loading',
        pauseNarrationRun.call(pausePlayer, 'slide-1') &&
            pausePlayer._narrationActive === false &&
            pausePlayer._narrationToken === 11 &&
            !pauseDom.window.document.querySelector('.cc5-voiceover-btn-large').classList.contains('cc5-playing') &&
            pauseDom.window.document.querySelector('.cc5-voiceover-pause-btn').style.display === 'none' &&
            pausePlayer.voiceoverLoading['slide-1'] === true);
    pauseDom.window.document.querySelector('.cc5-voiceover-btn-large').classList.add('cc5-playing');
    pauseDom.window.document.querySelector('.cc5-voiceover-pause-btn').style.display = 'block';
    const gapPlayer = {
        _narrationActive: true,
        _narrationSectionId: 'slide-1',
        _narrationToken: 30,
        voiceoverLoading: {},
        currentAudio: null,
        container: pausePlayer.container
    };
    check('Play/Pause also works between two card clips',
        pauseNarrationRun.call(gapPlayer, 'slide-1') &&
            gapPlayer._narrationActive === false &&
            gapPlayer._narrationToken === 31 &&
            pauseDom.window.document.querySelector('.cc5-voiceover-pause-btn').style.display === 'none');

    let activitySyncTornDown = false;
    const stopForActivity = new Function('return ' +
        extractMethod(playerSrc, 'stopNarrationForActivities'))();
    pauseDom.window.document.querySelector('.cc5-voiceover-btn-large')
        .classList.add('cc5-playing', 'cc5-loading');
    pauseDom.window.document.querySelector('.cc5-voiceover-pause-btn').style.display = 'block';
    const activityStopPlayer = {
        _narrationActive: true,
        _narrationSectionId: 'slide-1',
        _narrationToken: 20,
        voiceoverLoading: {'slide-1': true},
        currentAudio: null,
        currentAudioSectionId: 'slide-1',
        container: pausePlayer.container,
        pauseNarrationRun: pauseNarrationRun,
        teardownVoiceoverSync: function() { activitySyncTornDown = true; }
    };
    stopForActivity.call(activityStopPlayer);
    check('opening an Activity screen cancels pending narration and its timeline sync',
        activityStopPlayer._narrationActive === false &&
            activityStopPlayer._narrationToken === 21 &&
            activitySyncTornDown &&
            pauseDom.window.document.querySelector('.cc5-voiceover-pause-btn').style.display === 'none' &&
            !pauseDom.window.document.querySelector('.cc5-voiceover-btn-large').classList.contains('cc5-playing'));
} else {
    console.log('SKIP: jsdom/jquery not installed - pause/activity-interrupt DOM assertions not run');
}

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
const needOwnImage = new Function('return ' + extractMethod(playerSrc, 'sectionsNeedingOwnImage'))();
bulkImages.call({
    manifest: imageManifest,
    sectionsNeedingOwnImage: needOwnImage,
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
// 16.4.12: older courses' pictures are drawn by the server in the background (task\redraw_pictures), queued on
// upgrade and on every save, so no teacher has to open the course and no browser does the work.
check('old-course pictures are drawn by the server, not by a teacher\'s browser',
    !/window\.CC5Player\.autoGenerateLegacyImages\(\)/.test(playerSrc) &&
    !/window\.CC5Player\.autoGenerateCardImages\(\)/.test(playerSrc) &&
    /pictures::queue/.test(require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'db', 'upgrade.php'), 'utf8')));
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
    sectionsNeedingOwnImage: needOwnImage,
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
    playerSrc.includes('.cc5-card:not(.cc5-prose-card), .cc5-accent-card, .cc5-requirement-card') &&
        playerSrc.includes('.cc5-standard-checklist > li'));
check('prose cards are excluded from the generic stagger (they use their own cc5-prose-rise reveal)',
    playerSrc.includes('.cc5-card:not(.cc5-prose-card)'));
check('voiceover still steps through old cards when their saved setting disabled it',
    /self\.oneCardAtATime\s*\|\|\s*self\.voiceoverEnabled/.test(playerSrc));
check('old five-card lessons keep all cards the same width',
    !playerCss.includes('.cc5-prose-grid > .cc5-prose-card:last-child:nth-child(odd)'));
const designedTilesCssStart = player16Css.indexOf('.cc16 .cc16-ds-tiles {');
const designedTilesCssEnd = player16Css.indexOf('.cc16 .cc5-prose-card .cc16-ds-tile p {', designedTilesCssStart);
const designedTilesCss = player16Css.slice(designedTilesCssStart, designedTilesCssEnd);
check('designed lesson cards use wide rows with text beside the icon',
    designedTilesCss.includes('grid-template-columns: minmax(0, 1fr)') &&
        designedTilesCss.includes('flex-direction: row') &&
        cardSlotsSrc.includes('cc16-ds-tile-copy'));
const previousMethod = new Function('return ' + extractMethod(shellSrc, 'prev'))();
let previousSlideIndex = null;
let previousSyncCount = 0;
const previousShell = {
    player: {
        currentView: 'slides',
        currentSlideIndex: 1,
        navigateToSlide: function(index) { previousSlideIndex = index; }
    },
    state: {layer: null, peek: null},
    screenIn: {querySelector: function() { return null; }, scrollTop: 0},
    pauseVoiceoverForNavigation: function() {},
    continueIfListening: function() {},
    sync: function() { previousSyncCount++; },
    model: {cur: 2, items: [{}, {}, {}]},
    go: function() {}
};
previousMethod.call(previousShell);
check('Back navigates to the previous slide without clicking the hidden player control',
    previousSlideIndex === 0 && previousSyncCount === 1);
check('image-free Activity slides use the full stage with readable text and spacing',
    /cc5-slide-content\.cc5-slide-content\[data-slide-type="activity"\][\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)\s*!important/.test(player16Css) &&
        /cc5-slide-content\[data-slide-type="activity"\]\s*>\s*\.cc5-slide-body[\s\S]*?padding:\s*clamp\(24px,\s*3\.5vw,\s*48px\)/.test(player16Css) &&
        /cc5-slide-content\[data-slide-type="activity"\].*?\.cc5-activity-context[\s\S]*?font-size:\s*18px/.test(player16Css) &&
        /cc5-slide-content\[data-slide-type="activity"\].*?\.cc5-challenge-start-item[\s\S]*?min-height:\s*96px/.test(player16Css) &&
        /cc5-slide-content\[data-slide-type="activity"\].*?\.cc5-challenge-start-label[\s\S]*?font-size:\s*20px/.test(player16Css));
const activitiesSrc = fs.readFileSync(path.join(ROOT, 'amd', 'src', 'cc-activities.js'), 'utf8');
check('older standalone Activity slides render a matching v16 start screen',
    /function renderActivityStartScreen\(activity,\s*opts\)/.test(activitiesSrc) &&
        activitiesSrc.includes('cc16-kci cc16-act-start') &&
        activitiesSrc.includes('data-action="start-legacy-activity"') &&
        playerSrc.includes('CcActivities.renderActivityStartScreen(section.activity') &&
        playerSrc.includes('[data-action="start-legacy-activity"]') &&
        shellSrc.includes("kind: 'actStart'"));
check('older standalone Activity slide types use v16 card, button and start-screen styles',
    playerCss.includes('.cc16-act-start') &&
        player16Css.includes('.cc16 .cc16-act-shell.cc16-act-started > .cc16-act-start') &&
        player16Css.includes('.cc16 .cc5-slide-body .cc5-scenario-branching .cc5-option') &&
        player16Css.includes('.cc16 .cc5-slide-body .cc5-sequence-step') &&
        player16Css.includes('.cc16 .cc5-slide-body .cc5-decision-btn') &&
        player16Css.includes('.cc16 .cc5-slide-body .cc5-reflection-input'));
check('Challenge Mode Start does not shift its parent card on hover',
    /\.cc5-card\.cc5-decision-challenge:hover\s*\{\s*transform:\s*none;/.test(playerCss));
check('Challenge Mode removes the image column only while its activity screen is visible',
    /cc5-activity-in-view/.test(playerSrc) &&
        /cc5-slide-content\.cc5-activity-in-view/.test(player16Css));
check('new-player topic celebrations do not place confetti over learning slides',
    !/c\.className\s*=\s*'cc16-confetti'/.test(shellSrc));
check('Activity completion keeps its confetti inside the completion screen',
    /_fireConfetti: function\(\$container\)/.test(playerSrc) &&
        !/if\s*\(cc16On\)\s*\{\s*return;/.test(playerSrc.slice(
            playerSrc.indexOf('_fireConfetti: function($container)'),
            playerSrc.indexOf('_fireConfetti: function($container)') + 250
        )));
check('section-level key takeaways are absent from the learner card renderer',
    !cardSlotsSrc.includes('section.keyTakeaway'));
check('saved key-takeaway cards are filtered from both section card layouts',
    /card\.cardType !== 'key-takeaways'/.test(playerSrc) &&
        /section\.cardType !== 'key-takeaways'/.test(playerSrc));
check('named lesson cards reveal and scroll as the section voice reaches them',
    /var newCard = step > state\.maxRevealedStep/.test(cardSyncSrc) &&
        /self\.revealProseCard\(\$stepGrid, step, newCard\)/.test(cardSyncSrc) &&
        /state\.holdFor = idx/.test(cardSyncSrc));
// FIX-CC-PKG-ZIP-JSDOM-GUARD (2026-12-25): same unguarded-JSDOM issue as above - this block
// crashed the suite whenever jsdom/jquery are absent (always true inside a release zip, by
// design), which is exactly the environment tools/package.sh verifies in. Only the two
// non-DOM checks at the end (automatic card playback / separate Activity slides / hidden
// takeaway cards) are plain regex-on-source checks and don't need the guard, but they're kept
// inside it here because they depend on `syncReveals`/`secondSyncedCard` existing; the truly
// independent ones were split out below.
if (JSDOM && jqueryFactory) {
    const syncDom = new JSDOM('<div id="player"><div class="cc5-prose-grid cc5-step-grid" data-prose-seq>' +
        '<article data-prose-index="0" data-vo-card="0" class="cc5-prose-card"><div class="cc5-flow-badge"></div></article>' +
        '<article data-prose-index="1" data-vo-card="1" class="cc5-prose-card cc5-prose-hidden"><div class="cc5-flow-badge"></div></article>' +
        '</div></div>');
    const $syncDom = jqueryFactory(syncDom.window);
    const syncCallbacks = {};
    const syncAudio = {
        duration: 10,
        currentTime: 0,
        paused: false,
        pause: function() { this.paused = true; },
        addEventListener: function(name, callback) { syncCallbacks[name] = callback; }
    };
    const setupCardSync = new Function('$', 'CcState', '_voWeight', 'CC_STEP_SEL', 'return ' +
        extractMethod(playerSrc, 'setupCardVoiceoverSync'))(
        $syncDom,
        {buildCardVoiceoverSegments: function() {
            return [
                {cardIndex: 0, text: 'The first lesson card has an explanation.'},
                {cardIndex: 1, text: 'The second lesson card has another explanation.'}
            ];
        }},
        function(text) { return String(text).length; },
        '[data-prose-index]'
    );
    const syncReveals = [];
    const syncPlayer = {
        container: $syncDom(syncDom.window.document.getElementById('player')),
        manifest: {},
        revealProseCard: function(grid, index, isNew) {
            syncReveals.push({index: index, isNew: isNew});
            grid.find('[data-prose-index="' + index + '"]').removeClass('cc5-prose-hidden');
        },
        applyProseGate: function() {}
    };
    setupCardSync.call(syncPlayer, syncAudio, {id: 'slide-1', slideType: 'learning'});
    syncAudio.currentTime = 0.5;
    syncCallbacks.timeupdate();
    syncAudio.currentTime = 6;
    syncCallbacks.timeupdate();
    const secondSyncedCard = syncDom.window.document.querySelector('[data-vo-card="1"]');
    check('the voice stops at the end of a card and never reveals the next one itself',
        !syncReveals.some(function(reveal) { return reveal.index === 1; }) &&
            secondSyncedCard.classList.contains('cc5-prose-hidden') &&
            syncAudio.paused === true);
} else {
    console.log('SKIP: jsdom/jquery not installed - per-card voiceover sync DOM assertions not run');
}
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
