<?php

namespace App\Models;

use App\Models\Concerns\HasClientId;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A calendar event. event_time NULL = all-day. */
#[Fillable(['id', 'event_date', 'event_time', 'title'])]
class Event extends Model
{
    use HasClientId;

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
