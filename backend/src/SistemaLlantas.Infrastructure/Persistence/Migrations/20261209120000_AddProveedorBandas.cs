using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SistemaLlantas.Infrastructure.Persistence.Migrations;

public partial class AddProveedorBandas : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            IF COL_LENGTH(N'dbo.TBL_ProveedorServicio', N'SBandasJson') IS NULL
            BEGIN
                ALTER TABLE [dbo].[TBL_ProveedorServicio] ADD [SBandasJson] nvarchar(max) NULL;
            END
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            IF COL_LENGTH(N'dbo.TBL_ProveedorServicio', N'SBandasJson') IS NOT NULL
            BEGIN
                ALTER TABLE [dbo].[TBL_ProveedorServicio] DROP COLUMN [SBandasJson];
            END
            """);
    }
}
