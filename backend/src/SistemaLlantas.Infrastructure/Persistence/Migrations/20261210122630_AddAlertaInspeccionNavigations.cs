using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SistemaLlantas.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddAlertaInspeccionNavigations : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_TBL_CausaRecomendacionInspeccion_TBL_CausaLlanta_CausaLlantaId",
                table: "TBL_CausaRecomendacionInspeccion");

            migrationBuilder.DropForeignKey(
                name: "FK_TBL_CausaRecomendacionInspeccion_TBL_RecomendacionInspeccion_RecomendacionId",
                table: "TBL_CausaRecomendacionInspeccion");

            migrationBuilder.DropForeignKey(
                name: "FK_TBL_CondicionCausaLlanta_TBL_CausaLlanta_CausaLlantaId",
                table: "TBL_CondicionCausaLlanta");

            migrationBuilder.DropForeignKey(
                name: "FK_TBL_CondicionCausaLlanta_TBL_CondicionLlanta_CondicionLlantaId",
                table: "TBL_CondicionCausaLlanta");

            migrationBuilder.RenameTable(
                name: "TBL_CondicionCausaLlanta",
                newName: "TBL_CondicionCausaLlanta",
                newSchema: "dbo");

            migrationBuilder.RenameTable(
                name: "TBL_CausaRecomendacionInspeccion",
                newName: "TBL_CausaRecomendacionInspeccion",
                newSchema: "dbo");

            migrationBuilder.RenameColumn(
                name: "UsuarioModificacion",
                schema: "dbo",
                table: "TBL_CondicionCausaLlanta",
                newName: "SUsuarioModificacion");

            migrationBuilder.RenameColumn(
                name: "UsuarioCreacion",
                schema: "dbo",
                table: "TBL_CondicionCausaLlanta",
                newName: "SUsuarioCreacion");

            migrationBuilder.RenameColumn(
                name: "RowVersion",
                schema: "dbo",
                table: "TBL_CondicionCausaLlanta",
                newName: "TRowVersion");

            migrationBuilder.RenameColumn(
                name: "FechaModificacion",
                schema: "dbo",
                table: "TBL_CondicionCausaLlanta",
                newName: "DFechaModificacion");

            migrationBuilder.RenameColumn(
                name: "FechaCreacion",
                schema: "dbo",
                table: "TBL_CondicionCausaLlanta",
                newName: "DFechaCreacion");

            migrationBuilder.RenameColumn(
                name: "CondicionLlantaId",
                schema: "dbo",
                table: "TBL_CondicionCausaLlanta",
                newName: "GCondicionLlantaId");

            migrationBuilder.RenameColumn(
                name: "CausaLlantaId",
                schema: "dbo",
                table: "TBL_CondicionCausaLlanta",
                newName: "GCausaLlantaId");

            migrationBuilder.RenameColumn(
                name: "Activo",
                schema: "dbo",
                table: "TBL_CondicionCausaLlanta",
                newName: "BActivo");

            migrationBuilder.RenameColumn(
                name: "Id",
                schema: "dbo",
                table: "TBL_CondicionCausaLlanta",
                newName: "GId");

            migrationBuilder.RenameIndex(
                name: "IX_TBL_CondicionCausaLlanta_CondicionLlantaId_CausaLlantaId",
                schema: "dbo",
                table: "TBL_CondicionCausaLlanta",
                newName: "IX_TBL_CondicionCausaLlanta_GCondicionLlantaId_GCausaLlantaId");

            migrationBuilder.RenameIndex(
                name: "IX_TBL_CondicionCausaLlanta_CausaLlantaId",
                schema: "dbo",
                table: "TBL_CondicionCausaLlanta",
                newName: "IX_TBL_CondicionCausaLlanta_GCausaLlantaId");

            migrationBuilder.RenameColumn(
                name: "UsuarioModificacion",
                schema: "dbo",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "SUsuarioModificacion");

            migrationBuilder.RenameColumn(
                name: "UsuarioCreacion",
                schema: "dbo",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "SUsuarioCreacion");

            migrationBuilder.RenameColumn(
                name: "RowVersion",
                schema: "dbo",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "TRowVersion");

            migrationBuilder.RenameColumn(
                name: "RecomendacionId",
                schema: "dbo",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "GRecomendacionId");

            migrationBuilder.RenameColumn(
                name: "FechaModificacion",
                schema: "dbo",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "DFechaModificacion");

            migrationBuilder.RenameColumn(
                name: "FechaCreacion",
                schema: "dbo",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "DFechaCreacion");

            migrationBuilder.RenameColumn(
                name: "CausaLlantaId",
                schema: "dbo",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "GCausaLlantaId");

            migrationBuilder.RenameColumn(
                name: "Activo",
                schema: "dbo",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "BActivo");

            migrationBuilder.RenameColumn(
                name: "Id",
                schema: "dbo",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "GId");

            migrationBuilder.RenameIndex(
                name: "IX_TBL_CausaRecomendacionInspeccion_RecomendacionId",
                schema: "dbo",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "IX_TBL_CausaRecomendacionInspeccion_GRecomendacionId");

            migrationBuilder.RenameIndex(
                name: "IX_TBL_CausaRecomendacionInspeccion_CausaLlantaId_RecomendacionId",
                schema: "dbo",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "IX_TBL_CausaRecomendacionInspeccion_GCausaLlantaId_GRecomendacionId");

            migrationBuilder.AddForeignKey(
                name: "FK_TBL_CausaRecomendacionInspeccion_TBL_CausaLlanta_GCausaLlantaId",
                schema: "dbo",
                table: "TBL_CausaRecomendacionInspeccion",
                column: "GCausaLlantaId",
                principalSchema: "dbo",
                principalTable: "TBL_CausaLlanta",
                principalColumn: "GId",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_TBL_CausaRecomendacionInspeccion_TBL_RecomendacionInspeccion_GRecomendacionId",
                schema: "dbo",
                table: "TBL_CausaRecomendacionInspeccion",
                column: "GRecomendacionId",
                principalSchema: "dbo",
                principalTable: "TBL_RecomendacionInspeccion",
                principalColumn: "GId",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_TBL_CondicionCausaLlanta_TBL_CausaLlanta_GCausaLlantaId",
                schema: "dbo",
                table: "TBL_CondicionCausaLlanta",
                column: "GCausaLlantaId",
                principalSchema: "dbo",
                principalTable: "TBL_CausaLlanta",
                principalColumn: "GId",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_TBL_CondicionCausaLlanta_TBL_CondicionLlanta_GCondicionLlantaId",
                schema: "dbo",
                table: "TBL_CondicionCausaLlanta",
                column: "GCondicionLlantaId",
                principalSchema: "dbo",
                principalTable: "TBL_CondicionLlanta",
                principalColumn: "GId",
                onDelete: ReferentialAction.Cascade);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_TBL_CausaRecomendacionInspeccion_TBL_CausaLlanta_GCausaLlantaId",
                schema: "dbo",
                table: "TBL_CausaRecomendacionInspeccion");

            migrationBuilder.DropForeignKey(
                name: "FK_TBL_CausaRecomendacionInspeccion_TBL_RecomendacionInspeccion_GRecomendacionId",
                schema: "dbo",
                table: "TBL_CausaRecomendacionInspeccion");

            migrationBuilder.DropForeignKey(
                name: "FK_TBL_CondicionCausaLlanta_TBL_CausaLlanta_GCausaLlantaId",
                schema: "dbo",
                table: "TBL_CondicionCausaLlanta");

            migrationBuilder.DropForeignKey(
                name: "FK_TBL_CondicionCausaLlanta_TBL_CondicionLlanta_GCondicionLlantaId",
                schema: "dbo",
                table: "TBL_CondicionCausaLlanta");

            migrationBuilder.RenameTable(
                name: "TBL_CondicionCausaLlanta",
                schema: "dbo",
                newName: "TBL_CondicionCausaLlanta");

            migrationBuilder.RenameTable(
                name: "TBL_CausaRecomendacionInspeccion",
                schema: "dbo",
                newName: "TBL_CausaRecomendacionInspeccion");

            migrationBuilder.RenameColumn(
                name: "TRowVersion",
                table: "TBL_CondicionCausaLlanta",
                newName: "RowVersion");

            migrationBuilder.RenameColumn(
                name: "SUsuarioModificacion",
                table: "TBL_CondicionCausaLlanta",
                newName: "UsuarioModificacion");

            migrationBuilder.RenameColumn(
                name: "SUsuarioCreacion",
                table: "TBL_CondicionCausaLlanta",
                newName: "UsuarioCreacion");

            migrationBuilder.RenameColumn(
                name: "GCondicionLlantaId",
                table: "TBL_CondicionCausaLlanta",
                newName: "CondicionLlantaId");

            migrationBuilder.RenameColumn(
                name: "GCausaLlantaId",
                table: "TBL_CondicionCausaLlanta",
                newName: "CausaLlantaId");

            migrationBuilder.RenameColumn(
                name: "DFechaModificacion",
                table: "TBL_CondicionCausaLlanta",
                newName: "FechaModificacion");

            migrationBuilder.RenameColumn(
                name: "DFechaCreacion",
                table: "TBL_CondicionCausaLlanta",
                newName: "FechaCreacion");

            migrationBuilder.RenameColumn(
                name: "BActivo",
                table: "TBL_CondicionCausaLlanta",
                newName: "Activo");

            migrationBuilder.RenameColumn(
                name: "GId",
                table: "TBL_CondicionCausaLlanta",
                newName: "Id");

            migrationBuilder.RenameIndex(
                name: "IX_TBL_CondicionCausaLlanta_GCondicionLlantaId_GCausaLlantaId",
                table: "TBL_CondicionCausaLlanta",
                newName: "IX_TBL_CondicionCausaLlanta_CondicionLlantaId_CausaLlantaId");

            migrationBuilder.RenameIndex(
                name: "IX_TBL_CondicionCausaLlanta_GCausaLlantaId",
                table: "TBL_CondicionCausaLlanta",
                newName: "IX_TBL_CondicionCausaLlanta_CausaLlantaId");

            migrationBuilder.RenameColumn(
                name: "TRowVersion",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "RowVersion");

            migrationBuilder.RenameColumn(
                name: "SUsuarioModificacion",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "UsuarioModificacion");

            migrationBuilder.RenameColumn(
                name: "SUsuarioCreacion",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "UsuarioCreacion");

            migrationBuilder.RenameColumn(
                name: "GRecomendacionId",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "RecomendacionId");

            migrationBuilder.RenameColumn(
                name: "GCausaLlantaId",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "CausaLlantaId");

            migrationBuilder.RenameColumn(
                name: "DFechaModificacion",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "FechaModificacion");

            migrationBuilder.RenameColumn(
                name: "DFechaCreacion",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "FechaCreacion");

            migrationBuilder.RenameColumn(
                name: "BActivo",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "Activo");

            migrationBuilder.RenameColumn(
                name: "GId",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "Id");

            migrationBuilder.RenameIndex(
                name: "IX_TBL_CausaRecomendacionInspeccion_GRecomendacionId",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "IX_TBL_CausaRecomendacionInspeccion_RecomendacionId");

            migrationBuilder.RenameIndex(
                name: "IX_TBL_CausaRecomendacionInspeccion_GCausaLlantaId_GRecomendacionId",
                table: "TBL_CausaRecomendacionInspeccion",
                newName: "IX_TBL_CausaRecomendacionInspeccion_CausaLlantaId_RecomendacionId");

            migrationBuilder.AddForeignKey(
                name: "FK_TBL_CausaRecomendacionInspeccion_TBL_CausaLlanta_CausaLlantaId",
                table: "TBL_CausaRecomendacionInspeccion",
                column: "CausaLlantaId",
                principalSchema: "dbo",
                principalTable: "TBL_CausaLlanta",
                principalColumn: "GId",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_TBL_CausaRecomendacionInspeccion_TBL_RecomendacionInspeccion_RecomendacionId",
                table: "TBL_CausaRecomendacionInspeccion",
                column: "RecomendacionId",
                principalSchema: "dbo",
                principalTable: "TBL_RecomendacionInspeccion",
                principalColumn: "GId",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_TBL_CondicionCausaLlanta_TBL_CausaLlanta_CausaLlantaId",
                table: "TBL_CondicionCausaLlanta",
                column: "CausaLlantaId",
                principalSchema: "dbo",
                principalTable: "TBL_CausaLlanta",
                principalColumn: "GId",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_TBL_CondicionCausaLlanta_TBL_CondicionLlanta_CondicionLlantaId",
                table: "TBL_CondicionCausaLlanta",
                column: "CondicionLlantaId",
                principalSchema: "dbo",
                principalTable: "TBL_CondicionLlanta",
                principalColumn: "GId",
                onDelete: ReferentialAction.Cascade);
        }
    }
}
