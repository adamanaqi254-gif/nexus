<?php

namespace App\Notifications;

use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/*
 * A security alert sent after the password is changed. If it wasn't you,
 * the email links straight to "forgot password" so you can take the
 * account back (the reset code goes to YOUR email).
 */
class PasswordChangedNotification extends Notification
{
    use Queueable;

    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $when = now()->setTimezone($notifiable->timezone ?: 'UTC')->format('j M Y, g:i A');

        return (new MailMessage)
            ->subject('Your NEXUS password was changed')
            ->greeting("Hi {$notifiable->display_name},")
            ->line("The password of your NEXUS account (@{$notifiable->username}) was changed on {$when}.")
            ->line('Other devices were logged out.')
            ->line('If this was you, there is nothing to do.')
            ->action('Not you? Reset your password', route('password.request'))
            ->salutation('— NEXUS');
    }
}
