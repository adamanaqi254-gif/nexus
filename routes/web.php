<?php

use App\Http\Controllers\Api\AvatarController;
use App\Http\Controllers\Api\BackgroundController;
use App\Http\Controllers\Api\EventController;
use App\Http\Controllers\Api\FocusSessionController;
use App\Http\Controllers\Api\ImportController;
use App\Http\Controllers\Api\LinkController;
use App\Http\Controllers\Api\PasswordController;
use App\Http\Controllers\Api\QuoteController;
use App\Http\Controllers\Api\ResetController;
use App\Http\Controllers\Api\SettingsController;
use App\Http\Controllers\Api\StateController;
use App\Http\Controllers\Api\TaskController;
use App\Http\Controllers\Api\TrackController;
use App\Http\Controllers\Auth\LoginController;
use App\Http\Controllers\Auth\PasswordResetController;
use App\Http\Controllers\Auth\RegisterController;
use App\Http\Controllers\Auth\VerifyEmailController;
use Illuminate\Support\Facades\Route;

/*
 * =====================================================================
 * ROUTES = which URL runs which controller method.
 *
 * MIDDLEWARE = checks that run BEFORE the controller:
 *   guest     only for people NOT logged in (else → dashboard)
 *   auth      must be logged in (else → /login)
 *   verified  email must be verified (else → /verify-email)
 *   throttle:6,1  at most 6 requests per minute (per user or IP), else HTTP 429
 *
 * CSRF: every POST form must contain @csrf (a secret token in the page).
 * Laravel rejects POSTs without the right token (HTTP 419), so another
 * website can't submit forms to NEXUS while you're logged in.
 *
 * `php artisan route:list` shows all routes.
 * =====================================================================
 */

Route::middleware('guest')->group(function () {
    Route::get('/login', [LoginController::class, 'create'])->name('login');
    Route::post('/login', [LoginController::class, 'store'])->middleware('throttle:10,1');

    Route::get('/register', [RegisterController::class, 'create'])->name('register');
    Route::post('/register', [RegisterController::class, 'store'])->middleware('throttle:6,1');

    Route::get('/forgot-password', [PasswordResetController::class, 'create'])->name('password.request');
    Route::post('/forgot-password', [PasswordResetController::class, 'store'])->middleware('throttle:5,10')->name('password.email');
    Route::get('/reset-password', [PasswordResetController::class, 'edit'])->name('password.reset');
    Route::post('/reset-password', [PasswordResetController::class, 'update'])->middleware('throttle:10,1')->name('password.update');
});

Route::middleware('auth')->group(function () {
    Route::get('/verify-email', [VerifyEmailController::class, 'show'])->name('verification.notice');
    Route::post('/verify-email', [VerifyEmailController::class, 'verify'])->middleware('throttle:10,1')->name('verification.verify');
    Route::post('/verify-email/resend', [VerifyEmailController::class, 'resend'])->middleware('throttle:6,1')->name('verification.send');
    Route::post('/verify-email/change', [VerifyEmailController::class, 'change'])->middleware('throttle:6,1')->name('verification.change');

    Route::post('/logout', [LoginController::class, 'destroy'])->name('logout');
});

Route::middleware(['auth', 'verified'])->group(function () {
    Route::get('/', fn () => view('dashboard'))->name('dashboard');

    /*
     * The dashboard's JSON API. These are in web.php (not api.php) on purpose:
     * web routes have the login SESSION and CSRF protection, which is exactly
     * what a same-site JavaScript app needs. The JS sends the CSRF token in an
     * X-CSRF-TOKEN header (read from <meta name="csrf-token">).
     *
     * {id} must look like a browser-made id (where(...)), anything else is a 404.
     */
    Route::prefix('api')->middleware('throttle:api')->where(['id' => '[A-Za-z0-9-]{6,36}'])->group(function () {
        Route::get('/me', [StateController::class, 'me']);
        Route::get('/state', [StateController::class, 'show']);
        Route::patch('/settings', [SettingsController::class, 'update']);
        Route::put('/password', [PasswordController::class, 'update'])->middleware('throttle:password');

        Route::post('/tasks', [TaskController::class, 'store']);
        Route::delete('/tasks/completed', [TaskController::class, 'destroyCompleted']); // before {id}!
        Route::patch('/tasks/{id}', [TaskController::class, 'update']);
        Route::delete('/tasks/{id}', [TaskController::class, 'destroy']);

        Route::post('/events', [EventController::class, 'store']);
        Route::delete('/events/{id}', [EventController::class, 'destroy']);
        Route::post('/links', [LinkController::class, 'store']);
        Route::delete('/links/{id}', [LinkController::class, 'destroy']);
        Route::post('/quotes', [QuoteController::class, 'store']);
        Route::delete('/quotes/{id}', [QuoteController::class, 'destroy']);

        Route::post('/sessions', [FocusSessionController::class, 'store']);

        Route::post('/tracks', [TrackController::class, 'store']);
        Route::delete('/tracks/{id}', [TrackController::class, 'destroy']);
        Route::post('/avatar', [AvatarController::class, 'store']);
        Route::delete('/avatar', [AvatarController::class, 'destroy']);
        Route::post('/background/{slot}', [BackgroundController::class, 'store'])->whereIn('slot', ['banner', 'music']);
        Route::delete('/background/{slot}', [BackgroundController::class, 'destroy'])->whereIn('slot', ['banner', 'music']);

        Route::post('/import', [ImportController::class, 'store']);
        Route::post('/reset', [ResetController::class, 'store']);
    });
});
