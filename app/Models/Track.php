<?php

namespace App\Models;

use App\Models\Concerns\HasClientId;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** An uploaded audio file. `path` is its location on the "public" disk. */
#[Fillable(['id', 'title', 'artist', 'original_name', 'path', 'mime_type', 'size_bytes'])]
class Track extends Model
{
    use HasClientId;

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
