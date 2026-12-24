using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SistemaLlantas.Application.Common;
using SistemaLlantas.Application.Inspecciones;
using SistemaLlantas.Application.Operaciones;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Api.IntegrationTests;

/// <summary>Regla confirmada: solo quien inició la inspección la continúa, desde cualquier centro.</summary>
public sealed partial class MountAuthorizationInspectionTests
{
    private async Task<(Guid inspeccion, Vehiculo vehiculo, PosicionVehiculo posicion, Guid otroCentro)> Borrador(IServiceProvider sp, LlantasDbContext db)
    {
        var (t, v, p) = await Setup(db);
        var otroCentro = await db.Centros.Where(x => x.Activo && x.Id != v.CentroId).Select(x => x.Id).FirstAsync();
        await sp.GetRequiredService<IOperacionService>().MoverAsync(new() { LlantaId = t.Id, PosicionDestinoId = p.Id, TipoDestino = "Posicion", Motivo = "QA", KilometrajeVehiculo = 1000 }, "qa", new(true, []), Ct);
        var creada = (await Inspections(sp, db, center: v.CentroId).Crear(new() { VehiculoId = v.Id, Kilometraje = 1000 }, Ct)).Result;
        return (Assert.IsType<InspeccionDto>(Assert.IsType<CreatedAtActionResult>(creada).Value).Id, v, p, otroCentro);
    }

    private static FormFile Imagen()
    {
        byte[] png = [137, 80, 78, 71, 13, 10, 26, 10, 0];
        return new FormFile(new MemoryStream(png), 0, png.Length, "archivo", "qa.png") { Headers = new HeaderDictionary(), ContentType = "image/png" };
    }

    [Fact]
    public async Task Propietario_ContinuaSuInspeccionDesdeOtroCentro()
    {
        _ = factory.CreateClient(); await using var scope = factory.Services.CreateAsyncScope(); var sp = scope.ServiceProvider; var db = sp.GetRequiredService<LlantasDbContext>();
        var (id, v, p, otroCentro) = await Borrador(sp, db);
        var propietario = Inspections(sp, db, center: otroCentro);

        Assert.IsType<OkObjectResult>((await propietario.Contexto(v.Id, Ct)).Result);
        Assert.IsType<OkObjectResult>((await propietario.Obtener(id, Ct)).Result);
        Assert.IsType<OkObjectResult>((await propietario.Detalle(id, p.Id, new() { ProfundidadExterior = 10, ProfundidadCentro = 10, ProfundidadInterior = 10 }, Ct)).Result);
        var adjunto = Assert.IsType<CreatedResult>((await propietario.AdjuntarEvidencia(id, Imagen(), Ct)).Result);
        Assert.NotNull(adjunto.Value);

        var evidencia = await db.EvidenciasInspeccion.SingleAsync(x => x.InspeccionId == id);
        File.Delete(Path.Combine(sp.GetRequiredService<Microsoft.AspNetCore.Hosting.IWebHostEnvironment>().ContentRootPath, evidencia.Ubicacion));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task OtroTecnico_NoPuedeContinuarla(bool mismoCentro)
    {
        _ = factory.CreateClient(); await using var scope = factory.Services.CreateAsyncScope(); var sp = scope.ServiceProvider; var db = sp.GetRequiredService<LlantasDbContext>();
        var (id, v, p, otroCentro) = await Borrador(sp, db);
        var ajeno = Inspections(sp, db, "qa-otro-tecnico", center: mismoCentro ? v.CentroId : otroCentro);

        Assert.IsType<NotFoundResult>((await ajeno.Obtener(id, Ct)).Result);
        await Rechazada(async () => (await ajeno.Detalle(id, p.Id, new() { ProfundidadExterior = 1 }, Ct)).Result);
        await Rechazada(async () => { await ajeno.Finalizar(id, Ct); return new OkResult(); });
        Assert.IsType<NotFoundObjectResult>((await ajeno.AdjuntarEvidencia(id, Imagen(), Ct)).Result);
        if (!mismoCentro) Assert.IsType<NotFoundResult>((await ajeno.Contexto(v.Id, Ct)).Result);

        db.ChangeTracker.Clear();
        Assert.False(await db.EvidenciasInspeccion.AnyAsync(x => x.InspeccionId == id));
        Assert.Equal(EstadoInspeccion.Borrador, (await db.Inspecciones.SingleAsync(x => x.Id == id)).Estado);
        Assert.All(await db.InspeccionesDetalle.Where(x => x.InspeccionId == id).ToListAsync(), d => Assert.Null(d.ProfundidadExterior));
    }

    // El rechazo puede llegar como 404 o como excepción que el middleware traduce a 403/404.
    private static async Task Rechazada(Func<Task<IActionResult?>> accion)
    {
        try { Assert.IsType<NotFoundResult>(await accion()); }
        catch (Exception ex) when (ex is UnauthorizedAccessException or KeyNotFoundException) { }
    }
}
