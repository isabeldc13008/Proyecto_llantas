using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SistemaLlantas.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class RenameBandasJsonToSBandasJson : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameColumn(
                name: "BandasJson",
                schema: "dbo",
                table: "TBL_ProveedorServicio",
                newName: "SBandasJson");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameColumn(
                name: "SBandasJson",
                schema: "dbo",
                table: "TBL_ProveedorServicio",
                newName: "BandasJson");
        }
    }
}
