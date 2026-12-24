using System.Net.Http.Json;
using SistemaLlantas.Api.Controllers;
using SistemaLlantas.Api.Security;
using SistemaLlantas.Application.Inspecciones;

namespace SistemaLlantas.Api.IntegrationTests;

public sealed class SecurityHardeningTests
{
    [Theory]
    [InlineData("=HYPERLINK(\"x\")", "\"'=HYPERLINK(\"\"x\"\")\"")]
    [InlineData("@SUM(A1)", "\"'@SUM(A1)\"")]
    [InlineData("+cmd", "\"'+cmd\"")]
    [InlineData("-12.5", "\"-12.5\"")]
    [InlineData("LL-001", "\"LL-001\"")]
    [InlineData(null, "\"\"")]
    public void CsvNeutralizaFormulasSinAlterarNumeros(string? valor, string esperado) => Assert.Equal(esperado, Csv.Celda(valor));

    [Fact]
    public void LoginThrottleBloqueaPorUsuarioYSeLiberaConExito()
    {
        var throttle = new LoginThrottle();
        for (var i = 0; i < LoginThrottle.MaxPorUsuario; i++) throttle.RegistrarFallo("ip", "ana");
        Assert.True(throttle.Bloqueado("ip", "ana"));
        Assert.False(throttle.Bloqueado("ip", "otro"));
        Assert.False(throttle.Bloqueado("otra-ip", "ana"));
        throttle.RegistrarExito("ip", "ana");
        Assert.False(throttle.Bloqueado("ip", "ana"));
    }

    [Theory]
    [InlineData("DESCARTADA")]
    [InlineData("3")]
    [InlineData("GESTIONADA,EN_PROCESO")]
    public async Task DescartarAlertaExigePermisoTambienConValorNumerico(string estado)
    {
        var controller = new InspeccionesController(null!, null!, null!)
        {
            ControllerContext = new() { HttpContext = new Microsoft.AspNetCore.Http.DefaultHttpContext() }
        };
        await Assert.ThrowsAsync<UnauthorizedAccessException>(async () =>
            await controller.EstadoAlerta(Guid.NewGuid(), new CambiarAlertaDto(estado, null), default));
    }

    [Fact]
    public async Task RespuestasIncluyenCabecerasDeSeguridad()
    {
        await using var factory = new TestApplicationFactory();
        using var client = factory.CreateClient();
        using var response = await client.GetAsync("/api/ruta-inexistente");
        Assert.Equal("nosniff", response.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal("SAMEORIGIN", response.Headers.GetValues("X-Frame-Options").Single());
    }

    [Fact]
    public async Task LoginRespondeDemasiadosIntentosTrasFallosRepetidos()
    {
        await using var factory = new TestApplicationFactory();
        using var client = factory.CreateClient();
        var credenciales = new { username = "no-existe", password = "incorrecta" };
        for (var i = 0; i < LoginThrottle.MaxPorUsuario; i++)
            Assert.Equal(System.Net.HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync("/api/auth/login", credenciales)).StatusCode);
        Assert.Equal(System.Net.HttpStatusCode.TooManyRequests, (await client.PostAsJsonAsync("/api/auth/login", credenciales)).StatusCode);
    }
}
