<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('projects', function (Blueprint $table) {
            // Solo se usan en proyectos del servicio "Composición".
            $table->string('composition_kind', 15)->nullable();
            $table->string('song_title', 150)->nullable();
            $table->string('rights_mode', 15)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('projects', function (Blueprint $table) {
            $table->dropColumn(['composition_kind', 'song_title', 'rights_mode']);
        });
    }
};
