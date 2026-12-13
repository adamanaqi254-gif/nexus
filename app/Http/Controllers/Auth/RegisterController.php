<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Auth\Events\Registered;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;
use Illuminate\View\View;
use Throwable;

/*
 * SIGN UP
 *   GET  /register  → show the form
 *   POST /register  → create the account, email a code, go to /verify-email
 */
class RegisterController extends Controller
{
    public function create(): View
    {
        return view('auth.register');
    }

    public function store(Request $request): RedirectResponse
    {
        // Normalise BEFORE validating, so "  Adam@Gmail.COM " and "adam@gmail.com" are the same account
        $request->merge([
            'email' => Str::lower(trim((string) $request->input('email'))),
            'username' => trim((string) $request->input('username')),
        ]);

        /*
         * VALIDATION. If any rule fails, Laravel stops here, goes back to the
         * form and shows the message under the field ($errors in the view).
         * old('email') refills what the user typed.
         */
        $data = $request->validate([
            'email' => ['required', 'string', 'email:rfc', 'max:255', Rule::unique('users')],
            'username' => ['required', 'string', 'min:3', 'max:30', 'regex:/^[A-Za-z0-9_.]+$/', Rule::unique('users')],
            // bcrypt only reads the first 72 bytes, so longer passwords are refused instead of silently cut
            'password' => ['required', 'string', 'max:72', Password::min(8)->letters()->numbers()],
        ], [
            'email.email' => 'Please enter a valid email address.',
            'password.min' => 'Password must be at least 8 characters.',
            'username.regex' => 'Use only letters, numbers, dot or underscore.',
            'email.unique' => 'An account with this email already exists.',
            'username.unique' => 'That username is already taken.',
        ]);

        // A TRANSACTION: the user AND their starter links are saved together, or not at all.
        $user = DB::transaction(function () use ($data) {
            $user = User::create([
                'username' => $data['username'],
                'email' => $data['email'],
                'password' => $data['password'],             // the 'hashed' cast turns it into bcrypt
                'display_name' => Str::limit($data['username'], 24, ''),
            ]);
            $user->seedDefaultLinks();

            return $user;
        });

        Auth::login($user);
        $request->session()->regenerate();   // new session id after login → prevents "session fixation"

        /*
         * Fire the Registered event. Email verification is currently OFF
         * (User doesn't implement MustVerifyEmail), so no code is emailed.
         */
        try {
            event(new Registered($user));
        } catch (Throwable $e) {
            report($e);
        }

        return redirect()->route('dashboard')
            ->with('status', 'Welcome to NEXUS!');
    }
}
