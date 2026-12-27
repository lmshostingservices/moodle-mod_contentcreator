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
 * Industry word meanings for slide pictures.
 *
 * 16.4.52 (26 Dec 2026): "the deluxe exfoliation and mask stages" came back as a nail
 * technician wearing a plastic face shield. In beauty a mask is a skincare treatment on the client's face, not
 * protective equipment. The picture service reads words in their everyday sense unless it is told otherwise, so each
 * picture request now carries the meaning of any such word in the course's own industry.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class picture_words {
    /** Natural object orientation, sent with every picture request. */
    const CAMERA_RULE = 'Camera and props: every object sits the way it naturally would for the person using it, never '
        . 'turned to face the camera. A clipboard, form, document, tablet or screen faces the person holding or reading '
        . 'it, at their own reading angle. When what is written on it matters to the scene, shoot from just behind and '
        . 'over the shoulder of that person so we read it with them; otherwise let it face them even if we cannot read '
        . 'it. Never show paper or a screen held up towards the lens. '
        // 16.4.60 (Jamie, 27 Dec 2026): pictures came back with a dark round "tunnel" around the edges even when the
        // prompt asked for natural light and no dramatic effects. Say what we want, positively, as well as what not.
        . 'Lighting and frame: a bright, evenly exposed photograph with full detail and the same brightness right out '
        . 'to all four edges and corners, like an ordinary rectangular photo. No vignette, no dark or black shading '
        . 'around the edges, no round or tunnel framing, no spotlight effect, no film or lens effects. '
        // 16.4.63 (Jamie, 27 Dec 2026): hard hats on people in an office. PPE follows the place, not the industry.
        . 'PPE suits the exact place shown: hard hats, safety glasses, hearing protection, gloves and harnesses only '
        . 'where that work is happening (an active site, workshop floor, plant, warehouse floor or road works). Nobody '
        . 'wears a hard hat, safety glasses, ear muffs, gloves or a harness in an office, site office, meeting or '
        . 'training room, lunch room, reception, salon, clinic or vehicle cab; a hard hat may rest on a desk or hook, '
        . 'never on anyone\'s head indoors. If a company logo is shown at all, it is only where a real company puts '
        . 'it (left breast of a shirt, centre front of a hard hat or cap, front doors of a vehicle, sign over a front '
        . 'entrance); never on the sides of a hard hat, on sleeves, backs or collars.';

    /**
     * Each industry: a pattern that recognises it from the course's industry, unit or job fields, the words whose
     * meaning differs there, and a rule that applies whenever one of those words appears.
     *
     * @return array
     */
    public static function table(): array {
        return [
            'beauty' => [
                'match' => '/\b(beauty|salon|nail|manicur|pedicur|hairdress|barber|skin ?care|spa\b|cosmetic|make-?up|' .
                    'lash|brow|waxing|massage|aesthetic|SHB[A-Z]{1,3}\d)/i',
                'words' => [
                    'mask' => 'a skincare face mask: a cream, clay, gel or sheet treatment applied to the client\'s skin ' .
                        '(face, hands or feet) during the treatment. Never a protective face mask, face shield or respirator',
                    'peel' => 'a cosmetic skin peel treatment, not peeling fruit or paint',
                    'file' => 'a nail file used to shape nails, not a document or computer file',
                    'polish' => 'nail polish (varnish) on the nails',
                    'buff' => 'buffing the nail surface with a nail buffer',
                    'extensions?' => 'nail, lash or hair extensions as the text describes',
                    'foils?' => 'hair foils used for colouring hair',
                    'tint' => 'a lash, brow or hair tint (colour) treatment',
                    'shellac' => 'a gel nail polish finish',
                    'cuticles?' => 'the cuticle skin at the base of the fingernail',
                    'soak' => 'soaking the client\'s hands or feet in a warm bowl',
                ],
                'rule' => 'Unless the text itself mentions PPE, a dust mask, goggles or a face shield, show the therapist with a ' .
                    'bare face: no face shield, safety glasses or protective mask.',
            ],
        ];
    }

    /**
     * The note for one picture request, or '' when nothing in it needs explaining.
     *
     * @param array $payload The picture request fields (industry, unitCode, slideTitle, slideDescription, ...).
     * @return string
     */
    public static function note(array $payload): string {
        $flat = function ($v) {
            if (is_array($v)) {
                return implode(' ', array_filter($v, 'is_string'));
            }
            return is_string($v) ? $v : '';
        };
        $where = implode(' ', array_map($flat, [$payload['industry'] ?? '', $payload['subIndustry'] ?? '',
            $payload['workplace'] ?? '', $payload['jobRole'] ?? '', $payload['unitCode'] ?? '', $payload['unitTitle'] ?? '',
            $payload['topicTitle'] ?? '']));
        $said = implode(' ', array_map($flat, [$payload['slideTitle'] ?? '', $payload['slideDescription'] ?? '',
            $payload['scenarioContext'] ?? '', $payload['requirements'] ?? '']));
        $lines = [];
        // 16.4.59 (Jamie, 27 Dec 2026): clipboards and forms were drawn turned towards the lens, which nobody does.
        // This goes with every picture, in every industry.
        $lines[] = self::CAMERA_RULE;
        foreach (self::table() as $industry) {
            if (!preg_match($industry['match'], $where)) {
                continue;
            }
            $found = [];
            foreach ($industry['words'] as $word => $meaning) {
                if (preg_match('/\b' . $word . '\b/i', $said, $m)) {
                    $found[] = '"' . strtolower($m[0]) . '" means ' . $meaning . '.';
                }
            }
            if ($found) {
                $lines[] = 'Word meanings in this industry: ' . implode(' ', $found);
            }
            $lines[] = $industry['rule'];
        }
        return implode(' ', $lines);
    }

    /**
     * Add the note to a request's requirements, which arrive as a string or a list.
     *
     * @param array $payload
     * @return array The payload with the note added.
     */
    public static function apply(array $payload): array {
        $note = self::note($payload);
        if ($note === '') {
            return $payload;
        }
        $req = $payload['requirements'] ?? '';
        if (is_array($req)) {
            $req[] = $note;
        } else {
            $req = trim((string)$req);
            $req = $req === '' ? $note : $req . "\n" . $note;
        }
        $payload['requirements'] = $req;
        return $payload;
    }
}
