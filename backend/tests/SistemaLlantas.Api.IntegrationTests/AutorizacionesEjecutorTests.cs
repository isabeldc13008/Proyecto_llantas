using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Api.IntegrationTests;

public sealed class AutorizacionesEjecutorTests(TestApplicationFactory factory) : IClassFixture<TestApplicationFactory>
{
    [Fact]
    public async Task MuestraQuienEjecutoAunqueLaSolicitudNoGuardeElEjecutor()
    {
        using var client = factory.CreateClient();
        var login = await client.PostAsJsonAsync("/api/auth/login", new { username = "administrador", password = "admin123" });
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (await login.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("accessToken").GetString());
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var llanta = await db.Llantas.AsNoTracking().FirstAsync();
        var movimiento = new Movimiento { Numero = "QA-EJEC-" + Guid.NewGuid().ToString("N")[..8], Tipo = "Desmontaje", CentroId = llanta.CentroId, Usuario = "quien-ejecuto", Motivo = "QA" };
        var solicitud = new SolicitudOperacion { Tipo = "Desmontaje", CentroId = llanta.CentroId, LlantaId = llanta.Id, Motivo = "QA", Solicitante = "quien-pidio", Estado = EstadoSolicitudOperacion.EJECUTADO, MovimientoEjecutadoId = movimiento.Id };
        db.AddRange(movimiento, solicitud);
        await db.SaveChangesAsync();

        var pagina = await client.GetFromJsonAsync<JsonElement>("/api/operaciones/autorizaciones?estado=EJECUTADO&solicitante=quien-pidio");

        var item = Assert.Single(pagina.GetProperty("items").EnumerateArray());
        Assert.Equal("quien-ejecuto", item.GetProperty("ejecutor").GetString());
        Assert.NotEqual(JsonValueKind.Null, item.GetProperty("fechaEjecucion").ValueKind);
    }
}
