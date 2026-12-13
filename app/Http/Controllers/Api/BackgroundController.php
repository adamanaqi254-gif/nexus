<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\ImageUploads;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

/*
 * Background photos
 *   POST   /api/background/banner   multipart/form-data: image   (welcome banner)
 *   POST   /api/background/music    multipart/form-data: image   (music card)
 *   DELETE /api/background/{slot}   → back to the default gradient
 *
 * {slot} can only be "banner" or "music" (whereIn in routes/web.php), and
 * the column name comes from SLOTS below, never from user input.
 */
class BackgroundController extends Controller
{
    private const SLOTS = ['banner' => 'banner_path', 'music' => 'music_bg_path'];

    public function store(Request $request, ImageUploads $images, string $slot): JsonResponse
    {
        $request->validate([
            'image' => ['required', 'image', 'mimes:jpg,jpeg,png,webp,gif', 'max:10240', 'dimensions:max_width=8000,max_height=8000'],
        ], [
            'image.max' => 'Image must be smaller than 10 MB.',
            'image.mimes' => 'Please choose a JPG, PNG, WebP or GIF image.',
            'image.image' => 'Please choose a JPG, PNG, WebP or GIF image.',
        ]);

        $user = $request->user();
        $column = self::SLOTS[$slot];
        $old = $user->{$column};
        $path = $images->background($request->file('image'));
        $user->forceFill([$column => $path])->save();
        $images->delete($old);

        return response()->json(['ok' => true, 'url' => Storage::disk('public')->url($path)], 201);
    }

    public function destroy(Request $request, ImageUploads $images, string $slot): JsonResponse
    {
        $user = $request->user();
        $column = self::SLOTS[$slot];
        $images->delete($user->{$column});
        $user->forceFill([$column => null])->save();

        return response()->json(['ok' => true, 'url' => null]);
    }
}
