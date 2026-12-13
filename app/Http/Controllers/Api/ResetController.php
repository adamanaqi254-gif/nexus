<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/*
 * POST /api/reset   { confirm: "RESET" }
 * Settings → "Reset everything": deletes your tasks, events, links, quotes,
 * focus history, uploaded audio and pictures, and restores the default
 * preferences and starter links. The ACCOUNT itself is kept.
 */
class ResetController extends Controller
{
    public function store(Request $request): JsonResponse
    {
        $request->validate(['confirm' => ['required', 'in:RESET']], ['confirm.*' => 'Missing confirmation']);
        $user = $request->user();

        // Remember the files now; delete them only after the database change succeeded
        $files = $user->tracks()->pluck('path')
            ->push($user->avatar_path, $user->banner_path, $user->music_bg_path)
            ->filter()->all();

        DB::transaction(function () use ($user) {
            foreach (['tasks', 'events', 'links', 'quotes', 'focusSessions', 'tracks'] as $relation) {
                $user->{$relation}()->delete();
            }
            $user->forceFill(User::PREFERENCE_DEFAULTS + ['display_name' => Str::limit($user->username, 24, '')])->save();
            $user->seedDefaultLinks();
        });

        Storage::disk('public')->delete($files);

        return response()->json(['ok' => true]);
    }
}
