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
 * The client's logo for an activity, and where the pictures should show it.
 *
 * The teacher uploads one logo on the activity settings and ticks where it may appear: the work shirt,
 * the hat or helmet, the vehicle door or the front of the building. The logo travels with each
 * picture request so the picture is drawn with the logo already on those items.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS Hosting Services
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class clientlogo {
    /** @var string The file area that holds the logo. */
    const FILEAREA = 'clientlogo';

    /** @var string[] The places a logo can go. */
    const ITEMS = ['shirt', 'headwear', 'vehicle', 'building'];

    /** @var int The longest side sent with a picture request, in pixels. */
    const MAXSIDE = 512;

    /** @var int Largest logo accepted, in bytes. */
    const MAXBYTES = 2097152;

    /**
     * The file manager options.
     *
     * @return array
     */
    public static function filemanageroptions(): array {
        return [
            'subdirs' => 0,
            'maxfiles' => 1,
            'maxbytes' => self::MAXBYTES,
            'accepted_types' => ['.png', '.jpg', '.jpeg', '.webp'],
        ];
    }

    /**
     * The ticked places as the text kept in the activity row.
     *
     * @param \stdClass $data Form data.
     * @return string Comma separated keys, or an empty string when none is ticked.
     */
    public static function items_from_form(\stdClass $data): string {
        $on = [];
        foreach (self::ITEMS as $item) {
            if (!empty($data->{'logoitem_' . $item})) {
                $on[] = $item;
            }
        }
        return implode(',', $on);
    }

    /**
     * The places ticked for an activity. An activity that has never been saved with the new
     * settings (null) has every place ticked, so a logo uploaded later shows on all of them.
     *
     * @param string|null $stored The value kept in the activity row.
     * @return string[]
     */
    public static function items_from_stored(?string $stored): array {
        if ($stored === null) {
            return self::ITEMS;
        }
        return array_values(array_intersect(self::ITEMS, array_filter(explode(',', $stored))));
    }

    /**
     * Keep the uploaded logo and the ticked places.
     *
     * @param \stdClass $data Form data, with the activity's course module id in coursemodule.
     * @return void
     */
    public static function save(\stdClass $data): void {
        if (!isset($data->clientlogo) || empty($data->coursemodule)) {
            return;
        }
        $context = \context_module::instance((int)$data->coursemodule);
        file_save_draft_area_files(
            (int)$data->clientlogo,
            $context->id,
            'mod_contentcreator',
            self::FILEAREA,
            0,
            self::filemanageroptions()
        );
    }

    /**
     * The logo and places to send with a picture request.
     *
     * @param int $cmid The course module id.
     * @return array|null Null when there is no logo or no place is ticked.
     */
    public static function payload(int $cmid): ?array {
        global $DB;

        $cm = get_coursemodule_from_id('contentcreator', $cmid, 0, false, IGNORE_MISSING);
        if (!$cm) {
            return null;
        }
        $stored = $DB->get_field('contentcreator', 'logoitems', ['id' => $cm->instance]);
        $items = self::items_from_stored($stored === false ? null : $stored);
        if (!$items) {
            return null;
        }
        $context = \context_module::instance($cm->id);
        $files = get_file_storage()->get_area_files(
            $context->id,
            'mod_contentcreator',
            self::FILEAREA,
            0,
            'id',
            false
        );
        $file = reset($files);
        if (!$file) {
            return null;
        }
        $mime = $file->get_mimetype();
        $bytes = null;
        if ($file->is_valid_image()) {
            $bytes = $file->resize_image(self::MAXSIDE, self::MAXSIDE);
            if (is_string($bytes) && $bytes !== '') {
                $mime = 'image/png';
                $flat = self::flatten($bytes);
                if ($flat !== null) {
                    $bytes = $flat;
                }
            } else {
                $bytes = null;
            }
        }
        if ($bytes === null) {
            if ($file->get_filesize() > 800000) {
                return null;
            }
            $bytes = $file->get_content();
        }
        return [
            'imageBase64' => base64_encode($bytes),
            'mimeType' => $mime,
            'items' => $items,
        ];
    }

    /**
     * Put a logo with transparent areas onto a solid background.
     *
     * The picture model reads transparent pixels as black and can paint dark smudges into the
     * corners of the picture. A light logo goes onto dark grey and anything else onto white, so
     * a white logo does not disappear.
     *
     * @param string $bytes PNG bytes.
     * @return string|null Flattened PNG bytes, or null to keep the original.
     */
    private static function flatten(string $bytes): ?string {
        if (!function_exists('imagecreatefromstring')) {
            return null;
        }
        $src = @imagecreatefromstring($bytes);
        if (!$src) {
            return null;
        }
        if (!imageistruecolor($src)) {
            imagepalettetotruecolor($src);
        }
        $w = imagesx($src);
        $h = imagesy($src);
        $sum = 0;
        $count = 0;
        $stepx = max(1, (int)floor($w / 48));
        $stepy = max(1, (int)floor($h / 48));
        for ($y = 0; $y < $h; $y += $stepy) {
            for ($x = 0; $x < $w; $x += $stepx) {
                $px = imagecolorat($src, $x, $y);
                if ((($px >> 24) & 0x7F) < 64) {
                    $sum += 0.299 * (($px >> 16) & 0xFF) + 0.587 * (($px >> 8) & 0xFF) + 0.114 * ($px & 0xFF);
                    $count++;
                }
            }
        }
        $light = $count > 0 && ($sum / $count) > 200;
        $dst = imagecreatetruecolor($w, $h);
        if (!$dst) {
            imagedestroy($src);
            return null;
        }
        $fill = $light ? imagecolorallocate($dst, 51, 51, 51) : imagecolorallocate($dst, 255, 255, 255);
        imagefilledrectangle($dst, 0, 0, $w, $h, $fill);
        imagealphablending($dst, true);
        imagecopy($dst, $src, 0, 0, 0, 0, $w, $h);
        ob_start();
        imagepng($dst);
        $out = ob_get_clean();
        imagedestroy($src);
        imagedestroy($dst);
        return is_string($out) && $out !== '' ? $out : null;
    }
}
