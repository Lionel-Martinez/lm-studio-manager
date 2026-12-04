<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Payment;
use App\Models\PriceItem;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PriceListAndImportTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->actingAs(User::factory()->create());
    }

    private function client(string $company = 'Café Pepe'): Client
    {
        return Client::create(['first_name' => 'Ana', 'last_name' => 'Ruiz', 'company_name' => $company]);
    }

    public function test_crud_de_la_lista_de_precios_y_nombre_unico_por_categoria(): void
    {
        $this->postJson('/api/price-items', ['name' => 'Menú digital básico', 'category' => 'digital_menu', 'price' => 85000])
            ->assertCreated()
            ->assertJsonPath('data.category_label', 'Menú digital');

        $this->postJson('/api/price-items', ['name' => 'Menú digital básico', 'category' => 'digital_menu', 'price' => 1])
            ->assertStatus(422)->assertJsonValidationErrors('category');

        $this->postJson('/api/price-items', ['name' => 'Menú digital básico', 'category' => 'other', 'price' => 1])->assertCreated();

        $this->getJson('/api/price-items?category=digital_menu')->assertJsonCount(1, 'data');
    }

    public function test_importa_precios_con_formato_argentino_y_actualiza_los_existentes(): void
    {
        PriceItem::create(['name' => 'Web estática', 'category' => 'static_site', 'price' => 1]);

        $rows = [
            ['name' => 'Web estática', 'category' => 'Página web estática', 'price' => '$ 120.000,50'],
            ['name' => 'App móvil', 'category' => 'mobile_app', 'price' => 900000, 'description' => 'Android'],
            ['name' => 'Sin precio', 'category' => 'mobile_app', 'price' => ''],
            ['name' => 'Rara', 'category' => 'inventada', 'price' => 5],
        ];

        $dry = $this->postJson('/api/import/price-items', ['rows' => $rows, 'dry_run' => true])->assertOk();
        $dry->assertJsonPath('data.summary.updated', 1)->assertJsonPath('data.summary.created', 1)->assertJsonPath('data.summary.error', 2);
        $this->assertSame(1, PriceItem::count(), 'La vista previa no guarda nada.');

        $this->postJson('/api/import/price-items', ['rows' => $rows])->assertOk();
        $this->assertSame(2, PriceItem::count());
        $this->assertEquals(120000.5, (float) PriceItem::where('name', 'Web estática')->value('price'));
    }

    public function test_importa_proyectos_y_pagos_y_no_duplica_al_repetir(): void
    {
        $cafe = $this->client();

        $projects = [
            ['client' => 'café pepe', 'service_type' => 'Aplicación web', 'name' => 'Turnos', 'status' => 'En desarrollo', 'entry_date' => '01/11/2026', 'total_price' => '300.000'],
            ['client' => 'Nadie', 'service_type' => 'web_app', 'name' => 'X'],
        ];
        $this->postJson('/api/import/projects', ['rows' => $projects])
            ->assertOk()->assertJsonPath('data.summary.created', 1)->assertJsonPath('data.summary.error', 1);

        $project = Project::firstOrFail();
        $this->assertSame($cafe->id, $project->client_id);
        $this->assertEquals(300000, (float) $project->total_price);
        $this->assertSame('2026-11-01', $project->entry_date->toDateString());

        $payments = [
            ['client' => 'Café Pepe', 'project' => 'Turnos', 'concept' => 'Seña', 'amount' => '100000', 'due_date' => '2026-11-05', 'paid_at' => '2026-11-05', 'method' => 'Transferencia'],
            ['client' => 'Café Pepe', 'concept' => 'Saldo', 'amount' => '0', 'due_date' => '2026-12-05'],
            ['client' => 'Café Pepe', 'project' => 'Inexistente', 'concept' => 'Otro', 'amount' => '10', 'due_date' => '2026-12-05'],
        ];
        $this->postJson('/api/import/payments', ['rows' => $payments])
            ->assertOk()->assertJsonPath('data.summary.created', 1)->assertJsonPath('data.summary.error', 2);

        $payment = Payment::firstOrFail();
        $this->assertSame($project->id, $payment->project_id);
        $this->assertNotNull($payment->paid_at);

        // Subir de nuevo el mismo archivo no crea duplicados.
        $this->postJson('/api/import/payments', ['rows' => [$payments[0]]])->assertJsonPath('data.summary.skipped', 1);
        $this->postJson('/api/import/projects', ['rows' => [$projects[0]]])->assertJsonPath('data.summary.skipped', 1);
        $this->assertSame(1, Payment::count());
        $this->assertSame(1, Project::count());
    }

    public function test_valida_el_pedido_de_importacion(): void
    {
        $this->postJson('/api/import/payments', ['rows' => []])->assertStatus(422);
        $this->postJson('/api/import/otra-cosa', ['rows' => [['a' => 1]]])->assertNotFound();
        $this->postJson('/api/import/payments', ['rows' => array_fill(0, 1001, ['client' => 'x'])])->assertStatus(422);
    }

    public function test_exige_sesion(): void
    {
        $this->app['auth']->forgetGuards();
        $this->postJson('/api/import/payments', ['rows' => [['client' => 'x']]])->assertUnauthorized();
        $this->getJson('/api/price-items')->assertUnauthorized();
    }
}
