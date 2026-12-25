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
 * Draws a course's landscape and per-text-card pictures in the background, one at a time.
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

    /**
     * Draw pictures until the budget is spent, then hand over to the next run.
     */
    public function execute() {
        global $DB;
        // 16.4.13 (Jamie, 25 Dec 2026, 20:29): landscape redraw stopped while pictures move to square. Queued runs end
        // here; the square release queues every course again.
        if (!get_config('mod_contentcreator', 'squarepictures')) {
            mtrace('mod_contentcreator: picture redraw paused (moving to square pictures).');
            return;
        }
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
        if ($more === null) {
            return;
        }
        $next = new self();
        $next->set_custom_data(['ccid' => $ccid]);
        // After repeated failures (no credentials, the service is down), try again in an hour rather than at once.
        $next->set_next_run_time(time() + ($more ? HOURSECS : 60));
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
        while (time() - $start < self::BUDGET) {
            $manifest = json_decode(\mod_contentcreator\manifest_storage::decompress((string)$cc->manifestjson), true);
            $jobs = is_array($manifest) ? \mod_contentcreator\local\pictures::todo($manifest) : [];
            if (!$jobs) {
                mtrace("mod_contentcreator: activity {$cc->id}: all pictures drawn ({$drawn} this run).");
                return null;
            }
            // A picture that keeps failing is skipped for this run, so one bad card never blocks the rest.
            $job = $jobs[min($failed, count($jobs) - 1)];
            if (\mod_contentcreator\local\pictures::draw($cc, $cm, $job)) {
                $drawn++;
                $failed = 0;
            } else {
                $failed++;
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
