@extends('layouts.auth')

@section('title', 'Verify your email')

@section('content')
  <form class="auth__form" method="POST" action="{{ route('verification.verify') }}" novalidate data-auth-form>
    @csrf
    <header class="auth__head">
      <span class="auth__icon"><i data-lucide="mail-check"></i></span>
      <h2>Check your email</h2>
      <p>Enter the 6-digit code we sent to <strong>{{ $email }}</strong>. It expires in 10 minutes.</p>
    </header>

    <x-field name="code" label="Verification code" icon="key-round" inputmode="numeric" autocomplete="one-time-code"
             maxlength="7" placeholder="••••••" class="input--otp" required autofocus data-otp />

    <button class="btn btn--primary auth__submit" type="submit" data-loading="Checking…">
      <span class="auth__submit-text">Verify email</span><i data-lucide="arrow-right"></i>
    </button>
  </form>

  {{-- Separate small forms: each button POSTs to its own route --}}
  <div class="auth__actions">
    <form method="POST" action="{{ route('verification.send') }}">
      @csrf
      <button type="submit" class="auth__link" data-resend-in="{{ $resendIn }}">Send a new code</button>
    </form>
    <form method="POST" action="{{ route('logout') }}">
      @csrf
      <button type="submit" class="auth__link auth__link--muted">Log out</button>
    </form>
  </div>

  {{-- <details> opens by itself when the change-email form had an error --}}
  <details class="auth__more" @if ($errors->changeEmail->any()) open @endif>
    <summary>Wrong email address?</summary>
    <form method="POST" action="{{ route('verification.change') }}" class="auth__form" novalidate data-auth-form>
      @csrf
      <x-field name="email" id="newEmail" label="Correct email" type="email" icon="mail" autocomplete="email" spellcheck="false" bag="changeEmail" required />
      <button class="btn btn--ghost" type="submit" data-loading="Saving…"><span class="auth__submit-text">Update email &amp; send code</span></button>
    </form>
  </details>

  @include('auth._dev-mail-note')
@endsection
