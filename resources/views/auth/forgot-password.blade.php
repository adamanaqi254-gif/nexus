@extends('layouts.auth')

@section('title', 'Forgot password')

@section('content')
  <form class="auth__form" method="POST" action="{{ route('password.email') }}" novalidate data-auth-form>
    @csrf
    <header class="auth__head">
      <span class="auth__icon"><i data-lucide="key-round"></i></span>
      <h2>Forgot your password?</h2>
      <p>Enter your account's email and we'll send you a 6-digit code to set a new one.</p>
    </header>

    <x-field name="email" label="Email" type="email" icon="mail" autocomplete="email" spellcheck="false" required autofocus />

    <button class="btn btn--primary auth__submit" type="submit" data-loading="Sending…">
      <span class="auth__submit-text">Send code</span><i data-lucide="arrow-right"></i>
    </button>
    <p class="auth__switch"><a href="{{ route('login') }}">Back to log in</a></p>
  </form>
@endsection
