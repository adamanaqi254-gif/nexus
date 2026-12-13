<?php

namespace App\Services;

use GdImage;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/*
 * =====================================================================
 * Profile pictures and background photos.
 *
 * An uploaded image is NEVER stored as-is. We decode it with GD and save a
 * NEW WebP file. That
 *  - keeps files small and predictable,
 *  - removes hidden metadata (e.g. the GPS location phones put in photos),
 *  - destroys anything hidden inside the file (only real pixels survive).
 *
 * The controller has already checked type/size with Laravel's validation
 * rules (image, mimes, max, dimensions). Files go to the "public" disk:
 * storage/app/public/…, served at /storage/… (php artisan storage:link).
 * =====================================================================
 */
class ImageUploads
{
    /** Crop to a centred square and save as a 256×256 WebP. Returns the path on the disk. */
    public function avatar(UploadedFile $file): string
    {
        $source = $this->decode($file);
        $w = imagesx($source);
        $h = imagesy($source);
        $side = min($w, $h);
        $size = 256;

        $avatar = imagecreatetruecolor($size, $size);
        imagealphablending($avatar, false);
        imagesavealpha($avatar, true);
        imagecopyresampled($avatar, $source, 0, 0, intdiv($w - $side, 2), intdiv($h - $side, 2), $size, $size, $side, $side);

        return $this->saveWebp($avatar, 'avatars', 85);
    }

    /**
     * Scale DOWN (never up) to fit 1920×1280, keeping the aspect ratio.
     * No cropping: CSS "background-size: cover" crops to the card's shape.
     */
    public function background(UploadedFile $file): string
    {
        $source = $this->decode($file);
        $w = imagesx($source);
        $h = imagesy($source);
        $scale = min(1, 1920 / $w, 1280 / $h);
        $nw = max(1, (int) round($w * $scale));
        $nh = max(1, (int) round($h * $scale));

        $image = imagecreatetruecolor($nw, $nh);
        imagecopyresampled($image, $source, 0, 0, 0, 0, $nw, $nh, $w, $h);

        return $this->saveWebp($image, 'backgrounds', 80);
    }

    /** Delete a stored file (no error if it's already gone). */
    public function delete(?string $path): void
    {
        if ($path) {
            Storage::disk('public')->delete($path);
        }
    }

    private function decode(UploadedFile $file): GdImage
    {
        $image = @imagecreatefromstring((string) file_get_contents($file->getRealPath()));
        if (! $image) {
            throw ValidationException::withMessages(['image' => 'That image could not be read.']);
        }

        return $image;
    }

    /** Save under a random name (never the user's file name). */
    private function saveWebp(GdImage $image, string $folder, int $quality): string
    {
        $path = $folder.'/'.Str::random(32).'.webp';
        ob_start();                       // imagewebp() writes to the output → capture it
        imagewebp($image, null, $quality);
        Storage::disk('public')->put($path, (string) ob_get_clean());

        return $path;
    }
}
