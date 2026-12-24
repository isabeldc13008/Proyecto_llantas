using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SistemaLlantas.Api.Controllers;
using SistemaLlantas.Application.Operaciones;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Api.IntegrationTests;

/// <summary>Flujo vigente de montajes: revisión por posición (no ejecuta) y ejecución posterior del solicitante.</summary>
public sealed partial class MountAuthorizationInspectionTests
{
    private static async Task Decidir(OperacionesController controller, LlantasDbContext db, Guid id, string accion, string? motivo)
    {
        var version = Convert.ToBase64String((await db.SolicitudesOperacion.AsNoTracking().SingleAsync(x => x.Id == id)).RowVersion);
        Assert.IsType<OkObjectResult>(await controller.DecidirPosicion(id, new(accion, version, motivo), Ct));
    }

    private static Task Aprobar(OperacionesController controller, LlantasDbContext db, Guid id) => Decidir(controller, db, id, "APROBAR", null);

    private static async Task Ejecutar(IServiceProvider sp, LlantasDbContext db, Guid centro, Guid solicitudId, decimal km, string usuario = Technician)
    {
        var solicitud = await db.SolicitudesOperacion.AsNoTracking().SingleAsync(x => x.Id == solicitudId);
        var grupo = solicitud.GrupoOperacionId;
        var filas = await db.SolicitudesOperacion.AsNoTracking().Where(x => x.Id == solicitudId || (grupo != null && x.GrupoOperacionId == grupo)).ToListAsync();
        var versiones = filas.Select(x => new VersionPosicion(x.Id, Convert.ToBase64String(x.RowVersion))).ToList();
        Assert.IsType<OkObjectResult>(await Operations(sp, db, centro, usuario).EjecutarPosiciones(grupo ?? solicitudId, new(km, versiones), Ct));
    }
}
