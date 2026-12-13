<?php

namespace App\Console\Commands;

use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Database\Connection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Throwable;

/*
 * =====================================================================
 *   php artisan nexus:import-legacy             copy everything
 *   php artisan nexus:import-legacy --dry-run   only SHOW what would be copied
 *
 * Copies accounts from the OLD plain-PHP NEXUS (database nexus_dashboard,
 * files in ../nexus_dashboard/uploads) into this Laravel app.
 *
 * - The old database is only READ, never changed.
 * - Passwords: the old app used PHP's password_hash() = bcrypt, which is
 *   exactly what Laravel uses, so the HASH is copied and old passwords
 *   keep working. (Nobody ever sees the real password.)
 * - Emails were never verified in the old app, so each user is asked for
 *   a 6-digit code on their first login.
 * - Safe to run twice: accounts that already exist here are skipped.
 * - One TRANSACTION per user: a user is copied completely, or not at all.
 * =====================================================================
 */
class ImportLegacy extends Command
{
    protected $signature = 'nexus:import-legacy
                            {--dry-run : Show what would be copied without changing anything}
                            {--uploads= : Folder of the old uploads (default: ../nexus_dashboard/uploads)}';

    protected $description = 'Copy accounts, data and uploads from the old nexus_dashboard app';

    private Connection $legacy;

    private string $uploads;

    public function handle(): int
    {
        $this->legacy = DB::connection('legacy');
        $this->uploads = rtrim($this->option('uploads') ?: dirname(base_path()).'/nexus_dashboard/uploads', '/\\');

        try {
            $oldUsers = $this->legacy->table('users')->whereNotNull('username')->whereNotNull('password_hash')->orderBy('id')->get();
        } catch (Throwable $e) {
            $this->error('Cannot read the old database: '.$e->getMessage());

            return self::FAILURE;
        }

        $dry = (bool) $this->option('dry-run');
        $this->info(($dry ? '[DRY RUN] ' : '')."Found {$oldUsers->count()} account(s) in nexus_dashboard. Uploads folder: {$this->uploads}");

        $rows = [];
        foreach ($oldUsers as $old) {
            $counts = $this->counts($old->id);
            $summary = [$old->username, $old->email];

            $clash = User::where('username', $old->username)->orWhere('email', $old->email)->first();
            if ($clash) {
                $rows[] = [...$summary, '—', 'skipped: already exists here'];

                continue;
            }
            if ($dry) {
                $rows[] = [...$summary, $this->describe($counts), 'would be copied'];

                continue;
            }

            try {
                $this->copyUser($old);
                $rows[] = [...$summary, $this->describe($counts), 'copied'];
            } catch (Throwable $e) {
                $rows[] = [...$summary, $this->describe($counts), 'FAILED: '.$e->getMessage()];
            }
        }

        $this->table(['Username', 'Email', 'Data', 'Result'], $rows);
        if (! $dry) {
            $this->line('Imported users must verify their email with a 6-digit code on their first login.');
        }

        return self::SUCCESS;
    }

    /** Copy one user, their rows and their files. */
    private function copyUser(object $old): void
    {
        $copied = [];   // files written so far, removed again if something fails

        try {
            DB::transaction(function () use ($old, &$copied) {
                $file = function (string $folder, ?string $name) use (&$copied): ?string {
                    $path = $this->copyFile($folder, $name);
                    if ($path) {
                        $copied[] = $path;
                    }

                    return $path;
                };

                // forceFill: we're copying trusted data, including columns that are not #[Fillable]
                $user = (new User)->forceFill([
                    'username' => $old->username,
                    'email' => $old->email,
                    'email_verified_at' => null,
                    'password' => $old->password_hash,   // already a bcrypt hash: the 'hashed' cast keeps it as it is
                    'display_name' => $old->display_name,
                    'avatar_path' => $file('avatars', $old->avatar_file),
                    'banner_path' => $file('backgrounds', $old->banner_file),
                    'music_bg_path' => $file('backgrounds', $old->music_bg_file),
                    'theme' => $old->theme,
                    'accent' => $old->accent,
                    'base_color' => $old->base_color,
                    'timezone' => $old->timezone,
                    'timezone_label' => $old->timezone_label,
                    'quote_source' => $old->quote_source,
                    'sound_enabled' => (bool) $old->sound_enabled,
                    'sidebar_collapsed' => (bool) $old->sidebar_collapsed,
                    'weather_name' => $old->weather_name,
                    'weather_region' => $old->weather_region,
                    'weather_lat' => $old->weather_lat,
                    'weather_lon' => $old->weather_lon,
                    'settings_saved_at' => $old->settings_saved_at,
                    'last_login_at' => $old->last_login_at,
                    'created_at' => $old->created_at,
                ]);
                $user->save();
                $id = $user->id;

                $this->copyRows('tasks', $old->id, fn ($r) => [
                    'id' => $r->id, 'user_id' => $id, 'text' => $r->text, 'priority' => $r->priority,
                    'is_done' => $r->is_done, 'completed_at' => $r->completed_at,
                    'created_at' => $r->created_at, 'updated_at' => $r->created_at,
                ]);
                $this->copyRows('events', $old->id, fn ($r) => [
                    'id' => $r->id, 'user_id' => $id, 'event_date' => $r->event_date, 'event_time' => $r->event_time,
                    'title' => $r->title, 'created_at' => $r->created_at, 'updated_at' => $r->created_at,
                ]);
                $this->copyRows('links', $old->id, fn ($r) => [
                    'id' => $r->id, 'user_id' => $id, 'name' => $r->name, 'url' => $r->url,
                    'position' => $r->position, 'created_at' => $r->created_at, 'updated_at' => $r->created_at,
                ]);
                $this->copyRows('quotes', $old->id, fn ($r) => [
                    'id' => $r->id, 'user_id' => $id, 'text' => $r->text, 'author' => $r->author,
                    'created_at' => $r->created_at, 'updated_at' => $r->created_at,
                ]);
                $this->copyRows('focus_sessions', $old->id, fn ($r) => [
                    'user_id' => $id, 'mode' => $r->mode, 'duration_minutes' => $r->duration_minutes,
                    'session_date' => $r->session_date, 'completed_at' => $r->completed_at,
                ]);
                $this->copyRows('tracks', $old->id, function ($r) use ($id, $file) {
                    $path = $file('audio', $r->file_name);
                    if (! $path) {
                        return null;   // the audio file is missing on disk: skip the row
                    }

                    return [
                        'id' => $r->id, 'user_id' => $id, 'title' => $r->title, 'artist' => $r->artist,
                        'original_name' => $r->original_name, 'path' => $path, 'mime_type' => $r->mime_type,
                        'size_bytes' => $r->size_bytes, 'created_at' => $r->created_at, 'updated_at' => $r->created_at,
                    ];
                });
            });
        } catch (Throwable $e) {
            Storage::disk('public')->delete($copied);   // the database was rolled back, so remove the files too

            throw $e;
        }
    }

    /** Read a user's rows from an old table, convert each one, insert them here. */
    private function copyRows(string $table, int $oldUserId, callable $convert): void
    {
        $rows = $this->legacy->table($table)->where('user_id', $oldUserId)->get()
            ->map($convert)->filter()->values()->all();
        if ($rows) {
            DB::table($table)->insert($rows);
        }
    }

    /** Copy an old upload to the public disk. Returns its new path, or null if there's nothing to copy. */
    private function copyFile(string $folder, ?string $name): ?string
    {
        if (! $name) {
            return null;
        }
        $source = $this->uploads.'/'.$folder.'/'.basename($name);   // basename(): never leave the folder
        if (! is_file($source)) {
            $this->warn("  missing file, skipped: {$folder}/{$name}");

            return null;
        }
        $path = $folder.'/'.basename($name);
        Storage::disk('public')->put($path, file_get_contents($source));

        return $path;
    }

    private function counts(int $oldUserId): array
    {
        $out = [];
        foreach (['tasks', 'events', 'links', 'quotes', 'focus_sessions', 'tracks'] as $table) {
            $out[$table] = $this->legacy->table($table)->where('user_id', $oldUserId)->count();
        }

        return $out;
    }

    private function describe(array $counts): string
    {
        $parts = [];
        foreach ($counts as $table => $n) {
            if ($n) {
                $parts[] = "{$n} ".str_replace('_', ' ', $table);
            }
        }

        return $parts ? implode(', ', $parts) : 'no rows';
    }
}
