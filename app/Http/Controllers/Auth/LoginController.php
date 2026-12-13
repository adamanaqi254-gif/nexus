<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Illuminate\View\View;

/*
 * LOG IN / LOG OUT
 *   GET  /login   → form
 *   POST /login   → check username-or-email + password
 *   POST /logout
 *
 * Brute-force protection with Laravel's RateLimiter:
 *   5 wrong passwords for one account (from one IP)   → locked 15 minutes
 *   20 wrong passwords from one IP (any accounts)     → locked 15 minutes
 * The counters are kept in the cache table, so no extra table is needed.
 */
class LoginController extends Controller
{
    private const MAX_PER_ACCOUNT = 5;

    private const MAX_PER_IP = 20;

    private const LOCK_SECONDS = 15 * 60;

    public function create(): View
    {
        return view('auth.login');
    }

    public function store(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'login' => ['required', 'string', 'max:255'],
            'password' => ['required', 'string'],
        ], [
            'login.required' => 'Please enter your username or email.',
        ]);

        $login = trim($data['login']);
        $accountKey = 'login:'.Str::lower($login).'|'.$request->ip();
        $ipKey = 'login-ip:'.$request->ip();

        foreach ([[$accountKey, self::MAX_PER_ACCOUNT], [$ipKey, self::MAX_PER_IP]] as [$key, $max]) {
            if (RateLimiter::tooManyAttempts($key, $max)) {
                $minutes = (int) ceil(RateLimiter::availableIn($key) / 60);
                throw ValidationException::withMessages([
                    'login' => "Too many failed attempts. Please wait {$minutes} minute".($minutes === 1 ? '' : 's').'.',
                ]);
            }
        }

        // Typed an email? Look up by email. Otherwise by username.
        $field = filter_var($login, FILTER_VALIDATE_EMAIL) ? 'email' : 'username';

        /*
         * Auth::attempt() finds the user, checks the password against the
         * bcrypt hash and logs them in. Laravel also makes a failed attempt
         * take the same time whether or not the user exists (a "timebox"),
         * so response times don't reveal which usernames exist.
         */
        if (! Auth::attempt([$field => $login, 'password' => $data['password']], $request->boolean('remember'))) {
            RateLimiter::hit($accountKey, self::LOCK_SECONDS);
            RateLimiter::hit($ipKey, self::LOCK_SECONDS);
            // Same message for "no such user" and "wrong password": don't help attackers guess usernames
            throw ValidationException::withMessages(['login' => 'Wrong username/email or password.']);
        }

        RateLimiter::clear($accountKey);
        $request->session()->regenerate();
        $request->user()->forceFill(['last_login_at' => now()])->save();

        // intended() = go back to the page they originally wanted (or the dashboard)
        return redirect()->intended(route('dashboard'));
    }

    public function destroy(Request $request): RedirectResponse
    {
        Auth::logout();
        $request->session()->invalidate();       // throw away the session data
        $request->session()->regenerateToken();  // new CSRF token

        return redirect()->route('login');
    }
}
