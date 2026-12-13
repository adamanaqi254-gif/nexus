<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/*
 * POST /api/import
 * { mode: "merge" | "replace", settings?, weatherLocation?, tasks?, events?, links?, quotes?, focus? }
 *
 * Copies data saved in the BROWSER (LocalStorage) into MySQL:
 *  - "merge":   the first time this browser connects, so what it already had is kept
 *  - "replace": changes made while the server was unreachable are newer,
 *               so the browser's lists replace the server's
 *
 * Everything runs in ONE TRANSACTION: all rows are saved, or none are.
 * A single invalid row is skipped (and counted) instead of failing everything.
 */
class ImportController extends Controller
{
    public function store(Request $request, Workspace $workspace): JsonResponse
    {
        $mode = $request->validate(['mode' => ['nullable', 'in:merge,replace']])['mode'] ?? 'merge';
        $user = $request->user();
        $d = $request->all();
        $counts = ['tasks' => 0, 'events' => 0, 'links' => 0, 'skipped' => 0];

        /** Run one save; on a validation error, count it as skipped and go on. */
        $try = function (callable $save) use (&$counts): bool {
            try {
                $save();

                return true;
            } catch (ValidationException) {
                $counts['skipped']++;

                return false;
            }
        };
        $list = fn (string $key) => is_array($d[$key] ?? null) ? $d[$key] : null;

        DB::transaction(function () use ($user, $workspace, $mode, $d, $try, $list, &$counts) {
            // Settings: in "merge" mode only if they were never changed on the server
            $settings = $list('settings') ?? [];
            if ($list('weatherLocation')) {
                $settings['weatherLocation'] = $d['weatherLocation'];
            }
            if ($settings && ($mode === 'replace' || ! $user->settings_saved_at)) {
                $try(fn () => $workspace->updateSettings($user, $settings));
            }

            if (($tasks = $list('tasks')) !== null) {
                if ($mode === 'replace') {
                    $user->tasks()->delete();
                }
                foreach ($tasks as $t) {
                    if (is_array($t) && $try(fn () => $workspace->saveTask($user, $t))) {
                        $counts['tasks']++;
                    }
                }
            }

            if (($events = $list('events')) !== null) {
                if ($mode === 'replace') {
                    $user->events()->delete();
                }
                foreach ($events as $date => $day) {   // { "2026-12-10": [ … ] }
                    foreach (is_array($day) ? $day : [] as $e) {
                        if (is_array($e) && $try(fn () => $workspace->saveEvent($user, ['date' => (string) $date] + $e))) {
                            $counts['events']++;
                        }
                    }
                }
            }

            if (($links = $list('links')) !== null) {
                if ($mode === 'replace') {
                    $user->links()->delete();
                }
                foreach ($links as $l) {
                    if (! is_array($l)) {
                        continue;
                    }
                    // Merge: skip a link whose URL you already have (e.g. the default GitHub link)
                    if ($mode === 'merge' && is_string($l['url'] ?? null)) {
                        $exists = $user->links()->get('url')
                            ->contains(fn ($row) => rtrim($row->url, '/') === rtrim($l['url'], '/'));
                        if ($exists) {
                            continue;
                        }
                    }
                    if ($try(fn () => $workspace->saveLink($user, $l))) {
                        $counts['links']++;
                    }
                }
            }

            if (($quotes = $list('quotes')) !== null) {
                if ($mode === 'replace') {
                    $user->quotes()->delete();
                }
                foreach ($quotes as $q) {
                    if (is_array($q)) {
                        $try(fn () => $workspace->saveQuote($user, $q));
                    }
                }
            }

            // Focus sessions counted in the browser but missing on the server
            $focus = $list('focus');
            if ($focus && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) ($focus['date'] ?? ''))) {
                $have = $user->focusSessions()->where('mode', 'focus')->where('session_date', $focus['date'])->count();
                $missing = min(50, (int) ($focus['sessions'] ?? 0) - $have);
                for ($i = 0; $i < $missing; $i++) {
                    $user->focusSessions()->create(['mode' => 'focus', 'duration_minutes' => 25, 'session_date' => $focus['date']]);
                }
            }
        });

        return response()->json(['ok' => true, 'mode' => $mode, 'imported' => $counts]);
    }
}
