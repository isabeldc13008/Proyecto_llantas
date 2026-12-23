using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SistemaLlantas.Application.Operaciones;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Api.IntegrationTests;

/// <summary>F23, F24 y F61 por HTTP: montaje individual en la posición 1 de un trailer sin odómetro.</summary>
public sealed class ScheduledIndividualMountHttpTests(TestApplicationFactory factory) : IClassFixture<TestApplicationFactory>
{
    private sealed record Escenario(Guid CentroId, Guid TecnicoId, Guid VehiculoId, Guid PosicionId, Guid NuevaId, Guid SalienteId);

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ElTecnicoEjecutaElMontajeIndividualProgramado(bool posicionOcupada)
    {
        var e = await Preparar(posicionOcupada);
        var admin = await Sesion("administrador", "admin123");
        var tecnico = await Sesion("tecnico-pruebas", "Pruebas-Locales-2026!");

        var plan = await Json(await admin.PostAsJsonAsync("/api/programacion", new
        {
            tipo = posicionOcupada ? "Reemplazar llanta" : "Montaje",
            fin = DateTimeOffset.UtcNow.AddDays(3),
            centroId = e.CentroId,
            vehiculoId = e.VehiculoId,
            tecnicoUsuarioId = e.TecnicoId,
            prioridad = "Media",
            motivo = "Montaje individual",
            asignaciones = new[] { new { posicionId = e.PosicionId, llantaId = e.NuevaId, llantaActualId = posicionOcupada ? e.SalienteId : (Guid?)null } }
        }), HttpStatusCode.Created);
        var actividad = plan.GetProperty("id").GetGuid();

        // Solo el técnico asignado ejecuta; el intento rechazado no mueve la llanta (F24).
        var ajeno = await admin.GetAsync($"/api/actividades/{actividad}/montaje");
        Assert.Equal(HttpStatusCode.Forbidden, ajeno.StatusCode);
        Assert.Contains("técnico asignado", await ajeno.Content.ReadAsStringAsync());
        var antes = await Json(await admin.GetAsync($"/api/llantas/{e.NuevaId}"), HttpStatusCode.OK);
        Assert.Equal("Inventario", antes.GetProperty("ubicacionActual").GetString());
        Assert.Equal("Montaje programado", antes.GetProperty("compromiso").GetString());

        await Json(await tecnico.PostAsync($"/api/actividades/{actividad}/iniciar", null), HttpStatusCode.OK);
        var trabajo = await Json(await tecnico.GetAsync($"/api/actividades/{actividad}/montaje"), HttpStatusCode.OK);
        var fila = Assert.Single(trabajo.GetProperty("asignaciones").EnumerateArray());
        await Json(await tecnico.PostAsJsonAsync($"/api/actividades/{actividad}/montaje", new
        {
            kilometraje = 0,
            posiciones = new[] { new { id = fila.GetProperty("solicitudId").GetGuid(), rowVersion = fila.GetProperty("rowVersion").GetString() } }
        }), HttpStatusCode.OK);

        var despues = await Json(await admin.GetAsync($"/api/llantas/{e.NuevaId}"), HttpStatusCode.OK);
        Assert.Equal("Montada", despues.GetProperty("estado").GetString());
        Assert.Equal("P1", despues.GetProperty("posicionActual").GetString());
        Assert.Equal(JsonValueKind.Null, despues.GetProperty("compromiso").ValueKind);
    }

    [Fact]
    public async Task EnviarElMontajeAAutorizacionesRespondeYNoModificaInventario()
    {
        var e = await Preparar(false);
        var tecnico = await Sesion("tecnico-pruebas", "Pruebas-Locales-2026!");

        var enviado = await Json(await tecnico.PostAsJsonAsync("/api/operaciones/solicitudes", new
        {
            tipo = "Montaje",
            vehiculoId = e.VehiculoId,
            asignaciones = new[] { new { posicionId = e.PosicionId, llantaId = e.NuevaId, llantaActualId = (Guid?)null, destinoRetirada = "Inventario" } },
            motivo = "Montaje no programado",
            observaciones = "",
            kilometrajeVehiculo = 0
        }), HttpStatusCode.Created);
        Assert.Equal("PENDIENTE_APROBACION", enviado.GetProperty("estado").GetString());

        var admin = await Sesion("administrador", "admin123");
        var bandeja = await Json(await admin.GetAsync("/api/operaciones/autorizaciones"), HttpStatusCode.OK);
        Assert.Contains(enviado.GetProperty("id").GetString()!, bandeja.GetRawText());
        var llanta = await Json(await admin.GetAsync($"/api/llantas/{e.NuevaId}"), HttpStatusCode.OK);
        Assert.Equal("Inventario", llanta.GetProperty("ubicacionActual").GetString());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task F51_F54_F56_UnaSolaLlantaNoProgramadaQuedaEnElDiagramaAlEjecutarLaAprobada(bool posicionOcupada)
    {
        var e = await Preparar(posicionOcupada);
        var admin = await Sesion("administrador", "admin123");
        var tecnico = await Sesion("tecnico-pruebas", "Pruebas-Locales-2026!");

        await Json(await tecnico.PostAsJsonAsync("/api/operaciones/solicitudes", new
        {
            tipo = posicionOcupada ? "Reemplazar llanta" : "Montaje",
            vehiculoId = e.VehiculoId,
            asignaciones = new[] { new { posicionId = e.PosicionId, llantaId = e.NuevaId, llantaActualId = posicionOcupada ? e.SalienteId : (Guid?)null, destinoRetirada = posicionOcupada ? "Reparacion" : "Inventario" } },
            motivo = "Montaje de una sola llanta",
            kilometrajeVehiculo = 0
        }), HttpStatusCode.Created);

        var (trabajoId, fila) = await TrabajoDelTecnico();
        await Json(await admin.PostAsJsonAsync($"/api/operaciones/solicitudes/{fila.GetProperty("id").GetGuid()}/decision-posicion",
            new { accion = "APROBAR", rowVersion = fila.GetProperty("rowVersion").GetString() }), HttpStatusCode.OK);

        (trabajoId, fila) = await TrabajoDelTecnico();
        Assert.Equal("APROBADO", fila.GetProperty("estado").GetString());
        await Json(await tecnico.PostAsJsonAsync($"/api/operaciones/trabajos-montaje/{trabajoId}/ejecutar", new
        {
            kilometraje = 0,
            posiciones = new[] { new { id = fila.GetProperty("id").GetGuid(), rowVersion = fila.GetProperty("rowVersion").GetString() } }
        }), HttpStatusCode.OK);

        var vehiculo = await Json(await tecnico.GetAsync($"/api/operaciones/vehiculos/{e.VehiculoId}"), HttpStatusCode.OK);
        var posicion = Assert.Single(vehiculo.GetProperty("ejes")[0].GetProperty("posiciones").EnumerateArray());
        Assert.Equal(e.NuevaId, posicion.GetProperty("llantaId").GetGuid());
        var montada = await Json(await admin.GetAsync($"/api/llantas/{e.NuevaId}"), HttpStatusCode.OK);
        Assert.Equal("Montada", montada.GetProperty("estado").GetString());
        if (posicionOcupada)
        {
            var retirada = await Json(await admin.GetAsync($"/api/llantas/{e.SalienteId}"), HttpStatusCode.OK);
            Assert.Contains("Reparacion", retirada.GetProperty("ubicacionActual").GetString());
        }

        async Task<(Guid, JsonElement)> TrabajoDelTecnico()
        {
            var trabajos = await Json(await tecnico.GetAsync("/api/operaciones/trabajos-montaje"), HttpStatusCode.OK);
            var trabajo = Assert.Single(trabajos.EnumerateArray(), t => t.GetProperty("posiciones")[0].GetProperty("llantaId").GetGuid() == e.NuevaId);
            return (trabajo.GetProperty("id").GetGuid(), trabajo.GetProperty("posiciones")[0]);
        }
    }

    [Fact]
    public async Task F58_ElTecnicoCompletaDesdeActividadesLaRotacionQueLeAsignaron()
    {
        var e = await Preparar(true);
        Guid destino;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
            var ejeId = await db.PosicionesVehiculo.Where(x => x.Id == e.PosicionId).Select(x => x.EjeVehiculoId).SingleAsync();
            var libre = new PosicionVehiculo { EjeVehiculoId = ejeId, Codigo = "P2", Lado = "Derecha", Orden = 2 };
            db.PosicionesVehiculo.Add(libre);
            await db.SaveChangesAsync();
            destino = libre.Id;
        }
        var admin = await Sesion("administrador", "admin123");
        var tecnico = await Sesion("tecnico-pruebas", "Pruebas-Locales-2026!");
        var plan = await Json(await admin.PostAsJsonAsync("/api/programacion", new
        {
            tipo = "Rotación de llantas",
            fin = DateTimeOffset.UtcNow.AddDays(3),
            centroId = e.CentroId,
            vehiculoId = e.VehiculoId,
            tecnicoUsuarioId = e.TecnicoId,
            prioridad = "Media",
            motivo = "Rotación asignada"
        }), HttpStatusCode.Created);
        var actividad = plan.GetProperty("id").GetGuid();

        // Mis actividades -> Iniciar -> pantalla de rotación, con los permisos reales del rol TECNICO.
        var iniciada = await Json(await tecnico.PostAsync($"/api/actividades/{actividad}/iniciar", null), HttpStatusCode.OK);
        Assert.StartsWith("/montajes?actividadId=" + actividad, iniciada.GetProperty("rutaInicio").GetString());
        foreach (var url in new[]
        {
            "/api/mis-actividades", $"/api/operaciones/vehiculos/{e.VehiculoId}", "/api/operaciones/vehiculos?pageSize=100",
            "/api/operaciones/solicitudes", $"/api/operaciones/llantas-disponibles?vehiculoId={e.VehiculoId}", "/api/catalogos/centros"
        })
            await Json(await tecnico.GetAsync(url), HttpStatusCode.OK);

        var enviada = await Json(await tecnico.PostAsJsonAsync("/api/operaciones/solicitudes", new
        {
            tipo = "Rotación",
            actividadProgramadaId = actividad,
            llantaId = e.SalienteId,
            posicionOrigenId = e.PosicionId,
            posicionDestinoId = destino,
            tipoDestino = "Posicion",
            motivo = "Rotación asignada",
            kilometrajeVehiculo = 0
        }), HttpStatusCode.Created);
        Assert.Equal("PENDIENTE_APROBACION", enviada.GetProperty("estado").GetString());

        var resolver = $"/api/operaciones/solicitudes/{enviada.GetProperty("id").GetGuid()}/resolver";
        Assert.Equal(HttpStatusCode.Forbidden, (await tecnico.PostAsJsonAsync(resolver, new { aprobar = true })).StatusCode);
        await Json(await admin.PostAsJsonAsync(resolver, new { aprobar = true }), HttpStatusCode.OK);

        var mias = await Json(await tecnico.GetAsync("/api/mis-actividades"), HttpStatusCode.OK);
        var fila = Assert.Single(mias.EnumerateArray(), x => x.GetProperty("id").GetGuid() == actividad);
        Assert.Equal("Cumplida", fila.GetProperty("estado").GetString());
    }

    private async Task<Escenario> Preparar(bool posicionOcupada)
    {
        _ = factory.CreateClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var tecnico = await db.UsuariosSistema.Include(t => t.Centros).SingleAsync(t => t.Username == "tecnico-pruebas");
        var centro = tecnico.Centros.First().CentroId;
        var muestra = await db.Llantas.FirstAsync();
        var disponible = await db.EstadosLlanta.FirstAsync(s => s.Codigo == "DIS" || s.Codigo == "DISPONIBLE");
        var sufijo = Guid.NewGuid().ToString("N")[..8];

        var vehiculo = new Vehiculo { CentroId = centro, NumeroInterno = "TR-" + sufijo, Placa = "R" + sufijo, Tipo = "Trailer" };
        var eje = new EjeVehiculo { Numero = 1, Orden = 1, Nombre = "Eje", TipoEje = "Libre" };
        var posicion = new PosicionVehiculo { Codigo = "P1", Lado = "Izquierda", Orden = 1 };
        eje.Posiciones.Add(posicion);
        vehiculo.Ejes.Add(eje);
        db.Vehiculos.Add(vehiculo);

        Llanta Nueva(string prefijo) => new(prefijo + sufijo, "SER" + prefijo + sufijo)
        {
            CentroId = centro, MarcaId = muestra.MarcaId, ReferenciaId = muestra.ReferenciaId, DimensionId = muestra.DimensionId,
            TipoLlantaId = muestra.TipoLlantaId, EstadoLlantaId = disponible.Id, ProfundidadInicial = 12, UbicacionActual = "Inventario"
        };
        var nueva = Nueva("PR");
        var saliente = Nueva("OLD");
        db.Llantas.AddRange(nueva, saliente);
        await db.SaveChangesAsync();

        if (posicionOcupada)
            await scope.ServiceProvider.GetRequiredService<IOperacionService>().MoverAsync(
                new() { LlantaId = saliente.Id, PosicionDestinoId = posicion.Id, TipoDestino = "Posicion", Motivo = "Preparar prueba", KilometrajeVehiculo = 0 },
                tecnico.Username, new(false, [centro]), default);

        return new(centro, tecnico.Id, vehiculo.Id, posicion.Id, nueva.Id, saliente.Id);
    }

    private async Task<HttpClient> Sesion(string usuario, string clave)
    {
        var cliente = factory.CreateClient();
        var respuesta = await Json(await cliente.PostAsJsonAsync("/api/auth/login", new { username = usuario, password = clave }), HttpStatusCode.OK);
        var token = respuesta.TryGetProperty("accessToken", out var valor) || respuesta.TryGetProperty("token", out valor)
            ? valor.GetString()
            : throw new InvalidOperationException("El inicio de sesión no devolvió token.");
        cliente.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return cliente;
    }

    private static async Task<JsonElement> Json(HttpResponseMessage respuesta, HttpStatusCode esperado)
    {
        var cuerpo = await respuesta.Content.ReadAsStringAsync();
        Assert.True(respuesta.StatusCode == esperado, $"{(int)respuesta.StatusCode}: {cuerpo}");
        using var documento = JsonDocument.Parse(cuerpo);
        return documento.RootElement.Clone();
    }
}
