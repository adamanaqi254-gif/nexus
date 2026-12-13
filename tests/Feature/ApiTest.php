<?php

namespace Tests\Feature;

use App\Models\Task;
use App\Models\User;
use App\Notifications\PasswordChangedNotification;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/*
 * Tests for the dashboard API (/api/...).
 * actingAs($user) = "pretend this user is logged in".
 * Storage::fake('public') = uploads go to a temporary folder, not your real one.
 */
class ApiTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('public');
        $this->user = User::factory()->create(['username' => 'adam', 'display_name' => 'Adam']);
        $this->user->seedDefaultLinks();
    }

    private function task(array $overrides = []): array
    {
        return array_merge(['id' => 'task-0001', 'text' => 'Study Laravel', 'priority' => 'high', 'createdAt' => 1765000000123], $overrides);
    }

    /* ------------------------------ Access ------------------------------- */

    public function test_guests_get_401_json(): void
    {
        $this->getJson('/api/state')->assertUnauthorized();
        $this->postJson('/api/tasks', $this->task())->assertUnauthorized();
    }

    public function test_unverified_users_get_403(): void
    {
        $this->markTestSkipped('Email verification (OTP) is switched off for now.');
        $this->actingAs(User::factory()->unverified()->create())
            ->getJson('/api/state')->assertForbidden();
    }

    /* ------------------------------- State ------------------------------- */

    public function test_state_has_everything_the_dashboard_needs(): void
    {
        $this->actingAs($this->user)->getJson('/api/state?today=2026-12-10')
            ->assertOk()
            ->assertJsonPath('account.username', 'adam')
            ->assertJsonMissingPath('account.password')
            ->assertJsonPath('settings.displayName', 'Adam')
            ->assertJsonPath('settings.theme', 'light')
            ->assertJsonPath('weatherLocation.name', 'Kuala Lumpur')
            ->assertJsonCount(6, 'links')
            ->assertJsonPath('links.0.name', 'GitHub')
            ->assertJsonPath('tasks', [])
            ->assertJsonPath('focusToday', 0)
            ->assertJsonStructure(['events', 'tracks', 'quotes', 'limits' => ['maxUploadBytes']]);
    }

    /* ------------------------------- Tasks ------------------------------- */

    public function test_task_lifecycle(): void
    {
        $api = $this->actingAs($this->user);

        $api->postJson('/api/tasks', $this->task())->assertCreated();
        $api->getJson('/api/state')
            ->assertJsonPath('tasks.0.text', 'Study Laravel')
            ->assertJsonPath('tasks.0.done', false)
            ->assertJsonPath('tasks.0.createdAt', 1765000000123);   // browser time kept, to the millisecond

        $api->patchJson('/api/tasks/task-0001', ['done' => true])->assertOk();
        $this->assertTrue(Task::find('task-0001')->is_done);
        $this->assertNotNull(Task::find('task-0001')->completed_at);

        // Sending the same task again updates it (no duplicate)
        $api->postJson('/api/tasks', $this->task(['text' => 'Study Laravel 13', 'done' => true]))->assertCreated();
        $this->assertSame(1, Task::count());
        $this->assertSame('Study Laravel 13', Task::first()->text);

        $api->postJson('/api/tasks', $this->task(['id' => 'task-0002']))->assertCreated();
        $api->deleteJson('/api/tasks/completed')->assertOk()->assertJsonPath('deleted', 1);
        $api->deleteJson('/api/tasks/task-0002')->assertOk();
        $this->assertSame(0, Task::count());
    }

    public function test_task_validation(): void
    {
        $api = $this->actingAs($this->user);
        $api->postJson('/api/tasks', $this->task(['text' => '']))->assertUnprocessable()->assertJsonValidationErrors('text');
        $api->postJson('/api/tasks', $this->task(['text' => str_repeat('a', 141)]))->assertJsonValidationErrors('text');
        $api->postJson('/api/tasks', $this->task(['priority' => 'urgent']))->assertJsonValidationErrors('priority');
        $api->postJson('/api/tasks', $this->task(['id' => 'bad id!']))->assertJsonValidationErrors('id');
        $api->deleteJson('/api/tasks/bad!id')->assertNotFound();
    }

    /* ----------------------------- Ownership ----------------------------- */

    public function test_a_user_cannot_touch_another_users_data(): void
    {
        $this->actingAs($this->user)->postJson('/api/tasks', $this->task())->assertCreated();
        $eve = User::factory()->create();

        // Same id, different owner: refused (the old PHP version would have overwritten it)
        $this->actingAs($eve)->postJson('/api/tasks', $this->task(['text' => 'hacked']))->assertJsonValidationErrors('id');
        $this->actingAs($eve)->patchJson('/api/tasks/task-0001', ['done' => true])->assertOk();
        $this->actingAs($eve)->deleteJson('/api/tasks/task-0001')->assertOk();

        $task = Task::find('task-0001');
        $this->assertSame('Study Laravel', $task->text);
        $this->assertFalse($task->is_done);
        $this->assertSame($this->user->id, $task->user_id);
        $this->actingAs($eve)->getJson('/api/state')->assertJsonPath('tasks', []);
    }

    /* ---------------------- Events, links, quotes ------------------------ */

    public function test_events_are_grouped_by_date(): void
    {
        $api = $this->actingAs($this->user);
        $api->postJson('/api/events', ['id' => 'event-001', 'date' => '2026-12-10', 'title' => 'Exam', 'time' => '14:30'])->assertCreated();
        $api->postJson('/api/events', ['id' => 'event-002', 'date' => '2026-12-10', 'title' => 'Holiday', 'time' => ''])->assertCreated();

        $api->getJson('/api/state')
            ->assertJsonPath('events.2026-12-10.0.title', 'Holiday')   // all-day first
            ->assertJsonPath('events.2026-12-10.1.time', '14:30');

        $api->postJson('/api/events', ['id' => 'event-003', 'date' => '2026-02-30', 'title' => 'x'])->assertJsonValidationErrors('date');
        $api->postJson('/api/events', ['id' => 'event-003', 'date' => '2026-12-10', 'title' => 'x', 'time' => '25:00'])->assertJsonValidationErrors('time');
    }

    public function test_links_only_allow_http_and_https(): void
    {
        $api = $this->actingAs($this->user);
        $api->postJson('/api/links', ['id' => 'link-0001', 'name' => 'Bad', 'url' => 'javascript:alert(1)'])->assertJsonValidationErrors('url');
        $api->postJson('/api/links', ['id' => 'link-0001', 'name' => 'Docs', 'url' => 'https://laravel.com/docs'])->assertCreated();
        $api->getJson('/api/state')->assertJsonCount(7, 'links')->assertJsonPath('links.6.name', 'Docs');   // added at the end
    }

    public function test_quotes(): void
    {
        $api = $this->actingAs($this->user);
        $api->postJson('/api/quotes', ['id' => 'quote-001', 'text' => 'Keep going'])->assertCreated();
        $api->getJson('/api/state')->assertJsonPath('quotes.0.author', 'Me');
        $api->deleteJson('/api/quotes/quote-001')->assertOk();
        $api->getJson('/api/state')->assertJsonPath('quotes', []);
    }

    /* ----------------------------- Settings ------------------------------ */

    public function test_settings_partial_update(): void
    {
        $api = $this->actingAs($this->user);
        $api->patchJson('/api/settings', ['theme' => 'dark', 'accent' => '#059669'])
            ->assertOk()
            ->assertJsonPath('settings.theme', 'dark')
            ->assertJsonPath('settings.accent', '#059669')
            ->assertJsonPath('settings.displayName', 'Adam');    // untouched

        $api->patchJson('/api/settings', ['timezone' => 'Asia/Tokyo', 'weatherLocation' => ['name' => 'Tokyo', 'region' => 'Japan', 'latitude' => 35.6895, 'longitude' => 139.69171]])
            ->assertJsonPath('settings.timezone', 'Asia/Tokyo')
            ->assertJsonPath('weatherLocation.name', 'Tokyo');

        $api->patchJson('/api/settings', ['accent' => 'red'])->assertJsonValidationErrors('accent');
        $api->patchJson('/api/settings', ['timezone' => 'Mars/Base'])->assertJsonValidationErrors('timezone');
        $api->patchJson('/api/settings', ['theme' => 'neon'])->assertJsonValidationErrors('theme');
        $api->patchJson('/api/settings', ['weatherLocation' => ['name' => 'X', 'latitude' => 120, 'longitude' => 0]])
            ->assertJsonValidationErrors('weatherLocation.latitude');
    }

    public function test_focus_sessions_are_counted_per_day(): void
    {
        $api = $this->actingAs($this->user);
        $api->postJson('/api/sessions', ['mode' => 'focus', 'minutes' => 25, 'date' => '2026-12-10'])->assertJsonPath('focusToday', 1);
        $api->postJson('/api/sessions', ['mode' => 'focus', 'minutes' => 25, 'date' => '2026-12-10'])->assertJsonPath('focusToday', 2);
        $api->getJson('/api/state?today=2026-12-10')->assertJsonPath('focusToday', 2);
        $api->getJson('/api/state?today=2026-12-11')->assertJsonPath('focusToday', 0);
        $api->postJson('/api/sessions', ['minutes' => 999, 'date' => '2026-12-10'])->assertJsonValidationErrors('minutes');
    }

    /* ------------------------------ Uploads ------------------------------ */

    public function test_avatar_is_re_encoded_as_a_small_webp(): void
    {
        $api = $this->actingAs($this->user);
        $res = $api->postJson('/api/avatar', ['avatar' => UploadedFile::fake()->image('me.jpg', 800, 600)])->assertCreated();

        $path = $this->user->fresh()->avatar_path;
        $this->assertStringStartsWith('avatars/', $path);
        $this->assertStringEndsWith('.webp', $path);
        Storage::disk('public')->assertExists($path);
        $this->assertSame([256, 256], array_slice(getimagesizefromstring(Storage::disk('public')->get($path)), 0, 2));
        $this->assertStringEndsWith($path, $res->json('avatarUrl'));

        // A new picture replaces (and deletes) the old file
        $api->postJson('/api/avatar', ['avatar' => UploadedFile::fake()->image('new.png', 300, 300)])->assertCreated();
        Storage::disk('public')->assertMissing($path);

        $api->deleteJson('/api/avatar')->assertOk();
        $this->assertNull($this->user->fresh()->avatar_path);
    }

    public function test_avatar_rejects_non_images(): void
    {
        $this->actingAs($this->user)
            ->postJson('/api/avatar', ['avatar' => UploadedFile::fake()->createWithContent('evil.jpg', '<?php echo "hi";')])
            ->assertJsonValidationErrors('avatar');
    }

    public function test_backgrounds_have_two_slots(): void
    {
        $api = $this->actingAs($this->user);
        $api->postJson('/api/background/banner', ['image' => UploadedFile::fake()->image('wide.jpg', 3000, 1000)])->assertCreated();
        $path = $this->user->fresh()->banner_path;
        // Scaled down to fit 1920×1280, aspect ratio kept
        $this->assertSame([1920, 640], array_slice(getimagesizefromstring(Storage::disk('public')->get($path)), 0, 2));

        $api->postJson('/api/background/music', ['image' => UploadedFile::fake()->image('m.png', 400, 400)])->assertCreated();
        $api->postJson('/api/background/sidebar', ['image' => UploadedFile::fake()->image('x.png', 10, 10)])->assertNotFound();

        $api->deleteJson('/api/background/banner')->assertOk();
        Storage::disk('public')->assertMissing($path);
    }

    /**
     * A REAL uploaded file (not UploadedFile::fake(), which guesses its type
     * from the file NAME). Here the type is detected from the CONTENT, exactly
     * like a real upload from the browser.
     */
    private function realUpload(string $name, string $content): UploadedFile
    {
        $tmp = tempnam(sys_get_temp_dir(), 'upl');
        file_put_contents($tmp, $content);

        return new UploadedFile($tmp, $name, null, null, true);
    }

    public function test_audio_upload(): void
    {
        // A tiny file that starts like a real MP3 (an "ID3" tag header)
        $mp3 = "ID3\x03\x00\x00\x00\x00\x00\x0A".str_repeat("\x00", 10)."\xFF\xFB\x90\x00".str_repeat("\x00", 400);
        $api = $this->actingAs($this->user);

        $res = $api->postJson('/api/tracks', [
            'id' => 'track-001', 'title' => 'My Song', 'artist' => 'Me',
            'audio' => $this->realUpload('song.mp3', $mp3),
        ])->assertCreated()->assertJsonPath('title', 'My Song');
        $path = $this->user->tracks()->first()->path;
        Storage::disk('public')->assertExists($path);
        $this->assertStringEndsWith($path, $res->json('url'));

        // A PHP script renamed to .mp3 is refused (content check), and so is a .php file
        $api->postJson('/api/tracks', ['id' => 'track-002', 'audio' => $this->realUpload('shell.mp3', '<?php system($_GET["c"]);')])
            ->assertJsonValidationErrors('audio');
        $api->postJson('/api/tracks', ['id' => 'track-003', 'audio' => $this->realUpload('shell.php', $mp3)])
            ->assertJsonValidationErrors('audio');

        $api->deleteJson('/api/tracks/track-001')->assertOk();
        Storage::disk('public')->assertMissing($path);
    }

    /* -------------------------- Change password -------------------------- */

    private function changePassword(array $overrides = []): TestResponse
    {
        return $this->actingAs($this->user)->putJson('/api/password', array_merge([
            'current_password' => 'password',           // the factory's password
            'password' => 'NewSecret99',
            'password_confirmation' => 'NewSecret99',
        ], $overrides));
    }

    public function test_password_can_be_changed(): void
    {
        Notification::fake();
        // Pretend the account is also logged in on another device
        DB::table('sessions')->insert(['id' => 'other-device', 'user_id' => $this->user->id, 'payload' => '', 'last_activity' => time()]);
        $oldRemember = $this->user->remember_token;

        $this->changePassword()->assertOk()->assertJsonPath('otherSessionsEnded', 1);

        $user = $this->user->fresh();
        $this->assertTrue(Hash::check('NewSecret99', $user->password));
        $this->assertFalse(Hash::check('password', $user->password));
        $this->assertNotSame($oldRemember, $user->remember_token);
        $this->assertSame(0, DB::table('sessions')->where('id', 'other-device')->count());
        Notification::assertSentTo($user, PasswordChangedNotification::class);
    }

    public function test_password_change_validation(): void
    {
        $this->changePassword(['current_password' => 'wrong'])
            ->assertJsonValidationErrors(['current_password' => 'Your current password is not correct.']);
        $this->changePassword(['password_confirmation' => 'Typo9999'])
            ->assertJsonValidationErrors(['password' => 'The two new passwords do not match.']);
        $this->changePassword(['password' => 'short1', 'password_confirmation' => 'short1'])->assertJsonValidationErrors('password');
        $this->changePassword(['password' => 'nonumbers', 'password_confirmation' => 'nonumbers'])->assertJsonValidationErrors('password');
        // 5th attempt in a minute: still a normal answer; the 6th is blocked
        $this->changePassword(['password' => 'password', 'password_confirmation' => 'password'])->assertJsonValidationErrors('password');
        $this->changePassword()->assertStatus(429);

        $this->assertTrue(Hash::check('password', $this->user->fresh()->password));   // unchanged
    }

    public function test_guests_cannot_change_a_password(): void
    {
        $this->putJson('/api/password', ['current_password' => 'x', 'password' => 'NewSecret99', 'password_confirmation' => 'NewSecret99'])
            ->assertUnauthorized();
    }

    /* -------------------------- Import & reset --------------------------- */

    public function test_import_merge_keeps_valid_rows_and_skips_bad_ones(): void
    {
        $this->actingAs($this->user)->postJson('/api/import', [
            'mode' => 'merge',
            'settings' => ['theme' => 'dark'],
            'tasks' => [$this->task(), ['id' => 'task-bad', 'text' => '']],
            'events' => ['2026-12-10' => [['id' => 'event-001', 'title' => 'Exam', 'time' => '']]],
            'links' => [['id' => 'link-gh', 'name' => 'GitHub', 'url' => 'https://github.com'], ['id' => 'link-new', 'name' => 'Laravel', 'url' => 'https://laravel.com']],
            'focus' => ['date' => '2026-12-10', 'sessions' => 3],
        ])->assertOk()
            ->assertJsonPath('imported.tasks', 1)
            ->assertJsonPath('imported.events', 1)
            ->assertJsonPath('imported.links', 1)      // GitHub already existed
            ->assertJsonPath('imported.skipped', 1);

        $this->actingAs($this->user)->getJson('/api/state?today=2026-12-10')
            ->assertJsonPath('settings.theme', 'dark')
            ->assertJsonCount(7, 'links')
            ->assertJsonPath('focusToday', 3);
    }

    public function test_import_replace_replaces_lists(): void
    {
        $api = $this->actingAs($this->user);
        $api->postJson('/api/tasks', $this->task());
        $api->postJson('/api/import', ['mode' => 'replace', 'tasks' => [$this->task(['id' => 'task-0009', 'text' => 'Only me'])], 'links' => []])->assertOk();
        $api->getJson('/api/state')->assertJsonCount(1, 'tasks')->assertJsonPath('tasks.0.text', 'Only me')->assertJsonPath('links', []);
    }

    public function test_reset_keeps_the_account_but_clears_everything_else(): void
    {
        $api = $this->actingAs($this->user);
        $api->postJson('/api/tasks', $this->task());
        $api->patchJson('/api/settings', ['theme' => 'dark', 'displayName' => 'Captain']);
        $api->postJson('/api/avatar', ['avatar' => UploadedFile::fake()->image('me.jpg', 100, 100)]);
        $avatar = $this->user->fresh()->avatar_path;

        $api->postJson('/api/reset', [])->assertJsonValidationErrors('confirm');
        $api->postJson('/api/reset', ['confirm' => 'RESET'])->assertOk();

        $api->getJson('/api/state')
            ->assertJsonPath('tasks', [])
            ->assertJsonPath('settings.theme', 'light')
            ->assertJsonPath('settings.displayName', 'adam')
            ->assertJsonPath('account.avatarUrl', null)
            ->assertJsonCount(6, 'links');
        Storage::disk('public')->assertMissing($avatar);
        $this->assertNotNull(User::find($this->user->id));
    }
}
