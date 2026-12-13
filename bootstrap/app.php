<?php

use App\Http\Controllers\Api\StateController;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Exceptions\PostTooLargeException;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        //
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        // Errors on /api/* are answered as JSON ({"message": …}), never as an HTML error page
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );

        // A file bigger than PHP's post_max_size: PHP drops the whole request body
        $exceptions->render(fn (PostTooLargeException $e, Request $request) => $request->is('api/*')
            ? response()->json(['message' => 'File is too large (max '.round(StateController::maxUploadBytes() / 1048576).' MB).'], 413)
            : null);
    })->create();
