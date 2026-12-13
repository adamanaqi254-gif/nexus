<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Services\OneTimeCodes;
use Illuminate\Auth\Events\Verified;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\View\View;
use Throwable;

/*
 * EMAIL VERIFICATION WITH A 6-DIGIT CODE
 *   GET  /verify-email          → "enter the code we emailed you"
 *   POST /verify-email          → check the code
 *   POST /verify-email/resend   → send a new code (max once a minute)
 *   POST /verify-email/change   → typo in the email? fix it and get a new code
 *
 * Until the email is verified, the `verified` middleware sends the user
 * here from every other page, so the dashboard can't be used yet.
 */
class VerifyEmailController extends Controller
{
    public function __construct(private readonly OneTimeCodes $codes) {}

    public function show(Request $request): View|RedirectResponse
    {
        $user = $request->user();
        // Verification is switched off while User doesn't implement MustVerifyEmail.
        if ($user->hasVerifiedEmail() || ! $user instanceof \Illuminate\Contracts\Auth\MustVerifyEmail) {
            return redirect()->route('dashboard');
        }

        // No code yet (e.g. an account copied from the old app logging in for the first time)?
        // Send one now. Only when NONE exists, so refreshing the page doesn't send more emails.
        if (! $user->oneTimeCodes()->where('purpose', OneTimeCodes::VERIFY_EMAIL)->exists()) {
            try {
                $user->sendEmailVerificationNotification();
                session()->now('status', "We sent a 6-digit code to {$user->email}.");
            } catch (Throwable $e) {
                report($e);
                session()->now('error', 'The email could not be sent. Press “Send a new code”.');
            }
        }

        return view('auth.verify-email', [
            'email' => $user->email,
            'resendIn' => $this->codes->secondsUntilResend($user, OneTimeCodes::VERIFY_EMAIL),
        ]);
    }

    public function verify(Request $request): RedirectResponse
    {
        $user = $request->user();
        if ($user->hasVerifiedEmail()) {
            return redirect()->route('dashboard');
        }

        // Accept "123 456" or "123-456" too: keep digits only
        $request->merge(['code' => preg_replace('/\D/', '', (string) $request->input('code'))]);
        $request->validate(['code' => ['required', 'digits:6']], [
            'code.required' => 'Please enter the 6-digit code.',
            'code.digits' => 'The code has 6 digits.',
        ]);

        $this->codes->verify($user, OneTimeCodes::VERIFY_EMAIL, $request->input('code'));

        $user->markEmailAsVerified();   // sets email_verified_at = now()
        event(new Verified($user));

        return redirect()->route('dashboard')->with('status', 'Email verified. Welcome to NEXUS!');
    }

    public function resend(Request $request): RedirectResponse
    {
        $user = $request->user();
        if ($user->hasVerifiedEmail()) {
            return redirect()->route('dashboard');
        }

        $wait = $this->codes->secondsUntilResend($user, OneTimeCodes::VERIFY_EMAIL);
        if ($wait > 0) {
            return back()->with('error', "Please wait {$wait} seconds before asking for a new code.");
        }

        return $this->sendCode($user, 'A new code is on its way to '.$user->email.'.');
    }

    public function change(Request $request): RedirectResponse
    {
        $user = $request->user();
        if ($user->hasVerifiedEmail()) {
            return redirect()->route('dashboard');
        }

        $request->merge(['email' => Str::lower(trim((string) $request->input('email')))]);
        $request->validateWithBag('changeEmail', [
            'email' => ['required', 'string', 'email:rfc', 'max:255', Rule::unique('users')->ignore($user->id)],
        ], ['email.unique' => 'An account with this email already exists.']);

        $user->forceFill(['email' => $request->input('email')])->save();

        return $this->sendCode($user, 'Email updated. We sent a new code to '.$user->email.'.');
    }

    private function sendCode($user, string $message): RedirectResponse
    {
        try {
            $user->sendEmailVerificationNotification();
        } catch (Throwable $e) {
            report($e);

            return back()->with('error', 'The email could not be sent. Please try again in a moment.');
        }

        return back()->with('status', $message);
    }
}
