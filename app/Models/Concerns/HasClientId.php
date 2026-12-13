<?php

namespace App\Models\Concerns;

/*
 * For tables whose id is a STRING made by the browser (not AUTO_INCREMENT).
 * A "trait" is a piece of code that several classes can share (copy-paste
 * done by PHP): Task, Event, Link, Quote and Track all `use HasClientId`.
 */
trait HasClientId
{
    /** Ids are given to us; MySQL doesn't generate them. */
    public function getIncrementing(): bool
    {
        return false;
    }

    public function getKeyType(): string
    {
        return 'string';
    }
}
