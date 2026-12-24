using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SistemaLlantas.Application.Common;
using SistemaLlantas.Application.Llantas;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Api.IntegrationTests;

public sealed class LlantaRegistroTests(TestApplicationFactory factory) : IClassFixture<TestApplicationFactory>
{
    private static readonly CancellationToken Ct = CancellationToken.None;
    private static readonly AlcanceCentros Todos = new(true, []);

    [Fact]
    public async Task CrearMontada_ExigeDatosYRegistraElMontaje()
    {
        _ = factory.CreateClient();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var llantas = scope.ServiceProvider.GetRequiredService<ILlantaService>();
        var muestra = await db.Llantas.AsNoTracking().FirstAsync();
        var montada = await db.EstadosLlanta.FirstAsync(x => x.Codigo == "MONTADA" || x.Codigo == "MON");
        var aplicacion = await AplicacionAsync(db, muestra);
        var suffix = Guid.NewGuid().ToString("N")[..8];
        var vehiculo = new Vehiculo { NumeroInterno = "RG-" + suffix, Placa = "RG" + suffix[..4], Tipo = "Camión", CentroId = muestra.CentroId, Kilometraje = 1000 };
        var eje = new EjeVehiculo { Nombre = "Eje", Numero = 1, Orden = 1, TipoEje = "Direccional" };
        var posicion = new PosicionVehiculo { Codigo = "P1", Lado = "Izquierda", Ubicacion = "Externa", Orden = 1 };
        var reservada = new PosicionVehiculo { Codigo = "P2", Lado = "Derecha", Ubicacion = "Externa", Orden = 2 };
        eje.Posiciones.Add(posicion); eje.Posiciones.Add(reservada); vehiculo.Ejes.Add(eje); db.Vehiculos.Add(vehiculo); await db.SaveChangesAsync();
        db.SolicitudesOperacion.Add(new SolicitudOperacion { Tipo = "Montaje", LlantaId = muestra.Id, CentroId = muestra.CentroId,
            PosicionDestinoId = reservada.Id, Motivo = "qa", Solicitante = "qa", Estado = EstadoSolicitudOperacion.APROBADO });
        await db.SaveChangesAsync();

        GuardarLlantaDto Dto(Guid? posicionId, string? ubicacion = null) => new()
        {
            Serial = "RG-" + Guid.NewGuid().ToString("N"), MarcaId = muestra.MarcaId, ReferenciaId = muestra.ReferenciaId,
            DimensionId = muestra.DimensionId, TipoLlantaId = aplicacion, EstadoLlantaId = montada.Id, CentroId = muestra.CentroId,
            UbicacionActual = ubicacion, ProfundidadInicial = 12, FechaIngreso = new DateOnly(2000, 1, 1),
            PosicionVehiculoId = posicionId, KilometrajeMontaje = 900, FechaMontaje = DateTimeOffset.UtcNow.AddDays(-1)
        };

        var sinDatos = Dto(null);
        await Assert.ThrowsAsync<ValidacionException>(() => llantas.CrearAsync(sinDatos, "qa", Todos, Ct));
        db.ChangeTracker.Clear();
        Assert.False(await db.Llantas.AnyAsync(x => x.Serial == sinDatos.Serial!.ToUpperInvariant()));

        await Assert.ThrowsAsync<ConflictoException>(() => llantas.CrearAsync(Dto(reservada.Id), "qa", Todos, Ct));
        db.ChangeTracker.Clear();

        var creada = await llantas.CrearAsync(Dto(posicion.Id, "Escrita a mano"), "qa", Todos, Ct);
        db.ChangeTracker.Clear();
        Assert.Equal($"{vehiculo.Placa.ToUpperInvariant()} / P1", creada.UbicacionActual, ignoreCase: true);
        Assert.Equal("P1", creada.PosicionActual);
        Assert.Equal(creada.Id, (await db.PosicionesVehiculo.SingleAsync(x => x.Id == posicion.Id)).LlantaActualId);
        Assert.True(await db.AsignacionesLlantaPosicion.AnyAsync(x => x.LlantaId == creada.Id && x.EsActiva && x.KilometrajeMontaje == 900));
        Assert.True(await db.MovimientosDetalle.AnyAsync(x => x.LlantaId == creada.Id && x.PosicionDestinoId == posicion.Id));
        Assert.Equal(Llanta.HoyColombia(DateTimeOffset.UtcNow), (await db.Llantas.SingleAsync(x => x.Id == creada.Id)).FechaIngreso);

        await Assert.ThrowsAsync<ConflictoException>(() => llantas.CrearAsync(Dto(posicion.Id), "qa", Todos, Ct));
    }

    [Fact]
    public async Task CrearYEditar_UbicacionAutomaticaAplicacionYEstadoMontada()
    {
        _ = factory.CreateClient();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var llantas = scope.ServiceProvider.GetRequiredService<ILlantaService>();
        var muestra = await db.Llantas.AsNoTracking().FirstAsync();
        var disponible = await db.EstadosLlanta.FirstAsync(x => x.Codigo == "DISPONIBLE" || x.Codigo == "DIS");
        var montada = await db.EstadosLlanta.FirstAsync(x => x.Codigo == "MONTADA" || x.Codigo == "MON");
        var aplicacion = await AplicacionAsync(db, muestra);
        var otra = new TipoLlanta { Nombre = "Otra " + Guid.NewGuid().ToString("N")[..6] };
        db.TiposLlanta.Add(otra); await db.SaveChangesAsync();

        GuardarLlantaDto Dto(Guid tipo, Guid estado, string serial) => new()
        {
            Serial = serial, MarcaId = muestra.MarcaId, ReferenciaId = muestra.ReferenciaId, DimensionId = muestra.DimensionId,
            TipoLlantaId = tipo, EstadoLlantaId = estado, CentroId = muestra.CentroId, ProfundidadInicial = 12,
            FechaCompra = new DateOnly(2026, 3, 15), Costo = 1250000m, Observaciones = "Factura 45"
        };
        var serial = "RG-" + Guid.NewGuid().ToString("N");

        await Assert.ThrowsAsync<ValidacionException>(() => llantas.CrearAsync(Dto(otra.Id, disponible.Id, serial), "qa", Todos, Ct));
        var creada = await llantas.CrearAsync(Dto(aplicacion, disponible.Id, serial), "qa", Todos, Ct);
        Assert.Equal("Inventario", creada.UbicacionActual);
        db.ChangeTracker.Clear();

        await Assert.ThrowsAsync<ConflictoException>(() => llantas.ActualizarAsync(creada.Id, Dto(aplicacion, montada.Id, serial), "qa", Todos, Ct));
        db.ChangeTracker.Clear();
        var editada = await llantas.ActualizarAsync(creada.Id, Dto(aplicacion, disponible.Id, serial), "qa", Todos, Ct);
        Assert.Equal("Inventario", editada!.UbicacionActual);
        // La edición necesita recibir estos datos para no borrarlos al guardar.
        var leida = await llantas.ObtenerAsync(creada.Id, Todos, Ct);
        Assert.Equal((new DateOnly(2026, 3, 15), 1250000m, "Factura 45"), (leida!.FechaCompra, leida.Costo, leida.Observaciones));
    }

    // Deja la referencia de la muestra con una aplicación configurada.
    private static async Task<Guid> AplicacionAsync(LlantasDbContext db, Llanta muestra)
    {
        var referencia = await db.Referencias.SingleAsync(x => x.Id == muestra.ReferenciaId);
        referencia.TipoLlantaId ??= (await db.TiposLlanta.FirstAsync()).Id;
        await db.SaveChangesAsync();
        return referencia.TipoLlantaId.Value;
    }
}
