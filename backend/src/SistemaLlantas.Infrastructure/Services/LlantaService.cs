using Microsoft.EntityFrameworkCore;
using SistemaLlantas.Application.Common;
using SistemaLlantas.Application.Llantas;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Infrastructure.Services;

public sealed class LlantaService(LlantasDbContext db) : ILlantaService
{
    public async Task<Pagina<LlantaResumenDto>> ConsultarAsync(ConsultaPaginada c, AlcanceCentros alcance, CancellationToken ct)
    {
        var q = Filtrar(c, alcance);
        var total = await q.CountAsync(ct);
        var items = await Ordenar(q,c).Skip((c.Pagina - 1) * c.Tamano).Take(c.Tamano).Select(Map()).ToListAsync(ct);
        items=await ConKilometrajeActivo(items,ct);
        items=await ConCompromiso(items,ct);
        return new(items, c.Pagina, c.Tamano, total);
    }
    public async Task<LlantaMetricasDto> MetricasAsync(ConsultaPaginada c,AlcanceCentros alcance,CancellationToken ct)
    {
        var q=Filtrar(c,alcance);var total=await q.CountAsync(ct);
        var mounted=await q.CountAsync(x=>db.AsignacionesLlantaPosicion.Any(a=>a.LlantaId==x.Id&&a.Activo&&a.EsActiva),ct);
        var disponibles=LlantasDisponibles.Consulta(db).Select(d=>d.Id);var available=await q.CountAsync(x=>disponibles.Contains(x.Id),ct);
        var repair=await q.CountAsync(x=>x.EstadoLlanta.Codigo.Contains("REPAR"),ct);var retread=await q.CountAsync(x=>x.EstadoLlanta.Codigo.Contains("REENCAUCH"),ct);
        var attention=await q.CountAsync(x=>db.AlertasInspeccion.Any(a=>a.LlantaId==x.Id&&a.Activo&&(a.Estado==EstadoAlerta.ABIERTA||a.Estado==EstadoAlerta.EN_PROCESO))||db.OrdenesServicioLlanta.Any(o=>o.LlantaId==x.Id&&o.Activo&&o.Estado!="CERRADA"&&o.Estado!="DISPOSICION_FINAL"&&o.Estado!="RETORNADA_INVENTARIO"),ct);
        return new(total,mounted,available,repair,retread,attention);
    }

    public async Task<IReadOnlyList<LlantaResumenDto>> ExportarAsync(ConsultaPaginada c, AlcanceCentros alcance, CancellationToken ct) =>
        await ConKilometrajeActivo(await Ordenar(Filtrar(c,alcance),c).Take(50_000).Select(Map()).ToListAsync(ct),ct);

    public async Task<LlantaResumenDto?> ObtenerAsync(Guid id, AlcanceCentros alcance, CancellationToken ct)
    {
        var item=await db.Llantas.AsNoTracking().Where(x => x.Id == id && (alcance.VerTodos || alcance.CentroIds.Contains(x.CentroId))).Select(Map()).SingleOrDefaultAsync(ct);
        return item is null?null:(await ConCompromiso(await ConKilometrajeActivo([item],ct),ct))[0];
    }

    public Task<LlantaResumenDto> CrearAsync(GuardarLlantaDto dto, string usuario, AlcanceCentros alcance, CancellationToken ct)
    {
        if (dto.TipoLlantaId == Guid.Empty) throw new ValidacionException("La aplicación es obligatoria.");
        return CrearInternaAsync(dto, dto.TipoLlantaId, null, 0, usuario, alcance, ct);
    }

    // Only physical correction may create an unidentified type; normal create/update contracts stay required.
    public Task<LlantaResumenDto> CrearEncontradaAsync(GuardarLlantaDto dto, Guid? marcaReencaucheId, int numeroReencauches, string usuario, AlcanceCentros alcance, CancellationToken ct)
        => CrearInternaAsync(dto, dto.TipoLlantaId == Guid.Empty ? null : dto.TipoLlantaId, marcaReencaucheId, numeroReencauches, usuario, alcance, ct);

    private async Task<LlantaResumenDto> CrearInternaAsync(GuardarLlantaDto dto, Guid? tipoId, Guid? marcaReencaucheId, int numeroReencauches, string usuario, AlcanceCentros alcance, CancellationToken ct)
    {
        if (!alcance.Autoriza(dto.CentroId)) throw new UnauthorizedAccessException("El centro no está autorizado para el usuario.");
        await ValidarAsync(dto, null, true, ct);
        if (numeroReencauches < 0 || (numeroReencauches > 0 && (!marcaReencaucheId.HasValue
            || !await db.Marcas.AnyAsync(m => m.Id == marcaReencaucheId && m.Activo, ct))))
            throw new ValidacionException("La llanta reencauchada requiere marca activa y vida válida.");
        var e = new Llanta("PENDIENTE", dto.Serial) { MarcaId = dto.MarcaId, ReferenciaId = dto.ReferenciaId, DimensionId = dto.DimensionId,
            TipoLlantaId = tipoId, MarcaReencaucheId = numeroReencauches > 0 ? marcaReencaucheId : null, NumeroReencauches = numeroReencauches,
            EstadoLlantaId = dto.EstadoLlantaId, CentroId = dto.CentroId, UbicacionActual = "Inventario",
            FechaCompra = dto.FechaCompra, Costo = dto.Costo, ProfundidadInicial = dto.ProfundidadInicial,
            Observaciones = dto.Observaciones?.Trim(), UsuarioCreacion = usuario };
        db.Llantas.Add(e);
        if (await EsMontadaAsync(dto.EstadoLlantaId, ct)) await RegistrarMontajeInicialAsync(e, dto, usuario, ct);
        // Un solo guardado: llanta, movimiento, asignación y posición quedan en la misma transacción.
        await db.SaveChangesAsync(ct); return (await ObtenerAsync(e.Id, alcance, ct))!;
    }

    public async Task<LlantaResumenDto?> ActualizarAsync(Guid id, GuardarLlantaDto dto, string usuario, AlcanceCentros alcance, CancellationToken ct)
    {
        if (dto.TipoLlantaId == Guid.Empty) throw new ValidacionException("La aplicación es obligatoria.");
        if (!alcance.Autoriza(dto.CentroId)) throw new UnauthorizedAccessException("El centro no está autorizado para el usuario.");
        var e = await db.Llantas.SingleOrDefaultAsync(x => x.Id == id && (alcance.VerTodos || alcance.CentroIds.Contains(x.CentroId)), ct); if (e is null) return null;
        if(e.CentroId!=dto.CentroId) throw new ConflictoException("El centro de una llanta no se edita directamente. Use el comando transaccional de traslado.");
        if (!string.IsNullOrWhiteSpace(dto.RowVersion)) db.Entry(e).Property(x => x.RowVersion).OriginalValue = Convert.FromBase64String(dto.RowVersion);
        if (e.EstadoLlantaId != dto.EstadoLlantaId && (await EsMontadaAsync(e.EstadoLlantaId, ct) || await EsMontadaAsync(dto.EstadoLlantaId, ct)))
            throw new ConflictoException("El montaje y desmontaje de una llanta se hacen desde Montajes, no al editarla.");
        if (e.EstadoLlantaId != dto.EstadoLlantaId) await ValidarCambioEstadoDirectoAsync(e.Id, e.EstadoLlantaId, dto.EstadoLlantaId, ct);
        await ValidarAsync(dto, id, e.ReferenciaId != dto.ReferenciaId || e.TipoLlantaId != dto.TipoLlantaId, ct); e.CambiarIdentificacion(e.Codigo, dto.Serial); e.MarcaId = dto.MarcaId; e.ReferenciaId = dto.ReferenciaId;
        e.DimensionId = dto.DimensionId; e.TipoLlantaId = dto.TipoLlantaId; e.EstadoLlantaId = dto.EstadoLlantaId; e.CentroId = dto.CentroId;
        if (!string.IsNullOrWhiteSpace(dto.UbicacionActual)) e.UbicacionActual = dto.UbicacionActual.Trim(); e.FechaCompra = dto.FechaCompra; e.Costo = dto.Costo; e.ProfundidadInicial = dto.ProfundidadInicial;
        e.FechaIngreso = dto.FechaIngreso ?? e.FechaIngreso; e.Observaciones = dto.Observaciones?.Trim(); e.FechaModificacion = DateTimeOffset.UtcNow; e.UsuarioModificacion = usuario;
        await db.SaveChangesAsync(ct); return await ObtenerAsync(id, alcance, ct);
    }

    public async Task<bool> CambiarEstadoAsync(Guid id, bool activo, string usuario, AlcanceCentros alcance, CancellationToken ct)
    {
        var e = await db.Llantas.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.Id == id && (alcance.VerTodos || alcance.CentroIds.Contains(x.CentroId)), ct); if (e is null) return false;
        e.Activo = activo; e.FechaModificacion = DateTimeOffset.UtcNow; e.UsuarioModificacion = usuario; await db.SaveChangesAsync(ct); return true;
    }

    private Task<bool> EsMontadaAsync(Guid estadoId, CancellationToken ct) =>
        db.EstadosLlanta.IgnoreQueryFilters().AnyAsync(x => x.Id == estadoId && (x.Codigo == "MONTADA" || x.Codigo == "MON"), ct);

    // La edición no puede sustituir a los flujos con aprobación: ni la disposición final
    // ni el estado de una llanta que tiene una orden, solicitud o despacho en curso.
    private async Task ValidarCambioEstadoDirectoAsync(Guid llantaId, Guid actual, Guid nuevo, CancellationToken ct)
    {
        if (await db.EstadosLlanta.IgnoreQueryFilters().AnyAsync(x => (x.Id == actual || x.Id == nuevo)
                && (x.EsDisposicionFinal || x.Codigo == "PEND_DISPOSICION" || x.Codigo == "DISPOSICION_FINAL"), ct))
            throw new ConflictoException("La disposición final se gestiona desde su módulo, con evaluación y aprobación.");
        var cerradas = new[] { "CERRADA", "RECHAZADA", "NO_REPARABLE", "DISPOSICION_FINAL", "RETORNADA_INVENTARIO" };
        if (await db.OrdenesServicioLlanta.AnyAsync(x => x.LlantaId == llantaId && x.Activo && !cerradas.Contains(x.Estado), ct)
            || await db.SolicitudesOperacion.AnyAsync(x => x.LlantaId == llantaId && x.Activo
                && (x.Estado == EstadoSolicitudOperacion.PENDIENTE_APROBACION || x.Estado == EstadoSolicitudOperacion.APROBADO), ct))
            throw new ConflictoException("La llanta tiene un proceso en curso; su estado solo cambia desde ese proceso.");
    }

    // Mismas reglas que la carga masiva con montaje, con kilometraje y fecha obligatorios.
    private async Task RegistrarMontajeInicialAsync(Llanta llanta, GuardarLlantaDto dto, string usuario, CancellationToken ct)
    {
        if (dto.PosicionVehiculoId is not { } posicionId || dto.KilometrajeMontaje is not { } km || dto.FechaMontaje is not { } fecha)
            throw new ValidacionException("Para una llanta montada indique vehículo, posición, kilometraje y fecha de montaje.");
        if (km < 0 || decimal.Round(km, 2) != km) throw new ValidacionException("El kilometraje de montaje debe ser positivo, con máximo dos decimales.");
        if (fecha > DateTimeOffset.UtcNow) throw new ValidacionException("La fecha de montaje no puede ser futura.");
        var posicion = await db.PosicionesVehiculo.Include(x => x.EjeVehiculo).ThenInclude(x => x.Vehiculo)
            .SingleOrDefaultAsync(x => x.Id == posicionId && x.Activo && x.EjeVehiculo.Activo && x.EjeVehiculo.Vehiculo.Activo, ct)
            ?? throw new ValidacionException("La posición del vehículo no existe o está inactiva.");
        var vehiculo = posicion.EjeVehiculo.Vehiculo;
        if (!string.Equals(vehiculo.Estado, "Activo", StringComparison.OrdinalIgnoreCase)) throw new ValidacionException("El vehículo no está en estado Activo.");
        if (vehiculo.CentroId != dto.CentroId) throw new ValidacionException("Vehículo y llanta deben pertenecer al mismo centro.");
        if (posicion.LlantaActualId.HasValue || await db.AsignacionesLlantaPosicion.AnyAsync(x => x.PosicionVehiculoId == posicionId && x.EsActiva, ct))
            throw new ConflictoException("La posición está ocupada.");
        // Libre pero reservada por un montaje pendiente o programado: ocuparla dejaría ese trabajo sin poder ejecutarse.
        if (await db.SolicitudesOperacion.AnyAsync(x => x.Activo && (x.Estado == EstadoSolicitudOperacion.PENDIENTE_APROBACION || x.Estado == EstadoSolicitudOperacion.APROBADO)
                && (x.PosicionDestinoId == posicionId || x.PosicionDestinoDesplazadaId == posicionId), ct)
            || await db.ActividadesProgramadas.AnyAsync(x => x.Activo && x.PosicionVehiculoId == posicionId && x.Estado != EstadoActividad.Cumplida && x.Estado != EstadoActividad.Cancelada, ct))
            throw new ConflictoException("La posición está reservada por un montaje pendiente o programado.");

        llanta.UbicacionActual = $"{vehiculo.Placa} / {posicion.Codigo}";
        var movimiento = new Movimiento { Numero = "REG-" + Guid.NewGuid().ToString("N")[..26], Tipo = "REGISTRO_MONTAJE",
            Motivo = "Registro de montaje declarado al crear la llanta", CentroId = llanta.CentroId, Usuario = usuario, UsuarioCreacion = usuario };
        db.Movimientos.Add(movimiento);
        db.MovimientosDetalle.Add(new() { MovimientoId = movimiento.Id, LlantaId = llanta.Id, PosicionDestinoId = posicion.Id, TipoDestino = TipoDestinoLlanta.Posicion, UsuarioCreacion = usuario });
        db.AsignacionesLlantaPosicion.Add(new() { LlantaId = llanta.Id, PosicionVehiculoId = posicion.Id, MovimientoOrigenId = movimiento.Id, FechaInicio = fecha.ToUniversalTime(), KilometrajeMontaje = km, UsuarioCreacion = usuario });
        posicion.LlantaActualId = llanta.Id; posicion.UsuarioModificacion = usuario; posicion.FechaModificacion = DateTimeOffset.UtcNow;
    }

    private async Task ValidarAsync(GuardarLlantaDto d, Guid? id, bool validarAplicacion, CancellationToken ct)
    {
        var serial = string.IsNullOrWhiteSpace(d.Serial) ? null : d.Serial.Trim().ToUpperInvariant();
        if (await db.Llantas.IgnoreQueryFilters().AnyAsync(x => x.Id != id && (serial != null && x.Serial == serial), ct)) throw new ConflictoException("Ya existe una llanta con el código o serial indicado.");
        var referencia = await db.Referencias.Where(x => x.Id == d.ReferenciaId && x.MarcaId == d.MarcaId)
            .Select(x => new { x.TipoLlantaId }).SingleOrDefaultAsync(ct)
            ?? throw new ValidacionException("La referencia no pertenece a la marca seleccionada.");
        if (validarAplicacion && referencia.TipoLlantaId.HasValue && d.TipoLlantaId != Guid.Empty && d.TipoLlantaId != referencia.TipoLlantaId)
            throw new ValidacionException("La aplicación no corresponde a la referencia seleccionada.");
    }

    private IQueryable<Llanta> Filtrar(ConsultaPaginada c, AlcanceCentros alcance)
    {
        var q=db.Llantas.AsNoTracking().AsQueryable();
        if(!alcance.VerTodos)q=q.Where(x=>alcance.CentroIds.Contains(x.CentroId));
        if(c.CentroId.HasValue){if(!alcance.Autoriza(c.CentroId.Value))return q.Where(_=>false);q=q.Where(x=>x.CentroId==c.CentroId);}
        if(!string.IsNullOrWhiteSpace(c.CentroIds)){var ids=c.CentroIds.Split(',',StringSplitOptions.RemoveEmptyEntries).Select(x=>Guid.TryParse(x,out var id)?id:Guid.Empty).Where(x=>x!=Guid.Empty).Distinct().ToArray();if(ids.Any(x=>!alcance.Autoriza(x)))return q.Where(_=>false);if(ids.Length>0)q=q.Where(x=>ids.Contains(x.CentroId));}
        if(c.Activo.HasValue)q=q.Where(x=>x.Activo==c.Activo);
        if(!string.IsNullOrWhiteSpace(c.Estado)){var estado=c.Estado.Trim();q=q.Where(x=>x.EstadoLlanta.Nombre==estado);}
        if(!string.IsNullOrWhiteSpace(c.Estados)){var estados=c.Estados.Split(',',StringSplitOptions.RemoveEmptyEntries|StringSplitOptions.TrimEntries);if(estados.Length>0)q=q.Where(x=>estados.Contains(x.EstadoLlanta.Nombre));}
        if(c.ProfundidadMin.HasValue)q=q.Where(x=>x.ProfundidadInicial>=c.ProfundidadMin);
        if(c.ProfundidadMax.HasValue)q=q.Where(x=>x.ProfundidadInicial<=c.ProfundidadMax);
        if(c.MarcaId.HasValue)q=q.Where(x=>x.MarcaId==c.MarcaId);if(c.ReferenciaId.HasValue)q=q.Where(x=>x.ReferenciaId==c.ReferenciaId);if(c.DimensionId.HasValue)q=q.Where(x=>x.DimensionId==c.DimensionId);if(c.TipoLlantaId.HasValue)q=q.Where(x=>x.TipoLlantaId==c.TipoLlantaId);
        var marcas=Ids(c.MarcaIds);if(marcas.Length>0)q=q.Where(x=>marcas.Contains(x.MarcaId));var referencias=Ids(c.ReferenciaIds);if(referencias.Length>0)q=q.Where(x=>referencias.Contains(x.ReferenciaId));var dimensiones=Ids(c.DimensionIds);if(dimensiones.Length>0)q=q.Where(x=>dimensiones.Contains(x.DimensionId));var tipos=Ids(c.TipoLlantaIds);if(tipos.Length>0)q=q.Where(x=>x.TipoLlantaId.HasValue && tipos.Contains(x.TipoLlantaId.Value));
        if(c.TieneReencauches.HasValue)q=q.Where(x=>(x.NumeroReencauches>0)==c.TieneReencauches);if(c.ReencauchesMin.HasValue)q=q.Where(x=>x.NumeroReencauches>=c.ReencauchesMin);
        if(!string.IsNullOrWhiteSpace(c.Reencauches)){var counts=c.Reencauches.Split(',').Select(v=>int.TryParse(v,out var n)?n:-1).Where(v=>v>=0).ToArray();if(counts.Length>0)q=q.Where(x=>counts.Contains(x.NumeroReencauches)||counts.Contains(3)&&x.NumeroReencauches>=3);}
        if(c.TieneReparaciones.HasValue)q=q.Where(x=>db.OrdenesServicioLlanta.Any(o=>o.LlantaId==x.Id&&o.Activo&&o.Tipo==TipoServicioLlanta.Reparacion)==c.TieneReparaciones);
        if(!string.IsNullOrWhiteSpace(c.Vehiculo)){var vehicle=c.Vehiculo.Trim();q=q.Where(x=>db.AsignacionesLlantaPosicion.Any(a=>a.LlantaId==x.Id&&a.EsActiva&&(a.PosicionVehiculo.EjeVehiculo.Vehiculo.Placa.Contains(vehicle)||a.PosicionVehiculo.EjeVehiculo.Vehiculo.NumeroInterno.Contains(vehicle))));}
        if(c.KilometrajeMin.HasValue)q=q.Where(x=>x.KilometrajeAcumulado>=c.KilometrajeMin);if(c.KilometrajeMax.HasValue)q=q.Where(x=>x.KilometrajeAcumulado<=c.KilometrajeMax);
        if(c.InspeccionDesde.HasValue)q=q.Where(x=>db.InspeccionesDetalle.Any(d=>d.LlantaId==x.Id&&d.Inspeccion.FechaCreacion>=c.InspeccionDesde));if(c.InspeccionHasta.HasValue)q=q.Where(x=>db.InspeccionesDetalle.Any(d=>d.LlantaId==x.Id&&d.Inspeccion.FechaCreacion<=c.InspeccionHasta));
        if(c.RequiereAtencion.HasValue)q=q.Where(x=>(db.AlertasInspeccion.Any(a=>a.LlantaId==x.Id&&a.Activo&&(a.Estado==EstadoAlerta.ABIERTA||a.Estado==EstadoAlerta.EN_PROCESO))||db.OrdenesServicioLlanta.Any(o=>o.LlantaId==x.Id&&o.Activo&&o.Estado!="CERRADA"&&o.Estado!="DISPOSICION_FINAL"&&o.Estado!="RETORNADA_INVENTARIO"))==c.RequiereAtencion);
        if(!string.IsNullOrWhiteSpace(c.Search)){var s=c.Search.Trim();q=q.Where(x=>x.Codigo.Contains(s)||(x.Serial != null && x.Serial.Contains(s))||x.Marca.Nombre.Contains(s)||x.Referencia.Nombre.Contains(s));}
        return q;
    }
    private static Guid[] Ids(string? value)=>value?.Split(',',StringSplitOptions.RemoveEmptyEntries).Select(x=>Guid.TryParse(x,out var id)?id:Guid.Empty).Where(x=>x!=Guid.Empty).Distinct().ToArray()??[];

    private static IQueryable<Llanta> Ordenar(IQueryable<Llanta> q,ConsultaPaginada c)
    {
        var desc=string.Equals(c.SortDirection,"desc",StringComparison.OrdinalIgnoreCase);
        return (c.SortBy?.ToLowerInvariant(),desc) switch{("serial",false)=>q.OrderBy(x=>x.Serial),("serial",true)=>q.OrderByDescending(x=>x.Serial),("centro",false)=>q.OrderBy(x=>x.Centro.Nombre),("centro",true)=>q.OrderByDescending(x=>x.Centro.Nombre),("estado",false)=>q.OrderBy(x=>x.EstadoLlanta.Nombre),("estado",true)=>q.OrderByDescending(x=>x.EstadoLlanta.Nombre),("codigo",true)=>q.OrderByDescending(x=>x.Codigo),_=>q.OrderBy(x=>x.Codigo)};
    }

    private System.Linq.Expressions.Expression<Func<Llanta, LlantaResumenDto>> Map() => x => new(x.Id, x.Codigo, x.Serial, x.Marca.Nombre,
        x.Referencia.Nombre, x.Dimension.Nombre, x.TipoLlanta == null ? "No informado" : x.TipoLlanta.Nombre, x.EstadoLlanta.Nombre, x.Centro.Nombre, x.UbicacionActual,
        x.ProfundidadInicial,x.KilometrajeAcumulado,x.NumeroReencauches,
        db.AsignacionesLlantaPosicion.Where(a=>a.LlantaId==x.Id&&a.EsActiva).Select(a=>a.PosicionVehiculo.EjeVehiculo.Vehiculo.NumeroInterno+" · "+a.PosicionVehiculo.EjeVehiculo.Vehiculo.Placa).FirstOrDefault(),
        db.AsignacionesLlantaPosicion.Where(a=>a.LlantaId==x.Id&&a.EsActiva).Select(a=>a.PosicionVehiculo.Codigo).FirstOrDefault(),
        db.InspeccionesDetalle.Where(d=>d.LlantaId==x.Id).OrderByDescending(d=>d.Inspeccion.FechaCreacion).Select(d=>(DateTimeOffset?)d.Inspeccion.FechaCreacion).FirstOrDefault(),
        db.InspeccionesDetalle.Where(d=>d.LlantaId==x.Id).OrderByDescending(d=>d.Inspeccion.FechaCreacion).Select(d=>new[]{d.ProfundidadExterior,d.ProfundidadCentro,d.ProfundidadInterior}.Min()).FirstOrDefault(),
        db.OrdenesServicioLlanta.Count(o=>o.LlantaId==x.Id&&o.Activo&&o.Tipo==TipoServicioLlanta.Reparacion),db.AsignacionesLlantaPosicion.Count(a=>a.LlantaId==x.Id&&a.Activo),
        db.AlertasInspeccion.Where(a=>a.LlantaId==x.Id&&a.Activo&&(a.Estado==EstadoAlerta.ABIERTA||a.Estado==EstadoAlerta.EN_PROCESO)).OrderByDescending(a=>a.Tipo.Contains("PROFUNDIDAD")).Select(a=>a.Tipo).FirstOrDefault()??db.OrdenesServicioLlanta.Where(o=>o.LlantaId==x.Id&&o.Activo&&o.Estado!="CERRADA"&&o.Estado!="DISPOSICION_FINAL"&&o.Estado!="RETORNADA_INVENTARIO").Select(o=>o.Tipo==TipoServicioLlanta.Reparacion?"Pendiente reparación":o.Tipo==TipoServicioLlanta.Reencauche?"Pendiente reencauche":"Atención requerida").FirstOrDefault()??"Normal",
        x.Activo, Convert.ToBase64String(x.RowVersion)) { FechaCompra=x.FechaCompra, Costo=x.Costo, Observaciones=x.Observaciones, MarcaReencaucheId=x.MarcaReencaucheId, MarcaReencauche=x.MarcaReencauche == null ? null : x.MarcaReencauche.Nombre, ReferenciaReencaucheId=x.ReferenciaReencaucheId, ReferenciaReencauche=x.ReferenciaReencauche == null ? null : x.ReferenciaReencauche.Nombre };

    private async Task<List<LlantaResumenDto>> ConKilometrajeActivo(IReadOnlyList<LlantaResumenDto> items,CancellationToken ct)
    {
        if(items.Count==0)return [];
        var ids=items.Select(x=>x.Id).ToArray();
        var active=await db.AsignacionesLlantaPosicion.AsNoTracking().Where(x=>ids.Contains(x.LlantaId)&&x.EsActiva&&x.KilometrajeMontaje.HasValue&&x.PosicionVehiculo.EjeVehiculo.Vehiculo.Kilometraje.HasValue)
            .Select(x=>new{x.LlantaId,Inicio=x.KilometrajeMontaje!.Value,Fin=x.PosicionVehiculo.EjeVehiculo.Vehiculo.Kilometraje!.Value}).ToListAsync(ct);
        var deltas=active.Where(x=>x.Fin>=x.Inicio).ToDictionary(x=>x.LlantaId,x=>x.Fin-x.Inicio);
        return items.Select(x=>deltas.TryGetValue(x.Id,out var delta)?x with{KilometrajeAcumulado=x.KilometrajeAcumulado+delta}:x).ToList();
    }

    private async Task<List<LlantaResumenDto>> ConCompromiso(List<LlantaResumenDto> items,CancellationToken ct)
    {
        if(items.Count==0)return items;
        var ids=items.Select(x=>x.Id).ToArray();
        var disponibles=LlantasDisponibles.Consulta(db).Select(d=>d.Id);
        var blocked=await db.Llantas.AsNoTracking().IgnoreQueryFilters().Where(x=>ids.Contains(x.Id)&&x.EstadoLlanta.PermiteMontaje
            &&!db.AsignacionesLlantaPosicion.Any(a=>a.LlantaId==x.Id&&a.EsActiva)&&!disponibles.Contains(x.Id))
            .Select(x=>new{x.Id,
                Motivo=db.SolicitudesOperacion.Any(s=>s.Activo&&s.LlantaId==x.Id&&s.Estado==EstadoSolicitudOperacion.PENDIENTE_APROBACION)?"Solicitud pendiente de autorización"
                    :db.ActividadesProgramadas.Any(a=>a.Activo&&a.LlantaId==x.Id&&(a.TipoActividad=="Montaje"||a.TipoActividad=="Cambio de juego"||a.TipoActividad=="Reemplazar llanta")&&a.Estado!=EstadoActividad.Cancelada&&a.Estado!=EstadoActividad.Cumplida)
                        ||db.SolicitudesOperacion.Any(s=>s.Activo&&s.LlantaId==x.Id&&s.Estado==EstadoSolicitudOperacion.APROBADO&&s.ActividadProgramadaId.HasValue)?"Montaje programado"
                    :db.SolicitudesOperacion.Any(s=>s.Activo&&s.LlantaId==x.Id&&s.Estado==EstadoSolicitudOperacion.APROBADO)?"Montaje aprobado sin ejecutar"
                    :db.SolicitudesOperacion.Any(s=>s.Activo&&s.LlantaId==x.Id&&s.Tipo=="RESERVA"&&s.Estado==EstadoSolicitudOperacion.EJECUTADO)?"Reservada"
                    :db.OrdenesServicioLlanta.Any(o=>o.Activo&&o.LlantaId==x.Id&&o.Estado!="CERRADA"&&o.Estado!="RECHAZADA"&&o.Estado!="RETORNADA_INVENTARIO")?"Orden de servicio abierta"
                    :db.PosicionesVehiculo.Any(p=>p.LlantaActualId==x.Id)?"Figura en una posición de vehículo sin montaje activo"
                    :x.EstadoLlanta.Codigo=="EN_TRASLADO"?"En traslado entre centros"
                    :x.EstadoLlanta.EsDisposicionFinal?"En disposición final"
                    :!x.Activo?"Llanta inactiva"
                    :!x.Centro.Activo?"Centro inactivo":"Estado de llanta inactivo"})
            .ToDictionaryAsync(x=>x.Id,x=>x.Motivo,ct);
        return items.Select(x=>blocked.TryGetValue(x.Id,out var motivo)?x with{Compromiso=motivo}:x).ToList();
    }
}
