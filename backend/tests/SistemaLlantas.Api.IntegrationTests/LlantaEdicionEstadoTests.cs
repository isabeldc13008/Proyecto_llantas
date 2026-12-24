using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SistemaLlantas.Application.Common;
using SistemaLlantas.Application.Llantas;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Api.IntegrationTests;

/// <summary>SEG-05: editar una llanta no puede saltarse aprobaciones ni la disposición final.</summary>
public sealed class LlantaEdicionEstadoTests(TestApplicationFactory factory) : IClassFixture<TestApplicationFactory>
{
    [Theory]
    [InlineData("a-disposicion-final")]
    [InlineData("a-pendiente-disposicion")]
    [InlineData("desde-disposicion-final")]
    [InlineData("con-solicitud-pendiente")]
    [InlineData("con-orden-abierta")]
    public async Task EditarEstado_QueSaltaUnFlujo_SeRechazaSinCambios(string caso)
    {
        _ = factory.CreateClient();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var servicio = scope.ServiceProvider.GetRequiredService<ILlantaService>();
        var (llanta, disponible) = await Crear(db);
        var destino = await Estado(db, "EN_REPARACION");
        if (caso == "a-disposicion-final") destino = await Estado(db, "DISPOSICION_FINAL");
        if (caso == "a-pendiente-disposicion") destino = await Estado(db, "PEND_DISPOSICION");
        if (caso == "desde-disposicion-final")
        {
            llanta.EstadoLlantaId = (await Estado(db, "DISPOSICION_FINAL")).Id;
            destino = disponible;
        }
        if (caso == "con-solicitud-pendiente")
            db.SolicitudesOperacion.Add(new() { Tipo = "Montaje", CentroId = llanta.CentroId, LlantaId = llanta.Id, Motivo = "QA", Solicitante = "qa", Estado = EstadoSolicitudOperacion.PENDIENTE_APROBACION });
        if (caso == "con-orden-abierta")
            db.OrdenesServicioLlanta.Add(new() { Tipo = TipoServicioLlanta.DisposicionFinal, Estado = "PENDIENTE_APROBACION", LlantaId = llanta.Id, CentroOrigenId = llanta.CentroId, Motivo = "QA", Solicitante = "qa" });
        await db.SaveChangesAsync();
        var original = llanta.EstadoLlantaId;

        await Assert.ThrowsAsync<ConflictoException>(() => servicio.ActualizarAsync(llanta.Id, Dto(llanta, destino.Id), "qa", new(true, []), default));

        Assert.Equal(original, (await db.Llantas.AsNoTracking().SingleAsync(x => x.Id == llanta.Id)).EstadoLlantaId);
    }

    [Fact]
    public async Task EditarDatos_SinFlujoPendiente_SigueFuncionando()
    {
        _ = factory.CreateClient();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var servicio = scope.ServiceProvider.GetRequiredService<ILlantaService>();
        var (llanta, _) = await Crear(db);
        var destino = await Estado(db, "EN_REPARACION");

        Assert.NotNull(await servicio.ActualizarAsync(llanta.Id, Dto(llanta, destino.Id), "qa", new(true, []), default));

        Assert.Equal(destino.Id, (await db.Llantas.AsNoTracking().SingleAsync(x => x.Id == llanta.Id)).EstadoLlantaId);
    }

    private static Task<EstadoLlanta> Estado(LlantasDbContext db, string codigo) => db.EstadosLlanta.SingleAsync(x => x.Codigo == codigo);

    private static GuardarLlantaDto Dto(Llanta x, Guid estado) => new()
    {
        Serial = x.Serial, MarcaId = x.MarcaId, ReferenciaId = x.ReferenciaId, DimensionId = x.DimensionId,
        TipoLlantaId = x.TipoLlantaId!.Value, EstadoLlantaId = estado, CentroId = x.CentroId, ProfundidadInicial = x.ProfundidadInicial
    };

    private static async Task<(Llanta, EstadoLlanta)> Crear(LlantasDbContext db)
    {
        var muestra = await db.Llantas.AsNoTracking().FirstAsync(x => x.TipoLlantaId != null);
        var disponible = await Estado(db, "DISPONIBLE");
        var sufijo = Guid.NewGuid().ToString("N")[..10];
        var llanta = new Llanta("SEG-" + sufijo, "SEGS-" + sufijo)
        {
            MarcaId = muestra.MarcaId, ReferenciaId = muestra.ReferenciaId, DimensionId = muestra.DimensionId, TipoLlantaId = muestra.TipoLlantaId,
            EstadoLlantaId = disponible.Id, CentroId = muestra.CentroId, ProfundidadInicial = 12, UbicacionActual = "Inventario"
        };
        db.Llantas.Add(llanta);
        await db.SaveChangesAsync();
        return (llanta, disponible);
    }
}
