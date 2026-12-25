/**
 * Every this.x() / self.x() the player shell calls must be a method it defines.
 *
 * 16.4.13 deleted seekSharedClipToPeek while editing the picture helpers next to it. The bar's Play
 * button still called it, threw, and stayed locked for the rest of the visit: after Next, Play did nothing.
 * Nothing caught it because the call is only reached on a click. This test reads the source instead.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
// Calls on DOM nodes or other objects that happen to be named self/this in a nested function.
const NOT_METHODS = ['closest', 'getBoundingClientRect', 'dispatchEvent'];

module.exports = function run() {
    const failures = [];
    let pass = 0;
    const files = ['amd/src/cc-player-shell.js', 'amd/src/player5.js'];
    files.forEach(function (f) {
        const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
        const defs = new Set();
        let m;
        const reDef = /^\s*([A-Za-z_]\w*)\s*:\s*function/gm;
        while ((m = reDef.exec(s))) { defs.add(m[1]); }
        const reAssign = /(?:this|self)\.([A-Za-z_]\w*)\s*=\s*function/g;
        while ((m = reAssign.exec(s))) { defs.add(m[1]); }
        const missing = new Set();
        const reCall = /\b(?:this|self)\.([A-Za-z_]\w*)\(/g;
        while ((m = reCall.exec(s))) {
            const name = m[1];
            if (defs.has(name) || NOT_METHODS.indexOf(name) >= 0) { continue; }
            // A call guarded by "typeof self.x === 'function'" is allowed.
            if (new RegExp("typeof\\s+(?:this|self)\\." + name + "\\s*===\\s*'function'").test(s)) { continue; }
            missing.add(name);
        }
        if (missing.size === 0) {
            pass++;
        } else {
            failures.push({ name: f + ' calls only methods it defines', err: 'undefined: ' + [...missing].join(', ') });
        }
    });
    return { name: 'player methods called are defined', pass: pass, total: files.length, failures: failures };
};

if (require.main === module) {
    const r = module.exports();
    r.failures.forEach(function (f) { console.log('  FAIL ' + f.name + '\n       ' + f.err); });
    console.log((r.failures.length ? 'FAILED ' : 'ok  ') + r.pass + '/' + r.total + ' ' + r.name);
    process.exit(r.failures.length ? 1 : 0);
}
