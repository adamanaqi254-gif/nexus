<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

/*
 * =====================================================================
 * Saving workspace data: tasks, events, links, quotes and settings.
 *
 * Used by the normal API controllers AND by ImportController (which saves
 * many rows at once), so validation lives in ONE place.
 *
 * Every save is an "upsert": create the row, or update it if the id
 * already exists. Re-sending the same data (e.g. after a network error)
 * is therefore harmless.
 *
 * OWNERSHIP: ids come from the browser, so someone could send the id of
 * ANOTHER user's task. ownedOrNew() refuses that. (The old plain-PHP
 * version used INSERT … ON DUPLICATE KEY UPDATE without this check.)
 * =====================================================================
 */
class Workspace
{
    /** Ids made by the browser: letters, digits and dashes. */
    public const ID_RULE = ['required', 'string', 'regex:/^[A-Za-z0-9-]{6,36}$/'];

    public function saveTask(User $user, array $data): void
    {
        $d = $this->validate($data, [
            'id' => self::ID_RULE,
            'text' => ['required', 'string', 'max:140'],
            'priority' => ['nullable', 'in:low,medium,high'],
            'done' => ['nullable', 'boolean'],
            'createdAt' => ['nullable', 'integer', 'min:0'],
        ]);

        $task = $this->ownedOrNew($user->tasks(), $d['id']);
        if (! $task->exists) {
            // Keep the time the task was created IN THE BROWSER (it may have been offline)
            $task->created_at = isset($d['createdAt']) ? Carbon::createFromTimestampMs($d['createdAt']) : now();
        }
        $done = (bool) ($d['done'] ?? false);
        $task->fill([
            'text' => $d['text'],
            'priority' => $d['priority'] ?? 'medium',
            'is_done' => $done,
            'completed_at' => $done ? ($task->completed_at ?? now()) : null,
        ])->save();
    }

    public function saveEvent(User $user, array $data): void
    {
        $d = $this->validate($data, [
            'id' => self::ID_RULE,
            'date' => ['required', 'date_format:Y-m-d'],
            'time' => ['nullable', 'date_format:H:i'],
            'title' => ['required', 'string', 'max:80'],
        ]);

        $this->ownedOrNew($user->events(), $d['id'])->fill([
            'event_date' => $d['date'],
            'event_time' => $d['time'] ?? null,
            'title' => $d['title'],
        ])->save();
    }

    public function saveLink(User $user, array $data): void
    {
        $d = $this->validate($data, [
            'id' => self::ID_RULE,
            'name' => ['required', 'string', 'max:30'],
            // url:http,https blocks "javascript:" links and other dangerous schemes
            'url' => ['required', 'string', 'max:2048', 'url:http,https'],
        ]);

        $link = $this->ownedOrNew($user->links(), $d['id']);
        if (! $link->exists) {
            $link->position = ($user->links()->max('position') ?? -1) + 1;   // new links go to the end
        }
        $link->fill(['name' => $d['name'], 'url' => $d['url']])->save();
    }

    public function saveQuote(User $user, array $data): void
    {
        $d = $this->validate($data, [
            'id' => self::ID_RULE,
            'text' => ['required', 'string', 'max:300'],
            'author' => ['nullable', 'string', 'max:100'],
        ]);

        $this->ownedOrNew($user->quotes(), $d['id'])->fill([
            'text' => $d['text'],
            'author' => $d['author'] ?? 'Me',
        ])->save();
    }

    /** Update only the settings that were sent (a "partial update", like HTTP PATCH). */
    public function updateSettings(User $user, array $data): void
    {
        // "sometimes" = only check the field if it was sent
        $d = $this->validate($data, [
            'displayName' => ['sometimes', 'nullable', 'string', 'max:24'],
            'theme' => ['sometimes', 'in:light,dark,system'],
            'accent' => ['sometimes', 'regex:/^#[0-9a-fA-F]{6}$/'],
            'baseColor' => ['sometimes', 'regex:/^#[0-9a-fA-F]{6}$/'],
            // Real IANA names like "Asia/Tokyo"; ALL_WITH_BC also accepts old aliases Chrome still reports
            'timezone' => ['sometimes', 'timezone:all_with_bc'],
            'timezoneLabel' => ['sometimes', 'nullable', 'string', 'max:150'],
            'quoteSource' => ['sometimes', 'in:all,mine'],
            'sound' => ['sometimes', 'boolean'],
            'sidebarCollapsed' => ['sometimes', 'boolean'],
            'weatherLocation' => ['sometimes', 'array'],
            'weatherLocation.name' => ['required_with:weatherLocation', 'string', 'max:100'],
            'weatherLocation.region' => ['nullable', 'string', 'max:150'],
            'weatherLocation.latitude' => ['required_with:weatherLocation', 'numeric', 'between:-90,90'],
            'weatherLocation.longitude' => ['required_with:weatherLocation', 'numeric', 'between:-180,180'],
        ]);

        // JSON name → database column
        $map = [
            'theme' => 'theme', 'timezone' => 'timezone', 'quoteSource' => 'quote_source',
            'sound' => 'sound_enabled', 'sidebarCollapsed' => 'sidebar_collapsed',
        ];
        $changes = [];
        foreach ($map as $key => $column) {
            if (array_key_exists($key, $d)) {
                $changes[$column] = $d[$key];
            }
        }
        if (array_key_exists('displayName', $d)) {
            $changes['display_name'] = $d['displayName'] ?: 'Friend';
        }
        if (array_key_exists('timezoneLabel', $d)) {
            $changes['timezone_label'] = $d['timezoneLabel'] ?? '';
        }
        foreach (['accent' => 'accent', 'baseColor' => 'base_color'] as $key => $column) {
            if (array_key_exists($key, $d)) {
                $changes[$column] = strtoupper($d[$key]);
            }
        }
        if (isset($d['weatherLocation'])) {
            $w = $d['weatherLocation'];
            $changes += [
                'weather_name' => $w['name'],
                'weather_region' => $w['region'] ?? $w['name'],
                'weather_lat' => round((float) $w['latitude'], 5),
                'weather_lon' => round((float) $w['longitude'], 5),
            ];
        }

        if ($changes) {
            // forceFill: these columns are not #[Fillable] (a sign-up form must never set them)
            $user->forceFill($changes + ['settings_saved_at' => now()])->save();
        }
    }

    /* ------------------------------ Helpers ------------------------------ */

    /** Validate and return only the validated fields. Throws ValidationException (→ HTTP 422). */
    private function validate(array $data, array $rules): array
    {
        return Validator::make($data, $rules)->validate();
    }

    /**
     * The user's row with this id, or a NEW one (not saved yet) that belongs
     * to the user. If the id is already used by SOMEONE ELSE, refuse.
     */
    private function ownedOrNew(HasMany $relation, string $id): Model
    {
        $existing = $relation->getRelated()->newQuery()->find($id);
        if ($existing && (int) $existing->user_id !== (int) $relation->getParent()->getKey()) {
            throw ValidationException::withMessages(['id' => 'Invalid id']);
        }

        return $existing ?? $relation->make(['id' => $id]);
    }
}
