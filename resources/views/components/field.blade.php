{{--
  A BLADE COMPONENT: a reusable piece of HTML, used like a tag:
    <x-field name="email" label="Email" type="email" icon="mail" autocomplete="email" />

  @props = the component's options. Anything else you write on the tag
  (autocomplete, maxlength…) ends up in $attributes and is put on the <input>.

  $errors is filled by Laravel's validation: when the server rejects the
  form, it sends the user back and $errors->first('email') holds the message.
  old('email') is what they typed, so they don't have to type it again.
--}}
@props([
    'name',
    'label',
    'type' => 'text',
    'icon' => null,
    'id' => null,
    'value' => null,
    'hint' => null,
    'toggle' => false,   // show the eye button for passwords
    'bag' => 'default',  // which error bag (a page can have several forms)
])
@php
    $id ??= $name;
    $error = $errors->getBag($bag)->first($name);
@endphp
<div class="field {{ $error ? 'has-error' : '' }}">
  <label for="{{ $id }}">{{ $label }}</label>
  <div class="input-group">
    @if ($icon)<i data-lucide="{{ $icon }}" class="input-group__icon"></i>@endif
    <input
      id="{{ $id }}"
      name="{{ $name }}"
      type="{{ $type }}"
      @if ($type !== 'password') value="{{ old($name, $value) }}" @endif
      @if ($error) aria-invalid="true" aria-describedby="{{ $id }}-error" @endif
      {{ $attributes->merge(['class' => 'input']) }}
    />
    @if ($toggle)
      <button type="button" class="field__toggle" data-toggle-password aria-label="Show password"><i data-lucide="eye"></i></button>
    @endif
  </div>
  {{ $slot }}
  @if ($hint)<p class="field__hint">{{ $hint }}</p>@endif
  <p class="field__error" id="{{ $id }}-error">{{ $error }}</p>
</div>
