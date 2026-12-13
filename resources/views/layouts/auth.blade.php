{{--
  BLADE = Laravel's template language. Plain HTML plus:
    {{ $x }}        print a value, HTML-ESCAPED automatically (blocks XSS)
    @if / @foreach  control flow
    @yield('x')     a hole that a page fills with @section('x')
    @csrf           hidden input with the CSRF token (required in every POST form)

  Every auth page (login, register, verify, forgot, reset) "@extends" this
  layout, so the brand panel and <head> are written only once.
--}}
<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>@yield('title') – NEXUS</title>
  <meta name="theme-color" content="#4F46E5" />
  <meta name="csrf-token" content="{{ csrf_token() }}" />
  <link rel="icon" href="{{ asset('assets/favicon.svg') }}" type="image/svg+xml" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <script>
    // Follow the OS light/dark preference on the auth pages
    if (matchMedia('(prefers-color-scheme: dark)').matches) document.documentElement.dataset.theme = 'dark';
  </script>
  <link rel="stylesheet" href="{{ asset('css/base.css') }}" />
  <link rel="stylesheet" href="{{ asset('css/components.css') }}" />
  <link rel="stylesheet" href="{{ asset('css/auth.css') }}" />
  <script src="https://unpkg.com/lucide@1.89.0/dist/umd/lucide.min.js" defer></script>
  <script src="{{ asset('js/auth.js') }}" defer></script>
</head>

<body class="auth-page">
  <main class="auth">
    <section class="auth__brand" aria-hidden="true">
      <div class="auth__brand-inner">
        <div class="auth__logo">
          <span class="brand-logo">N</span>
          <span class="auth__logo-text">NEXUS<small>Personal Workspace</small></span>
        </div>

        <div class="auth__pitch">
          <h1>Your day, <span>beautifully organised.</span></h1>
          <p>Tasks, calendar, focus timer, weather and music — all in one calm, personal workspace.</p>
        </div>

        <ul class="auth__features">
          <li><span><i data-lucide="list-checks"></i></span>Plan tasks with priorities</li>
          <li><span><i data-lucide="timer"></i></span>Stay focused with Pomodoro</li>
          <li><span><i data-lucide="cloud-sun"></i></span>Live weather &amp; world clock</li>
          <li><span><i data-lucide="shield-check"></i></span>Verified email, private account</li>
        </ul>

        <p class="auth__copy">© {{ date('Y') }} NEXUS Workspace</p>
      </div>
    </section>

    <section class="auth__panel">
      <div class="auth__card">
        <div class="auth__mobile-logo"><span class="brand-logo">N</span><strong>NEXUS</strong></div>

        @yield('tabs')

        {{-- One-time messages from the previous request: ->with('status', …) / ->with('error', …) --}}
        @if (session('status'))
          <div class="auth__alert is-success" role="status"><i data-lucide="circle-check"></i><span>{{ session('status') }}</span></div>
        @endif
        @if (session('error'))
          <div class="auth__alert" role="alert"><i data-lucide="circle-alert"></i><span>{{ session('error') }}</span></div>
        @endif

        @yield('content')
      </div>
    </section>
  </main>
</body>
</html>
