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

namespace mod_contentcreator\local;

/**
 * The logo at the top of the player's contents menu (16.4.49, Jamie 26 Dec 2026).
 *
 * The activity's own upload wins, then the site-wide one in the plugin settings, then the site's logo.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS Hosting Services
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class menulogo {
    /** @var string File area, in the activity's context and (for the site default) the system context. */
    const FILEAREA = 'menulogo';

    /**
     * The file manager options.
     *
     * @return array
     */
    public static function filemanageroptions(): array {
        return [
            'subdirs' => 0,
            'maxfiles' => 1,
            'maxbytes' => clientlogo::MAXBYTES,
            'accepted_types' => ['.png', '.jpg', '.jpeg', '.webp', '.svg'],
        ];
    }

    /**
     * Save the activity's upload.
     *
     * @param \stdClass $data Form data, with the activity's course module id in coursemodule.
     * @return void
     */
    public static function save(\stdClass $data): void {
        if (!isset($data->menulogo) || empty($data->coursemodule)) {
            return;
        }
        $context = \context_module::instance((int)$data->coursemodule);
        file_save_draft_area_files(
            (int)$data->menulogo,
            $context->id,
            'mod_contentcreator',
            self::FILEAREA,
            0,
            self::filemanageroptions()
        );
    }

    /**
     * The menu logo for an activity, or null to use the site's logo.
     *
     * @param \context_module $context
     * @return string|null
     */
    public static function url(\context_module $context): ?string {
        $fs = get_file_storage();
        foreach ([$context, \context_system::instance()] as $ctx) {
            $files = $fs->get_area_files($ctx->id, 'mod_contentcreator', self::FILEAREA, 0, 'itemid, filepath, filename', false);
            $file = reset($files);
            if ($file) {
                return \moodle_url::make_pluginfile_url(
                    $ctx->id,
                    'mod_contentcreator',
                    self::FILEAREA,
                    $file->get_timemodified(),
                    $file->get_filepath(),
                    $file->get_filename()
                )->out(false);
            }
        }
        return null;
    }
}
