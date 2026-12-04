<?php

namespace App\Http\Controllers;

use App\Models\AuditLog;
use App\Support\RowImporter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Carga masiva desde Excel/CSV (lista de precios, proyectos y pagos). Las filas llegan ya leídas como JSON. */
class ImportController extends Controller
{
    public function store(Request $request, string $type, RowImporter $importer): JsonResponse
    {
        abort_unless(in_array($type, RowImporter::TYPES, true), 404);

        $data = $request->validate([
            'rows' => ['required', 'array', 'min:1', 'max:1000'],
            'rows.*' => ['array', 'max:20'],
            'dry_run' => ['sometimes', 'boolean'],
        ], ['rows.max' => 'El archivo tiene demasiadas filas (máximo 1000 por vez).']);

        $dryRun = (bool) ($data['dry_run'] ?? false);
        $out = $importer->run($type, array_values($data['rows']), $dryRun);

        if (! $dryRun) {
            AuditLog::record('import.'.$type, null, $out['summary']);
        }

        return response()->json(['data' => $out + ['dry_run' => $dryRun]]);
    }
}
