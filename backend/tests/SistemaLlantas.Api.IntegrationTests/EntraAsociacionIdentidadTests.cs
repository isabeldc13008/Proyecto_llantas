using Microsoft.Extensions.Configuration;
using SistemaLlantas.Api.Controllers;

namespace SistemaLlantas.Api.IntegrationTests;

/// <summary>SEG-02: un correo externo con la misma parte local no puede asociarse a un usuario interno.</summary>
public sealed class EntraAsociacionIdentidadTests
{
    private static IConfiguration Config(params (string, string)[] valores) =>
        new ConfigurationBuilder().AddInMemoryCollection(valores.ToDictionary(x => x.Item1, x => (string?)x.Item2)).Build();

    [Theory]
    [InlineData("jperez@proveedor.com")]
    [InlineData("jperez@postobon.com.atacante.com")]
    [InlineData("jperez_proveedor.com#EXT#@tenant.onmicrosoft.com")]
    [InlineData("jperez@otro@postobon.com")]
    [InlineData("@postobon.com")]
    [InlineData("jperez")]
    public void DominioNoCorporativo_NoTieneEquivalentes(string correo) =>
        Assert.Empty(AuthController.CorreosEquivalentes(correo, Config()));

    [Theory]
    [InlineData("JPerez@Postobon.com", "jperez@postobon.com.co", "jperez@edinsa.com.co")]
    [InlineData("jperez@postobon.com.co", "jperez@postobon.com", "jperez@edinsa.com.co")]
    [InlineData("jperez@edinsa.com.co", "jperez@postobon.com", "jperez@postobon.com.co")]
    public void DominiosCorporativos_SonEquivalentes(string correo, string primero, string segundo) =>
        Assert.Equal([primero, segundo], AuthController.CorreosEquivalentes(correo, Config()));

    [Fact]
    public void ListaConfigurada_ReemplazaLaPredeterminada()
    {
        var config = Config(("Entra:DominiosEquivalentes:0", "a.com"), ("Entra:DominiosEquivalentes:1", "b.com"));
        Assert.Equal(["x@b.com"], AuthController.CorreosEquivalentes("x@a.com", config));
        Assert.Empty(AuthController.CorreosEquivalentes("x@postobon.com", config));
    }
}
