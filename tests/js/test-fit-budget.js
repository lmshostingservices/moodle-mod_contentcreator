/* eslint-env node */
/**
 * v16.0.18: saved cards are measured against the same word ranges new content is written to.
 *
 * Run:  node tests/js/test-fit-budget.js      (exit 0 = pass, 1 = fail)
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

let failures = 0;
const check = function(label, ok, detail) {
    if (ok) { console.log('  ok   ' + label); return; }
    failures++;
    console.log('  FAIL ' + label + (detail ? '\n         ' + detail : ''));
};

let B = null;
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', '..', 'amd', 'src', 'cc-fit-budget.js'), 'utf8'), {
    define: function(deps, factory) { B = factory(); }
});
const w = function(n) { return new Array(n + 1).join('word ').trim(); };
const specs = {
    'hook-scenario': [
        {path: 'sceneParts[].title', label: 'title', min: 3, max: 5},
        {path: 'sceneParts[].text', alias: ['keyPoints[].text'], label: 'text', min: 46, max: 56}
    ],
    'concept-explainer': [{path: 'keyInfo', label: 'obligation line', min: 25, max: 35}]
};

console.log('cc-fit-budget');
let a = B.auditCard(specs, {cardType: 'hook-scenario', sceneParts: [{title: w(4), text: w(50)}, {title: w(4), text: w(52)}]});
check('a card inside its ranges is clean', !a.over.length && !a.short.length);
a = B.auditCard(specs, {cardType: 'hook-scenario', sceneParts: [{title: w(4), text: w(50)}, {title: w(4), text: w(110)}]});
check('a long panel is reported with its number and count', a.over.length === 1 && a.over[0].n === 2 && a.over[0].words === 110);
a = B.auditCard(specs, {cardType: 'hook-scenario', sceneParts: [{title: w(4), text: w(60)}]});
check('a few words over the ceiling is tolerated', !a.over.length);
a = B.auditCard(specs, {cardType: 'hook-scenario', sceneParts: [{title: w(4), text: w(20)}]});
check('a short panel is reported as short', a.short.length === 1);
a = B.auditCard(specs, {cardType: 'hook-scenario', keyPoints: [{text: w(120)}]});
check('the vendor alias is read', a.over.length === 1);
a = B.auditCard(specs, {cardType: 'concept-explainer', keyInfo: w(80)});
check('a plain string field is measured', a.over.length === 1);
const r = B.auditCourse(specs, [{id: 't1', sections: [{id: 's1', cards: [
    {cardType: 'hook-scenario', sceneParts: [{title: w(4), text: w(50)}]},
    {cardType: 'hook-scenario', sceneParts: [{title: w(4), text: w(150)}]}]}]}]);
check('course audit counts cards and lists the one over', r.cards === 2 && r.over === 1 && r.list[0].cardIndex === 1 && r.list[0].topicId === 't1');
a = B.auditCard(specs, {cardType: 'unknown'});
check('an unknown card type is ignored', !a.over.length && !a.short.length);
console.log(failures ? failures + ' failed' : 'all passed');
process.exit(failures ? 1 : 0);
