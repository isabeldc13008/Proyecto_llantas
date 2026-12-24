using Microsoft.Extensions.DependencyInjection;
using SistemaLlantas.Application.Common;
using SistemaLlantas.Infrastructure.Persistence;
using SistemaLlantas.Infrastructure.Services;

namespace SistemaLlantas.Api.IntegrationTests;

/// <summary>Ejecuta el desgaste de flota en SQL Server real: traducir la consulta no basta.</summary>
public sealed class AnaliticaDesgasteEjecucionTests(TestApplicationFactory factory) : IClassFixture<TestApplicationFactory>
{
    [Theory]
    [InlineData("marca")]
    [InlineData("referencia")]
    [InlineData("dimension")]
    [InlineData("centro")]
    [InlineData("vehiculo")]
    [InlineData("posicion")]
    public async Task DesgasteFlotaSeEjecutaEnSqlServer(string agrupar)
    {
        _ = factory.CreateClient();
        await using var scope = factory.Services.CreateAsyncScope();
        var service = new AnaliticaService(scope.ServiceProvider.GetRequiredService<LlantasDbContext>());
        var resultado = await service.DesgasteFlotaAsync(new() { Montaje = "TODAS", Vista = "TODAS" }, agrupar, 1, new AlcanceCentros(true, []), default);
        Assert.NotNull(resultado);
    }
}
