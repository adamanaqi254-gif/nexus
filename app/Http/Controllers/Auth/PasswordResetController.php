<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\OneTimeCodes;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\ValidationException;
use Illuminate\View\View;
use Throwable;

/*
 * FORGOT PASSWORD (with a 6-digit code)
 *   GET  /forgot-password   → enter your email
 *   POST /forgot-password   → email a code (if the account exists)
 *   GET  /reset-password    → enter code + new password
 *   POST /reset-password    → change the password
 *
 * PRIVACY: the answer is the SAME whether or not the email has an account,
 * so nobody can use this page to find out who is registered.
 */
class PasswordResetController extends Controller
{
    public function __construct(private readonly OneTimeCodes $codes) {}

    public function create(): View
    {
        return view('auth.forgot-password');
    }

    public function store(Request $request): RedirectResponse
    {
        $request->merge(['email' => Str::lower(trim((string) $request->input('email')))]);
        $request->validate(['email' => ['required', 'string', 'email:rfc', 'max:255']]);
        $email = $request->input('email');

        $user = User::where('email', $email)->first();
        if ($user && $this->codes->secondsUntilResend($user, OneTimeCodes::RESET_PASSWORD) === 0) {
            try {
                $this->codes->send($user, OneTimeCodes::RESET_PASSWORD);
            } catch (Throwable $e) {
                report($e);
            }
        }

        // Remember which email we're resetting (in the session, not the URL)
        $request->session()->put('reset_email', $email);

        return redirect()->route('password.reset')
            ->with('status', "If an account uses {$email}, we've emailed it a 6-digit code.");
    }

    public function edit(Request $request): View|RedirectResponse
    {
        $email = $request->session()->get('reset_email');
        if (! $email) {
            return redirect()->route('password.request');
        }

        return view('auth.reset-password', ['email' => $email]);
    }

    public function update(Request $request): RedirectResponse
    {
        $email = $request->session()->get('reset_email');
        if (! $email) {
            return redirect()->route('password.request');
        }

        $request->merge(['code' => preg_replace('/\D/', '', (string) $request->input('code'))]);
        $data = $request->validate([
            'code' => ['required', 'digits:6'],
            'password' => ['required', 'string', 'max:72', Password::min(8)->letters()->numbers()],
        ], [
            'code.required' => 'Please enter the 6-digit code.',
            'code.digits' => 'The code has 6 digits.',
        ]);

        $user = User::where('email', $email)->first();
        if (! $user) {
            // Same message as a wrong code, so this doesn't reveal that the email has no account
            throw ValidationException::withMessages(['code' => 'This code has expired. Please request a new one.']);
        }

        $this->codes->verify($user, OneTimeCodes::RESET_PASSWORD, $data['code']);

        $user->forceFill([
            'password' => $data['password'],
            'remember_token' => Str::random(60),               // "remember me" cookies stop working
            'email_verified_at' => $user->email_verified_at ?? now(), // the code proved they own the email
        ])->save();

        // Log the account out EVERYWHERE (e.g. if someone else had the old password)
        DB::table('sessions')->where('user_id', $user->id)->delete();

        $request->session()->forget('reset_email');

        return redirect()->route('login')->with('status', 'Password changed. You can log in with your new password.');
    }
}
