<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Notifications\PasswordChangedNotification;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password;
use Throwable;

/*
 * PUT /api/password   { current_password, password, password_confirmation }
 * Settings → Account → "Change password".
 *
 * SECURITY
 *  - current_password: you must know the OLD password. Someone who finds your
 *    laptop unlocked (already logged in) still can't take over the account.
 *  - Same rules as sign-up (8+ characters, a letter and a number, max 72).
 *  - confirmed: "password" must equal "password_confirmation" (no typos).
 *  - throttle:password (5 a minute) stops guessing the current password.
 *  - Afterwards every OTHER device is logged out, and an email tells you the
 *    password changed, so you notice if it wasn't you.
 */
class PasswordController extends Controller
{
    public function update(Request $request): JsonResponse
    {
        $request->validate([
            'current_password' => ['required', 'string', 'current_password'],
            'password' => ['required', 'string', 'max:72', Password::min(8)->letters()->numbers(), 'confirmed', 'different:current_password'],
        ], [
            'current_password.required' => 'Please enter your current password.',
            'current_password.current_password' => 'Your current password is not correct.',
            'password.required' => 'Please enter a new password.',
            'password.min' => 'The new password must be at least 8 characters.',
            'password.confirmed' => 'The two new passwords do not match.',
            'password.different' => 'The new password must be different from the current one.',
        ]);

        $user = $request->user();
        $user->forceFill([
            'password' => $request->input('password'),   // hashed by the 'hashed' cast
            'remember_token' => Str::random(60),          // old "remember me" cookies stop working
        ])->save();

        // Log out every OTHER device: delete their session rows, keep this one
        $others = DB::table('sessions')
            ->where('user_id', $user->id)
            ->where('id', '!=', $request->session()->getId())
            ->delete();

        try {
            $user->notify(new PasswordChangedNotification);
        } catch (Throwable $e) {
            report($e);   // the password IS changed; a failed email must not undo that
        }

        return response()->json(['ok' => true, 'otherSessionsEnded' => $others]);
    }
}
