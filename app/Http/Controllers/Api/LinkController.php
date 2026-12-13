<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/*
 *   POST   /api/links        create / update (validation in App\Services\Workspace)
 *   DELETE /api/links/{id}   delete (only your own)
 */
class LinkController extends Controller
{
    public function store(Request $request, Workspace $workspace): JsonResponse
    {
        $workspace->saveLink($request->user(), $request->all());

        return response()->json(['ok' => true], 201);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $request->user()->links()->whereKey($id)->delete();

        return response()->json(['ok' => true]);
    }
}
