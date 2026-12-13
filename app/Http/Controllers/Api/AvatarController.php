<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\ImageUploads;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

/*
 * Profile picture
 *   POST   /api/avatar   multipart/form-data: avatar (image)  → 256×256 WebP
 *   DELETE /api/avatar   → back to initials
 */
class AvatarController extends Controller
{
    public function store(Request $request, ImageUploads $images): JsonResponse
    {
        $request->validate([
            // image + mimes check the real content; dimensions refuses giant images BEFORE decoding
            // them (a 20000×20000 picture would need gigabytes of memory)
            'avatar' => ['required', 'image', 'mimes:jpg,jpeg,png,webp,gif', 'max:5120', 'dimensions:max_width=6000,max_height=6000'],
        ], [
            'avatar.max' => 'Image must be smaller than 5 MB.',
            'avatar.mimes' => 'Please choose a JPG, PNG, WebP or GIF image.',
            'avatar.image' => 'Please choose a JPG, PNG, WebP or GIF image.',
        ]);

        $user = $request->user();
        $old = $user->avatar_path;
        $path = $images->avatar($request->file('avatar'));
        $user->forceFill(['avatar_path' => $path])->save();
        $images->delete($old);   // delete the previous picture

        return response()->json(['ok' => true, 'avatarUrl' => Storage::disk('public')->url($path)], 201);
    }

    public function destroy(Request $request, ImageUploads $images): JsonResponse
    {
        $user = $request->user();
        $images->delete($user->avatar_path);
        $user->forceFill(['avatar_path' => null])->save();

        return response()->json(['ok' => true, 'avatarUrl' => null]);
    }
}
