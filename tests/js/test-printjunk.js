/**
 * 16.4.0: browser print headers pasted in from a PDF are removed from course text, and nothing else changes.
 * tests/php/printjunk-strip.php holds the cases, every one a form found in the live Harbourline course.
 */

const path = require('path');
const {spawnSync} = require('child_process');

const script = path.join(__dirname, '..', 'php', 'printjunk-strip.php');
const run = spawnSync('php', [script], {encoding: 'utf8'});
if (run.error) {
    console.error('  FAIL php is needed for this suite: ' + run.error.message);
    process.exit(1);
}
process.stdout.write((run.stdout || '').split('\n').filter(Boolean).map(function(l) {
    return '  ' + l + '\n';
}).join(''));
if (run.status !== 0) {
    console.error((run.stderr || '').trim());
    console.error('  FAIL print header clean-up regressed');
    process.exit(1);
}
console.log('  PASS print headers are removed and nothing else changes');

// The builder's copy (cc-state.js) must give exactly what the server's does, on the same cases.
const fs = require('fs');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'amd', 'src', 'cc-state.js'), 'utf8');
const start = src.indexOf('    var PRINT_HEADER');
const end = src.indexOf('    /**\n     * Remove pasted print headers and footers from every string');
if (start < 0 || end < 0) {
    console.error('  FAIL stripPrintJunk not found in cc-state.js');
    process.exit(1);
}
const stripPrintJunk = new Function(src.slice(start, end) + '\nreturn stripPrintJunk;')();
const h = '5/5/26, 2:45 PM Excavator Operations Preparation\nhttps://chatgpt.com/c/69f98b02-2d20-839a-8ae0-4915d8bf1837';
const cases = [
    ['the real job is not just digging, it is\n' + h + ' 2/49\nchecking the plan first.',
        'the real job is not just digging, it is\n checking the plan first.'],
    ['organise the work area.\n' + h + ' 48/49\n' + h + ' 49/49', 'organise the work area.'],
    ['deliveries, and 5/5/26, 2:45 PM Excavator Operations Preparation https://chatgpt. com/c/69f98b02 9/49 other crews.',
        'deliveries, and other crews.'],
    ['Soil and 5/5/26, 2:45 PM Excavator Operations Preparation https://chatgpt.', 'Soil and'],
    ['Start at 6:30am and check https://example.com/plan first.', 'Start at 6:30am and check https://example.com/plan first.'],
    ['On 5/5/26, 2:45 PM the crew met.', 'On 5/5/26, 2:45 PM the crew met.'],
    ['right matters. ChatGPT-Prompt-VET (1)\nChatGPT-Prompt-VET (1)(\u2026\nDocument', 'right matters.'],
    ['Intro\nPage 3 of 12\nMore\n7/49\nThe 24/7 service runs.', 'Intro\n\nMore\n\nThe 24/7 service runs.'],
    ['A normal sentence about ChatGPT and a Document review.', 'A normal sentence about ChatGPT and a Document review.'],
];
let bad = 0;
cases.forEach(function(c) {
    const got = stripPrintJunk(c[0]);
    if (got !== c[1]) {
        bad++;
        console.error('  FAIL builder copy: ' + JSON.stringify(got));
    }
});
if (bad) {
    process.exit(1);
}
console.log('  PASS builder copy (cc-state.js) gives the same results');
