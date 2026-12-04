<?php

use App\Http\Controllers\AccountController;
use App\Http\Controllers\AgendaController;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\ClientController;
use App\Http\Controllers\ClientStatementController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\ExportController;
use App\Http\Controllers\GeoController;
use App\Http\Controllers\GeographyOverviewController;
use App\Http\Controllers\ImportController;
use App\Http\Controllers\NoteController;
use App\Http\Controllers\TokenAuthController;
use App\Http\Controllers\TwoFactorController;
use App\Http\Controllers\PaymentController;
use App\Http\Controllers\PriceItemController;
use App\Http\Controllers\ProjectController;
use App\Http\Controllers\ProjectPricingController;
use App\Http\Controllers\ReceiptController;
use App\Http\Controllers\ReminderController;
use App\Http\Controllers\ReportController;
use App\Http\Controllers\ServiceOverviewController;
use Illuminate\Support\Facades\Route;

// Rutas protegidas: son las mismas para el navegador (cookie) y para las apps (token).
$protected = function () {
        Route::get('user', [AuthController::class, 'user']);

        Route::put('account/password', [AccountController::class, 'updatePassword'])->middleware('throttle:6,1');
        Route::middleware('throttle:10,1')->prefix('account/two-factor')->group(function () {
            Route::post('setup', [TwoFactorController::class, 'setup']);
            Route::post('confirm', [TwoFactorController::class, 'confirm']);
            Route::post('recovery-codes', [TwoFactorController::class, 'regenerateRecoveryCodes']);
            Route::delete('/', [TwoFactorController::class, 'disable']);
        });
        Route::get('account/activity', [AccountController::class, 'activity']);
        Route::get('account/devices', [AccountController::class, 'devices']);
        Route::delete('account/devices/{device}', [AccountController::class, 'revokeDevice'])->whereNumber('device');

        Route::get('clients/{client}/statement', ClientStatementController::class)->whereNumber('client');
        Route::post('clients/{client}/deactivate', [ClientController::class, 'deactivate']);
        Route::post('clients/{client}/reactivate', [ClientController::class, 'reactivate']);
        Route::apiResource('clients', ClientController::class);
        Route::prefix('export')->middleware('throttle:20,1')->group(function () {
            Route::get('clients', [ExportController::class, 'clients']);
            Route::get('projects', [ExportController::class, 'projects']);
            Route::get('payments', [ExportController::class, 'payments']);
        });
        Route::apiResource('price-items', PriceItemController::class)->only(['index', 'store', 'update', 'destroy']);
        Route::post('import/{type}', [ImportController::class, 'store'])->middleware('throttle:20,1')->where('type', 'price-items|projects|payments');
        Route::get('geo/countries', [GeoController::class, 'countries']);
        Route::get('geo/localities', [GeoController::class, 'localities']);
        Route::get('geo/regions', [GeoController::class, 'regions']);
        Route::get('dashboard', DashboardController::class);
        Route::get('reports', ReportController::class);
        Route::get('services', ServiceOverviewController::class);
        Route::get('geography', GeographyOverviewController::class);
        Route::get('agenda', [AgendaController::class, 'index']);
        Route::get('agenda/summary', [AgendaController::class, 'summary']);
        Route::apiResource('reminders', ReminderController::class)->only(['store', 'update', 'destroy']);
        Route::get('payments/summary', [PaymentController::class, 'summary']);
        Route::apiResource('notes', NoteController::class)->only(['index', 'store', 'update', 'destroy']);
        Route::post('payments/{payment}/receipt', [ReceiptController::class, 'store']);
        Route::get('receipts', [ReceiptController::class, 'index']);
        Route::get('receipts/{receipt}', [ReceiptController::class, 'show']);
        Route::post('receipts/{receipt}/void', [ReceiptController::class, 'void']);
        Route::apiResource('payments', PaymentController::class)->only(['index', 'store', 'update', 'destroy']);
        Route::post('projects/{project}/pricing/preview', [ProjectPricingController::class, 'preview']);
        Route::put('projects/{project}/pricing', [ProjectPricingController::class, 'update']);
        Route::apiResource('clients.projects', ProjectController::class)->shallow()->only(['store', 'update', 'destroy']);
};

// Navegador: sesión + protección CSRF (grupo "web"). El navegador guarda una cookie HttpOnly
// y nunca ve un token de acceso.
Route::middleware('web')->group(function () use ($protected) {
    // Entrega la cookie XSRF-TOKEN antes de iniciar sesión.
    Route::get('csrf', fn () => response()->noContent());

    Route::post('login', [AuthController::class, 'login']);
    Route::post('login/two-factor', [AuthController::class, 'twoFactorChallenge'])->middleware('throttle:20,1');

    Route::middleware(['auth', 'throttle:120,1'])->group(function () use ($protected) {
        Route::post('logout', [AuthController::class, 'logout']);
        $protected();
    });
});

// Apps de escritorio y celular: mismo contenido bajo /api/app, con token por dispositivo
// ("Authorization: Bearer"). Sin cookies ni sesión, así que no hay CSRF que verificar.
Route::prefix('app')->name('app.')->group(function () use ($protected) {
    Route::post('login', [TokenAuthController::class, 'login'])->middleware('throttle:20,1');
    Route::post('login/two-factor', [TokenAuthController::class, 'twoFactorChallenge'])->middleware('throttle:20,1');

    Route::middleware(['auth.token', 'throttle:120,1'])->group(function () use ($protected) {
        Route::post('logout', [TokenAuthController::class, 'logout']);
        $protected();
    });
});
