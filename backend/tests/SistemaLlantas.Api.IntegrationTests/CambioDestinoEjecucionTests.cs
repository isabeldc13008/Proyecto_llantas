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

/// <summary>F56: el técnico puede cambiar el destino de la llanta retirada al ejecutar, indicando el motivo.</summary>
public sealed class CambioDestinoEjecucionTests(TestApplicationFactory factory) : IClassFixture<TestApplicationFactory>
{
    private sealed record Escenario(Guid CentroId, Guid TecnicoId, Guid VehiculoId, Guid PosicionId, Guid LibreId, Guid NuevaId, Guid SalienteId);
    private sealed record Trabajo(string Url, Guid SolicitudId, string RowVersion);

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task CambiaElDestinoConMotivoYConservaLaTrazabilidad(bool programado)
    {
        var e = await Preparar();
        var tecnico = await Sesion("tecnico-pruebas", "Pruebas-Locales-2026!");
        var trabajo = await CrearTrabajo(programado, e, tecnico, "Inventario");

        await Json(await Ejecutar(tecnico, trabajo, new { tipo = "Reparacion" }, "  Pinchazo detectado al desmontar  "), HttpStatusCode.OK);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var s = await db.SolicitudesOperacion.SingleAsync(x => x.Id == trabajo.SolicitudId);
        Assert.Equal("Reparacion", s.DestinoDesplazada);
        Assert.Contains("Inventario", s.DestinoSolicitadoJson);
        var cambio = Assert.Single(JsonSerializer.Deserialize<List<RevisionMontaje>>(s.HistorialRevisionJson!)!, h => h.Accion == "CAMBIO_DESTINO_EJECUCION");
        Assert.Equal("tecnico-pruebas", cambio.Usuario);
        Assert.Equal("Pinchazo detectado al desmontar", cambio.Motivo);
        Assert.True(cambio.Fecha > DateTimeOffset.UtcNow.AddMinutes(-5));
        Assert.Contains("Inventario", cambio.Anterior);
        Assert.Contains("Reparacion", cambio.Nuevo);
        Assert.Contains("(antes Inventario)", cambio.Detalle);
        Assert.Equal(1, await db.OrdenesServicioLlanta.CountAsync(o => o.LlantaId == e.SalienteId));
        Assert.Contains("Reparacion", (await db.Llantas.SingleAsync(t => t.Id == e.SalienteId)).UbicacionActual);
        var detalle = await db.MovimientosDetalle.Include(d => d.Movimiento).SingleAsync(d => d.MovimientoId == s.MovimientoEjecutadoId && d.LlantaId == e.SalienteId);
        Assert.StartsWith("Reparación · cambiado en ejecución", detalle.DestinoDescripcion);
        Assert.Contains("Pinchazo", detalle.Movimiento.Observaciones);
        Assert.Contains("Pinchazo", (await db.OrdenesServicioLlanta.SingleAsync(o => o.LlantaId == e.SalienteId)).Observaciones);
        Assert.Contains("cambiado en ejecución", await Intervenciones(e.SalienteId));

        // El historial de movimientos del vehículo muestra el destino nuevo y el motivo.
        var vehiculo = await Json(await tecnico.GetAsync($"/api/operaciones/vehiculos/{e.VehiculoId}"), HttpStatusCode.OK);
        Assert.Contains("Pinchazo", vehiculo.GetProperty("movimientos").GetRawText());
    }

    [Theory]
    [InlineData(true, null)]
    [InlineData(true, "   ")]
    [InlineData(false, null)]
    [InlineData(false, "largo")]
    public async Task RechazaElCambioSinMotivoValido(bool programado, string? motivo)
    {
        var e = await Preparar();
        var tecnico = await Sesion("tecnico-pruebas", "Pruebas-Locales-2026!");
        var trabajo = await CrearTrabajo(programado, e, tecnico, "Inventario");

        var respuesta = await Ejecutar(tecnico, trabajo, new { tipo = "Reparacion" }, motivo == "largo" ? new string('x', 201) : motivo);

        Assert.Equal(HttpStatusCode.BadRequest, respuesta.StatusCode);
        Assert.Contains("motivo del cambio de destino", await respuesta.Content.ReadAsStringAsync());
        await SinMovimiento(e, trabajo);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ElMismoDestinoNoExigeMotivo(bool programado)
    {
        var e = await Preparar();
        var tecnico = await Sesion("tecnico-pruebas", "Pruebas-Locales-2026!");
        var trabajo = await CrearTrabajo(programado, e, tecnico, "Reparacion");

        await Json(await Ejecutar(tecnico, trabajo, new { tipo = "Reparacion" }, null), HttpStatusCode.OK);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var s = await db.SolicitudesOperacion.SingleAsync(x => x.Id == trabajo.SolicitudId);
        Assert.DoesNotContain("CAMBIO_DESTINO_EJECUCION", s.HistorialRevisionJson);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task CambiaAOtraPosicionLibre(bool programado)
    {
        var e = await Preparar();
        var tecnico = await Sesion("tecnico-pruebas", "Pruebas-Locales-2026!");
        var trabajo = await CrearTrabajo(programado, e, tecnico, "Inventario");

        await Json(await Ejecutar(tecnico, trabajo, new { tipo = "Posicion", posicionId = e.LibreId }, "Sirve como repuesto"), HttpStatusCode.OK);

        var vehiculo = await Json(await tecnico.GetAsync($"/api/operaciones/vehiculos/{e.VehiculoId}"), HttpStatusCode.OK);
        Assert.Contains("Sirve como repuesto", vehiculo.GetProperty("movimientos").GetRawText());
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        Assert.Equal(e.SalienteId, (await db.PosicionesVehiculo.SingleAsync(p => p.Id == e.LibreId)).LlantaActualId);
        Assert.Contains("Sirve como repuesto", await Intervenciones(e.SalienteId));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task RechazaVersionAntiguaDestinoOcupadoYSegundaEjecucion(bool programado)
    {
        var e = await Preparar();
        var tecnico = await Sesion("tecnico-pruebas", "Pruebas-Locales-2026!");
        var trabajo = await CrearTrabajo(programado, e, tecnico, "Inventario");
        var antigua = trabajo with { RowVersion = Convert.ToBase64String(new byte[8] { 9, 9, 9, 9, 9, 9, 9, 9 }) };

        Assert.Equal(HttpStatusCode.Conflict, (await Ejecutar(tecnico, antigua, new { tipo = "Reparacion" }, "Motivo")).StatusCode);
        // La posición que recibe la entrante no puede ser el destino de la retirada.
        Assert.Equal(HttpStatusCode.BadRequest, (await Ejecutar(tecnico, trabajo, new { tipo = "Posicion", posicionId = e.PosicionId }, "Motivo")).StatusCode);
        await SinMovimiento(e, trabajo);

        await Json(await Ejecutar(tecnico, trabajo, new { tipo = "Reparacion" }, "Motivo"), HttpStatusCode.OK);
        Assert.Equal(HttpStatusCode.Conflict, (await Ejecutar(tecnico, trabajo, new { tipo = "Inventario" }, "Otro motivo")).StatusCode);
    }

    [Fact]
    public async Task DosPosicionesPuedenIntercambiarElUsoDeUnaPosicionLibre()
    {
        var e = await Preparar();
        var tecnico = await Sesion("tecnico-pruebas", "Pruebas-Locales-2026!");
        Guid segundaPosicion, segundaNueva, segundaSaliente;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
            var muestra = await db.Llantas.SingleAsync(t => t.Id == e.NuevaId);
            var sufijo = Guid.NewGuid().ToString("N")[..8];
            var eje = await db.PosicionesVehiculo.Where(p => p.Id == e.PosicionId).Select(p => p.EjeVehiculoId).SingleAsync();
            var posicion = new PosicionVehiculo { EjeVehiculoId = eje, Codigo = "P3", Lado = "Derecha", Orden = 3 };
            Llanta Copia(string prefijo) => new(prefijo + sufijo, "SER" + prefijo + sufijo)
            {
                CentroId = muestra.CentroId, MarcaId = muestra.MarcaId, ReferenciaId = muestra.ReferenciaId, DimensionId = muestra.DimensionId,
                TipoLlantaId = muestra.TipoLlantaId, EstadoLlantaId = muestra.EstadoLlantaId, ProfundidadInicial = 12, UbicacionActual = "Inventario"
            };
            var nueva = Copia("DN");
            var saliente = Copia("DS");
            db.PosicionesVehiculo.Add(posicion);
            db.Llantas.AddRange(nueva, saliente);
            await db.SaveChangesAsync();
            await scope.ServiceProvider.GetRequiredService<IOperacionService>().MoverAsync(
                new() { LlantaId = saliente.Id, PosicionDestinoId = posicion.Id, TipoDestino = "Posicion", Motivo = "Preparar prueba", KilometrajeVehiculo = 0 },
                "tecnico-pruebas", new(false, [e.CentroId]), default);
            (segundaPosicion, segundaNueva, segundaSaliente) = (posicion.Id, nueva.Id, saliente.Id);
        }
        await Json(await tecnico.PostAsJsonAsync("/api/operaciones/solicitudes", new
        {
            tipo = "Cambio de juego", vehiculoId = e.VehiculoId, motivo = "Dos posiciones", kilometrajeVehiculo = 0,
            asignaciones = new object[]
            {
                new { posicionId = e.PosicionId, llantaId = e.NuevaId, llantaActualId = e.SalienteId, destinoRetirada = "Posicion", posicionRetiradaId = e.LibreId },
                new { posicionId = segundaPosicion, llantaId = segundaNueva, llantaActualId = segundaSaliente, destinoRetirada = "Inventario" }
            }
        }), HttpStatusCode.Created);
        foreach (var fila in (await Filas()).Filas)
            await AprobadaSinEjecutar(fila.GetProperty("id").GetGuid());
        var (id, aprobadas) = await Filas();
        object Fila(Guid llanta, object destino)
        {
            var f = aprobadas.Single(x => x.GetProperty("llantaId").GetGuid() == llanta);
            return new { id = f.GetProperty("id").GetGuid(), rowVersion = f.GetProperty("rowVersion").GetString(), destino, motivoDestino = "Se intercambia el repuesto" };
        }

        await Json(await tecnico.PostAsJsonAsync($"/api/operaciones/trabajos-montaje/{id}/ejecutar", new
        {
            kilometraje = 0,
            posiciones = new[] { Fila(e.NuevaId, new { tipo = "Inventario" }), Fila(segundaNueva, new { tipo = "Posicion", posicionId = e.LibreId }) }
        }), HttpStatusCode.OK);

        using var final = factory.Services.CreateScope();
        Assert.Equal(segundaSaliente, (await final.ServiceProvider.GetRequiredService<LlantasDbContext>().PosicionesVehiculo.SingleAsync(p => p.Id == e.LibreId)).LlantaActualId);

        async Task<(Guid Id, List<JsonElement> Filas)> Filas()
        {
            var trabajos = await Json(await tecnico.GetAsync("/api/operaciones/trabajos-montaje"), HttpStatusCode.OK);
            var trabajo = Assert.Single(trabajos.EnumerateArray(), t => t.GetProperty("posiciones").EnumerateArray().Any(p => p.GetProperty("llantaId").GetGuid() == e.NuevaId));
            return (trabajo.GetProperty("id").GetGuid(), trabajo.GetProperty("posiciones").EnumerateArray().ToList());
        }
    }

    /// <summary>Solicitud no programada aprobada antes de que aprobar aplicara el cambio.</summary>
    private async Task AprobadaSinEjecutar(Guid solicitudId)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        (await db.SolicitudesOperacion.SingleAsync(x => x.Id == solicitudId)).Estado = EstadoSolicitudOperacion.APROBADO;
        await db.SaveChangesAsync();
    }

    private async Task<string> Intervenciones(Guid llantaId)
    {
        var admin = await Sesion("administrador", "admin123");
        return (await Json(await admin.GetAsync($"/api/analitica/llantas/{llantaId}/intervenciones"), HttpStatusCode.OK)).GetProperty("items").ToString().Replace("\\u00F3", "ó");
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task NoPermiteTrasladarAUnCentroFueraDelAlcance(bool programado)
    {
        var e = await Preparar();
        var tecnico = await Sesion("tecnico-pruebas", "Pruebas-Locales-2026!");
        var trabajo = await CrearTrabajo(programado, e, tecnico, "Inventario");

        var respuesta = await Ejecutar(tecnico, trabajo, new { tipo = "Traslado", centroId = Guid.NewGuid() }, "Enviar a otra sede");

        Assert.Equal(HttpStatusCode.BadRequest, respuesta.StatusCode);
        await SinMovimiento(e, trabajo);
    }

    private async Task SinMovimiento(Escenario e, Trabajo trabajo)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var s = await db.SolicitudesOperacion.SingleAsync(x => x.Id == trabajo.SolicitudId);
        Assert.Equal(EstadoSolicitudOperacion.APROBADO, s.Estado);
        Assert.Equal("Inventario", s.DestinoDesplazada);
        Assert.Equal(e.SalienteId, (await db.PosicionesVehiculo.SingleAsync(p => p.Id == e.PosicionId)).LlantaActualId);
    }

    private static Task<HttpResponseMessage> Ejecutar(HttpClient tecnico, Trabajo t, object destino, string? motivo) =>
        tecnico.PostAsJsonAsync(t.Url, new { kilometraje = 0, posiciones = new[] { new { id = t.SolicitudId, rowVersion = t.RowVersion, destino, motivoDestino = motivo } } });

    private async Task<Trabajo> CrearTrabajo(bool programado, Escenario e, HttpClient tecnico, string destino)
    {
        var admin = await Sesion("administrador", "admin123");
        var asignaciones = new[] { new { posicionId = e.PosicionId, llantaId = e.NuevaId, llantaActualId = (Guid?)e.SalienteId, destinoRetirada = destino } };
        if (programado)
        {
            var plan = await Json(await admin.PostAsJsonAsync("/api/programacion", new
            {
                tipo = "Reemplazar llanta", fin = DateTimeOffset.UtcNow.AddDays(3), centroId = e.CentroId, vehiculoId = e.VehiculoId,
                tecnicoUsuarioId = e.TecnicoId, prioridad = "Media", motivo = "Reemplazo programado", asignaciones
            }), HttpStatusCode.Created);
            var url = $"/api/actividades/{plan.GetProperty("id").GetGuid()}/montaje";
            var fila = Assert.Single((await Json(await tecnico.GetAsync(url), HttpStatusCode.OK)).GetProperty("asignaciones").EnumerateArray());
            return new(url, fila.GetProperty("solicitudId").GetGuid(), fila.GetProperty("rowVersion").GetString()!);
        }

        await Json(await tecnico.PostAsJsonAsync("/api/operaciones/solicitudes", new
        {
            tipo = "Reemplazar llanta", vehiculoId = e.VehiculoId, asignaciones, motivo = "Reemplazo no programado", kilometrajeVehiculo = 0
        }), HttpStatusCode.Created);
        var (_, pendiente) = await DelTecnico();
        await AprobadaSinEjecutar(pendiente.GetProperty("id").GetGuid());
        var (id, aprobada) = await DelTecnico();
        return new($"/api/operaciones/trabajos-montaje/{id}/ejecutar", aprobada.GetProperty("id").GetGuid(), aprobada.GetProperty("rowVersion").GetString()!);

        async Task<(Guid, JsonElement)> DelTecnico()
        {
            var trabajos = await Json(await tecnico.GetAsync("/api/operaciones/trabajos-montaje"), HttpStatusCode.OK);
            var trabajo = Assert.Single(trabajos.EnumerateArray(), t => t.GetProperty("posiciones")[0].GetProperty("llantaId").GetGuid() == e.NuevaId);
            return (trabajo.GetProperty("id").GetGuid(), trabajo.GetProperty("posiciones")[0]);
        }
    }

    private async Task<Escenario> Preparar()
    {
        _ = factory.CreateClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var tecnico = await db.UsuariosSistema.Include(t => t.Centros).SingleAsync(t => t.Username == "tecnico-pruebas");
        var centro = tecnico.Centros.First().CentroId;
        var muestra = await db.Llantas.FirstAsync();
        var disponible = await db.EstadosLlanta.FirstAsync(s => s.Codigo == "DIS" || s.Codigo == "DISPONIBLE");
        var sufijo = Guid.NewGuid().ToString("N")[..8];

        var vehiculo = new Vehiculo { CentroId = centro, NumeroInterno = "CD-" + sufijo, Placa = "C" + sufijo, Tipo = "Trailer" };
        var eje = new EjeVehiculo { Numero = 1, Orden = 1, Nombre = "Eje", TipoEje = "Libre" };
        var posicion = new PosicionVehiculo { Codigo = "P1", Lado = "Izquierda", Orden = 1 };
        var libre = new PosicionVehiculo { Codigo = "P2", Lado = "Derecha", Orden = 2 };
        eje.Posiciones.Add(posicion);
        eje.Posiciones.Add(libre);
        vehiculo.Ejes.Add(eje);
        db.Vehiculos.Add(vehiculo);

        Llanta Nueva(string prefijo) => new(prefijo + sufijo, "SER" + prefijo + sufijo)
        {
            CentroId = centro, MarcaId = muestra.MarcaId, ReferenciaId = muestra.ReferenciaId, DimensionId = muestra.DimensionId,
            TipoLlantaId = muestra.TipoLlantaId, EstadoLlantaId = disponible.Id, ProfundidadInicial = 12, UbicacionActual = "Inventario"
        };
        var nueva = Nueva("CN");
        var saliente = Nueva("CS");
        db.Llantas.AddRange(nueva, saliente);
        await db.SaveChangesAsync();
        await scope.ServiceProvider.GetRequiredService<IOperacionService>().MoverAsync(
            new() { LlantaId = saliente.Id, PosicionDestinoId = posicion.Id, TipoDestino = "Posicion", Motivo = "Preparar prueba", KilometrajeVehiculo = 0 },
            tecnico.Username, new(false, [centro]), default);

        return new(centro, tecnico.Id, vehiculo.Id, posicion.Id, libre.Id, nueva.Id, saliente.Id);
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
