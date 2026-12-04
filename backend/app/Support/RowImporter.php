<?php

namespace App\Support;

use App\Enums\ProjectStatus;
use App\Enums\ServiceType;
use App\Models\Client;
use App\Models\Payment;
use App\Models\PriceItem;
use App\Models\Project;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;

/**
 * Importa filas ya leídas del Excel/CSV (el navegador las convierte a JSON con claves fijas).
 * Cada fila se valida acá: lo que llega del archivo nunca se confía. Con `$dryRun` no se guarda nada.
 *
 * @phpstan-type Result array{line: int, status: 'created'|'updated'|'skipped'|'error', message: string|null, label: string}
 */
class RowImporter
{
    public const TYPES = ['price-items', 'projects', 'payments'];

    /** @var array<string, list<int>>|null nombre en minúsculas => ids de clientes */
    private ?array $clientIndex = null;

    /**
     * @param  list<array<string, mixed>>  $rows
     * @return array{results: list<array<string, mixed>>, summary: array<string, int>}
     */
    public function run(string $type, array $rows, bool $dryRun): array
    {
        $results = [];

        $work = function () use ($type, $rows, $dryRun, &$results) {
            $seen = [];
            foreach ($rows as $i => $row) {
                $line = $i + 2; // la fila 1 del archivo son los encabezados
                try {
                    $results[] = ['line' => $line] + match ($type) {
                        'price-items' => $this->priceItem($row, $dryRun, $seen),
                        'projects' => $this->project($row, $dryRun, $seen),
                        'payments' => $this->payment($row, $dryRun, $seen),
                    };
                } catch (\InvalidArgumentException $e) {
                    $results[] = ['line' => $line, 'status' => 'error', 'message' => $e->getMessage(), 'label' => $this->text($row['name'] ?? $row['concept'] ?? $row['client'] ?? '') ?? ''];
                }
            }
        };

        $dryRun ? $work() : DB::transaction($work);

        $summary = ['created' => 0, 'updated' => 0, 'skipped' => 0, 'error' => 0];
        foreach ($results as $r) {
            $summary[$r['status']]++;
        }

        return ['results' => $results, 'summary' => $summary];
    }

    // --- Lista de precios -------------------------------------------------------------------

    private function priceItem(array $row, bool $dryRun, array &$seen): array
    {
        $category = $this->category($row['category'] ?? null) ?? 'other';
        $data = $this->validate([
            'name' => $this->text($row['name'] ?? null),
            'category' => $category,
            'price' => $this->number($row['price'] ?? null),
            'description' => $this->text($row['description'] ?? null),
            'is_active' => $this->bool($row['active'] ?? null, true),
        ], [
            'name' => ['required', 'string', 'max:150'],
            'category' => ['required', 'in:'.implode(',', array_keys(PriceItem::categories()))],
            'price' => ['required', 'numeric', 'min:0', 'max:9999999999.99'],
            'description' => ['nullable', 'string', 'max:255'],
            'is_active' => ['boolean'],
        ], ['name' => 'nombre', 'category' => 'categoría', 'price' => 'precio', 'description' => 'descripción']);

        $key = mb_strtolower($data['name']).'|'.$data['category'];
        if (isset($seen[$key])) {
            throw new \InvalidArgumentException('Repetido en el archivo (mismo nombre y categoría).');
        }
        $seen[$key] = true;

        $existing = PriceItem::where('name', $data['name'])->where('category', $data['category'])->first();

        if ($existing) {
            if (! $dryRun) {
                $existing->update($data);
            }

            return ['status' => 'updated', 'message' => null, 'label' => $data['name']];
        }

        if (! $dryRun) {
            PriceItem::create($data);
        }

        return ['status' => 'created', 'message' => null, 'label' => $data['name']];
    }

    // --- Proyectos --------------------------------------------------------------------------

    private function project(array $row, bool $dryRun, array &$seen): array
    {
        $client = $this->client($row['client'] ?? null);
        $data = $this->validate([
            'service_type' => $this->serviceType($row['service_type'] ?? null),
            'name' => $this->text($row['name'] ?? null),
            'status' => $this->status($row['status'] ?? null),
            'entry_date' => $this->date($row['entry_date'] ?? null),
            'due_date' => $this->date($row['due_date'] ?? null),
            'total_price' => $this->number($row['total_price'] ?? null),
        ], [
            'service_type' => ['required', 'in:'.implode(',', array_column(ServiceType::cases(), 'value'))],
            'name' => ['nullable', 'string', 'max:150'],
            'status' => ['required', 'in:'.implode(',', array_column(ProjectStatus::cases(), 'value'))],
            'entry_date' => ['nullable', 'date'],
            'due_date' => ['nullable', 'date', 'after_or_equal:entry_date'],
            'total_price' => ['nullable', 'numeric', 'min:0', 'max:9999999999.99'],
        ], [
            'service_type' => 'servicio', 'name' => 'proyecto', 'status' => 'estado',
            'entry_date' => 'ingreso', 'due_date' => 'entrega', 'total_price' => 'precio total',
        ]);

        if ($data['service_type'] === ServiceType::Composition->value) {
            throw new \InvalidArgumentException('Las composiciones se cargan desde la pantalla del cliente (requieren tipo y título).');
        }

        $label = ($data['name'] ?: ServiceType::from($data['service_type'])->label()).' - '.$client->display_name;
        $key = $client->id.'|'.mb_strtolower((string) $data['name']).'|'.$data['service_type'];
        if (isset($seen[$key])) {
            throw new \InvalidArgumentException('Repetido en el archivo.');
        }
        $seen[$key] = true;

        $exists = Project::where('client_id', $client->id)
            ->where('service_type', $data['service_type'])
            ->where(fn ($q) => $data['name'] ? $q->where('name', $data['name']) : $q->whereNull('name'))
            ->exists();
        if ($exists) {
            return ['status' => 'skipped', 'message' => 'Ya existe ese proyecto para el cliente.', 'label' => $label];
        }

        if (! $dryRun) {
            $project = $client->projects()->create($data + ['entry_date' => $data['entry_date'] ?? now()->toDateString()]);
            $client->markActiveIfWorking();
            \App\Models\AuditLog::record('project.imported', $project, ['client_id' => $client->id]);
        }

        return ['status' => 'created', 'message' => null, 'label' => $label];
    }

    // --- Pagos ------------------------------------------------------------------------------

    private function payment(array $row, bool $dryRun, array &$seen): array
    {
        $client = $this->client($row['client'] ?? null);
        $data = $this->validate([
            'concept' => $this->text($row['concept'] ?? null),
            'amount' => $this->number($row['amount'] ?? null),
            'due_date' => $this->date($row['due_date'] ?? null),
            'paid_at' => $this->date($row['paid_at'] ?? null),
            'method' => $this->text($row['method'] ?? null),
            'notes' => $this->text($row['notes'] ?? null),
        ], [
            'concept' => ['required', 'string', 'max:150'],
            'amount' => ['required', 'numeric', 'gt:0', 'max:9999999999.99'],
            'due_date' => ['nullable', 'date'],
            'paid_at' => ['nullable', 'date'],
            'method' => ['nullable', 'string', 'max:60'],
            'notes' => ['nullable', 'string', 'max:500'],
        ], [
            'concept' => 'concepto', 'amount' => 'importe', 'due_date' => 'vencimiento',
            'paid_at' => 'cobrado el', 'method' => 'medio de pago', 'notes' => 'notas',
        ]);

        // Un pago ya cobrado puede venir sin vencimiento: se usa la fecha de cobro.
        $data['due_date'] ??= $data['paid_at'];
        if (! $data['due_date']) {
            throw new \InvalidArgumentException('Falta el vencimiento (o la fecha de cobro).');
        }

        $project = $this->project_for($client, $this->text($row['project'] ?? null));
        $label = $data['concept'].' - '.$client->display_name;

        $key = implode('|', [$client->id, mb_strtolower($data['concept']), $data['amount'], $data['due_date']]);
        if (isset($seen[$key])) {
            throw new \InvalidArgumentException('Repetido en el archivo.');
        }
        $seen[$key] = true;

        $exists = Payment::where('client_id', $client->id)
            ->where('concept', $data['concept'])
            ->where('amount', $data['amount'])
            ->whereDate('due_date', $data['due_date'])
            ->exists();
        if ($exists) {
            return ['status' => 'skipped', 'message' => 'Ya existe ese pago (mismo concepto, importe y vencimiento).', 'label' => $label];
        }

        if (! $dryRun) {
            $payment = Payment::create($data + ['client_id' => $client->id, 'project_id' => $project?->id]);
            \App\Models\AuditLog::record('payment.imported', $payment, ['client_id' => $client->id]);
        }

        return ['status' => 'created', 'message' => null, 'label' => $label];
    }

    private function project_for(Client $client, ?string $name): ?Project
    {
        if ($name === null) {
            return null;
        }

        $needle = mb_strtolower($name);
        $matches = $client->projects()->get()->filter(
            fn (Project $p) => mb_strtolower((string) $p->name) === $needle || mb_strtolower($p->service_type->label()) === $needle
        )->values();

        if ($matches->count() === 0) {
            throw new \InvalidArgumentException("El cliente no tiene un proyecto llamado «{$name}».");
        }
        if ($matches->count() > 1) {
            throw new \InvalidArgumentException("El cliente tiene más de un proyecto «{$name}»: usá un nombre único.");
        }

        return $matches[0];
    }

    // --- Lectura y normalización de valores -------------------------------------------------

    private function client(mixed $value): Client
    {
        $name = $this->text($value);
        if ($name === null) {
            throw new \InvalidArgumentException('Falta el cliente.');
        }

        if ($this->clientIndex === null) {
            $this->clientIndex = [];
            Client::query()->get(['id', 'first_name', 'last_name', 'company_name'])->each(function (Client $c) {
                $this->clientIndex[mb_strtolower($c->display_name)][] = $c->id;
            });
        }

        $ids = $this->clientIndex[mb_strtolower($name)] ?? [];
        if (count($ids) === 0) {
            throw new \InvalidArgumentException("No existe el cliente «{$name}» (primero tiene que estar cargado).");
        }
        if (count($ids) > 1) {
            throw new \InvalidArgumentException("Hay más de un cliente llamado «{$name}».");
        }

        return Client::findOrFail($ids[0]);
    }

    private function validate(array $data, array $rules, array $names): array
    {
        $v = Validator::make($data, $rules, [], $names);
        if ($v->fails()) {
            throw new \InvalidArgumentException(implode(' ', $v->errors()->all()));
        }

        return $v->validated() + array_intersect_key($data, array_flip(array_keys($rules)));
    }

    private function text(mixed $v): ?string
    {
        if ($v === null || is_array($v) || is_object($v)) {
            return null;
        }
        $s = trim((string) $v);

        return $s === '' ? null : mb_substr($s, 0, 600);
    }

    /** Acepta 1234.5, «1.234,50», «$ 1.234» y números del Excel. */
    private function number(mixed $v): float|string|null
    {
        if ($v === null || $v === '') {
            return null;
        }
        if (is_int($v) || is_float($v)) {
            return $v;
        }
        $s = preg_replace('/[^\d,.\-]/', '', (string) $v) ?? '';
        if ($s === '') {
            return 'x';
        }
        if (str_contains($s, ',')) {
            // Formato argentino: punto de miles, coma decimal.
            $s = str_replace(',', '.', str_replace('.', '', $s));
        } elseif (preg_match('/^-?\d{1,3}(\.\d{3})+$/', $s)) {
            // «1.500» sin coma: son miles.
            $s = str_replace('.', '', $s);
        }

        return is_numeric($s) ? (float) $s : 'x';
    }

    private function date(mixed $v): ?string
    {
        $s = $this->text($v);
        if ($s === null) {
            return null;
        }
        try {
            if (preg_match('/^(\d{4})-(\d{2})-(\d{2})/', $s, $m)) {
                return Carbon::createFromDate((int) $m[1], (int) $m[2], (int) $m[3])->toDateString() === "{$m[1]}-{$m[2]}-{$m[3]}" ? "{$m[1]}-{$m[2]}-{$m[3]}" : 'x';
            }
            if (preg_match('#^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$#', $s, $m)) {
                $y = (int) $m[3] < 100 ? 2000 + (int) $m[3] : (int) $m[3];
                $d = Carbon::createFromDate($y, (int) $m[2], (int) $m[1]);

                return $d->day === (int) $m[1] && $d->month === (int) $m[2] ? $d->toDateString() : 'x';
            }
        } catch (\Throwable) {
            return 'x';
        }

        return 'x';
    }

    private function bool(mixed $v, bool $default): bool
    {
        $s = $this->text($v);
        if ($s === null) {
            return $default;
        }

        return ! in_array(mb_strtolower($s), ['no', 'n', '0', 'false', 'inactivo', 'inactiva'], true);
    }

    private function category(mixed $v): ?string
    {
        $s = $this->text($v);
        if ($s === null) {
            return null;
        }
        $needle = mb_strtolower($s);
        foreach (PriceItem::categories() as $value => $label) {
            if ($needle === $value || $needle === mb_strtolower($label)) {
                return $value;
            }
        }

        return 'x';
    }

    private function serviceType(mixed $v): ?string
    {
        $c = $this->category($v);

        return $c === 'other' ? 'x' : $c;
    }

    private function status(mixed $v): string
    {
        $s = $this->text($v);
        if ($s === null) {
            return ProjectStatus::Prospect->value;
        }
        $needle = mb_strtolower($s);
        foreach (ProjectStatus::cases() as $case) {
            if ($needle === $case->value || $needle === mb_strtolower($case->label())) {
                return $case->value;
            }
        }

        return 'x';
    }
}
