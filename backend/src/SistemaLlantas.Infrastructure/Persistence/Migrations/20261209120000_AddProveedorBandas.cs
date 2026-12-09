using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SistemaLlantas.Infrastructure.Persistence.Migrations;

public partial class AddProveedorBandas : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            IF COL_LENGTH(N'dbo.TBL_ProveedorServicio', N'BandasJson') IS NULL
            BEGIN
                ALTER TABLE [dbo].[TBL_ProveedorServicio] ADD [BandasJson] nvarchar(max) NULL;
            END
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            IF COL_LENGTH(N'dbo.TBL_ProveedorServicio', N'BandasJson') IS NOT NULL
            BEGIN
                ALTER TABLE [dbo].[TBL_ProveedorServicio] DROP COLUMN [BandasJson];
            END
            """);
    }
}
