<?php

namespace Tests\Feature;

use App\Models\OneTimeCode;
use App\Models\User;
use App\Notifications\OneTimeCodeNotification;
use App\Services\OneTimeCodes;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/*
 * FEATURE TESTS: each test acts like a browser (get/post) against the app
 * and checks the result. Run them with:   php artisan test
 *
 * RefreshDatabase gives every test an empty database (SQLite in memory,
 * see phpunit.xml), so tests never touch your real data.
 * Notification::fake() catches emails instead of sending them, so a test
 * can read the code that "would have been" emailed.
 */
class AuthTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
    }

    private function register(array $overrides = []): TestResponse
    {
        return $this->post('/register', array_merge([
            'email' => 'Adam@Example.com',
            'username' => 'adam',
            'password' => 'secret123',
        ], $overrides));
    }

    /** The last code emailed to $user for $purpose. */
    private function lastCode(User $user, string $purpose = OneTimeCodes::VERIFY_EMAIL): string
    {
        $code = null;
        Notification::assertSentTo($user, OneTimeCodeNotification::class, function ($n) use ($purpose, &$code) {
            if ($n->purpose === $purpose) {
                $code = $n->code;
            }

            return $n->purpose === $purpose;
        });

        return $code;
    }

    /* ------------------------------ Sign up ------------------------------ */

    public function test_sign_up_creates_an_unverified_account_and_emails_a_code(): void
    {
        $this->markTestSkipped('Email verification (OTP) is switched off for now.');
        $this->register()->assertRedirect('/verify-email');

        $user = User::firstWhere('username', 'adam');
        $this->assertSame('adam@example.com', $user->email);          // normalised to lower case
        $this->assertNull($user->email_verified_at);                 // not verified yet
        $this->assertTrue(Hash::check('secret123', $user->password)); // stored as a hash
        $this->assertNotSame('secret123', $user->password);
        $this->assertCount(6, $user->links);                          // starter links
        $this->assertMatchesRegularExpression('/^\d{6}$/', $this->lastCode($user));
        $this->assertAuthenticatedAs($user);
    }

    public function test_the_dashboard_is_blocked_until_the_email_is_verified(): void
    {
        $this->markTestSkipped('Email verification (OTP) is switched off for now.');
        $this->register();
        $this->get('/')->assertRedirect('/verify-email');
    }

    public function test_guests_are_sent_to_login(): void
    {
        $this->get('/')->assertRedirect('/login');
        $this->get('/verify-email')->assertRedirect('/login');
    }

    public function test_sign_up_validation(): void
    {
        User::factory()->create(['username' => 'taken', 'email' => 'taken@example.com']);
        // 7 sign-ups in a row would hit throttle:6,1 (tested separately below)
        $this->withoutMiddleware(ThrottleRequests::class);

        $this->register(['email' => 'not-an-email'])->assertSessionHasErrors('email');
        $this->register(['email' => 'taken@example.com'])->assertSessionHasErrors('email');
        $this->register(['username' => 'taken'])->assertSessionHasErrors('username');
        $this->register(['username' => 'a b'])->assertSessionHasErrors('username');
        $this->register(['password' => 'short1'])->assertSessionHasErrors('password');
        $this->register(['password' => 'onlyletters'])->assertSessionHasErrors('password');
        $this->register(['password' => '12345678'])->assertSessionHasErrors('password');
        $this->assertSame(1, User::count());
    }

    public function test_sign_up_is_rate_limited(): void
    {
        for ($i = 0; $i < 6; $i++) {
            $this->register(['email' => 'bad'])->assertStatus(302);
        }
        $this->register(['email' => 'bad'])->assertStatus(429);   // 429 = Too Many Requests
    }

    public function test_sign_up_cannot_mark_itself_verified(): void
    {
        // "Mass assignment" attack: extra fields are ignored because they're not #[Fillable]
        $this->register(['email_verified_at' => now()->toDateTimeString(), 'id' => 999]);
        $user = User::firstWhere('username', 'adam');
        $this->assertNull($user->email_verified_at);
        $this->assertNotSame(999, $user->id);
    }

    /* --------------------------- Verify email ---------------------------- */

    public function test_the_right_code_verifies_the_email(): void
    {
        $this->markTestSkipped('Email verification (OTP) is switched off for now.');
        $this->register();
        $user = User::firstWhere('username', 'adam');

        $this->post('/verify-email', ['code' => $this->lastCode($user)])->assertRedirect('/');

        $this->assertNotNull($user->fresh()->email_verified_at);
        $this->assertSame(0, OneTimeCode::count());     // a code works only once
        $this->get('/')->assertOk()->assertSee('id="grid"', false);   // the real dashboard
    }

    public function test_codes_are_stored_hashed_not_in_plain_text(): void
    {
        $this->markTestSkipped('Email verification (OTP) is switched off for now.');
        $this->register();
        $user = User::firstWhere('username', 'adam');
        $row = OneTimeCode::first();
        $this->assertNotSame($this->lastCode($user), $row->code_hash);
        $this->assertSame(64, strlen($row->code_hash));  // SHA-256 hex
    }

    public function test_a_wrong_code_is_rejected_and_counted(): void
    {
        $this->markTestSkipped('Email verification (OTP) is switched off for now.');
        $this->register();
        $user = User::firstWhere('username', 'adam');
        $wrong = $this->lastCode($user) === '000000' ? '111111' : '000000';

        $this->post('/verify-email', ['code' => $wrong])->assertSessionHasErrors(['code' => 'Wrong code. 4 tries left.']);
        $this->assertNull($user->fresh()->email_verified_at);
        $this->assertSame(1, OneTimeCode::first()->attempts);
    }

    public function test_five_wrong_codes_destroy_the_code(): void
    {
        $this->markTestSkipped('Email verification (OTP) is switched off for now.');
        $this->register();
        $user = User::firstWhere('username', 'adam');
        $right = $this->lastCode($user);
        $wrong = $right === '000000' ? '111111' : '000000';

        for ($i = 0; $i < 5; $i++) {
            $this->post('/verify-email', ['code' => $wrong]);
        }
        $this->assertSame(0, OneTimeCode::count());
        // Even the right code no longer works: a new one must be requested
        $this->post('/verify-email', ['code' => $right])->assertSessionHasErrors('code');
        $this->assertNull($user->fresh()->email_verified_at);
    }

    public function test_an_expired_code_is_rejected(): void
    {
        $this->markTestSkipped('Email verification (OTP) is switched off for now.');
        $this->register();
        $user = User::firstWhere('username', 'adam');
        $code = $this->lastCode($user);

        $this->travel(11)->minutes();   // move the clock forward
        $this->post('/verify-email', ['code' => $code])->assertSessionHasErrors(['code' => 'This code has expired. Please request a new one.']);
        $this->assertNull($user->fresh()->email_verified_at);
    }

    public function test_an_imported_account_gets_a_code_on_first_visit_only(): void
    {
        $this->markTestSkipped('Email verification (OTP) is switched off for now.');
        // Like an account copied by nexus:import-legacy: unverified and no code sent yet
        $user = User::factory()->unverified()->create();

        $this->actingAs($user)->get('/verify-email')->assertOk()->assertSee('We sent a 6-digit code');
        $this->actingAs($user)->get('/verify-email')->assertOk();   // refresh: no second email
        Notification::assertSentToTimes($user, OneTimeCodeNotification::class, 1);
    }

    public function test_resend_waits_one_minute(): void
    {
        $this->markTestSkipped('Email verification (OTP) is switched off for now.');
        $this->register();
        $user = User::firstWhere('username', 'adam');

        $this->post('/verify-email/resend')->assertSessionHas('error');
        Notification::assertSentToTimes($user, OneTimeCodeNotification::class, 1);

        $this->travel(61)->seconds();
        $this->post('/verify-email/resend')->assertSessionHas('status');
        Notification::assertSentToTimes($user, OneTimeCodeNotification::class, 2);
    }

    public function test_a_typo_in_the_email_can_be_fixed(): void
    {
        $this->markTestSkipped('Email verification (OTP) is switched off for now.');
        $this->register();
        $user = User::firstWhere('username', 'adam');

        $this->post('/verify-email/change', ['email' => 'adam.real@example.com'])->assertSessionHas('status');
        $this->assertSame('adam.real@example.com', $user->fresh()->email);
        Notification::assertSentToTimes($user, OneTimeCodeNotification::class, 2);
    }

    /* ------------------------------- Log in ------------------------------ */

    public function test_log_in_with_username_or_email(): void
    {
        $user = User::factory()->create(['username' => 'siti', 'email' => 'siti@example.com']);

        $this->post('/login', ['login' => 'siti', 'password' => 'password'])->assertRedirect('/');
        $this->assertAuthenticatedAs($user);
        $this->post('/logout');
        $this->assertGuest();

        $this->post('/login', ['login' => 'siti@example.com', 'password' => 'password'])->assertRedirect('/');
        $this->assertAuthenticatedAs($user);
    }

    public function test_wrong_password_gives_a_generic_message(): void
    {
        User::factory()->create(['username' => 'siti']);

        $this->post('/login', ['login' => 'siti', 'password' => 'nope'])
            ->assertSessionHasErrors(['login' => 'Wrong username/email or password.']);
        $this->post('/login', ['login' => 'nobody', 'password' => 'nope'])
            ->assertSessionHasErrors(['login' => 'Wrong username/email or password.']);
        $this->assertGuest();
    }

    public function test_login_locks_after_five_failures(): void
    {
        User::factory()->create(['username' => 'siti']);

        for ($i = 0; $i < 5; $i++) {
            $this->post('/login', ['login' => 'siti', 'password' => 'nope']);
        }
        // Even the RIGHT password is refused while locked
        $this->post('/login', ['login' => 'siti', 'password' => 'password'])
            ->assertSessionHasErrors(['login' => 'Too many failed attempts. Please wait 15 minutes.']);
        $this->assertGuest();
    }

    /* -------------------------- Forgot password -------------------------- */

    public function test_password_reset_with_a_code(): void
    {
        $user = User::factory()->create(['email' => 'siti@example.com', 'username' => 'siti']);

        $this->post('/forgot-password', ['email' => 'SITI@example.com'])->assertRedirect('/reset-password');
        $code = $this->lastCode($user, OneTimeCodes::RESET_PASSWORD);

        $this->post('/reset-password', ['code' => $code, 'password' => 'brandNew99'])->assertRedirect('/login');

        $this->post('/login', ['login' => 'siti', 'password' => 'password'])->assertSessionHasErrors('login');
        $this->post('/login', ['login' => 'siti', 'password' => 'brandNew99'])->assertRedirect('/');
    }

    public function test_forgot_password_does_not_reveal_whether_an_email_exists(): void
    {
        $unknown = $this->post('/forgot-password', ['email' => 'ghost@example.com']);
        $unknown->assertRedirect('/reset-password');
        $this->assertStringContainsString('If an account uses', session('status'));
        Notification::assertNothingSent();

        $this->post('/reset-password', ['code' => '123456', 'password' => 'brandNew99'])->assertSessionHasErrors('code');
    }

    public function test_reset_page_needs_a_request_first(): void
    {
        $this->get('/reset-password')->assertRedirect('/forgot-password');
    }
}
