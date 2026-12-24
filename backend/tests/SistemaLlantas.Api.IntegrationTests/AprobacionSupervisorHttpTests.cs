using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Api.IntegrationTests;

/// <summary>El backend decide por el permiso vigente del supervisor, con la misma sesión.</summary>
public sealed class AprobacionSupervisorHttpTests(TestApplicationFactory factory) : IClassFixture<TestApplicationFactory>
{
    [Fact]
    public async Task Supervisor_ApruebaSoloMientrasTieneElPermiso()
    {
        using var client = factory.CreateClient();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var rol = await db.RolesSistema.Include(x => x.Permisos).SingleOrDefaultAsync(x => x.Codigo == "SUPERVISOR")
            ?? db.RolesSistema.Add(new() { Codigo = "SUPERVISOR", Nombre = "Supervisor" }).Entity;
        var permiso = await db.PermisosSistema.SingleOrDefaultAsync(x => x.Codigo == "operaciones.aprobar")
            ?? db.PermisosSistema.Add(new() { Codigo = "operaciones.aprobar", Nombre = "Aprobar" }).Entity;
        db.RemoveRange(rol.Permisos.ToList());
        var usuario = new UsuarioSistema { Username = "supervisor-permiso", Nombre = "Supervisor QA", Rol = rol };
        usuario.PasswordHash = new PasswordHasher<UsuarioSistema>().HashPassword(usuario, "Prueba-Local-2026!");
        db.UsuariosSistema.Add(usuario);
        await db.SaveChangesAsync();

        var login = await client.PostAsJsonAsync("/api/auth/login", new { username = "supervisor-permiso", password = "Prueba-Local-2026!" });
        login.EnsureSuccessStatusCode();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (await login.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("accessToken").GetString());

        async Task<HttpStatusCode[]> Intentar() =>
        [
            (await client.GetAsync("/api/operaciones/autorizaciones")).StatusCode,
            (await client.PostAsJsonAsync($"/api/operaciones/solicitudes/{Guid.NewGuid()}/resolver", new { aprobar = true })).StatusCode,
            (await client.PostAsJsonAsync($"/api/operaciones/solicitudes/{Guid.NewGuid()}/decision-posicion", new { accion = "APROBAR", rowVersion = "AAAAAAAAB9E=" })).StatusCode
        ];

        Assert.All(await Intentar(), x => Assert.Equal(HttpStatusCode.Forbidden, x));

        var concesion = db.Add(new RolPermiso { RolId = rol.Id, PermisoId = permiso.Id }).Entity;
        await db.SaveChangesAsync();
        Assert.Equal([HttpStatusCode.OK, HttpStatusCode.NotFound, HttpStatusCode.NotFound], await Intentar());

        db.Remove(concesion);
        await db.SaveChangesAsync();
        Assert.All(await Intentar(), x => Assert.Equal(HttpStatusCode.Forbidden, x));
    }
}
