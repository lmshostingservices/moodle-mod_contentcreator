/* eslint-env node */
/**
 * Regression coverage for the legacy-course fixes in player16/player5.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const {JSDOM} = require('jsdom');

const ROOT = path.resolve(__dirname, '..', '..');
const shellSrc = fs.readFileSync(path.join(ROOT, 'amd', 'src', 'cc-player-shell.js'), 'utf8');
const playerSrc = fs.readFileSync(path.join(ROOT, 'amd', 'src', 'player5.js'), 'utf8');
const cardSlotsSrc = fs.readFileSync(path.join(ROOT, 'amd', 'src', 'cc-card-slots.js'), 'utf8');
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

const dom = new JSDOM('<div id="player"><div class="cc5-slide-body">' +
    '<p id="long">First sentence. Second sentence! Third sentence? Fourth sentence.</p>' +
    '<p id="short">One. Two. Three.</p>' +
    '<div class="cc5-activity"><p id="activity">One. Two. Three. Four.</p></div>' +
    '</div></div>');
const $ = require('jquery')(dom.window);
const escapeHtml = function(value) {
    return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
};
const breakLongParagraphs = new Function('escapeHtml', 'return ' +
    extractMethod(playerSrc, 'breakLongParagraphs'))(escapeHtml);
const original = dom.window.document.getElementById('long').textContent;
breakLongParagraphs.call({container: $('#player')});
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

const bulkImages = new Function(
    'Notification', 'getLabel', '$', 'setTimeout',
    'return ' + extractMethod(playerSrc, 'bulkGenerateImages')
)(
    {addNotification: function() {}},
    function(key) {
        return key === 'autoLegacyImagesSkippedNoBilling'
            ? '{count} skipped without a free billing key.'
            : key;
    },
    function() { return {remove: function() {}}; },
    function(callback) { callback(); }
);
let requestedSection = '';
let completed = false;
const imageManifest = {
    topics: [{
        id: 'topic-1',
        sections: [
            {id: 'pictured', slideType: 'learning', image: {url: '/pictured.png'}},
            {id: 'unkeyed', slideType: 'learning'}
        ]
    }]
};
bulkImages.call({
    manifest: imageManifest,
    generateSlideImageBulk: function(id, callback) {
        requestedSection = id;
        callback(true);
    },
    render: function() {}
}, {
    automatic: true,
    legacyOnly: true,
    onComplete: function() { completed = true; }
});
check('automatic image generation skips missing cost-free billing keys',
    requestedSection === '' && completed);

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
check('legacy course cards and list items are included in the stagger animation',
    playerSrc.includes('.cc5-card, .cc5-accent-card, .cc5-requirement-card') &&
        playerSrc.includes('.cc5-standard-checklist > li'));
check('section-level key takeaways are absent from the learner card renderer',
    !cardSlotsSrc.includes('section.keyTakeaway'));
check('saved key-takeaway cards are filtered from both section card layouts',
    /card\.cardType !== 'key-takeaways'/.test(playerSrc) &&
        /section\.cardType !== 'key-takeaways'/.test(playerSrc));

console.log('\n' + (checks - failures) + '/' + checks + ' passed');
process.exit(failures ? 1 : 0);
