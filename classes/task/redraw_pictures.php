<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// Moodle is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with Moodle.  If not, see <http://www.gnu.org/licenses/>.

namespace mod_contentcreator\task;

/**
 * Draws a course's square slide and per-text-card pictures in the background, one at a time.
 *
 * Runs for about four minutes, then queues itself again, so a large course never holds a cron runner for long and
 * other sites' work gets its turn. Free to the teacher: see \mod_contentcreator\local\pictures.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class redraw_pictures extends \core\task\adhoc_task {
    /** @var int Seconds of work per run. */
    const BUDGET = 240;

    /** @var int Pictures drawn in this run. */
    protected $drawn = 0;

    /** @var string The last reason a picture could not be drawn in this run. */
    protected $lasterror = '';

    /**
     * 16.4.50: keep the outcome of each activity's latest run, so the plugin settings page can say why pictures are
     * still missing (a failing run was only ever written to the cron log).
     *
     * @param int $ccid Activity instance id.
     * @param bool|null $more Null when every picture is drawn; true when the run stopped on repeated failures.
     * @param int $drawn Pictures drawn in this run.
     * @param string $error The last reason a picture failed, or ''.
     */
    public static function record(int $ccid, ?bool $more, int $drawn, string $error): void {
        $all = json_decode((string)get_config('mod_contentcreator', 'picturestatus'), true);
        $all = is_array($all) ? $all : [];
        $all[$ccid] = ['at' => time(), 'done' => $more === null, 'drawn' => $drawn,
            'error' => \core_text::substr($error, 0, 200)];
        // Newest 20 activities only.
        uasort($all, function ($a, $b) {
            return ($b['at'] ?? 0) <=> ($a['at'] ?? 0);
        });
        set_config('picturestatus', json_encode(array_slice($all, 0, 20, true)), 'mod_contentcreator');
    }

    /**
     * Draw pictures until the budget is spent, then hand over to the next run.
     */
    public function execute() {
        global $DB;
        $data = $this->get_custom_data();
        $ccid = (int)($data->ccid ?? 0);
        $cc = $ccid ? $DB->get_record('contentcreator', ['id' => $ccid], 'id, course, manifestjson') : null;
        if (!$cc || empty($cc->manifestjson)) {
            return;
        }
        $cm = get_coursemodule_from_instance('contentcreator', $cc->id, $cc->course, false, IGNORE_MISSING);
        if (!$cm) {
            return;
        }
        // 16.4.62 (Jamie, 27 Dec 2026, ~$500 of picture charges): only activities a teacher has opened in the last
        // two weeks, and only while the site setting is on. A dormant course is left alone, not redrawn in full, and
        // this run does not queue another; the next time a teacher opens the activity it is queued again.
        if (!\mod_contentcreator\local\pictures::enabled()) {
            mtrace("mod_contentcreator: activity {$ccid}: background pictures are switched off; stopping.");
            return;
        }
        if (!\mod_contentcreator\local\pictures::active($ccid)) {
            mtrace("mod_contentcreator: activity {$ccid}: no teacher has opened it recently; pictures left as they are.");
            return;
        }
        // One run per course at a time: a second run queued by a teacher's save simply ends here.
        $lock = \core\lock\lock_config::get_lock_factory('mod_contentcreator')->get_lock('redraw_' . $ccid, 0);
        if (!$lock) {
            return;
        }
        try {
            $more = $this->run($cc, $cm);
        } finally {
            $lock->release();
        }
        self::record($ccid, $more, $this->drawn, $this->lasterror);
        if ($more === null) {
            return;
        }
        $next = new self();
        $next->set_custom_data(['ccid' => $ccid]);
        // After repeated failures (no credentials, the service is down), try again in ten minutes rather than at once.
        $next->set_next_run_time(time() + ($more ? 10 * MINSECS : 60));
        // Not de-duplicated: this run's own record still exists until it finishes.
        \core\task\manager::queue_adhoc_task($next);
    }

    /**
     * Draw until the budget is spent.
     *
     * @param \stdClass $cc
     * @param \stdClass $cm
     * @return bool|null Null when the course is finished; otherwise true if the last pictures kept failing.
     */
    protected function run(\stdClass $cc, \stdClass $cm): ?bool {
        $start = time();
        $failed = 0;
        $drawn = 0;
        $this->drawn = 0;
        $this->lasterror = '';
        $skip = [];
        while (time() - $start < self::BUDGET) {
            $manifest = json_decode(\mod_contentcreator\manifest_storage::decompress((string)$cc->manifestjson), true);
            $jobs = is_array($manifest) ? \mod_contentcreator\local\pictures::todo($manifest) : [];
            if (!$jobs) {
                mtrace("mod_contentcreator: activity {$cc->id}: all pictures drawn ({$drawn} this run).");
                return null;
            }
            // 16.4.51: a picture that fails is skipped for the rest of this run, so one bad card never blocks the rest
            // (before, the same first three pictures were retried every run and nothing after them was ever drawn).
            $job = null;
            foreach ($jobs as $j) {
                if (empty($skip[$j['t'] . '/' . $j['s'] . '/' . $j['k'] . '/' . $j['side'] . '/' . $j['part']])) {
                    $job = $j;
                    break;
                }
            }
            if ($job === null) {
                break;
            }
            if (\mod_contentcreator\local\pictures::draw($cc, $cm, $job)) {
                $drawn++;
                $this->drawn = $drawn;
                $failed = 0;
            } else {
                $this->lasterror = \mod_contentcreator\local\pictures::$lasterror;
                $skip[$job['t'] . '/' . $job['s'] . '/' . $job['k'] . '/' . $job['side'] . '/' . $job['part']] = true;
                mtrace("mod_contentcreator: activity {$cc->id}: picture not drawn: " .
                    \mod_contentcreator\local\pictures::$lasterror);
                // Only the service failing (no key, no credits, no answer) stops the run; a card that cannot be drawn
                // (no words to draw from, removed, or chosen by the teacher) is just skipped.
                if (
                    strpos(\mod_contentcreator\local\pictures::$lasterror, 'slide ') !== 0 &&
                        strpos(\mod_contentcreator\local\pictures::$lasterror, 'teacher ') !== 0
                ) {
                    $failed++;
                }
                if ($failed >= 3) {
                    break;
                }
            }
            sleep(2);
        }
        mtrace("mod_contentcreator: activity {$cc->id}: {$drawn} pictures drawn this run; more to come.");
        return $failed >= 3;
    }
}
