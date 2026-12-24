using SistemaLlantas.Application.Llantas;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SistemaLlantas.Api.Controllers;
using SistemaLlantas.Application.Common;
using SistemaLlantas.Application.Inspecciones;
using SistemaLlantas.Application.Operaciones;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Api.IntegrationTests;

public sealed partial class MountAuthorizationInspectionTests
{
    [Fact]
    public async Task ResolverInconsistenciaSinEstrategiaExterna_NoFallaPorReintentos()
    {
        _ = factory.CreateClient();
        await using var scope = factory.Services.CreateAsyncScope();
        var service = scope.ServiceProvider.GetRequiredService<IInspeccionService>();
        await Assert.ThrowsAsync<KeyNotFoundException>(() =>
            service.ResolverAsync(Guid.NewGuid(), new() { Observacion = "x" }, true, "qa-admin", false, Ct, new(true, [])));
    }

    [Fact]
    public async Task CerrarReencaucheDosVeces_DevuelveConflictoYNoSumaDeNuevo()
    {
        _ = factory.CreateClient();
        await using var scope = factory.Services.CreateAsyncScope();
        var sp = scope.ServiceProvider;
        var db = sp.GetRequiredService<LlantasDbContext>();
        var (tire, vehicle, _) = await Setup(db);
        var order = new OrdenServicioLlanta
        {
            Tipo = TipoServicioLlanta.Reencauche, Estado = "CERRADA", LlantaId = tire.Id, CentroOrigenId = vehicle.CentroId,
            Motivo = "qa", FechaEnvio = DateTimeOffset.UtcNow, FechaRecepcion = DateTimeOffset.UtcNow
        };
        db.OrdenesServicioLlanta.Add(order);
        await db.SaveChangesAsync();
        var controller = new ServiciosLlantaController(db, sp.GetRequiredService<IOperacionService>(),
            sp.GetRequiredService<ICicloVidaLlantaService>(), null!)
        { ControllerContext = Context(Technician, "ADMINISTRADOR", vehicle.CentroId) };
        var reencauches = tire.NumeroReencauches;

        await Assert.ThrowsAsync<ConflictoException>(() => controller.Cerrar(order.Id, new(true, null), Ct));
        await Assert.ThrowsAsync<ConflictoException>(() => controller.Recibir(order.Id, Ct));

        db.ChangeTracker.Clear();
        Assert.Equal(reencauches, (await db.Llantas.SingleAsync(x => x.Id == tire.Id)).NumeroReencauches);
        Assert.Equal("CERRADA", (await db.OrdenesServicioLlanta.SingleAsync(x => x.Id == order.Id)).Estado);
    }
}
