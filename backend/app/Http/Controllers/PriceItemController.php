<?php

namespace App\Http\Controllers;

use App\Models\AuditLog;
use App\Models\PriceItem;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;

/** Lista de precios de los servicios. */
class PriceItemController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $data = $request->validate([
            'q' => ['nullable', 'string', 'max:100'],
            'category' => ['nullable', Rule::in(array_keys(PriceItem::categories()))],
            'active' => ['nullable', 'boolean'],
        ]);

        $items = PriceItem::query()
            ->when($data['q'] ?? null, fn ($q, $term) => $q->where('name', 'like', '%'.addcslashes($term, '\%_').'%'))
            ->when($data['category'] ?? null, fn ($q, $c) => $q->where('category', $c))
            ->when(array_key_exists('active', $data) && $data['active'] !== null, fn ($q) => $q->where('is_active', (bool) $data['active']))
            ->orderBy('category')->orderBy('name')
            ->limit(1000)
            ->get();

        return response()->json(['data' => $items->map(fn (PriceItem $i) => $this->present($i))->all()]);
    }

    public function store(Request $request): JsonResponse
    {
        $item = PriceItem::create($this->validated($request));
        AuditLog::record('price_item.created', $item);

        return response()->json(['data' => $this->present($item->refresh())], 201);
    }

    public function update(Request $request, PriceItem $priceItem): JsonResponse
    {
        $priceItem->update($this->validated($request, $priceItem));
        AuditLog::record('price_item.updated', $priceItem);

        return response()->json(['data' => $this->present($priceItem->refresh())]);
    }

    public function destroy(PriceItem $priceItem): Response
    {
        $priceItem->delete();
        AuditLog::record('price_item.deleted', $priceItem);

        return response()->noContent();
    }

    private function validated(Request $request, ?PriceItem $current = null): array
    {
        return $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'category' => [
                'required',
                Rule::in(array_keys(PriceItem::categories())),
                // Mismo nombre solo puede repetirse en otra categoría.
                Rule::unique('price_items', 'category')
                    ->where('name', $request->input('name'))
                    ->ignore($current?->id),
            ],
            'price' => ['required', 'numeric', 'min:0', 'max:9999999999.99'],
            'description' => ['nullable', 'string', 'max:255'],
            'is_active' => ['sometimes', 'boolean'],
        ], [
            'category.unique' => 'Ya existe un ítem con ese nombre en esa categoría.',
        ], [
            'name' => 'nombre', 'category' => 'categoría', 'price' => 'precio', 'description' => 'descripción',
        ]);
    }

    private function present(PriceItem $i): array
    {
        return [
            'id' => $i->id,
            'name' => $i->name,
            'category' => $i->category,
            'category_label' => PriceItem::categories()[$i->category] ?? $i->category,
            'price' => (float) $i->price,
            'description' => $i->description,
            'is_active' => $i->is_active,
        ];
    }
}
