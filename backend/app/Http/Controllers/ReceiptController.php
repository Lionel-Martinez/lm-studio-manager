<?php

namespace App\Http\Controllers;

use App\Models\AuditLog;
use App\Models\Payment;
use App\Models\Receipt;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Comprobantes internos de pago. No son facturas y no tienen validez fiscal.
 */
class ReceiptController extends Controller
{
    /**
     * Listado de comprobantes emitidos (más nuevos primero), con filtros por cliente, proyecto,
     * estado, fecha de cobro y texto (código, cliente o concepto).
     */
    public function index(Request $request): JsonResponse
    {
        $data = $request->validate([
            'client_id' => ['nullable', 'integer'],
            'project_id' => ['nullable', 'integer'],
            'status' => ['nullable', 'in:active,voided'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date', 'after_or_equal:from'],
            'q' => ['nullable', 'string', 'max:100'],
        ]);

        $receipts = Receipt::query()
            ->with('payment:id,client_id,project_id,plan_item')
            ->when($data['client_id'] ?? null, fn ($q, $id) => $q->whereHas('payment', fn ($p) => $p->where('client_id', $id)))
            ->when($data['project_id'] ?? null, fn ($q, $id) => $q->whereHas('payment', fn ($p) => $p->where('project_id', $id)))
            ->when(($data['status'] ?? null) === 'active', fn ($q) => $q->whereNull('voided_at'))
            ->when(($data['status'] ?? null) === 'voided', fn ($q) => $q->whereNotNull('voided_at'))
            ->when($data['from'] ?? null, fn ($q, $d) => $q->whereDate('paid_at', '>=', $d))
            ->when($data['to'] ?? null, fn ($q, $d) => $q->whereDate('paid_at', '<=', $d))
            ->when($data['q'] ?? null, function ($q, $text) {
                // Se escapan los comodines de LIKE para que el texto se busque literal.
                $like = '%'.addcslashes($text, '%_\\').'%';
                $number = ctype_digit(ltrim(strtoupper($text), 'C-')) ? (int) ltrim(strtoupper($text), 'C-') : null;

                $q->where(fn ($w) => $w
                    ->where('client_name', 'like', $like)
                    ->orWhere('concept', 'like', $like)
                    ->orWhere('project_name', 'like', $like)
                    ->when($number, fn ($x) => $x->orWhere('number', $number)));
            })
            ->orderByDesc('number')
            ->paginate(20);

        return response()->json([
            'data' => $receipts->getCollection()->map(fn (Receipt $r) => [
                'id' => $r->id,
                'code' => $r->code,
                'payment_id' => $r->payment_id,
                'client_id' => $r->payment?->client_id,
                'project_id' => $r->payment?->project_id,
                'client_name' => $r->client_name,
                'concept' => $r->concept,
                'project_name' => $r->project_name,
                'is_installment' => $r->payment?->plan_item !== null,
                'amount' => (float) $r->amount,
                'paid_at' => $r->paid_at->toDateString(),
                'method' => $r->method,
                'issued_at' => $r->issued_at->toIso8601String(),
                'voided_at' => $r->voided_at?->toIso8601String(),
            ])->values(),
            'meta' => [
                'current_page' => $receipts->currentPage(),
                'last_page' => $receipts->lastPage(),
                'total' => $receipts->total(),
            ],
        ]);
    }

    /**
     * Emite el comprobante de un pago cobrado. Si ya tiene uno vigente lo devuelve;
     * si el último fue anulado, emite uno nuevo con el número siguiente.
     */
    public function store(Payment $payment): JsonResponse
    {
        if ($payment->paid_at === null) {
            throw ValidationException::withMessages(['payment' => 'Solo se puede emitir comprobante de un pago cobrado.']);
        }

        // El número es correlativo; si dos pedidos chocan, el índice único lo detecta y se reintenta.
        $result = null;
        for ($attempt = 0; $attempt < 3 && ! $result; $attempt++) {
            try {
                $result = DB::transaction(function () use ($payment) {
                    // Se bloquea el pago para que dos pedidos simultáneos no emitan dos comprobantes vigentes.
                    $locked = Payment::query()->lockForUpdate()->findOrFail($payment->id);

                    $active = $locked->receipts()->whereNull('voided_at')->first();
                    if ($active) {
                        return [$active, false];
                    }

                    $locked->load(['client', 'project']);

                    return [Receipt::create([
                        'payment_id' => $locked->id,
                        'number' => (int) Receipt::max('number') + 1,
                        'client_name' => $locked->client->display_name,
                        'client_tax_id' => $locked->client->tax_id,
                        'concept' => $locked->concept,
                        'project_name' => $locked->project ? ($locked->project->name ?: $locked->project->service_type->label()) : null,
                        'amount' => $locked->amount,
                        'paid_at' => $locked->paid_at,
                        'method' => $locked->method,
                        'issued_at' => now(),
                    ]), true];
                });
            } catch (UniqueConstraintViolationException $e) {
                // Chocó el número con otro pedido: se reintenta.
            }
        }

        abort_unless($result, 503, 'No se pudo emitir el comprobante. Intentá de nuevo.');

        [$receipt, $created] = $result;

        if ($created) {
            AuditLog::record('receipt.issued', $receipt, ['code' => $receipt->code, 'payment_id' => $payment->id]);
        }

        return $this->show($receipt, $created ? 201 : 200);
    }

    public function show(Receipt $receipt, int $status = 200): JsonResponse
    {
        $receipt->loadMissing('payment.project');
        $payment = $receipt->payment;
        $item = (string) ($payment?->plan_item ?? '');
        $isInstallment = (bool) preg_match('/^(installment|monthly)-(\d+)$/', $item, $m);
        $project = $payment?->project;
        $total = null;
        if ($isInstallment) {
            $total = (int) ($m[1] === 'installment' ? $project?->installments_count : $project?->monthly_months) ?: null;
        }

        return response()->json(['data' => [
            'kind' => $isInstallment ? 'installment' : 'production',
            'installment_number' => $isInstallment ? (int) $m[2] : null,
            'installment_total' => $total,
            'installment_type' => $isInstallment ? ($m[1] === 'monthly' ? 'monthly' : 'installment') : null,
            'due_date' => $payment?->due_date?->toDateString(),
            'project_total' => $project?->total_price !== null ? (float) $project->total_price : null,
            'id' => $receipt->id,
            'code' => $receipt->code,
            'client_name' => $receipt->client_name,
            'client_tax_id' => $receipt->client_tax_id,
            'concept' => $receipt->concept,
            'project_name' => $receipt->project_name,
            'amount' => (float) $receipt->amount,
            'paid_at' => $receipt->paid_at->toDateString(),
            'method' => $receipt->method,
            'issued_at' => $receipt->issued_at->toIso8601String(),
            'voided_at' => $receipt->voided_at?->toIso8601String(),
            'business' => [
                'name' => config('business.name'),
                'tax_id' => config('business.tax_id'),
                'address' => config('business.address'),
                'contact' => config('business.contact'),
            ],
        ]], $status);
    }

    /** Anula el comprobante (queda registrado como anulado; el número no se reutiliza). */
    public function void(Receipt $receipt): JsonResponse
    {
        if (! $receipt->isVoided()) {
            $receipt->update(['voided_at' => now()]);

            AuditLog::record('receipt.voided', $receipt, ['code' => $receipt->code]);
        }

        return $this->show($receipt->refresh());
    }
}
