/**
 * 16.4.0: the server converts an older course's challenge into knowledge checks, so its copy of the
 * Flip & Learn and Category Sort harvest (classes/local/kc/legacy.php) must give exactly what
 * player5.js rendered: same cards, same items, same order (the sort uses a seeded shuffle and a cap).
 * tests/php/legacy-parity.php checks this against a real page captured from the live player.
 */
'use strict';

const path = require('path');
const {spawnSync} = require('child_process');

const script = path.join(__dirname, '..', 'php', 'legacy-parity.php');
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
    console.error('  FAIL the server port of Flip & Learn / Category Sort no longer matches player5.js');
    process.exit(1);
}
console.log('  PASS legacy conversion matches the player');
