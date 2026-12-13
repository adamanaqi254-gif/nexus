<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/*
 * POST /api/sessions   { mode: "focus", minutes: 25, date: "2026-12-10" }
 * Records one finished Pomodoro session and returns today's focus count.
 */
class FocusSessionController extends Controller
{
    public function store(Request $request): JsonResponse
    {
        $d = $request->validate([
            'mode' => ['nullable', 'in:focus,short,long'],
            'minutes' => ['required', 'integer', 'between:1,180'],
            'date' => ['required', 'date_format:Y-m-d'],
        ]);

        $user = $request->user();
        $user->focusSessions()->create([
            'mode' => $d['mode'] ?? 'focus',
            'duration_minutes' => $d['minutes'],
            'session_date' => $d['date'],
        ]);

        $count = $user->focusSessions()->where('mode', 'focus')->where('session_date', $d['date'])->count();

        return response()->json(['ok' => true, 'focusToday' => $count], 201);
    }
}
