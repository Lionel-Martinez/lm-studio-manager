<?php

namespace App\Http\Controllers;

use App\Models\Client;
use App\Models\Payment;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Estado de cuenta de un cliente: sus proyectos con el plan de cuotas, qué está cobrado,
 * pendiente o vencido, y los comprobantes vigentes. Documento informativo, sin validez fiscal.
 */
class ClientStatementController extends Controller
{
    public function __invoke(Request $request, Client $client): JsonResponse
    {
        $data = $request->validate(['project_id' => ['nullable', 'integer']]);

        $payments = Payment::query()
            ->with(['project', 'receipt'])
            ->where('client_id', $client->id)
            ->when($data['project_id'] ?? null, fn ($q, $id) => $q->where('project_id', $id))
            ->orderByRaw('project_id IS NULL')
            ->orderBy('project_id')
            ->orderBy('due_date')
            ->orderBy('id')
            ->get();

        $groups = $payments->groupBy(fn (Payment $p) => $p->project_id ?? 0)->map(function ($rows) {
            $project = $rows->first()->project;

            return [
                'project_id' => $project?->id,
                'project_name' => $project ? ($project->name ?: $project->service_type->label()) : 'Pagos sin proyecto',
                'total_price' => $project?->total_price !== null ? (float) $project->total_price : null,
                'payments' => $rows->map(fn (Payment $p) => [
                    'id' => $p->id,
                    'concept' => $p->concept,
                    'is_installment' => $p->plan_item !== null,
                    'amount' => (float) $p->amount,
                    'due_date' => $p->due_date->toDateString(),
                    'paid_at' => $p->paid_at?->toDateString(),
                    'status' => $p->status,
                    'method' => $p->method,
                    // Solo se muestra un comprobante vigente; uno anulado no cuenta.
                    'receipt_id' => $p->hasActiveReceipt() ? $p->receipt->id : null,
                    'receipt_code' => $p->hasActiveReceipt() ? $p->receipt->code : null,
                ])->values(),
                'totals' => $this->totals($rows),
            ];
        })->values();

        return response()->json(['data' => [
            'client' => [
                'id' => $client->id,
                'name' => $client->display_name,
                'tax_id' => $client->tax_id,
            ],
            'generated_at' => now()->toIso8601String(),
            'projects' => $groups,
            'totals' => $this->totals($payments),
            'business' => [
                'name' => config('business.name'),
                'tax_id' => config('business.tax_id'),
                'address' => config('business.address'),
                'contact' => config('business.contact'),
            ],
        ]]);
    }

    /** @param \Illuminate\Support\Collection<int, Payment> $rows */
    private function totals($rows): array
    {
        $sum = fn (string $status) => (float) $rows->where('status', $status)->sum(fn (Payment $p) => (float) $p->amount);

        $paid = $sum('paid');
        $pending = $sum('pending');
        $overdue = $sum('overdue');

        return ['paid' => $paid, 'pending' => $pending, 'overdue' => $overdue, 'total' => $paid + $pending + $overdue];
    }
}
