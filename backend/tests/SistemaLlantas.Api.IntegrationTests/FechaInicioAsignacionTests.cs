using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SistemaLlantas.Application.Common;
using SistemaLlantas.Application.Operaciones;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Api.IntegrationTests;

/// <summary>Regla confirmada: toda asignación de llanta registra su fecha de inicio.</summary>
public sealed class FechaInicioAsignacionTests(TestApplicationFactory factory) : IClassFixture<TestApplicationFactory>
{
    [Fact]
    public async Task Montaje_RegistraLaFechaDeInicio()
    {
        _ = factory.CreateClient();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var (llanta, posicion) = await Preparar(db);
        var antes = DateTimeOffset.UtcNow.AddSeconds(-5);

        await scope.ServiceProvider.GetRequiredService<IOperacionService>().MoverAsync(new() { LlantaId = llanta.Id, PosicionDestinoId = posicion.Id, TipoDestino = "Posicion", Motivo = "QA", KilometrajeVehiculo = 1000 }, "qa", new(true, []), default);

        var asignacion = await db.AsignacionesLlantaPosicion.AsNoTracking().SingleAsync(x => x.LlantaId == llanta.Id);
        Assert.InRange(Assert.NotNull(asignacion.FechaInicio), antes, DateTimeOffset.UtcNow.AddSeconds(5));
    }

    [Theory]
    [InlineData("crear-sin-fecha")]
    [InlineData("borrar-fecha")]
    public async Task SinFecha_NoSeGuarda(string caso)
    {
        _ = factory.CreateClient();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var (llanta, posicion) = await Preparar(db);
        var asignacion = new AsignacionLlantaPosicion { LlantaId = llanta.Id, PosicionVehiculoId = posicion.Id, MovimientoOrigenId = Guid.NewGuid(), KilometrajeMontaje = 1000 };
        if (caso == "borrar-fecha")
        {
            var movimiento = new Movimiento { Numero = "QA-" + Guid.NewGuid().ToString("N")[..16], Tipo = "MONTAJE", CentroId = llanta.CentroId, Motivo = "QA", Usuario = "qa" };
            db.Movimientos.Add(movimiento);
            asignacion.MovimientoOrigenId = movimiento.Id;
            db.AsignacionesLlantaPosicion.Add(asignacion);
            await db.SaveChangesAsync();
            asignacion.FechaInicio = null;
        }
        else
        {
            asignacion.FechaInicio = null;
            db.AsignacionesLlantaPosicion.Add(asignacion);
        }

        var error = await Assert.ThrowsAsync<ValidacionException>(() => db.SaveChangesAsync());

        Assert.Contains("fecha de inicio", error.Message);
        db.ChangeTracker.Clear();
        Assert.False(await db.AsignacionesLlantaPosicion.AnyAsync(x => x.LlantaId == llanta.Id && x.FechaInicio == null));
    }

    private static async Task<(Llanta, PosicionVehiculo)> Preparar(LlantasDbContext db)
    {
        var muestra = await db.Llantas.AsNoTracking().FirstAsync();
        var estado = await db.EstadosLlanta.SingleAsync(x => x.Codigo == "DISPONIBLE");
        var sufijo = Guid.NewGuid().ToString("N")[..10];
        var llanta = new Llanta("FI-" + sufijo, "FIS-" + sufijo)
        {
            MarcaId = muestra.MarcaId, ReferenciaId = muestra.ReferenciaId, DimensionId = muestra.DimensionId, TipoLlantaId = muestra.TipoLlantaId,
            EstadoLlantaId = estado.Id, CentroId = muestra.CentroId, ProfundidadInicial = 12, UbicacionActual = "Inventario"
        };
        var vehiculo = new Vehiculo { NumeroInterno = "FI-" + sufijo, Placa = "FI" + sufijo[..4], CentroId = muestra.CentroId, Tipo = "Camión", Kilometraje = 1000 };
        var eje = new EjeVehiculo { Nombre = "Eje", Numero = 1, Orden = 1, TipoEje = "Direccional" };
        var posicion = new PosicionVehiculo { Codigo = "P1", Lado = "Izquierda", Ubicacion = "Externa", Orden = 1 };
        eje.Posiciones.Add(posicion);
        vehiculo.Ejes.Add(eje);
        db.Llantas.Add(llanta);
        db.Vehiculos.Add(vehiculo);
        await db.SaveChangesAsync();
        return (llanta, posicion);
    }
}
