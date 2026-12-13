@extends('layouts.auth')

@section('title', 'Log in')
@section('tabs') @include('auth._tabs') @endsection

@section('content')
  <form class="auth__form" method="POST" action="{{ route('login') }}" novalidate data-auth-form>
    @csrf
    <header class="auth__head">
      <h2>Welcome back</h2>
      <p>Log in to continue to your workspace.</p>
    </header>

    <x-field name="login" label="Username or email" icon="at-sign" autocomplete="username" autocapitalize="off" spellcheck="false" required autofocus />
    <x-field name="password" label="Password" type="password" icon="lock" autocomplete="current-password" required toggle />

    <div class="auth__row">
      <label class="check"><input type="checkbox" name="remember" value="1" @checked(old('remember'))> Remember me</label>
      <a href="{{ route('password.request') }}" class="auth__link">Forgot password?</a>
    </div>

    <button class="btn btn--primary auth__submit" type="submit" data-loading="Logging in…">
      <span class="auth__submit-text">Log in</span><i data-lucide="arrow-right"></i>
    </button>
    <p class="auth__switch">New to NEXUS? <a href="{{ route('register') }}">Create an account</a></p>
  </form>
@endsection
