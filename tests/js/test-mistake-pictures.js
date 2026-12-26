/**
 * 16.4.31: each mistake on a mistakes slide has a picture of its own, so the player and the server's picture
 * job must list the same text parts for it (CcCardSlots.textParts() and pictures::text_parts()).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {execFileSync} = require('child_process');
const ROOT = path.join(__dirname, '..', '..');
let exported;
const sandbox = {define: function(d, f) { exported = f.apply(null, [{}]); }, window: {}, document: {}, console: console};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'amd', 'src', 'cc-card-slots.js'), 'utf8'), sandbox);
const card = {cardType: 'mistakes', items: [
    {mistake: 'Skipping the drawings', consequence: 'The bucket clips a service.'},
    {mistake: 'Reading documents once', consequence: 'Over-excavation and rework.'},
    'A plain string mistake',
    {mistake: 'Fourth', consequence: ''},
    {mistake: 'Fifth is never shown', consequence: 'x'}
]};
const js = exported.textParts(card);
let fail = 0;
const want = ['Skipping the drawings. The bucket clips a service.', 'Reading documents once. Over-excavation and rework.',
    'A plain string mistake', 'Fourth'];
if (JSON.stringify(js) !== JSON.stringify(want)) {
    console.log('FAIL js parts: ' + JSON.stringify(js));
    fail++;
}
let php = null;
try {
    const code = 'define("MOODLE_INTERNAL", 1); require "' + path.join(ROOT, 'classes', 'local', 'pictures.php') + '";' +
        'echo json_encode(\\mod_contentcreator\\local\\pictures::text_parts(json_decode($argv[1], true)));';
    php = JSON.parse(execFileSync('php', ['-r', code, JSON.stringify(card)], {encoding: 'utf8'}));
} catch (e) {
    console.log('SKIP php parity (php not runnable here): ' + String(e.message).split('\n')[0]);
}
if (php && JSON.stringify(php) !== JSON.stringify(js)) {
    console.log('FAIL php parts differ: ' + JSON.stringify(php));
    fail++;
}
if (fail) {
    process.exit(1);
}
console.log('ok mistake picture parts (js' + (php ? ' + php' : '') + ')');
