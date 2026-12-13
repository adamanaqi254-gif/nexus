<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        //
    }

    public function boot(): void
    {
        /*
         * "throttle:api" on the dashboard API: at most 240 requests a minute
         * per user. Normal use (even fast typing, debounced) stays far below;
         * a script hammering the API gets HTTP 429.
         */
        RateLimiter::for('api', fn (Request $request) => Limit::perMinute(240)->by($request->user()?->id ?: $request->ip()));

        // Changing the password: 5 tries a minute, so the CURRENT password can't be guessed
        RateLimiter::for('password', fn (Request $request) => Limit::perMinute(5)->by('password:'.($request->user()?->id ?: $request->ip())));
    }
}
