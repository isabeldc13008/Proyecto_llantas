using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;
using SistemaLlantas.Infrastructure.Services;

namespace SistemaLlantas.Api.IntegrationTests;

public sealed class ReencaucheDisponiblesTests(TestApplicationFactory factory) : IClassFixture<TestApplicationFactory>
{
    [Fact]
    public async Task SoloOfreceDisponiblesYRetiradasSinOrden()
    {
        _ = factory.CreateClient();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var muestra = await db.Llantas.AsNoTracking().FirstAsync();
        var centro = new Centro { Codigo = "REN-" + Guid.NewGuid().ToString("N")[..6], Nombre = "Centro reencauche" };
        var disponible = new EstadoLlanta { Codigo = "D-" + Guid.NewGuid().ToString("N")[..6], Nombre = "Disponible QA", PermiteMontaje = true };
        var retirada = await db.EstadosLlanta.FirstOrDefaultAsync(x => x.Codigo == "EN_REENCAUCHE" || x.Codigo == "REE")
            ?? db.Add(new EstadoLlanta { Codigo = "EN_REENCAUCHE", Nombre = "En reencauche" }).Entity;
        Llanta Nueva(string nombre, EstadoLlanta estado) => new(nombre + Guid.NewGuid().ToString("N")[..6], nombre + Guid.NewGuid().ToString("N")[..6])
        {
            MarcaId = muestra.MarcaId, ReferenciaId = muestra.ReferenciaId, DimensionId = muestra.DimensionId, TipoLlantaId = muestra.TipoLlantaId,
            EstadoLlanta = estado, Centro = centro, UbicacionActual = "Bodega"
        };
        var libre = Nueva("LIBRE-", disponible);
        var montada = Nueva("MONT-", disponible);
        var sinOrden = Nueva("RET-", retirada);
        var conOrden = Nueva("ORD-", retirada);
        var vehiculo = new Vehiculo { NumeroInterno = "REN-1", Placa = "REN001", Centro = centro, Tipo = "Camión" };
        var eje = new EjeVehiculo { Nombre = "Eje", Numero = 1, Orden = 1, TipoEje = "Direccional" };
        eje.Posiciones.Add(new PosicionVehiculo { Codigo = "P1", Lado = "Izquierda", Ubicacion = "Externa", Orden = 1, LlantaActualId = montada.Id });
        vehiculo.Ejes.Add(eje);
        db.AddRange(libre, montada, sinOrden, conOrden);
        await db.SaveChangesAsync();
        db.Add(vehiculo);
        db.OrdenesServicioLlanta.Add(new() { Tipo = TipoServicioLlanta.Reencauche, Estado = "PENDIENTE_APROBACION", LlantaId = conOrden.Id, CentroOrigenId = centro.Id, Motivo = "QA", Solicitante = "qa" });
        await db.SaveChangesAsync();

        var ids = await ElegibilidadReencauche.Consulta(db).Where(x => x.CentroId == centro.Id).Select(x => x.Id).ToListAsync();

        Assert.Equal(new[] { libre.Id, sinOrden.Id }.Order(), ids.Order());
    }
}
