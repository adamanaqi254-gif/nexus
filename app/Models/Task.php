<?php

namespace App\Models;

use App\Models\Concerns\HasClientId;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/*
 * user_id is NOT fillable on purpose. Rows are always created through the
 * relationship, e.g. $request->user()->tasks()->create([...]), which fills
 * user_id from the logged-in user. The browser can never choose the owner.
 */
#[Fillable(['id', 'text', 'priority', 'is_done', 'completed_at', 'created_at'])]
class Task extends Model
{
    use HasClientId;

    /** Store milliseconds too (the browser sorts by Date.now()). */
    protected $dateFormat = 'Y-m-d H:i:s.v';

    protected function casts(): array
    {
        return [
            'is_done' => 'boolean',
            'completed_at' => 'datetime',
            'created_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
