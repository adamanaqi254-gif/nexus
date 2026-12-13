<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One finished Pomodoro session. */
#[Fillable(['mode', 'duration_minutes', 'session_date'])]
class FocusSession extends Model
{
    /** This table has completed_at (set by MySQL) instead of created_at/updated_at. */
    public $timestamps = false;

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
