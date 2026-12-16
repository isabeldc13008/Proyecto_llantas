using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SistemaLlantas.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddReferenciaReencaucheToLlanta : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "GReferenciaReencaucheId",
                schema: "dbo",
                table: "TBL_Llanta",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Llanta_GReferenciaReencaucheId",
                schema: "dbo",
                table: "TBL_Llanta",
                column: "GReferenciaReencaucheId");

            migrationBuilder.AddForeignKey(
                name: "FK_TBL_Llanta_TBL_Referencia_GReferenciaReencaucheId",
                schema: "dbo",
                table: "TBL_Llanta",
                column: "GReferenciaReencaucheId",
                principalSchema: "dbo",
                principalTable: "TBL_Referencia",
                principalColumn: "GId",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_TBL_Llanta_TBL_Referencia_GReferenciaReencaucheId",
                schema: "dbo",
                table: "TBL_Llanta");

            migrationBuilder.DropIndex(
                name: "IX_Llanta_GReferenciaReencaucheId",
                schema: "dbo",
                table: "TBL_Llanta");

            migrationBuilder.DropColumn(
                name: "GReferenciaReencaucheId",
                schema: "dbo",
                table: "TBL_Llanta");
        }
    }
}
