<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A pending 6-digit email code. Logic lives in App\Services\OneTimeCodes. */
#[Fillable(['purpose', 'code_hash', 'attempts', 'expires_at'])]
#[Hidden(['code_hash'])]
class OneTimeCode extends Model
{
    protected function casts(): array
    {
        return ['expires_at' => 'datetime'];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
