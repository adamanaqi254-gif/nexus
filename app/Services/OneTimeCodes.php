<?php

namespace App\Services;

use App\Models\User;
use App\Notifications\OneTimeCodeNotification;
use Illuminate\Validation\ValidationException;

/*
 * =====================================================================
 * 6-digit email codes (OTP) – used for:
 *   - VERIFY_EMAIL    proving the email address belongs to you (sign-up)
 *   - RESET_PASSWORD  "forgot password"
 *
 * HOW A CODE IS PROTECTED
 * 1. random_int() uses the operating system's secure random generator
 *    (rand()/mt_rand() are predictable and must never be used for secrets).
 * 2. The database stores HMAC-SHA256(code, APP_KEY), not the code.
 *    A 6-digit code has only 1,000,000 possibilities, so a plain hash
 *    (even bcrypt) could be cracked by trying them all. HMAC needs the
 *    secret APP_KEY from .env, which is not in the database.
 * 3. hash_equals() compares in constant time (no timing hints).
 * 4. Expires after 10 minutes; destroyed after 5 wrong tries.
 * 5. A new code can be requested only once a minute (no email spam).
 * =====================================================================
 */
class OneTimeCodes
{
    public const VERIFY_EMAIL = 'verify_email';

    public const RESET_PASSWORD = 'reset_password';

    public const TTL_MINUTES = 10;

    public const MAX_ATTEMPTS = 5;

    public const RESEND_SECONDS = 60;

    /** Create a new code (replacing any old one) and email it. */
    public function send(User $user, string $purpose): void
    {
        $code = str_pad((string) random_int(0, 999_999), 6, '0', STR_PAD_LEFT);

        // updateOrCreate: one row per (user, purpose). A new code replaces the old one.
        $user->oneTimeCodes()->updateOrCreate(
            ['purpose' => $purpose],
            [
                'code_hash' => $this->hash($code),
                'attempts' => 0,
                'expires_at' => now()->addMinutes(self::TTL_MINUTES),
            ],
        );

        $user->notify(new OneTimeCodeNotification($code, $purpose, self::TTL_MINUTES));
    }

    /** How long until another code may be sent (0 = now). */
    public function secondsUntilResend(User $user, string $purpose): int
    {
        $row = $user->oneTimeCodes()->where('purpose', $purpose)->first();
        if (! $row) {
            return 0;
        }

        // When was it sent? expires_at minus the lifetime. (Not updated_at: a wrong
        // guess also changes updated_at, which would wrongly restart the timer.)
        $sentAt = $row->expires_at->copy()->subMinutes(self::TTL_MINUTES);

        return max(0, self::RESEND_SECONDS - (int) $sentAt->diffInSeconds(now()));
    }

    /**
     * Check a code. On success the code is deleted (it can't be used twice).
     * On failure a ValidationException is thrown: Laravel turns it into an
     * error message under the "code" field and sends the user back.
     */
    public function verify(User $user, string $purpose, string $code): void
    {
        $row = $user->oneTimeCodes()->where('purpose', $purpose)->first();

        if (! $row || $row->expires_at->isPast()) {
            $row?->delete();
            throw ValidationException::withMessages(['code' => 'This code has expired. Please request a new one.']);
        }

        if (! hash_equals($row->code_hash, $this->hash($code))) {
            $row->increment('attempts');   // atomic: UPDATE … SET attempts = attempts + 1
            $left = self::MAX_ATTEMPTS - $row->attempts;
            if ($left <= 0) {
                $row->delete();
                throw ValidationException::withMessages(['code' => 'Too many wrong codes. Please request a new one.']);
            }
            throw ValidationException::withMessages(['code' => "Wrong code. {$left} ".($left === 1 ? 'try' : 'tries').' left.']);
        }

        $row->delete();
    }

    private function hash(string $code): string
    {
        return hash_hmac('sha256', $code, (string) config('app.key'));
    }
}
