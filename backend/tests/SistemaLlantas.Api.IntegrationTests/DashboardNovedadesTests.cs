using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SistemaLlantas.Application.Dashboard;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Api.IntegrationTests;

public sealed class DashboardNovedadesTests(TestApplicationFactory factory) : IClassFixture<TestApplicationFactory>
{
    [Fact]
    public async Task Resumen_RespetaElAlcanceEnPendientesYMenorProfundidad()
    {
        _ = factory.CreateClient();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var centro = new Centro { Codigo = "NOV-" + Guid.NewGuid().ToString("N")[..6], Nombre = "Centro novedades" };
        var muestra = await db.Llantas.AsNoTracking().FirstAsync();
        var vehiculo = new Vehiculo { NumeroInterno = "NOV-1", Placa = "NOV001", CentroId = centro.Id, Tipo = "Camión" };
        var eje = new EjeVehiculo { Nombre = "Eje", Numero = 1, Orden = 1, TipoEje = "Direccional" };
        var posicion = new PosicionVehiculo { Codigo = "P1", Lado = "Izquierda", Ubicacion = "Externa", Orden = 1 };
        eje.Posiciones.Add(posicion);
        vehiculo.Ejes.Add(eje);
        var sinInspeccion = new Vehiculo { NumeroInterno = "NOV-2", Placa = "NOV002", CentroId = centro.Id, Tipo = "Camión" };
        var llanta = new Llanta("NOV-LL-" + Guid.NewGuid().ToString("N")[..6], "NOVS-" + Guid.NewGuid().ToString("N")[..6])
        {
            MarcaId = muestra.MarcaId, ReferenciaId = muestra.ReferenciaId, DimensionId = muestra.DimensionId, TipoLlantaId = muestra.TipoLlantaId,
            EstadoLlantaId = muestra.EstadoLlantaId, CentroId = centro.Id, ProfundidadInicial = 12, UbicacionActual = "NOV001 / P1"
        };
        var movimiento = new Movimiento { Numero = "NOV-MOV-" + Guid.NewGuid().ToString("N")[..6], Tipo = "MONTAJE", CentroId = centro.Id, Motivo = "QA", Usuario = "qa" };
        movimiento.Detalles.Add(new() { LlantaId = llanta.Id, PosicionDestinoId = posicion.Id });
        db.AddRange(centro, vehiculo, sinInspeccion, llanta, movimiento);
        db.AsignacionesLlantaPosicion.Add(new() { LlantaId = llanta.Id, PosicionVehiculoId = posicion.Id, MovimientoOrigenId = movimiento.Id });
        var inspeccion = new Inspeccion { VehiculoId = vehiculo.Id, CentroId = centro.Id, Estado = EstadoInspeccion.Finalizada, TecnicoId = "qa" };
        var recomendacion = new RecomendacionInspeccion { Codigo = "NOV-REC-" + Guid.NewGuid().ToString("N")[..6], Nombre = "Reencauchar QA", EsCandidataReencauche = true };
        db.Add(recomendacion);
        inspeccion.Detalles.Add(new() { PosicionVehiculoId = posicion.Id, LlantaId = llanta.Id, ProfundidadExterior = 6, ProfundidadCentro = 4.5m, ProfundidadInterior = 7, RecomendacionId = recomendacion.Id });
        db.Inspecciones.Add(inspeccion);
        await db.SaveChangesAsync();
        db.SolicitudesOperacion.AddRange(
            new() { Tipo = "Montaje", CentroId = centro.Id, LlantaId = llanta.Id, Motivo = "QA", Solicitante = "qa", Estado = EstadoSolicitudOperacion.PENDIENTE_APROBACION },
            new() { Tipo = "Montaje", CentroId = centro.Id, LlantaId = llanta.Id, Motivo = "QA", Solicitante = "qa", Estado = EstadoSolicitudOperacion.APROBADO },
            new() { Tipo = "Montaje", CentroId = centro.Id, LlantaId = llanta.Id, Motivo = "QA", Solicitante = "qa", Estado = EstadoSolicitudOperacion.EJECUTADO });
        await db.SaveChangesAsync();
        var service = scope.ServiceProvider.GetRequiredService<IDashboardService>();

        var propio = await service.ObtenerAsync(null, new(false, [centro.Id]), default);
        var ajeno = await service.ObtenerAsync(null, new(false, []), default);

        var profundidad = Assert.Single(propio.MenorProfundidad!);
        Assert.Equal((llanta.Serial ?? llanta.Codigo, 4.5m, "NOV001"), (profundidad.LlantaCodigo, profundidad.ProfundidadMinima, profundidad.Placa));
        Assert.Equal(new DashboardPendientesDto(1, 1), propio.Pendientes);
        Assert.Empty(ajeno.MenorProfundidad!);
        var inspecciones = propio.Inspecciones!;
        Assert.Equal((1, 0, 2, 1), (inspecciones.Ultimos7Dias, inspecciones.Anteriores7Dias, inspecciones.Vehiculos, inspecciones.SinInspeccion30Dias));
        Assert.Equal(new DashboardRecomendacionDto("Reencauchar QA", 1, true), Assert.Single(inspecciones.Recomendaciones));
        var atrasado = Assert.Single(inspecciones.MasAtrasados);
        Assert.Equal(("NOV002", (DateTimeOffset?)null), (atrasado.Placa, atrasado.UltimaInspeccion));
        Assert.Equal(0, ajeno.Inspecciones!.Vehiculos);
        Assert.Equal(new DashboardPendientesDto(0, 0), ajeno.Pendientes);
    }
}
