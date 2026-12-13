@extends('layouts.auth')

@section('title', 'Set a new password')

@section('content')
  <form class="auth__form" method="POST" action="{{ route('password.update') }}" novalidate data-auth-form>
    @csrf
    <header class="auth__head">
      <span class="auth__icon"><i data-lucide="lock-keyhole"></i></span>
      <h2>Set a new password</h2>
      <p>Enter the code sent to <strong>{{ $email }}</strong> and choose a new password.</p>
    </header>

    <x-field name="code" label="Code from the email" icon="key-round" inputmode="numeric" autocomplete="one-time-code"
             maxlength="7" placeholder="••••••" class="input--otp" required autofocus data-otp />
    <x-field name="password" label="New password" type="password" icon="lock" autocomplete="new-password" maxlength="72" required toggle data-strength>
      <div class="strength" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
      <ul class="rules" data-rules>
        <li data-rule="length"><i data-lucide="check"></i>At least 8 characters</li>
        <li data-rule="letter"><i data-lucide="check"></i>Contains a letter</li>
        <li data-rule="number"><i data-lucide="check"></i>Contains a number</li>
      </ul>
    </x-field>

    <button class="btn btn--primary auth__submit" type="submit" data-loading="Saving…">
      <span class="auth__submit-text">Change password</span><i data-lucide="arrow-right"></i>
    </button>
  </form>

  <div class="auth__actions">
    {{-- Re-uses the "forgot password" route to send another code --}}
    <form method="POST" action="{{ route('password.email') }}">
      @csrf
      <input type="hidden" name="email" value="{{ $email }}">
      <button type="submit" class="auth__link">Send a new code</button>
    </form>
    <a href="{{ route('login') }}" class="auth__link auth__link--muted">Back to log in</a>
  </div>

  @include('auth._dev-mail-note')
@endsection
