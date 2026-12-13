<?php

namespace App\Models;

use App\Models\Concerns\HasClientId;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A quote written by the user. */
#[Fillable(['id', 'text', 'author'])]
class Quote extends Model
{
    use HasClientId;

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
