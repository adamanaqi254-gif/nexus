<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/*
 *   POST   /api/events        create / update (validation in App\Services\Workspace)
 *   DELETE /api/events/{id}   delete (only your own)
 */
class EventController extends Controller
{
    public function store(Request $request, Workspace $workspace): JsonResponse
    {
        $workspace->saveEvent($request->user(), $request->all());

        return response()->json(['ok' => true], 201);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $request->user()->events()->whereKey($id)->delete();

        return response()->json(['ok' => true]);
    }
}
