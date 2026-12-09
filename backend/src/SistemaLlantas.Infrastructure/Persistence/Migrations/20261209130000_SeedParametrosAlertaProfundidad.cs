using Microsoft.EntityFrameworkCore.Migrations;
namespace SistemaLlantas.Infrastructure.Persistence.Migrations;
public partial class SeedParametrosAlertaProfundidad : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            IF NOT EXISTS (SELECT 1 FROM [dbo].[TBL_ParametroAlerta] WHERE [SCodigo] = N'DESGASTE_IRREGULAR')
            BEGIN
                INSERT INTO [dbo].[TBL_ParametroAlerta]
                    ([GId],[SCodigo],[SNombre],[STipo],[SDescripcion],[SOperador],[NValor],[SUnidad],[SPrioridad],
                     [GCentroId],[BActivo],[SUsuarioCreacion],[DFechaCreacion])
                VALUES
                    (NEWID(), N'DESGASTE_IRREGULAR',
                     N'Desgaste irregular entre hombros',
                     N'DIFERENCIA_HOMBROS',
                     N'Diferencia entre las lecturas de profundidad exterior e interior mayor o igual a 4 mm. Indica posible desalineación, presión incorrecta o desgaste asimétrico.',
                     N'>=', 4.00, N'mm', N'Alta',
                     NULL, 1, N'SISTEMA', GETUTCDATE());
            END

            IF NOT EXISTS (SELECT 1 FROM [dbo].[TBL_ParametroAlerta] WHERE [SCodigo] = N'PROFUNDIDAD_CRITICA')
            BEGIN
                INSERT INTO [dbo].[TBL_ParametroAlerta]
                    ([GId],[SCodigo],[SNombre],[STipo],[SDescripcion],[SOperador],[NValor],[SUnidad],[SPrioridad],
                     [GCentroId],[BActivo],[SUsuarioCreacion],[DFechaCreacion])
                VALUES
                    (NEWID(), N'PROFUNDIDAD_CRITICA',
                     N'Profundidad mínima crítica',
                     N'PROFUNDIDAD_MINIMA',
                     N'Profundidad mínima de cualquier punto menor o igual a 3 mm. La llanta está al límite legal y operativo; se recomienda retiro inmediato.',
                     N'<=', 3.00, N'mm', N'Alta',
                     NULL, 1, N'SISTEMA', GETUTCDATE());
            END
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            DELETE FROM [dbo].[TBL_ParametroAlerta]
            WHERE [SCodigo] IN (N'DESGASTE_IRREGULAR', N'PROFUNDIDAD_CRITICA');
            """);
    }
}
