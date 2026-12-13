<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Track;
use App\Services\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/*
 * Uploaded audio
 *   POST   /api/tracks        multipart/form-data: id, title, artist, audio (the file)
 *   DELETE /api/tracks/{id}
 *
 * The FILE goes to storage/app/public/audio/ with a random name; the
 * DATABASE stores title, artist, size and path. The browser plays it from
 * /storage/audio/…, so the web server handles streaming and seeking.
 *
 * Upload security:
 *  - `mimetypes` checks the REAL type from the file's bytes (the name can lie)
 *  - `extensions` allows only audio extensions, and the file gets a random
 *    name, so nobody can upload "shell.php" and run it on the server.
 */
class TrackController extends Controller
{
    private const EXTENSIONS = ['mp3', 'wav', 'ogg', 'oga', 'opus', 'm4a', 'aac', 'flac', 'webm'];

    public function store(Request $request): JsonResponse
    {
        $maxKb = intdiv(StateController::maxUploadBytes(), 1024);
        $d = $request->validate([
            'id' => Workspace::ID_RULE,
            'title' => ['nullable', 'string', 'max:150'],
            'artist' => ['nullable', 'string', 'max:150'],
            'audio' => [
                'required', 'file', "max:{$maxKb}",
                'extensions:'.implode(',', self::EXTENSIONS),
                'mimetypes:audio/*,video/mp4,video/webm,application/ogg',
            ],
        ], [
            'audio.max' => 'File is too large (max '.round($maxKb / 1024).' MB).',
            'audio.extensions' => 'Unsupported file type. Allowed: '.implode(', ', self::EXTENSIONS).'.',
            'audio.mimetypes' => 'That file is not an audio file.',
        ]);

        $user = $request->user();
        abort_if(Track::whereKey($d['id'])->exists(), 422, 'Invalid id');

        $file = $request->file('audio');
        $extension = strtolower($file->getClientOriginalExtension());
        $path = $file->storeAs('audio', Str::random(32).'.'.$extension, 'public');
        $title = $d['title'] ?? pathinfo($file->getClientOriginalName(), PATHINFO_FILENAME);

        try {
            $track = $user->tracks()->create([
                'id' => $d['id'],
                'title' => Str::limit($title, 150, ''),
                'artist' => $d['artist'] ?? 'Your library',
                'original_name' => Str::limit($file->getClientOriginalName(), 255, ''),
                'path' => $path,
                'mime_type' => (string) $file->getMimeType(),
                'size_bytes' => $file->getSize(),
            ]);
        } catch (\Throwable $e) {
            Storage::disk('public')->delete($path);   // keep disk and database consistent
            throw $e;
        }

        return response()->json([
            'id' => $track->id,
            'title' => $track->title,
            'artist' => $track->artist,
            'url' => Storage::disk('public')->url($path),
            'size' => $track->size_bytes,
            'addedAt' => $track->created_at->getTimestampMs(),
        ], 201);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $track = $request->user()->tracks()->find($id);
        if ($track) {
            $track->delete();
            Storage::disk('public')->delete($track->path);
        }

        return response()->json(['ok' => true]);
    }
}
