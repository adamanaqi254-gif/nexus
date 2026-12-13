<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * MIGRATIONS = the database schema written as PHP code.
 *
 * Instead of running schema.sql by hand, `php artisan migrate` runs every
 * migration that hasn't run yet (Laravel remembers which ones ran in the
 * `migrations` table). Benefits:
 *  - the schema lives in Git next to the code that uses it,
 *  - every computer gets exactly the same tables with one command,
 *  - down() can undo a migration (`php artisan migrate:rollback`).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('users', function (Blueprint $table) {
            $table->id();                                         // BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY

            // ---- Login ----
            $table->string('username', 30)->unique();
            $table->string('email')->unique();
            $table->timestamp('email_verified_at')->nullable();   // NULL until the OTP code is entered
            $table->string('password');                           // bcrypt hash, never the real password
            $table->rememberToken();                              // "Remember me" cookie token

            // ---- Profile ----
            $table->string('display_name', 24)->default('Friend');
            $table->string('avatar_path', 120)->nullable();       // path on the "public" disk
            $table->string('banner_path', 120)->nullable();
            $table->string('music_bg_path', 120)->nullable();

            // ---- Preferences (Settings page) ----
            $table->enum('theme', ['light', 'dark', 'system'])->default('light');
            $table->char('accent', 7)->default('#4F46E5');
            $table->char('base_color', 7)->default('#1E1B4B');
            $table->string('timezone', 64)->default('Asia/Kuala_Lumpur');
            $table->string('timezone_label', 150)->default('Kuala Lumpur, Malaysia');
            $table->enum('quote_source', ['all', 'mine'])->default('all');
            $table->boolean('sound_enabled')->default(true);
            $table->boolean('sidebar_collapsed')->default(false);

            // ---- Weather location ----
            $table->string('weather_name', 100)->default('Kuala Lumpur');
            $table->string('weather_region', 150)->default('Kuala Lumpur, Malaysia');
            $table->decimal('weather_lat', 8, 5)->default(3.13900);
            $table->decimal('weather_lon', 8, 5)->default(101.68690);

            $table->timestamp('settings_saved_at')->nullable();   // NULL until a setting is changed
            $table->timestamp('last_login_at')->nullable();
            $table->timestamps();                                 // created_at + updated_at, filled by Laravel
        });

        // Laravel's default table for password-reset tokens. We use our own
        // one_time_codes table instead, but keeping it costs nothing.
        Schema::create('password_reset_tokens', function (Blueprint $table) {
            $table->string('email')->primary();
            $table->string('token');
            $table->timestamp('created_at')->nullable();
        });

        // SESSION_DRIVER=database: login sessions are rows here (not files),
        // so you can see who is logged in and end a session by deleting its row.
        Schema::create('sessions', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->foreignId('user_id')->nullable()->index();
            $table->string('ip_address', 45)->nullable();
            $table->text('user_agent')->nullable();
            $table->longText('payload');
            $table->integer('last_activity')->index();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('users');
        Schema::dropIfExists('password_reset_tokens');
        Schema::dropIfExists('sessions');
    }
};
