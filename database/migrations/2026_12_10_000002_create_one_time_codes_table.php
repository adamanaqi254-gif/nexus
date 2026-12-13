<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * 6-digit OTP codes sent by email ("one-time codes").
 *
 * SECURITY
 *  - We store a HASH of the code, never the code itself. Someone who reads
 *    the database still can't use a pending code.
 *  - expires_at: a code only works for a few minutes.
 *  - attempts: after 5 wrong guesses the code is destroyed. Without this,
 *    a bot could simply try all 1,000,000 codes.
 *  - unique(user_id, purpose): only ONE active code per purpose; sending a
 *    new code replaces the old one.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('one_time_codes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('purpose', 20);            // 'verify_email' or 'reset_password'
            $table->string('code_hash');
            $table->unsignedTinyInteger('attempts')->default(0);
            $table->timestamp('expires_at');
            $table->timestamps();
            $table->unique(['user_id', 'purpose']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('one_time_codes');
    }
};
