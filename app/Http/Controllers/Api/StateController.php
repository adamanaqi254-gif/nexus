<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Event;
use App\Models\Link;
use App\Models\Quote;
use App\Models\Task;
use App\Models\Track;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

/*
 * GET /api/me                    → who is logged in
 * GET /api/state?today=2026-12-10 → EVERYTHING the dashboard needs, in one request
 *
 * One request instead of six = a faster start. The JSON keeps the exact
 * shape the old PHP API sent, so the JavaScript widgets didn't change.
 */
class StateController extends Controller
{
    public function me(Request $request): JsonResponse
    {
        return response()->json(['account' => $request->user()->accountData()]);
    }

    public function show(Request $request): JsonResponse
    {
        $request->validate(['today' => ['nullable', 'date_format:Y-m-d']]);
        $user = $request->user();
        $today = $request->query('today', now()->toDateString());

        return response()->json($user->settingsData() + [
            // ->map(fn …) turns each Eloquent model into the array the JS expects
            'tasks' => $user->tasks()->orderBy('created_at')->get()->map(fn (Task $t) => [
                'id' => $t->id,
                'text' => $t->text,
                'priority' => $t->priority,
                'done' => $t->is_done,
                'createdAt' => $t->created_at->getTimestampMs(),
            ]),
            // { "2026-12-10": [ {id, title, time} ] }  –  (object) so "no events" is {} not []
            'events' => (object) $user->events()->orderBy('event_date')->orderBy('event_time')->get()
                ->groupBy('event_date')
                ->map(fn ($day) => $day->map(fn (Event $e) => [
                    'id' => $e->id,
                    'title' => $e->title,
                    'time' => $e->event_time ? substr($e->event_time, 0, 5) : '',
                ]))->all(),
            'links' => $user->links()->orderBy('position')->orderBy('created_at')->get()
                ->map(fn (Link $l) => ['id' => $l->id, 'name' => $l->name, 'url' => $l->url]),
            'tracks' => $user->tracks()->orderBy('created_at')->get()->map(fn (Track $t) => [
                'id' => $t->id,
                'title' => $t->title,
                'artist' => $t->artist,
                'url' => Storage::disk('public')->url($t->path),
                'size' => $t->size_bytes,
                'addedAt' => $t->created_at->getTimestampMs(),
            ]),
            'quotes' => $user->quotes()->orderBy('created_at')->get()
                ->map(fn (Quote $q) => ['id' => $q->id, 'text' => $q->text, 'author' => $q->author]),
            'focusToday' => $user->focusSessions()->where('mode', 'focus')->where('session_date', $today)->count(),
            'limits' => ['maxUploadBytes' => self::maxUploadBytes()],
        ]);
    }

    /** The largest file PHP accepts: the smaller of upload_max_filesize and post_max_size. */
    public static function maxUploadBytes(): int
    {
        $bytes = function (string $value): int {
            $number = (int) $value;

            return match (strtolower(substr(trim($value), -1))) {
                'g' => $number * 1024 ** 3,
                'm' => $number * 1024 ** 2,
                'k' => $number * 1024,
                default => $number,
            };
        };

        return min($bytes((string) ini_get('upload_max_filesize')), $bytes((string) ini_get('post_max_size')));
    }
}
