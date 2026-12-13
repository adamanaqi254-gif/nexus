# NEXUS – Personal Workspace (Laravel)

The Laravel version of the NEXUS dashboard. The original plain-PHP version (`../nexus_dashboard`,
database `nexus_dashboard`) is no longer needed, but it was left untouched as a backup.

Open: **http://nexus.test** (served by Laravel Herd)

## Progress

| Step | What | Status |
|---|---|---|
| 1 | Laravel project, MySQL database `nexus`, migrations, Eloquent models | Done |
| 2 | Accounts: sign up → **6-digit email code (OTP)**, log in, forgot password | Done |
| 3 | Dashboard + JSON API (tasks, calendar, links, quotes, timer, settings, uploads) | Done |
| 4 | Copy accounts, data and uploads from `nexus_dashboard` (`php artisan nexus:import-legacy`) | Done |

## Commands

Run these in the project folder. Use Herd's PHP 8.5 (`php -v` must say 8.5; XAMPP's 8.2 is too old).

```sh
php artisan migrate          # create / update the tables
php artisan test             # run the 42 automated tests
php artisan route:list       # every URL and its controller
php artisan tinker           # play with the models, e.g. App\Models\User::count()
php artisan storage:link     # (once) make storage/app/public reachable at /storage
php artisan nexus:import-legacy --dry-run   # what would be copied from the old app
```

## How the sign-up security works

1. **Sign up** (`RegisterController`): input is validated, the password is stored as a
   bcrypt hash, and the `Registered` event emails a 6-digit code.
2. **`verified` middleware**: until the code is entered, every page redirects to `/verify-email`.
3. **The code** (`app/Services/OneTimeCodes.php`):
   - made with `random_int` (a secure random generator)
   - stored as an HMAC (not readable from the database)
   - valid for 10 minutes
   - destroyed after 5 wrong tries
   - a new code can be requested once a minute
4. **Log in** (`LoginController`):
   - works with a username or an email
   - after 5 wrong passwords the account is locked for 15 minutes (`RateLimiter`)
   - the error message never says whether the username exists
5. **Forgot password**: sends a code by email, and changing the password logs the account out on every device.
6. **Change password** (Settings → Account): needs the current password, follows the same rules, logs out your other devices and emails you an alert.
7. **Everywhere**:
   - CSRF token in every form (`@csrf`); requests without it get HTTP 419
   - `throttle` on every POST route
   - Blade escapes all output (`{{ }}`)

## The dashboard API

The dashboard (`resources/views/dashboard.blade.php` + `public/js/`) talks to these routes.
They are in `routes/web.php`, so they get the login session and CSRF protection.
`api.js` sends the token from `<meta name="csrf-token">` in an `X-CSRF-TOKEN` header.

| Method + URL | Controller | Does |
|---|---|---|
| GET `/api/me`, GET `/api/state?today=` | StateController | Who am I? / everything for the dashboard in one request |
| PATCH `/api/settings` | SettingsController | Saves only the fields that were sent |
| PUT `/api/password` | PasswordController | Change password: needs the current one, logs out other devices, emails a security alert (`throttle:password`, 5/min) |
| POST `/api/tasks`, PATCH/DELETE `/api/tasks/{id}`, DELETE `/api/tasks/completed` | TaskController | Tasks |
| POST/DELETE `/api/events`, `/api/links`, `/api/quotes` | Event/Link/QuoteController | Calendar, quick links, your quotes |
| POST `/api/sessions` | FocusSessionController | A finished Pomodoro |
| POST/DELETE `/api/tracks`, `/api/avatar`, `/api/background/{banner\|music}` | Track/Avatar/BackgroundController | Uploads (stored in `storage/app/public`) |
| POST `/api/import`, POST `/api/reset` | Import/ResetController | Browser data → MySQL / "Reset everything" |

**Security on every API route.**

- `auth` + `verified` middleware.
- `throttle:api`: 240 requests a minute per user.
- Validation rules in `App\Services\Workspace`.
- Every query goes through `$request->user()->…()`, so one user can never read or change another user's rows. The old app had a gap here: `ON DUPLICATE KEY UPDATE` could overwrite another user's row if you knew its id. A test checks for this now.

## Copying the old app's data

```sh
php artisan nexus:import-legacy --dry-run   # only show
php artisan nexus:import-legacy             # copy
```

- **Read-only:** the old database is only read.
- **What's copied:** accounts, tasks, events, links, quotes, focus history and tracks, plus avatar, background and audio files.
- **Passwords:** password hashes are copied unchanged (both apps use bcrypt), so old passwords keep working.
- **Email check:** each imported account must confirm its email with a 6-digit code the first time it logs in.
- **Running it twice is safe:** accounts that already exist are skipped.

## Emails

**Development (default).** In `.env`, `MAIL_MAILER=log`, so emails are written to
`storage/logs/laravel.log` instead of being sent. Open that file and look at the bottom
for a line like `# 123456`.

**Real emails with Gmail.**

1. Turn on 2-Step Verification on your Google account.
2. Create an App Password in Google Account → Security → App passwords. You get a 16-character password.
3. Put this in `.env`. It is never committed, because `.env` is in `.gitignore`.

   ```ini
   MAIL_MAILER=smtp
   MAIL_HOST=smtp.gmail.com
   MAIL_PORT=587
   MAIL_USERNAME=your.address@gmail.com
   MAIL_PASSWORD=your16charapppassword
   MAIL_FROM_ADDRESS="your.address@gmail.com"
   ```

4. Run `php artisan config:clear`.

## Where things are

```
app/Http/Controllers/Auth/   Register, Login, VerifyEmail, PasswordReset
app/Http/Controllers/Api/    the dashboard JSON API (12 controllers)
app/Services/Workspace.php   validation + saving of tasks/events/links/quotes/settings
app/Services/ImageUploads.php    avatar / background re-encoding to WebP (GD)
app/Services/OneTimeCodes.php    create / check the 6-digit codes
app/Notifications/OneTimeCodeNotification.php   the email
app/Console/Commands/ImportLegacy.php   php artisan nexus:import-legacy
app/Models/                  User, Task, Event, Link, Quote, FocusSession, Track, OneTimeCode
database/migrations/         the tables, as PHP
resources/views/             Blade pages (dashboard, layouts/auth, auth/*, components/field)
routes/web.php               URLs + middleware (pages, auth and /api/…)
public/                      CSS, JS, icons (the dashboard front end)
storage/app/public/          uploads (avatars/, backgrounds/, audio/), served at /storage/
tests/Feature/               AuthTest (21) + ApiTest (21) = 42 automated tests
```
