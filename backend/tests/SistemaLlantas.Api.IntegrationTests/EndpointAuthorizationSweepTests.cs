using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Api.IntegrationTests;

/// <summary>Recorre por HTTP todos los endpoints de controladores, sin sesión y con un usuario sin permisos.</summary>
public sealed class EndpointAuthorizationSweepTests(TestApplicationFactory factory) : IClassFixture<TestApplicationFactory>
{
    private sealed record Ruta(string Metodo, string Plantilla, bool Anonima);

    private List<Ruta> Rutas() => factory.Services.GetRequiredService<IEnumerable<EndpointDataSource>>()
        .SelectMany(x => x.Endpoints).OfType<RouteEndpoint>()
        .Where(x => x.Metadata.GetMetadata<ControllerActionDescriptor>() is not null)
        .SelectMany(x => x.Metadata.GetMetadata<HttpMethodMetadata>()!.HttpMethods
            .Select(m => new Ruta(m, "/" + x.RoutePattern.RawText!.TrimStart('/'), x.Metadata.GetMetadata<IAllowAnonymous>() is not null)))
        .Distinct().ToList();

    private static HttpRequestMessage Peticion(Ruta ruta)
    {
        var url = Regex.Replace(ruta.Plantilla, @"\{[^}]+\}", m => m.Value.Contains("guid") || m.Value.Contains("id", StringComparison.OrdinalIgnoreCase) ? Guid.NewGuid().ToString() : "x");
        var peticion = new HttpRequestMessage(new HttpMethod(ruta.Metodo), url);
        // Los endpoints de subida solo coinciden con multipart; sin él la ruta cae al 404 genérico.
        if (ruta.Plantilla.EndsWith("/soportes") && ruta.Metodo == "POST")
            peticion.Content = new MultipartFormDataContent { { new ByteArrayContent([1]), "archivo", "x.pdf" } };
        return peticion;
    }

    [Fact]
    public async Task SinSesionTodosLosEndpointsProtegidosResponden401()
    {
        using var client = factory.CreateClient();
        var rutas = Rutas();
        var fallos = new List<string>();
        foreach (var ruta in rutas.Where(x => !x.Anonima))
        {
            using var respuesta = await client.SendAsync(Peticion(ruta));
            if (respuesta.StatusCode != HttpStatusCode.Unauthorized) fallos.Add($"{ruta.Metodo} {ruta.Plantilla} => {(int)respuesta.StatusCode}");
        }
        Assert.True(rutas.Count > 150);
        Assert.Equal(3, rutas.Count(x => x.Anonima));
        Assert.Empty(fallos);
    }

    [Fact]
    public async Task UsuarioSinPermisosSoloAlcanzaLosEndpointsDeSoloAutenticacion()
    {
        using var client = factory.CreateClient();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
            var user = new UsuarioSistema { Username = "sin-permisos", Nombre = "Sin Permisos", Rol = new RolSistema { Codigo = "QA_SIN_PERMISOS", Nombre = "Sin permisos" } };
            user.PasswordHash = new PasswordHasher<UsuarioSistema>().HashPassword(user, "Prueba-Local-2026!");
            db.UsuariosSistema.Add(user);
            await db.SaveChangesAsync();
        }
        var login = await client.PostAsJsonAsync("/api/auth/login", new { username = "sin-permisos", password = "Prueba-Local-2026!" });
        login.EnsureSuccessStatusCode();
        var token = (await login.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("accessToken").GetString();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

        var permitidas = new List<string>();
        foreach (var ruta in Rutas().Where(x => !x.Anonima))
        {
            using var respuesta = await client.SendAsync(Peticion(ruta));
            if (respuesta.StatusCode != HttpStatusCode.Forbidden) permitidas.Add($"{ruta.Metodo} {ruta.Plantilla} => {(int)respuesta.StatusCode}");
        }
        var inesperadas = permitidas.Where(x => !Regex.IsMatch(x, "/api/(auth/(me|cambiar-clave)|catalogos/|mis-actividades|actividades/|operaciones/(vehiculos|llantas-disponibles))")).ToList();
        Assert.True(inesperadas.Count == 0, string.Join(Environment.NewLine, inesperadas));
    }
}
