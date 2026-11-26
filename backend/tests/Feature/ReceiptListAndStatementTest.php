<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Payment;
use App\Models\Project;
use App\Models\Receipt;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ReceiptListAndStatementTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->actingAs(User::factory()->create());
    }

    private function client(string $company): Client
    {
        return Client::create(['first_name' => 'Ana', 'last_name' => 'Ruiz', 'company_name' => $company]);
    }

    private function paid(Client $client, array $overrides = []): Payment
    {
        $payment = Payment::create(array_merge([
            'client_id' => $client->id,
            'concept' => 'Seña',
            'amount' => 1000,
            'due_date' => today(),
            'paid_at' => today(),
            'method' => 'Efectivo',
        ], $overrides));

        $this->postJson("/api/payments/{$payment->id}/receipt")->assertSuccessful();

        return $payment;
    }

    public function test_lista_los_comprobantes_con_el_mas_nuevo_primero(): void
    {
        $cafe = $this->client('Café Pepe');
        $this->paid($cafe, ['concept' => 'Seña']);
        $this->paid($cafe, ['concept' => 'Cuota 1/3', 'plan_item' => 'installment-1']);

        $this->getJson('/api/receipts')
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.code', 'C-000002')
            ->assertJsonPath('data.0.is_installment', true)
            ->assertJsonPath('data.1.is_installment', false)
            ->assertJsonPath('meta.total', 2);
    }

    public function test_filtra_por_cliente_estado_y_texto(): void
    {
        $cafe = $this->client('Café Pepe');
        $taller = $this->client('Taller Sur');
        $this->paid($cafe);
        $this->paid($taller, ['concept' => 'Diseño web']);
        $voided = $this->paid($cafe, ['concept' => 'Error de carga']);
        $this->postJson('/api/receipts/'.$voided->receipt->id.'/void')->assertOk();

        $this->getJson("/api/receipts?client_id={$taller->id}")->assertJsonCount(1, 'data')->assertJsonPath('data.0.client_name', 'Taller Sur');
        $this->getJson('/api/receipts?status=voided')->assertJsonCount(1, 'data')->assertJsonPath('data.0.concept', 'Error de carga');
        $this->getJson('/api/receipts?status=active')->assertJsonCount(2, 'data');
        $this->getJson('/api/receipts?q=Diseño')->assertJsonCount(1, 'data');
        $this->getJson('/api/receipts?q=C-000001')->assertJsonCount(1, 'data')->assertJsonPath('data.0.code', 'C-000001');
        // Los comodines de LIKE no se interpretan: "%" no devuelve todo.
        $this->getJson('/api/receipts?q=%25')->assertJsonCount(0, 'data');
    }

    public function test_valida_el_rango_de_fechas(): void
    {
        $this->getJson('/api/receipts?from=2026-05-10&to=2026-05-01')->assertUnprocessable();
        $this->getJson('/api/receipts?status=otro')->assertUnprocessable();
    }

    public function test_estado_de_cuenta_agrupa_por_proyecto_y_calcula_totales(): void
    {
        $client = $this->client('Café Pepe');
        $project = Project::create(['client_id' => $client->id, 'service_type' => 'web_app', 'name' => 'Menú digital', 'status' => 'in_progress', 'entry_date' => today()->toDateString(), 'total_price' => 3000]);

        $this->paid($client, ['project_id' => $project->id, 'concept' => 'Cuota 1/3', 'plan_item' => 'installment-1', 'amount' => 1000]);
        Payment::create(['client_id' => $client->id, 'project_id' => $project->id, 'concept' => 'Cuota 2/3', 'plan_item' => 'installment-2', 'amount' => 1000, 'due_date' => today()->addDays(10)]);
        Payment::create(['client_id' => $client->id, 'project_id' => $project->id, 'concept' => 'Cuota 3/3', 'plan_item' => 'installment-3', 'amount' => 1000, 'due_date' => today()->subDays(5)]);
        Payment::create(['client_id' => $client->id, 'concept' => 'Extra', 'amount' => 500, 'due_date' => today()->addDay()]);

        $response = $this->getJson("/api/clients/{$client->id}/statement")->assertOk();

        $response->assertJsonPath('data.client.name', 'Café Pepe')
            ->assertJsonCount(2, 'data.projects')
            ->assertJsonPath('data.projects.0.project_name', 'Menú digital')
            ->assertJsonPath('data.projects.0.totals.paid', 1000)
            ->assertJsonPath('data.projects.0.totals.pending', 1000)
            ->assertJsonPath('data.projects.0.totals.overdue', 1000)
            // Orden por vencimiento: la cuota vencida (hace 5 días), la cobrada (hoy) y la futura.
            ->assertJsonPath('data.projects.0.payments.0.receipt_code', null)
            ->assertJsonPath('data.projects.0.payments.1.receipt_code', 'C-000001')
            ->assertJsonPath('data.projects.0.payments.2.status', 'pending')
            ->assertJsonPath('data.projects.1.project_name', 'Pagos sin proyecto')
            ->assertJsonPath('data.totals.total', 3500)
            ->assertJsonPath('data.business.name', 'LM Studio');
    }

    public function test_un_comprobante_anulado_no_aparece_en_el_estado_de_cuenta(): void
    {
        $client = $this->client('Café Pepe');
        $payment = $this->paid($client);
        $this->postJson('/api/receipts/'.$payment->receipt->id.'/void')->assertOk();

        $this->getJson("/api/clients/{$client->id}/statement")
            ->assertJsonPath('data.projects.0.payments.0.receipt_code', null);
    }

    public function test_el_estado_de_cuenta_solo_incluye_pagos_del_cliente(): void
    {
        $a = $this->client('A');
        $b = $this->client('B');
        $this->paid($b);

        $this->getJson("/api/clients/{$a->id}/statement")->assertOk()->assertJsonCount(0, 'data.projects')->assertJsonPath('data.totals.total', 0);
        $this->getJson('/api/clients/9999/statement')->assertNotFound();
    }
}
