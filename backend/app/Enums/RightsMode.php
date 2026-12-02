<?php

namespace App\Enums;

/** Qué se le da al cliente sobre la letra. El detalle real lo fija el contrato. */
enum RightsMode: string
{
    case Assignment = 'assignment';
    case License = 'license';

    public function label(): string
    {
        return match ($this) {
            self::Assignment => 'Cesión',
            self::License => 'Licencia',
        };
    }
}
