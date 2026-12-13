<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/*
 * Tasks (REST: the HTTP method says what to do)
 *   POST   /api/tasks              { id, text, priority, done?, createdAt? }  → create / update
 *   PATCH  /api/tasks/{id}         { done: true|false }                       → tick / untick
 *   DELETE /api/tasks/{id}                                                     → delete one
 *   DELETE /api/tasks/completed                                                → clear completed
 *
 * $request->user()->tasks() ALWAYS adds "WHERE user_id = <you>", so another
 * user's task can never be changed, even with its id.
 */
class TaskController extends Controller
{
    public function store(Request $request, Workspace $workspace): JsonResponse
    {
        $workspace->saveTask($request->user(), $request->all());

        return response()->json(['ok' => true], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $done = $request->validate(['done' => ['required', 'boolean']])['done'];

        $request->user()->tasks()->whereKey($id)->update([
            'is_done' => $done,
            'completed_at' => $done ? now() : null,
        ]);

        return response()->json(['ok' => true]);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        // Deleting something that's already gone is fine ("idempotent"), so retries are safe
        $request->user()->tasks()->whereKey($id)->delete();

        return response()->json(['ok' => true]);
    }

    public function destroyCompleted(Request $request): JsonResponse
    {
        $deleted = $request->user()->tasks()->where('is_done', true)->delete();

        return response()->json(['ok' => true, 'deleted' => $deleted]);
    }
}
