<?php

namespace App\Models;

use App\Models\Concerns\HasClientId;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A quick-link tile. position keeps the order on screen. */
#[Fillable(['id', 'name', 'url', 'position'])]
class Link extends Model
{
    use HasClientId;

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
