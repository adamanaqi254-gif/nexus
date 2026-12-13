<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * Everything that belongs to ONE user's workspace.
 *
 * foreignId('user_id')->constrained()->cascadeOnDelete()
 *   = a FOREIGN KEY to users.id. "cascade" means deleting a user also
 *     deletes all of their rows, so no orphan data is left behind.
 *
 * Ids of tasks/events/links/quotes/tracks are strings created by the
 * BROWSER (crypto.randomUUID, or a shorter fallback on plain http), so the
 * UI can show a new item instantly and re-sending it is harmless.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('tasks', function (Blueprint $table) {
            $table->string('id', 36)->primary();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('text', 140);
            $table->enum('priority', ['low', 'medium', 'high'])->default('medium');
            $table->boolean('is_done')->default(false);
            $table->timestamp('completed_at', 3)->nullable();
            $table->timestamps(3);                 // (3) = milliseconds, like JavaScript's Date.now()
            $table->index(['user_id', 'is_done']);
        });

        Schema::create('events', function (Blueprint $table) {
            $table->string('id', 36)->primary();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->date('event_date');
            $table->time('event_time')->nullable(); // NULL = all-day
            $table->string('title', 80);
            $table->timestamps();
            $table->index(['user_id', 'event_date']);
        });

        Schema::create('links', function (Blueprint $table) {
            $table->string('id', 36)->primary();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('name', 30);
            $table->string('url', 2048);
            $table->unsignedInteger('position')->default(0);
            $table->timestamps();
            $table->index(['user_id', 'position']);
        });

        Schema::create('quotes', function (Blueprint $table) {
            $table->string('id', 36)->primary();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('text', 300);
            $table->string('author', 100)->default('Me');
            $table->timestamps();
        });

        // One row per finished Pomodoro session (keeps history for future charts)
        Schema::create('focus_sessions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->enum('mode', ['focus', 'short', 'long'])->default('focus');
            $table->unsignedSmallInteger('duration_minutes');
            $table->date('session_date');
            $table->timestamp('completed_at')->useCurrent();
            $table->index(['user_id', 'session_date']);
        });

        // Metadata of uploaded audio. The FILE lives on the "public" disk.
        Schema::create('tracks', function (Blueprint $table) {
            $table->string('id', 36)->primary();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('title', 150);
            $table->string('artist', 150)->default('Your library');
            $table->string('original_name');
            $table->string('path', 120);
            $table->string('mime_type', 100);
            $table->unsignedInteger('size_bytes');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        foreach (['tracks', 'focus_sessions', 'quotes', 'links', 'events', 'tasks'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
