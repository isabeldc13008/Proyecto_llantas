using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SistemaLlantas.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddTipoLlantaToReferencia : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "GTipoLlantaId",
                schema: "dbo",
                table: "TBL_Referencia",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_TBL_Referencia_GTipoLlantaId",
                schema: "dbo",
                table: "TBL_Referencia",
                column: "GTipoLlantaId");

            migrationBuilder.AddForeignKey(
                name: "FK_TBL_Referencia_TBL_TipoLlanta_GTipoLlantaId",
                schema: "dbo",
                table: "TBL_Referencia",
                column: "GTipoLlantaId",
                principalSchema: "dbo",
                principalTable: "TBL_TipoLlanta",
                principalColumn: "GId",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_TBL_Referencia_TBL_TipoLlanta_GTipoLlantaId",
                schema: "dbo",
                table: "TBL_Referencia");

            migrationBuilder.DropIndex(
                name: "IX_TBL_Referencia_GTipoLlantaId",
                schema: "dbo",
                table: "TBL_Referencia");

            migrationBuilder.DropColumn(
                name: "GTipoLlantaId",
                schema: "dbo",
                table: "TBL_Referencia");
        }
    }
}
