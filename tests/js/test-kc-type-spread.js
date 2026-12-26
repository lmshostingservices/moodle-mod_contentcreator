/**
 * 16.4.38: a knowledge check plan uses every ticked question type before any repeats. The old formula
 * types[(i * 7 + floor(i / n)) % n] stepped by 7, so with 7, 14 or 21 types ticked it reached only a few
 * of them (21 ticked, 40 questions: 6 types). Both planners (checks page and wizard) must spread evenly.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let fail = 0;
['cc-checks-admin.js', 'cc-kc-generator.js'].forEach(function(f) {
    const src = fs.readFileSync(path.join(ROOT, 'amd', 'src', f), 'utf8');
    const m = src.match(/s\.type = types\.length \? (types\[[^\]]+\]) : null;/);
    if (!m) {
        console.log('FAIL ' + f + ': type assignment not found');
        fail++;
        return;
    }
    // Evaluate the planner's own expression for every count of ticked types and plan size.
    const pick = new Function('types', 'i', 'return ' + m[1] + ';');
    for (let n = 1; n <= 21; n++) {
        const types = Array.from({length: n}, (_, k) => 't' + k);
        for (const size of [3, 8, 24, 40, 100]) {
            const used = new Set();
            for (let i = 0; i < size; i++) {
                used.add(pick(types, i));
            }
            if (used.size !== Math.min(n, size)) {
                console.log('FAIL ' + f + ': ' + n + ' types, ' + size + ' questions used only ' + used.size);
                fail++;
                return;
            }
        }
    }
});
if (fail) {
    process.exit(1);
}
console.log('ok every ticked question type is used (checks page + wizard)');
