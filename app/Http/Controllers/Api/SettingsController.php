<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/*
 * PATCH /api/settings   { "theme": "dark", "accent": "#059669", … }
 * Saves only the fields that were sent and returns all settings.
 */
class SettingsController extends Controller
{
    public function update(Request $request, Workspace $workspace): JsonResponse
    {
        $workspace->updateSettings($request->user(), $request->all());

        return response()->json($request->user()->fresh()->settingsData());
    }
}
