@extends('layouts.auth')

@section('title', 'Sign up')
@section('tabs') @include('auth._tabs') @endsection

@section('content')
  <form class="auth__form" method="POST" action="{{ route('register') }}" novalidate data-auth-form>
    @csrf
    <header class="auth__head">
      <h2>Create your account</h2>
      <p>We'll email you a 6-digit code to confirm it's really you.</p>
    </header>

    <x-field name="email" label="Email" type="email" icon="mail" autocomplete="email" spellcheck="false" required autofocus />
    <x-field name="username" label="Username" icon="at-sign" autocomplete="username" autocapitalize="off" spellcheck="false" maxlength="30" required
             hint="3–30 characters: letters, numbers, dot or underscore." />
    <x-field name="password" label="Password" type="password" icon="lock" autocomplete="new-password" maxlength="72" required toggle data-strength>
      <div class="strength" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
      <ul class="rules" data-rules>
        <li data-rule="length"><i data-lucide="check"></i>At least 8 characters</li>
        <li data-rule="letter"><i data-lucide="check"></i>Contains a letter</li>
        <li data-rule="number"><i data-lucide="check"></i>Contains a number</li>
      </ul>
    </x-field>

    <button class="btn btn--primary auth__submit" type="submit" data-loading="Creating account…">
      <span class="auth__submit-text">Create account</span><i data-lucide="arrow-right"></i>
    </button>
    <p class="auth__switch">Already have an account? <a href="{{ route('login') }}">Log in</a></p>
  </form>
@endsection
