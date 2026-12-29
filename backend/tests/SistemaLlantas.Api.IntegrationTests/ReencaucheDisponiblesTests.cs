using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;
using SistemaLlantas.Infrastructure.Services;

namespace SistemaLlantas.Api.IntegrationTests;

public sealed class ReencaucheDisponiblesTests(TestApplicationFactory factory) : IClassFixture<TestApplicationFactory>
{
    private sealed record Sesion(string AccessToken);

    [Fact]
    public async Task AsignaProveedorSoloAntesDeEnviarYDelMismoServicio()
    {
        var client = factory.CreateClient();
        var login = await client.PostAsJsonAsync("/api/auth/login", new { username = "administrador", password = "admin123" });
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (await login.Content.ReadFromJsonAsync<Sesion>())!.AccessToken);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var llanta = await db.Llantas.AsNoTracking().FirstAsync();
        var sufijo = Guid.NewGuid().ToString("N")[..6];
        var reencauchador = new ProveedorServicio { Codigo = "RE-" + sufijo, Nombre = "Reencauchador QA " + sufijo, Tipo = "Reencauche" };
        var reparador = new ProveedorServicio { Codigo = "RP-" + sufijo, Nombre = "Reparador QA " + sufijo, Tipo = "Reparacion" };
        OrdenServicioLlanta Orden(string estado) => new() { Tipo = TipoServicioLlanta.Reencauche, Estado = estado, LlantaId = llanta.Id, CentroOrigenId = llanta.CentroId, Motivo = "QA", Solicitante = "qa" };
        var pendiente = Orden("PENDIENTE_APROBACION");
        var enviada = Orden("ENVIADA");
        db.AddRange(reencauchador, reparador, pendiente, enviada);
        await db.SaveChangesAsync();
        Task<HttpResponseMessage> Asignar(Guid orden, Guid proveedor) => client.PutAsJsonAsync($"/api/servicios-llanta/{orden}/proveedor", new { proveedorId = proveedor });

        Assert.Equal(HttpStatusCode.Conflict, (await Asignar(enviada.Id, reencauchador.Id)).StatusCode);
        Assert.False((await Asignar(pendiente.Id, reparador.Id)).IsSuccessStatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Asignar(pendiente.Id, reencauchador.Id)).StatusCode);
        Assert.Equal(reencauchador.Id, (await db.OrdenesServicioLlanta.AsNoTracking().SingleAsync(x => x.Id == pendiente.Id)).ProveedorId);
    }

    [Fact]
    public async Task LaRechazadaVuelveAInventarioYQuedaPorEvaluarDisposicion()
    {
        var client = factory.CreateClient();
        var login = await client.PostAsJsonAsync("/api/auth/login", new { username = "administrador", password = "admin123" });
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (await login.Content.ReadFromJsonAsync<Sesion>())!.AccessToken);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var llanta = await SistemaLlantas.Infrastructure.Services.ElegibilidadReencauche.Consulta(db).AsNoTracking().Where(x => !db.AsignacionesLlantaPosicion.Any(a => a.LlantaId == x.Id && a.EsActiva)).FirstAsync();
        var orden = new OrdenServicioLlanta { Tipo = TipoServicioLlanta.Reencauche, Estado = "RECIBIDA", LlantaId = llanta.Id, CentroOrigenId = llanta.CentroId, Motivo = "QA", Solicitante = "qa", FechaEnvio = DateTimeOffset.UtcNow, FechaRecepcion = DateTimeOffset.UtcNow };
        db.Add(orden);
        await db.SaveChangesAsync();

        var sinMotivo = await client.PostAsJsonAsync($"/api/servicios-llanta/{orden.Id}/cerrar", new { aceptada = false, observaciones = "" });
        Assert.False(sinMotivo.IsSuccessStatusCode);
        var respuesta = await client.PostAsJsonAsync($"/api/servicios-llanta/{orden.Id}/cerrar", new { aceptada = false, observaciones = "Casco dañado" });
        Assert.True(respuesta.IsSuccessStatusCode, await respuesta.Content.ReadAsStringAsync());

        var ordenes = await db.OrdenesServicioLlanta.AsNoTracking().Where(x => x.LlantaId == llanta.Id).ToListAsync();
        Assert.Equal("RECHAZADA", ordenes.Single(x => x.Id == orden.Id).Estado);
        var disposicion = ordenes.Single(x => x.Tipo == TipoServicioLlanta.DisposicionFinal && x.OrigenEntidadId == orden.Id);
        Assert.Equal("PENDIENTE_EVALUACION_TECNICA", disposicion.Estado);
    }

    [Fact]
    public async Task EnviaPorCentroYElEnvioSeCierraCuandoLlegaLaUltima()
    {
        var client = factory.CreateClient();
        var login = await client.PostAsJsonAsync("/api/auth/login", new { username = "administrador", password = "admin123" });
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (await login.Content.ReadFromJsonAsync<Sesion>())!.AccessToken);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var disponibles = await SistemaLlantas.Infrastructure.Services.ElegibilidadReencauche.Consulta(db).AsNoTracking().Where(x => !db.AsignacionesLlantaPosicion.Any(a => a.LlantaId == x.Id && a.EsActiva)).ToListAsync();
        var grupo = disponibles.GroupBy(x => x.CentroId).First(x => x.Count() >= 2).Take(2).ToList();
        var proveedor = new ProveedorServicio { Codigo = "EN-" + Guid.NewGuid().ToString("N")[..6], Nombre = "Envios QA " + Guid.NewGuid().ToString("N")[..6], Tipo = "Reencauche" };
        var ordenes = grupo.Select(t => new OrdenServicioLlanta { Tipo = TipoServicioLlanta.Reencauche, Estado = "APROBADA", LlantaId = t.Id, CentroOrigenId = t.CentroId, Motivo = "QA", Solicitante = "qa", Elegible = true }).ToList();
        db.Add(proveedor); db.AddRange(ordenes);
        await db.SaveChangesAsync();

        var envio = await client.PostAsJsonAsync("/api/servicios-llanta/reencauche/envios", new { ordenIds = ordenes.Select(x => x.Id), centroOrigenId = grupo[0].CentroId, proveedorId = proveedor.Id, fechaSalida = DateTimeOffset.UtcNow, remision = "R-77", transportador = "Transportes QA", idempotencyKey = Guid.NewGuid().ToString() });
        Assert.True(envio.IsSuccessStatusCode, await envio.Content.ReadAsStringAsync());

        async Task<string> Estado() => (await db.LotesEnvioReparacion.AsNoTracking().SingleAsync(l => l.Ordenes.Any(o => o.Id == ordenes[0].Id))).Estado;
        async Task Recibir(Guid id)
        {
            Assert.True((await client.PostAsJsonAsync($"/api/servicios-llanta/{id}/recibir", new { })).IsSuccessStatusCode);
            var cierre = await client.PostAsJsonAsync($"/api/servicios-llanta/{id}/cerrar", new { aceptada = true });
            Assert.True(cierre.IsSuccessStatusCode, await cierre.Content.ReadAsStringAsync());
        }
        await Recibir(ordenes[0].Id);
        Assert.Equal("RECEPCION_PARCIAL", await Estado());
        await Recibir(ordenes[1].Id);
        Assert.Equal("CERRADO", await Estado());
        var reparaciones = await client.GetStringAsync("/api/servicios-llanta/reparaciones/lotes");
        Assert.DoesNotContain("REE-", reparaciones);
        Assert.Contains("R-77", await client.GetStringAsync("/api/servicios-llanta/reencauche/envios"));
    }

    [Theory]
    [InlineData(TipoServicioLlanta.Reencauche, "Reencauche", "Desmontar para reencauche")]
    [InlineData(TipoServicioLlanta.DisposicionFinal, "Disposicion", "Desmontar para disposici")]
    public async Task AprobadaSobreLlantaMontadaQuedaPendienteDeDesmontar(TipoServicioLlanta tipo, string destino, string texto)
    {
        var client = factory.CreateClient();
        var login = await client.PostAsJsonAsync("/api/auth/login", new { username = "administrador", password = "admin123" });
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (await login.Content.ReadFromJsonAsync<Sesion>())!.AccessToken);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var montaje = await db.AsignacionesLlantaPosicion.AsNoTracking().Include(x => x.Llanta)
            .FirstAsync(x => x.Activo && x.EsActiva && !db.OrdenesServicioLlanta.Any(o => o.LlantaId == x.LlantaId));
        Assert.Contains(montaje.LlantaId, await ElegibilidadReencauche.Consulta(db).Select(x => x.Id).ToListAsync());
        var orden = new OrdenServicioLlanta { Tipo = tipo, Resultado = tipo == TipoServicioLlanta.DisposicionFinal ? "DISPOSICION" : null, Estado = tipo == TipoServicioLlanta.DisposicionFinal ? "PENDIENTE_APROBACION_FINAL" : "PENDIENTE_APROBACION", Aprobador = tipo == TipoServicioLlanta.DisposicionFinal ? "primer-aprobador" : null, LlantaId = montaje.LlantaId, CentroOrigenId = montaje.Llanta.CentroId, Motivo = "QA", Solicitante = "qa", UsuarioOpciona = "qa", Elegible = true };
        db.Add(orden);
        await db.SaveChangesAsync();
        async Task<bool> Pendiente() => (await client.GetStringAsync("/api/programacion/necesidades")).Contains(orden.Id.ToString());
        Assert.False(await Pendiente());

        if (tipo == TipoServicioLlanta.DisposicionFinal)
        {
            db.EvidenciasFlujo.Add(new() { OrdenServicioLlantaId = orden.Id, NombreArchivo = "calor.jpg", MimeType = "image/jpeg", Ubicacion = "qa", Hash = "qa" });
            await db.SaveChangesAsync();
        }
        var aprobacion = await client.PostAsJsonAsync($"/api/servicios-llanta/{orden.Id}/aprobar", new { });
        Assert.True(aprobacion.IsSuccessStatusCode, await aprobacion.Content.ReadAsStringAsync());

        Assert.True(await Pendiente());
        var necesidades = await client.GetStringAsync("/api/programacion/necesidades");
        Assert.Contains(texto, System.Text.RegularExpressions.Regex.Unescape(necesidades));

        // Programar el cambio retirando esa llanta a Reencauche quita el pendiente.
        var posicion = await db.PosicionesVehiculo.AsNoTracking().Include(x => x.EjeVehiculo).ThenInclude(x => x.Vehiculo).SingleAsync(x => x.Id == montaje.PosicionVehiculoId);
        var centro = posicion.EjeVehiculo.Vehiculo.CentroId;
        var tecnico = await db.UsuariosSistema.AsNoTracking().FirstAsync(x => x.Activo && x.Rol.Codigo == "TECNICO" && x.Centros.Any(c => c.Activo && c.CentroId == centro));
        var entrante = await LlantasDisponibles.Consulta(db).FirstAsync(x => x.CentroId == centro);
        var programacion = await client.PostAsJsonAsync("/api/programacion", new
        {
            tipo = "Montaje", fin = DateTimeOffset.UtcNow.AddDays(2), centroId = centro, vehiculoId = posicion.EjeVehiculo.VehiculoId, tecnicoUsuarioId = tecnico.Id,
            prioridad = "Media", origen = "SOLICITUD", origenEntidadId = orden.Id, motivo = texto, idempotencyKey = Guid.NewGuid().ToString(),
            asignaciones = new[] { new { posicionId = posicion.Id, llantaId = entrante.Id, llantaActualId = montaje.LlantaId, destinoRetirada = destino } }
        });
        Assert.True(programacion.IsSuccessStatusCode, await programacion.Content.ReadAsStringAsync());
        Assert.False(await Pendiente());

        // Al ejecutar el cambio no nace una segunda orden: la aprobada queda lista para enviar.
        await using var otro = factory.Services.CreateAsyncScope();
        var datos = otro.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var solicitudes = await datos.SolicitudesOperacion.Where(x => x.LlantaDesplazadaId == montaje.LlantaId).ToListAsync();
        var km = (await datos.Vehiculos.AsNoTracking().SingleAsync(x => x.Id == posicion.EjeVehiculo.VehiculoId)).Kilometraje.GetValueOrDefault() + 1000000;
        await datos.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            await using var tx = await datos.Database.BeginTransactionAsync();
            await new OperacionService(datos).EjecutarReemplazosAsync(solicitudes, km, "qa", new(true, []), default);
            await tx.CommitAsync();
        });
        var ordenes = await datos.OrdenesServicioLlanta.AsNoTracking().Where(x => x.LlantaId == montaje.LlantaId).ToListAsync();
        Assert.Equal("APROBADA", Assert.Single(ordenes).Estado);
        Assert.False(await datos.AsignacionesLlantaPosicion.AnyAsync(x => x.LlantaId == montaje.LlantaId && x.EsActiva));
    }

    [Fact]
    public async Task OfreceDisponiblesRetiradasYMontadasSinOrden()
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

        Assert.Equal(new[] { libre.Id, sinOrden.Id }.Order(), ids.Order()); // la montada de esta prueba solo tiene LlantaActualId, sin asignación
    }
}
