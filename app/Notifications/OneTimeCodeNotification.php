<?php

namespace App\Notifications;

use App\Services\OneTimeCodes;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/*
 * A NOTIFICATION is a message to a user over one or more "channels"
 * (mail, database, SMS…). We only use mail.
 *
 * Where does the email actually go? That's decided by MAIL_MAILER in .env:
 *   log   → written to storage/logs/laravel.log (development, no real email)
 *   smtp  → a real mail server, e.g. Gmail (see README)
 * The code here doesn't change either way.
 */
class OneTimeCodeNotification extends Notification
{
    use Queueable;

    public function __construct(
        public readonly string $code,      // public so automated tests can read it
        public readonly string $purpose,
        public readonly int $minutes,
    ) {}

    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $reset = $this->purpose === OneTimeCodes::RESET_PASSWORD;

        return (new MailMessage)
            ->subject($reset ? 'Your NEXUS password reset code' : 'Verify your NEXUS email')
            ->greeting("Hi {$notifiable->display_name},")
            ->line($reset
                ? 'Someone (hopefully you) asked to reset your NEXUS password. Your code is:'
                : 'Thanks for signing up! Enter this code to verify your email address:')
            ->line("# {$this->code}")   // "#" = big heading in the email's Markdown
            ->line("The code expires in {$this->minutes} minutes.")
            ->line($reset
                ? 'If you did not ask for this, ignore this email – your password stays the same.'
                : 'If you did not create a NEXUS account, you can ignore this email.')
            ->salutation('— NEXUS');
    }
}
