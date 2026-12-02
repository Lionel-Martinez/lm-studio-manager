<?php

namespace App\Enums;

/** Cómo se originó un proyecto de composición. */
enum CompositionKind: string
{
    case Commission = 'commission';
    case Catalog = 'catalog';

    public function label(): string
    {
        return match ($this) {
            self::Commission => 'Por encargo',
            self::Catalog => 'Venta de catálogo',
        };
    }
}
