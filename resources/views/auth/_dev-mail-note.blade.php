{{-- Only shown on your own computer while emails go to the log file instead of a real inbox. --}}
@if (app()->isLocal() && config('mail.default') === 'log')
  <p class="auth__dev-note">
    <i data-lucide="flask-conical"></i>
    <span><strong>Development mode:</strong> emails are not really sent yet. Find the code at the bottom of <code>storage/logs/laravel.log</code>.</span>
  </p>
@endif
