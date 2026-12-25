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

/**
 * 16.4.0: print headers pasted in from a PDF are removed, and nothing else is touched.
 *
 * Every case is a form found in the live Harbourline course (25 Dec 2026). Run by tests/js/test-printjunk.js.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

namespace mod_contentcreator\local {
    if (!defined('MOODLE_INTERNAL')) {
        define('MOODLE_INTERNAL', true); // phpcs:ignore moodle.Files.MoodleInternal.MoodleInternalGlobalState
    }
    require(__DIR__ . '/../../classes/local/printjunk.php');

    $h = "5/5/26, 2:45 PM Excavator Operations Preparation\nhttps://chatgpt.com/c/69f98b02-2d20-839a-8ae0-4915d8bf1837";
    $cases = [
        'mid-sentence' => ["the real job is not just digging, it is\n$h 2/49\nchecking the plan first.",
            "the real job is not just digging, it is\n checking the plan first."],
        'two in a row' => ["organise the work area.\n$h 48/49\n$h 49/49", 'organise the work area.'],
        'space in address' => ['deliveries, and 5/5/26, 2:45 PM Excavator Operations Preparation https://chatgpt. com/c/69f98b02 ' .
            '9/49 other crews.', 'deliveries, and other crews.'],
        'cut off at the end' => ['Soil and 5/5/26, 2:45 PM Excavator Operations Preparation https://chatgpt.', 'Soil and'],
        'ordinary time' => ['Start at 6:30am and check https://example.com/plan first.',
            'Start at 6:30am and check https://example.com/plan first.'],
        'date without address' => ['On 5/5/26, 2:45 PM the crew met.', 'On 5/5/26, 2:45 PM the crew met.'],
        'no junk' => ['Check the drawings before digging.', 'Check the drawings before digging.'],
        'chatgpt document chrome' => ["right matters. ChatGPT-Prompt-VET (1)\nChatGPT-Prompt-VET (1)(\u{2026}\nDocument",
            'right matters.'],
        'pdf page numbers' => ["Intro\nPage 3 of 12\nMore\n7/49\nThe 24/7 service runs.",
            "Intro\n\nMore\n\nThe 24/7 service runs."],
        'chatgpt as a word' => ['A normal sentence about ChatGPT and a Document review.',
            'A normal sentence about ChatGPT and a Document review.'],
    ];
    $fail = 0;
    foreach ($cases as $name => [$in, $want]) {
        $got = printjunk::strip($in);
        $ok = $got === $want;
        $fail += $ok ? 0 : 1;
        echo ($ok ? 'ok   ' : 'FAIL ') . $name . ($ok ? '' : ' -> ' . json_encode($got)) . "\n";
    }
    exit($fail ? 1 : 0);
}
