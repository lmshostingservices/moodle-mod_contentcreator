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
 * The real length of every stored voiceover clip, so the player can say how long a course takes.
 *
 * V16.0.7: the player used a fixed formula. The length of a clip is read from the stored file
 * itself (Ogg Opus: the last granule position; MP3: its frames), so it works for courses made
 * before this release with no change to their content. A file's length never changes for the
 * same bytes, so it is cached by content hash and each file is read only once per site.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class clip_seconds {
    /** Files read from disk in one page view at most; the rest are measured on later views. */
    const MAX_READS = 300;

    /**
     * File name => seconds for every voiceover clip of one activity.
     *
     * @param \context_module $context
     * @param int $cmid
     * @return array<string, float>
     */
    public static function for_activity(\context_module $context, int $cmid): array {
        $fs = get_file_storage();
        $files = $fs->get_area_files($context->id, 'mod_contentcreator', 'voiceovers', $cmid, 'filename', false);
        if (!$files) {
            return [];
        }
        $cache = self::cache();
        $out = [];
        $reads = 0;
        foreach ($files as $file) {
            $hash = $file->get_contenthash();
            $secs = $cache ? $cache->get($hash) : false;
            if ($secs === false) {
                if ($reads >= self::MAX_READS) {
                    continue;
                }
                $reads++;
                try {
                    $secs = self::seconds($file->get_content(), $file->get_filename());
                } catch (\Throwable $e) {
                    $secs = 0.0;
                }
                if ($cache) {
                    $cache->set($hash, $secs);
                }
            }
            if ($secs > 0) {
                $out[$file->get_filename()] = round((float)$secs, 1);
            }
        }
        return $out;
    }

    /**
     * Seconds of audio in a clip, or 0 when the format is not one the plugin stores.
     *
     * @param string $bytes
     * @param string $filename
     * @return float
     */
    public static function seconds(string $bytes, string $filename = ''): float {
        if (substr($bytes, 0, 4) === 'OggS') {
            return \mod_contentcreator\local\byok\media::ogg_seconds($bytes);
        }
        $framesync = strlen($bytes) > 1 && ord($bytes[0]) === 0xFF && (ord($bytes[1]) & 0xE0) === 0xE0;
        if (substr($bytes, 0, 3) === 'ID3' || preg_match('/\.mp3$/i', $filename) || $framesync) {
            return self::mp3_seconds($bytes);
        }
        return 0.0;
    }

    /**
     * Seconds of an MPEG Layer III stream, by walking its frames (works for constant and
     * variable bit rate alike). Text-to-speech MP3 is always Layer III.
     *
     * @param string $bytes
     * @return float
     */
    public static function mp3_seconds(string $bytes): float {
        $n = strlen($bytes);
        $pos = 0;
        if ($n >= 10 && substr($bytes, 0, 3) === 'ID3') {
            $size = ((ord($bytes[6]) & 0x7F) << 21) | ((ord($bytes[7]) & 0x7F) << 14)
                | ((ord($bytes[8]) & 0x7F) << 7) | (ord($bytes[9]) & 0x7F);
            $pos = 10 + $size + ((ord($bytes[5]) & 0x10) ? 10 : 0);
        }
        $rates1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
        $rates2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
        $hz = [3 => [44100, 48000, 32000], 2 => [22050, 24000, 16000], 0 => [11025, 12000, 8000]];
        $seconds = 0.0;
        $frames = 0;
        while ($pos + 4 <= $n) {
            $b1 = ord($bytes[$pos + 1]);
            if (ord($bytes[$pos]) !== 0xFF || ($b1 & 0xE0) !== 0xE0) {
                // Not a frame: resynchronise on the next byte (junk between frames, or a tag).
                $pos++;
                continue;
            }
            $version = ($b1 >> 3) & 0x03;
            $layer = ($b1 >> 1) & 0x03;
            $b2 = ord($bytes[$pos + 2]);
            $rateindex = ($b2 >> 4) & 0x0F;
            $hzindex = ($b2 >> 2) & 0x03;
            if ($version === 1 || $layer !== 1 || $rateindex === 0 || $rateindex === 15 || $hzindex === 3) {
                $pos++;
                continue;
            }
            $samplerate = $hz[$version][$hzindex];
            $mpeg1 = $version === 3;
            $bitrate = ($mpeg1 ? $rates1[$rateindex] : $rates2[$rateindex]) * 1000;
            $samples = $mpeg1 ? 1152 : 576;
            $length = (int)floor(($samples / 8) * $bitrate / $samplerate) + (($b2 >> 1) & 0x01);
            if ($length < 4) {
                $pos++;
                continue;
            }
            $seconds += $samples / $samplerate;
            $frames++;
            $pos += $length;
        }
        return $frames ? $seconds : 0.0;
    }

    /**
     * The cache, or null where it is not available yet (before the upgrade that registers it).
     *
     * @return \cache|null
     */
    private static function cache(): ?\cache {
        try {
            return \cache::make('mod_contentcreator', 'clipseconds');
        } catch (\Throwable $e) {
            return null;
        }
    }
}
