<?php

namespace App\Models;

use App\Services\OneTimeCodes;
use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/*
 * ELOQUENT MODEL = one PHP class per table.
 *   User::where('username', 'adam')->first()   instead of   SELECT * FROM users WHERE username = ?
 * Eloquent always uses prepared statements, so SQL injection is handled for us.
 *
 * #[Fillable]  = the ONLY columns that may be filled from user input with
 *                User::create([...]) / ->fill([...]). Protects against
 *                "mass assignment": a hacker adding email_verified_at=now
 *                to the sign-up form would be ignored.
 * #[Hidden]    = never included when the model is turned into JSON.
 *
 * implements MustVerifyEmail = the `verified` middleware blocks this user
 * until email_verified_at is set.
 */
#[Fillable(['username', 'email', 'password', 'display_name'])]
#[Hidden(['password', 'remember_token'])]
// Email verification is switched OFF for now: users go straight to the dashboard
// after login/sign-up. To turn it back on, add `implements MustVerifyEmail` again
// and restore the verification.notice redirect in RegisterController.
class User extends Authenticatable
{
    use HasFactory, Notifiable;

    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'settings_saved_at' => 'datetime',
            'last_login_at' => 'datetime',
            'password' => 'hashed',          // assigning a plain password stores a bcrypt hash automatically
            'sound_enabled' => 'boolean',
            'sidebar_collapsed' => 'boolean',
            'weather_lat' => 'float',
            'weather_lon' => 'float',
        ];
    }

    /*
     * Laravel calls this after sign-up (the Registered event) and when we ask
     * to resend. The default sends a LINK; we send a 6-digit code instead.
     */
    public function sendEmailVerificationNotification(): void
    {
        app(OneTimeCodes::class)->send($this, OneTimeCodes::VERIFY_EMAIL);
    }

    /** Preference columns and their default values (used by "Reset everything"). */
    public const PREFERENCE_DEFAULTS = [
        'avatar_path' => null,
        'banner_path' => null,
        'music_bg_path' => null,
        'theme' => 'light',
        'accent' => '#4F46E5',
        'base_color' => '#1E1B4B',
        'timezone' => 'Asia/Kuala_Lumpur',
        'timezone_label' => 'Kuala Lumpur, Malaysia',
        'quote_source' => 'all',
        'sound_enabled' => true,
        'sidebar_collapsed' => false,
        'weather_name' => 'Kuala Lumpur',
        'weather_region' => 'Kuala Lumpur, Malaysia',
        'weather_lat' => 3.13900,
        'weather_lon' => 101.68690,
        'settings_saved_at' => null,
    ];

    /**
     * Default attribute values for a NEW model object, the same as the
     * database defaults. Without this, `new User` / User::create() would not
     * know theme = 'light' etc. until it's re-read from MySQL.
     */
    protected $attributes = self::PREFERENCE_DEFAULTS + ['display_name' => 'Friend'];

    /** Starter quick links for a new (or reset) account. */
    public function seedDefaultLinks(): void
    {
        $defaults = [
            ['GitHub', 'https://github.com/'],
            ['Gmail', 'https://mail.google.com/'],
            ['YouTube', 'https://www.youtube.com/'],
            ['MDN Docs', 'https://developer.mozilla.org/'],
            ['Stack Overflow', 'https://stackoverflow.com/'],
            ['LinkedIn', 'https://www.linkedin.com/'],
        ];
        foreach ($defaults as $position => [$name, $url]) {
            $this->links()->create(['id' => (string) Str::uuid(), 'name' => $name, 'url' => $url, 'position' => $position]);
        }
    }

    /* --------------------- Data in the shape the JS expects ---------------------
       The dashboard's JavaScript was written for the old API, so we send the
       SAME JSON shape (camelCase keys). That way the widgets don't change. */

    /** Public account info (never the password!). */
    public function accountData(): array
    {
        $url = fn (?string $path) => $path ? Storage::disk('public')->url($path) : null;

        return [
            'id' => $this->id,
            'username' => $this->username,
            'email' => $this->email,
            'avatarUrl' => $url($this->avatar_path),
            'bannerUrl' => $url($this->banner_path),
            'musicBgUrl' => $url($this->music_bg_path),
        ];
    }

    public function settingsData(): array
    {
        return [
            'account' => $this->accountData(),
            'settings' => [
                'displayName' => $this->display_name,
                'theme' => $this->theme,
                'accent' => $this->accent,
                'baseColor' => $this->base_color,
                'timezone' => $this->timezone,
                'timezoneLabel' => $this->timezone_label,
                'quoteSource' => $this->quote_source,
                'sound' => $this->sound_enabled,
                'sidebarCollapsed' => $this->sidebar_collapsed,
            ],
            'weatherLocation' => [
                'name' => $this->weather_name,
                'region' => $this->weather_region,
                'latitude' => $this->weather_lat,
                'longitude' => $this->weather_lon,
            ],
        ];
    }

    /* ---------------------------- Relationships ---------------------------
       $user->tasks()->get()  =  SELECT * FROM tasks WHERE user_id = {$user->id}
       Going through the relationship means we can never touch another
       user's rows by accident. */

    public function tasks(): HasMany
    {
        return $this->hasMany(Task::class);
    }

    public function events(): HasMany
    {
        return $this->hasMany(Event::class);
    }

    public function links(): HasMany
    {
        return $this->hasMany(Link::class);
    }

    public function quotes(): HasMany
    {
        return $this->hasMany(Quote::class);
    }

    public function focusSessions(): HasMany
    {
        return $this->hasMany(FocusSession::class);
    }

    public function tracks(): HasMany
    {
        return $this->hasMany(Track::class);
    }

    public function oneTimeCodes(): HasMany
    {
        return $this->hasMany(OneTimeCode::class);
    }
}
