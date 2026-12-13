{{-- Log in / Sign up switch. They're separate pages now, so the "tabs" are links. --}}
<nav class="segmented segmented--full auth__tabs" aria-label="Account">
  <a href="{{ route('login') }}" class="segmented__btn {{ request()->routeIs('login') ? 'is-active' : '' }}" @if (request()->routeIs('login')) aria-current="page" @endif>Log in</a>
  <a href="{{ route('register') }}" class="segmented__btn {{ request()->routeIs('register') ? 'is-active' : '' }}" @if (request()->routeIs('register')) aria-current="page" @endif>Sign up</a>
</nav>
