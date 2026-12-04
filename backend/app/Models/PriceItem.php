<?php

namespace App\Models;

use App\Enums\ServiceType;
use Illuminate\Database\Eloquent\Model;

/** Ítem de la lista de precios de los servicios (catálogo propio). */
class PriceItem extends Model
{
    protected $fillable = ['name', 'category', 'price', 'description', 'is_active'];

    protected function casts(): array
    {
        return ['price' => 'decimal:2', 'is_active' => 'boolean'];
    }

    /** @return array<string, string> valor => etiqueta */
    public static function categories(): array
    {
        $list = [];
        foreach (ServiceType::cases() as $case) {
            $list[$case->value] = $case->label();
        }

        return $list + ['other' => 'Otro'];
    }
}
