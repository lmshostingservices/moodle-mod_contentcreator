/**
 * v16.3.57 FIX-CC-ACTIVITIES-FLOW — activities settings move before Generate.
 *
 * Jamie's rule (23 Dec 2026, 20:04): "There is no point having a secondary step for the
 * activity creation... Put all of the inputs before we press generate course." The old
 * 16.3.55 fix routed the teacher INTO checks.php right after generation with
 * `window.location.href = 'checks.php?...'` - still a forced two-step flow, just one the
 * teacher couldn't skip. This test fails against that code and passes against the real
 * fix: settings decided pre-Generate, AI-written activities folded into the SAME
 * generation run via cc-kc-generator.js, checks.php never auto-opened.
 *
 * It also locks in the credit-estimate rule (bible point 213): kcActivitiesCredits() must
 * be added into BOTH places that compute a total (ccRunTotalCredits and
 * getCreditEstimationHtml), because builder.js has drifted exactly this way before
 * (see the v13.94.8/v13.97 comments already in the file) - a trap this feature could
 * walk straight back into if only one of the two were extended.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

function loadKcGenerator() {
    const ajaxStub = { call: function () { return [Promise.resolve({})]; } };
    const stateStub = { readJson: function (res) { return res; } };
    let mod;
    global.define = function (deps, factory) { mod = factory(ajaxStub, stateStub); };
    // eslint-disable-next-line no-eval
    eval(fs.readFileSync(path.join(ROOT, 'amd/src/cc-kc-generator.js'), 'utf8'));
    delete global.define;
    return mod;
}

module.exports = function run() {
    const builder = fs.readFileSync(path.join(ROOT, 'amd/src/builder.js'), 'utf8');
    const failures = [];
    let pass = 0;
    const check = function (name, ok, err) {
        if (ok) { pass++; } else { failures.push({ name: name, err: err || 'failed' }); }
    };

    console.log('pre-generate activities settings (16.3.57)');

    // -----------------------------------------------------------------------
    // 1. The old forced redirect is gone (as a real statement - a comment may still mention
    //    the old code for history, so a literal match preceded by a backtick doesn't count).
    check('builder.js no longer redirects to checks.php on save success',
        !/(?<!`)window\.location\.href\s*=\s*['"]checks\.php/.test(builder));

    // -----------------------------------------------------------------------
    // 2. The settings panel exists and is wired before Generate, not after.
    check('renderActivitiesPanel is defined', /const renderActivitiesPanel\s*=/.test(builder));
    check('renderStep3 (the step BEFORE Generate is pressed) renders the activities panel',
        (function () {
            const i = builder.indexOf('const renderStep3');
            if (i === -1) { return false; }
            const body = builder.slice(i, builder.indexOf('\n    const ', i + 20));
            return /renderActivitiesPanel\(\)/.test(body);
        })());
    check('loadActivitiesSettings is awaited during the step2->step3 transition, not after Generate',
        (function () {
            const i = builder.indexOf('const handleNextStep');
            if (i === -1) { return false; }
            const body = builder.slice(i, builder.indexOf('\n    const ', i + 20));
            return /await loadActivitiesSettings\(\)/.test(body);
        })());

    // -----------------------------------------------------------------------
    // 3. Generate's success path writes activities in the SAME run via the shared module.
    check('the Generate success path calls KcGenerator.generateAll in the same run',
        /KcGenerator\.generateAll\(/.test(builder));
    check('a partial-activities-failure notice exists (bible point 215) rather than a silent "done"',
        /showActivitiesPartialFailureNotice/.test(builder) && /msgkcpartialfail/.test(builder));
    check('the shared runActivitiesThenLock() helper both writes activities and ends on renderLocked()',
        (function () {
            const i = builder.indexOf('const runActivitiesThenLock');
            if (i === -1) { return false; }
            const body = builder.slice(i, builder.indexOf('\n    const ', i + 20));
            return /KcGenerator\.generateAll\(/.test(body) && /renderLocked\(\)/.test(body);
        })());
    check('triggerFailedRegeneration\'s no-failures branch also runs runActivitiesThenLock(), ' +
        'not the old checks.php redirect (an old course reopened with nothing to fix must still ' +
        'honour its saved activities settings - bible point 214)',
        (function () {
            const i = builder.indexOf('const triggerFailedRegeneration');
            if (i === -1) { return false; }
            const body = builder.slice(i, builder.indexOf('if (failedCount === 0)', i) + 1200);
            return /runActivitiesThenLock\(\)/.test(body);
        })());

    // -----------------------------------------------------------------------
    // 4. Credit estimate (bible point 213): one combined total, in BOTH places that compute it.
    check('kcActivitiesCredits() is folded into ccRunTotalCredits',
        (function () {
            const i = builder.indexOf('const ccRunTotalCredits');
            if (i === -1) { return false; }
            const body = builder.slice(i, builder.indexOf('\n    const ', i + 20));
            return /kcActivitiesCredits\(\)/.test(body);
        })());
    check('kcActivitiesCredits() is folded into getCreditEstimationHtml (not re-derived separately)',
        (function () {
            const i = builder.indexOf('const getCreditEstimationHtml');
            if (i === -1) { return false; }
            const body = builder.slice(i, builder.indexOf('\n    const ', i + 20));
            return /kcActivitiesCredits\(\)/.test(body);
        })());
    check('updateCreditEstimation reuses getCreditEstimationHtml rather than re-deriving the formula',
        (function () {
            const i = builder.indexOf('const updateCreditEstimation');
            if (i === -1) { return false; }
            const body = builder.slice(i, builder.indexOf('\n    const ', i + 20));
            return /getCreditEstimationHtml\(\)/.test(body);
        })());

    // -----------------------------------------------------------------------
    // 5. The extracted engine itself: plan()/extras() behave as cc-checks-admin.js's did.
    const KcGenerator = loadKcGenerator();
    check('cc-kc-generator.js exports extras()', typeof KcGenerator.extras === 'function');
    check('cc-kc-generator.js exports plan()', typeof KcGenerator.plan === 'function');
    const slotsFor = function (topicid, count) {
        return Array.from({length: count}, function () { return {topicid: topicid}; });
    };
    if (typeof KcGenerator.extras === 'function') {
        check('extras(): first 3 slots in a topic are free',
            KcGenerator.extras(slotsFor('t1', 3)).credits === 0);
        check('extras(): the 4th slot in the same topic costs 2 credits',
            KcGenerator.extras(slotsFor('t1', 4)).credits === 2);
        check('extras(): no slots costs nothing',
            KcGenerator.extras([]).credits === 0);
        check('extras(): the free allowance is PER topic, not shared across topics',
            KcGenerator.extras(slotsFor('t1', 3).concat(slotsFor('t2', 3))).credits === 0);
    }

    console.log(pass + '/' + (pass + failures.length) + ' checks passed');
    failures.forEach(function (f) { console.log('  FAIL ' + f.name + (f.err ? ' - ' + f.err : '')); });
    return failures.length === 0;
};

if (require.main === module) {
    process.exit(module.exports() ? 0 : 1);
}
