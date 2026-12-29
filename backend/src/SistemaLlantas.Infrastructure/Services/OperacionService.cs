using Microsoft.EntityFrameworkCore;
using SistemaLlantas.Application.Operaciones;
using SistemaLlantas.Application.Common;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Infrastructure.Services;

public sealed partial class OperacionService(LlantasDbContext db) : IOperacionService
{
    public async Task<IReadOnlyList<ActividadDto>> MisActividadesAsync(string usuario, AlcanceCentros alcance, CancellationToken ct) =>
        await Proyectar(db.ActividadesProgramadas.AsNoTracking().Where(x=>x.Activo&&(x.TecnicoId==usuario||x.TecnicoId==usuario+".local"||x.TecnicoUsuario!.Username==usuario) && x.Estado!=EstadoActividad.Cancelada && (alcance.VerTodos||alcance.CentroIds.Contains(x.CentroId)))
        .Where(x=>x.TipoActividad!="Cambio de juego"||!x.GrupoProgramacionId.HasValue||x.Id==db.ActividadesProgramadas.Where(a=>a.Activo&&a.GrupoProgramacionId==x.GrupoProgramacionId).OrderBy(a=>a.Id).Select(a=>a.Id).FirstOrDefault())
        .OrderBy(x=>x.FechaFinProgramada??x.FechaProgramada)).ToListAsync(ct);

    private IQueryable<ActividadDto> Proyectar(IQueryable<ActividadProgramada> q)
    {
        var ahora=DateTimeOffset.UtcNow;
        return q.Select(x=>new ActividadDto(x.Id,x.TipoActividad,x.FechaProgramada,x.Centro.Nombre,x.VehiculoId,
            x.Vehiculo==null?"Sin vehículo":$"Interno {x.Vehiculo.NumeroInterno} - {x.Vehiculo.Placa}",x.Prioridad,x.Estado==EstadoActividad.Pendiente&&(x.FechaFinProgramada??x.FechaProgramada)<ahora?"Vencida":x.Estado.ToString(),
            x.TipoActividad=="Inspección"?$"/inspecciones?actividadId={x.Id}&vehiculoId={x.VehiculoId}":$"/montajes?actividadId={x.Id}&vehiculoId={x.VehiculoId}&tipo={Uri.EscapeDataString(x.TipoActividad)}{(x.LlantaId.HasValue?"&llantaId="+x.LlantaId.Value:"")+( x.PosicionVehiculoId.HasValue?"&posicionId="+x.PosicionVehiculoId.Value:"")}",x.FechaFinReal,x.LlantaId,x.PosicionVehiculoId,x.FechaFinProgramada,
            db.SolicitudesOperacion.Any(s=>s.Activo&&s.ActividadProgramadaId==x.Id&&s.Estado==EstadoSolicitudOperacion.PENDIENTE_APROBACION),AlcanceActividad.Codigos(x.AlcanceIntervencion)));
    }

    private Task<ActividadDto> ObtenerActividadAsync(Guid id,CancellationToken ct)=>Proyectar(db.ActividadesProgramadas.AsNoTracking().Where(x=>x.Id==id)).SingleAsync(ct);

    private async Task<ActividadProgramada> ActividadPropiaAsync(Guid id,string usuario,AlcanceCentros alcance,CancellationToken ct)
    {
        var x=await db.ActividadesProgramadas.Include(a=>a.TecnicoUsuario).SingleOrDefaultAsync(a=>a.Id==id&&a.Activo&&(alcance.VerTodos||alcance.CentroIds.Contains(a.CentroId)),ct)??throw new KeyNotFoundException("Actividad no encontrada.");
        if(x.TecnicoId!=usuario&&x.TecnicoId!=usuario+".local"&&x.TecnicoUsuario?.Username!=usuario) throw AccesoActividad.OtroTecnico();
        return x;
    }

    public async Task<ActividadDto> IniciarActividadAsync(Guid id,string usuario,AlcanceCentros alcance,CancellationToken ct)
    {
        var x=await ActividadPropiaAsync(id,usuario,alcance,ct);
        if(x.LlantaId.HasValue)await ReglaLlantaTerminal.ValidarAsync(db,[x.LlantaId.Value],ct);
        if(x.Estado is EstadoActividad.Cumplida or EstadoActividad.Cancelada) throw new ConflictoException("La actividad no se puede iniciar.");
        x.Estado=EstadoActividad.EnEjecucion; x.FechaInicioReal??=DateTimeOffset.UtcNow; x.UsuarioModificacion=usuario; await db.SaveChangesAsync(ct);
        return await ObtenerActividadAsync(id,ct);
    }

    public async Task<ActividadDto> CompletarActividadAsync(Guid id,string usuario,AlcanceCentros alcance,CancellationToken ct)
    {
        var x=await ActividadPropiaAsync(id,usuario,alcance,ct);
        if(x.Estado!=EstadoActividad.EnEjecucion)throw new ConflictoException("Sólo una actividad en ejecución puede completarse.");
        if(TiposActividad.EsMontaje(x.TipoActividad))throw new ConflictoException("Ejecuta primero el montaje asignado; la actividad se cierra al ejecutar todas las posiciones.");
        // Sin vehículo (registros heredados) no hay posición que registrar: se permite el cierre simple.
        if(x.VehiculoId.HasValue&&TiposActividad.EsRotacion(x.TipoActividad))throw new ConflictoException("La rotación se cierra cuando se aprueba su solicitud en Autorizaciones.");
        if(x.VehiculoId.HasValue&&TiposActividad.EsReparacion(x.TipoActividad))throw new ConflictoException("Registra la reparación con posición y kilometraje para cerrar la actividad.");
        x.Estado=EstadoActividad.Cumplida;x.FechaFinReal=DateTimeOffset.UtcNow;x.UsuarioModificacion=usuario;x.FechaModificacion=DateTimeOffset.UtcNow;await db.SaveChangesAsync(ct);return await ObtenerActividadAsync(id,ct);
    }

    public async Task<ActividadDto> EjecutarReparacionAsync(Guid id,EjecutarActividadDto dto,string usuario,AlcanceCentros alcance,CancellationToken ct)
    {
        await db.Database.CreateExecutionStrategy().ExecuteAsync(async()=>{
            db.ChangeTracker.Clear();
            await using var tx=await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable,ct);
            var x=await ActividadPropiaAsync(id,usuario,alcance,ct);
            if(!TiposActividad.EsReparacion(x.TipoActividad))throw new ValidacionException("Esta actividad no es una reparación.");
            if(x.Estado is EstadoActividad.Cumplida or EstadoActividad.Cancelada)throw new ConflictoException("La actividad ya está cancelada o cumplida.");
            if((x.PosicionVehiculoId.HasValue&&x.PosicionVehiculoId!=dto.PosicionId)||(x.LlantaId.HasValue&&x.LlantaId!=dto.LlantaId))throw new ConflictoException("La posición o la llanta no corresponde a la programada.");
            var position=await db.PosicionesVehiculo.Include(p=>p.EjeVehiculo).ThenInclude(e=>e.Vehiculo).SingleOrDefaultAsync(p=>p.Id==dto.PosicionId&&p.Activo&&p.EjeVehiculo.VehiculoId==x.VehiculoId,ct)??throw new ValidacionException("Selecciona una posición del vehículo programado.");
            await ReglaLlantaTerminal.ValidarAsync(db,[dto.LlantaId],ct);
            var assignment=await AsignacionActiva(db.AsignacionesLlantaPosicion.Where(a=>a.PosicionVehiculoId==position.Id&&a.EsActiva),$"posición {position.Codigo}",ct);
            if(assignment is null||assignment.LlantaId!=dto.LlantaId)throw new ConflictoException("La llanta ya no está montada en esa posición. Actualiza el vehículo.");
            var vehicle=position.EjeVehiculo.Vehiculo;
            var km=KilometrajeOperacion.Validar(dto.Kilometraje,vehicle.Kilometraje,[new((string.IsNullOrEmpty(assignment.Llanta.Serial)?assignment.Llanta.Codigo:assignment.Llanta.Serial),position.Codigo,assignment.KilometrajeMontaje)]);
            var motivo=$"{x.TipoActividad} programada";var observaciones=string.IsNullOrWhiteSpace(dto.Observaciones)?null:dto.Observaciones.Trim();
            var type=x.TipoActividad.Equals("Despinche",StringComparison.OrdinalIgnoreCase)?"DESPINCHE":x.TipoActividad.Equals("Reparación menor",StringComparison.OrdinalIgnoreCase)?"REPARACION_MENOR":"REPARACION";
            var movement=new Movimiento{Numero=$"MOV-{Guid.NewGuid():N}"[..28],Tipo=type,Motivo=motivo,Observaciones=observaciones,CentroId=assignment.Llanta.CentroId,Usuario=usuario,UsuarioCreacion=usuario};
            movement.Detalles.Add(new(){LlantaId=dto.LlantaId,PosicionOrigenId=position.Id,PosicionDestinoId=position.Id,TipoDestino=TipoDestinoLlanta.Posicion,UsuarioCreacion=usuario});
            db.Movimientos.Add(movement);
            db.SolicitudesOperacion.Add(new(){Tipo=x.TipoActividad,Estado=EstadoSolicitudOperacion.EJECUTADO,CentroId=assignment.Llanta.CentroId,LlantaId=dto.LlantaId,PosicionOrigenId=position.Id,PosicionDestinoId=position.Id,TipoDestino="Posicion",Motivo=motivo,Observaciones=observaciones,KilometrajeVehiculo=km,ActividadProgramadaId=x.Id,MovimientoEjecutadoId=movement.Id,Solicitante=usuario,Ejecutor=usuario,FechaEjecucion=DateTimeOffset.UtcNow,UsuarioCreacion=usuario});
            ActualizarOdometro(vehicle,km);
            x.Estado=EstadoActividad.Cumplida;x.FechaInicioReal??=DateTimeOffset.UtcNow;x.FechaFinReal=DateTimeOffset.UtcNow;x.UsuarioModificacion=usuario;x.FechaModificacion=DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);await tx.CommitAsync(ct);
        });
        return await ObtenerActividadAsync(id,ct);
    }

    public Task<MovimientoDto> MoverAsync(EjecutarMovimientoDto dto,string usuario,AlcanceCentros alcance,CancellationToken ct)
    {
        if(db.Database.CurrentTransaction is not null)return MoverCoreAsync(dto,usuario,alcance,ct);
        var strategy=db.Database.CreateExecutionStrategy();
        return strategy.ExecuteAsync(()=>MoverCoreAsync(dto,usuario,alcance,ct));
    }

    public Task ValidarMontajeAsync(Guid llantaId, Guid posicionId, decimal? kilometraje, AlcanceCentros alcance, CancellationToken ct) => ValidarMontajeCoreAsync(llantaId,posicionId,kilometraje,alcance,ct);
    public async Task<MovimientoDto> MontarEnInspeccionAsync(EjecutarMovimientoDto dto,Guid inspeccionId,string usuario,AlcanceCentros alcance,CancellationToken ct)
    {
        if(db.Database.CurrentTransaction is null)throw new InvalidOperationException("La asignación requiere la transacción de inspección.");
        if(!dto.PosicionDestinoId.HasValue||dto.PosicionOrigenId.HasValue||!await db.InspeccionesDetalle.AnyAsync(x=>x.InspeccionId==inspeccionId&&x.PosicionVehiculoId==dto.PosicionDestinoId&&x.LlantaId==dto.LlantaDesplazadaId&&x.Inspeccion.TecnicoId==usuario&&x.Inspeccion.Estado==EstadoInspeccion.Borrador,ct))throw new ConflictoException("La posición cambió o no pertenece a esta inspección.");
        if(!await LlantasDisponibles.Consulta(db).AnyAsync(x=>x.Id==dto.LlantaId,ct))throw new ConflictoException("La llanta encontrada está reservada, comprometida o no disponible para corrección.");
        if(dto.LlantaDesplazadaId.HasValue)
        {
            var salida=await MoverCoreAsync(new(){LlantaId=dto.LlantaDesplazadaId.Value,PosicionOrigenId=dto.PosicionDestinoId,TipoDestino="Inventario",KilometrajeVehiculo=dto.KilometrajeVehiculo,Motivo=dto.Motivo,Observaciones=dto.Observaciones},usuario,alcance,ct);
            var removal=await db.Movimientos.SingleAsync(x=>x.Id==salida.Id,ct);removal.InspeccionId=inspeccionId;removal.Tipo="Corrección por inspección";
        }
        var result=await MoverCoreAsync(dto,usuario,alcance,ct,true);
        var movement=await db.Movimientos.SingleAsync(x=>x.Id==result.Id,ct);movement.InspeccionId=inspeccionId;movement.Tipo="Corrección por inspección";await db.SaveChangesAsync(ct);return result;
    }
    private async Task ValidarMontajeCoreAsync(Guid llantaId, Guid posicionId, decimal? kilometraje, AlcanceCentros alcance, CancellationToken ct)
    {
        KilometrajeOperacion.Validar(kilometraje,null);
        await ReglaLlantaTerminal.ValidarAsync(db,[llantaId],ct);
        var tire = await db.Llantas.Include(x=>x.EstadoLlanta).SingleOrDefaultAsync(x=>x.Id==llantaId && x.Activo && x.Centro.Activo && (alcance.VerTodos || alcance.CentroIds.Contains(x.CentroId)),ct)
            ?? throw new ConflictoException("La llanta ya no está activa o disponible en los centros autorizados.");
        var position = await db.PosicionesVehiculo.Include(x=>x.EjeVehiculo).ThenInclude(x=>x.Vehiculo).SingleOrDefaultAsync(x=>x.Id==posicionId && x.Activo && x.EjeVehiculo.Activo && x.EjeVehiculo.Vehiculo.Activo && x.EjeVehiculo.Vehiculo.Centro.Activo && (alcance.VerTodos || alcance.CentroIds.Contains(x.EjeVehiculo.Vehiculo.CentroId)),ct)
            ?? throw new ConflictoException("La posición o el vehículo cambió, está inactivo o está fuera de los centros autorizados.");
        if (tire.EstadoLlanta.EsDisposicionFinal || !tire.EstadoLlanta.Activo || !tire.EstadoLlanta.PermiteMontaje || tire.EstadoLlanta.Codigo=="EN_TRASLADO") throw new ConflictoException("La llanta no está disponible para montaje.");
        if (!await LlantasDisponibles.Consulta(db).AnyAsync(x=>x.Id==llantaId,ct)) throw new ConflictoException("La llanta está comprometida o bloqueada por otro proceso.");
        if (tire.CentroId != position.EjeVehiculo.Vehiculo.CentroId) throw new ValidacionException("La llanta debe estar recibida en el centro del vehículo.");
        if (await db.AsignacionesLlantaPosicion.AnyAsync(x=>x.LlantaId==llantaId && x.EsActiva,ct) || await db.PosicionesVehiculo.AnyAsync(x=>x.LlantaActualId==llantaId,ct)) throw new ConflictoException("La llanta ya está montada. Actualiza la selección.");
        if (position.LlantaActualId.HasValue || await db.AsignacionesLlantaPosicion.AnyAsync(x=>x.PosicionVehiculoId==posicionId && x.EsActiva,ct)) throw new ConflictoException("La posición ya está ocupada. Actualiza el vehículo.");
        KilometrajeOperacion.Validar(kilometraje,position.EjeVehiculo.Vehiculo.Kilometraje);
    }

    private async Task<MovimientoDto> MoverCoreAsync(EjecutarMovimientoDto dto,string usuario,AlcanceCentros alcance,CancellationToken ct,bool inspeccion=false)
    {
        await ReglaLlantaTerminal.ValidarAsync(db,[dto.LlantaId],ct);
        if((dto.PosicionOrigenId.HasValue||dto.PosicionDestinoId.HasValue)&&!dto.KilometrajeVehiculo.HasValue)throw new ValidacionException("Ingresa el kilometraje actual para continuar.");
        await using var tx=db.Database.CurrentTransaction is null?await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable,ct):null;
        if(dto.PosicionDestinoId.HasValue && !dto.PosicionOrigenId.HasValue) await ValidarMontajeCoreAsync(dto.LlantaId,dto.PosicionDestinoId.Value,dto.KilometrajeVehiculo,alcance,ct);
        var llanta=await db.Llantas.Include(x=>x.EstadoLlanta).SingleOrDefaultAsync(x=>x.Id==dto.LlantaId && (alcance.VerTodos||alcance.CentroIds.Contains(x.CentroId)),ct)??throw new ConflictoException("La llanta cambió o ya no está disponible en los centros autorizados.");
        if(!llanta.EstadoLlanta.PermiteMontaje && dto.PosicionDestinoId.HasValue && !dto.PosicionOrigenId.HasValue) throw new ConflictoException($"La llanta está en estado {llanta.EstadoLlanta.Nombre} y no permite montaje.");
        var actual=await AsignacionActiva(db.AsignacionesLlantaPosicion.Where(x=>x.LlantaId==dto.LlantaId&&x.EsActiva),$"llanta {(string.IsNullOrEmpty(llanta.Serial)?llanta.Codigo:llanta.Serial)}",ct);
        if(dto.PosicionOrigenId.HasValue && actual?.PosicionVehiculoId!=dto.PosicionOrigenId) throw new ConflictoException("La posición origen ya no coincide con la asignación activa.");
        AsignacionLlantaPosicion? ocupante=null;
        PosicionVehiculo? posicionDestino=null;
        if(dto.PosicionDestinoId.HasValue){posicionDestino=await db.PosicionesVehiculo.Include(x=>x.EjeVehiculo).ThenInclude(x=>x.Vehiculo).SingleOrDefaultAsync(x=>x.Id==dto.PosicionDestinoId&&(alcance.VerTodos||alcance.CentroIds.Contains(x.EjeVehiculo.Vehiculo.CentroId)),ct)??throw new UnauthorizedAccessException("La posición destino no pertenece a los centros autorizados.");ocupante=await AsignacionActiva(db.AsignacionesLlantaPosicion.Where(x=>x.PosicionVehiculoId==dto.PosicionDestinoId&&x.EsActiva),$"posición {posicionDestino.Codigo}",ct);}
        if(actual is not null && posicionDestino is not null)
        {
            if(actual.PosicionVehiculoId==posicionDestino.Id||actual.PosicionVehiculo.EjeVehiculo.VehiculoId!=posicionDestino.EjeVehiculo.VehiculoId)
                throw new ValidacionException("La rotación requiere posiciones distintas del mismo vehículo.");
            if(!llanta.EstadoLlanta.Activo||llanta.EstadoLlanta.EsDisposicionFinal)throw new ConflictoException("El estado de la llanta no permite rotación.");
            if(!string.Equals(dto.TipoDestino,"Posicion",StringComparison.OrdinalIgnoreCase)||
                (ocupante is not null&&(dto.PosicionDestinoDesplazadaId!=actual.PosicionVehiculoId||!string.Equals(dto.DestinoDesplazada,"Posicion",StringComparison.OrdinalIgnoreCase))))
                throw new ValidacionException("La rotación solo permite mover a posición libre o intercambiar posiciones del mismo vehículo.");
            if(ocupante is not null&&ocupante.LlantaId!=dto.LlantaDesplazadaId)throw new ConflictoException("La llanta desplazada no coincide.");
        }
        if(ocupante is not null && ocupante.LlantaId!=dto.LlantaId && !dto.LlantaDesplazadaId.HasValue) throw new ConflictoException("POSICION_DESTINO_OCUPADA: debe indicar el destino de la llanta instalada.");
        // Validate every affected odometer and outgoing assignment before mutating entities.
        PosicionVehiculo? displacedDestination=null;
        if(ocupante is not null&&dto.PosicionDestinoDesplazadaId.HasValue)displacedDestination=await db.PosicionesVehiculo.Include(x=>x.EjeVehiculo).ThenInclude(x=>x.Vehiculo).SingleOrDefaultAsync(x=>x.Id==dto.PosicionDestinoDesplazadaId&&(alcance.VerTodos||alcance.CentroIds.Contains(x.EjeVehiculo.Vehiculo.CentroId)),ct)??throw new ConflictoException("La posición de la llanta desplazada ya no está disponible.");
        if(actual is not null)AsignacionConsistente(actual.PosicionVehiculo,llanta.Id,[actual]);
        if(posicionDestino is not null)AsignacionConsistente(posicionDestino,posicionDestino.LlantaActualId,ocupante is null?[]:[ocupante]);
        var assignments=new[]{actual,ocupante}.Where(x=>x is not null).Cast<AsignacionLlantaPosicion>().DistinctBy(x=>x.Id).ToList();
        var vehicles=assignments.Select(x=>x.PosicionVehiculo.EjeVehiculo.Vehiculo).Concat(new[]{posicionDestino?.EjeVehiculo.Vehiculo,displacedDestination?.EjeVehiculo.Vehiculo}.Where(x=>x is not null).Cast<Vehiculo>()).DistinctBy(x=>x.Id).ToList();
        foreach(var v in vehicles)KilometrajeOperacion.Validar(dto.KilometrajeVehiculo,v.Kilometraje,assignments.Where(a=>a.PosicionVehiculo.EjeVehiculo.VehiculoId==v.Id).Select(a=>new SalidaKilometraje((string.IsNullOrEmpty(a.Llanta.Serial)?a.Llanta.Codigo:a.Llanta.Serial),a.PosicionVehiculo.Codigo,a.KilometrajeMontaje)));
        var destinationState=await ObtenerEstadoAsync(dto.PosicionDestinoId.HasValue?"MONTADA":EstadoDestino(ParseDestino(dto.TipoDestino)),ct);
        var operationType=actual is null&&dto.PosicionDestinoId.HasValue?"MONTAJE":actual is not null&&dto.PosicionDestinoId.HasValue?"ROTACION":dto.TipoDestino.ToUpperInvariant() switch{"REPARACION"=>"ENVIO_REPARACION","REENCAUCHE"=>"ENVIO_REENCAUCHE","DISPOSICIONFINAL"=>"DISPOSICION_FINAL",_=>"DESMONTAJE"};
        var mov=new Movimiento{Numero=$"MOV-{DateTimeOffset.UtcNow:yyyyMMddHHmmssfff}-{Guid.NewGuid():N}"[..28],Tipo=operationType,Motivo=dto.Motivo,Observaciones=dto.Observaciones,CentroId=inspeccion?posicionDestino!.EjeVehiculo.Vehiculo.CentroId:llanta.CentroId,Usuario=usuario,UsuarioCreacion=usuario};
        if(actual is not null){CerrarAsignacion(actual,dto.KilometrajeVehiculo,llanta,usuario);actual.PosicionVehiculo.LlantaActualId=null;}
        if(ocupante is not null && ocupante.LlantaId!=dto.LlantaId){ if(ocupante.LlantaId!=dto.LlantaDesplazadaId) throw new ConflictoException("La llanta desplazada no coincide.");var displaced=ocupante.Llanta;CerrarAsignacion(ocupante,dto.KilometrajeVehiculo,displaced,usuario);ocupante.PosicionVehiculo.LlantaActualId=null;mov.Detalles.Add(new(){LlantaId=ocupante.LlantaId,PosicionOrigenId=ocupante.PosicionVehiculoId,PosicionDestinoId=dto.PosicionDestinoDesplazadaId,TipoDestino=ParseDestino(dto.DestinoDesplazada),DestinoDescripcion=dto.DestinoDesplazada,UsuarioCreacion=usuario}); }
        var destino=ParseDestino(dto.TipoDestino); mov.Detalles.Add(new(){LlantaId=llanta.Id,PosicionOrigenId=actual?.PosicionVehiculoId,PosicionDestinoId=dto.PosicionDestinoId,TipoDestino=destino,DestinoDescripcion=dto.TipoDestino,UsuarioCreacion=usuario});
        llanta.EstadoLlanta=destinationState;llanta.EstadoLlantaId=destinationState.Id;
        if(!dto.PosicionDestinoId.HasValue)llanta.UbicacionActual=dto.TipoDestino;
        db.Movimientos.Add(mov); await db.SaveChangesAsync(ct);
        if(dto.PosicionDestinoId.HasValue){var km=dto.KilometrajeVehiculo??posicionDestino!.EjeVehiculo.Vehiculo.Kilometraje;db.AsignacionesLlantaPosicion.Add(new(){LlantaId=llanta.Id,PosicionVehiculoId=dto.PosicionDestinoId.Value,MovimientoOrigenId=mov.Id,KilometrajeMontaje=km,UsuarioCreacion=usuario});posicionDestino!.LlantaActualId=llanta.Id;llanta.UbicacionActual=$"{posicionDestino.EjeVehiculo.Vehiculo.Placa} / {posicionDestino.Codigo}";}
        if(ocupante is not null&&dto.PosicionDestinoDesplazadaId.HasValue){db.AsignacionesLlantaPosicion.Add(new(){LlantaId=ocupante.LlantaId,PosicionVehiculoId=dto.PosicionDestinoDesplazadaId.Value,MovimientoOrigenId=mov.Id,KilometrajeMontaje=dto.KilometrajeVehiculo??displacedDestination!.EjeVehiculo.Vehiculo.Kilometraje,UsuarioCreacion=usuario});displacedDestination!.LlantaActualId=ocupante.LlantaId;ocupante.Llanta.EstadoLlanta=destinationState;ocupante.Llanta.EstadoLlantaId=destinationState.Id;ocupante.Llanta.UbicacionActual=$"{displacedDestination.EjeVehiculo.Vehiculo.Placa} / {displacedDestination.Codigo}";}
        foreach(var v in vehicles)ActualizarOdometro(v,dto.KilometrajeVehiculo);
        await db.SaveChangesAsync(ct); if(tx is not null)await tx.CommitAsync(ct); return Map(mov);
    }

    public async Task<MovimientoDto> DesmontarAsync(DesmontarLlantaDto dto,string usuario,AlcanceCentros alcance,CancellationToken ct)
    { var a=await AsignacionActiva(db.AsignacionesLlantaPosicion.Where(x=>x.PosicionVehiculoId==dto.PosicionId&&x.EsActiva&&(alcance.VerTodos||alcance.CentroIds.Contains(x.Llanta.CentroId))),"posición solicitada",ct)??throw new ConflictoException("La posición no tiene una llanta activa o no pertenece a tus centros autorizados."); return await MoverAsync(new(){LlantaId=a.LlantaId,PosicionOrigenId=dto.PosicionId,TipoDestino=dto.Destino,Motivo=dto.Motivo,KilometrajeVehiculo=dto.KilometrajeVehiculo,Observaciones=dto.Observaciones},usuario,alcance,ct); }
    private static void CerrarAsignacion(AsignacionLlantaPosicion assignment,decimal? odometer,Llanta tire,string usuario)
    {
        var end=KilometrajeOperacion.Validar(odometer,assignment.PosicionVehiculo.EjeVehiculo.Vehiculo.Kilometraje,[new((string.IsNullOrEmpty(tire.Serial)?tire.Codigo:tire.Serial),assignment.PosicionVehiculo.Codigo,assignment.KilometrajeMontaje)]);
        assignment.EsActiva=false;assignment.FechaFin=DateTimeOffset.UtcNow;assignment.KilometrajeDesmontaje=end;assignment.KilometrajeRecorrido=assignment.KilometrajeMontaje.HasValue?end-assignment.KilometrajeMontaje:null;assignment.UsuarioModificacion=usuario;
        if(assignment.KilometrajeRecorrido.HasValue)tire.KilometrajeAcumulado+=assignment.KilometrajeRecorrido.Value;
    }
    private static void ActualizarOdometro(Vehiculo vehicle,decimal? odometer)=>vehicle.Kilometraje=KilometrajeOperacion.Validar(odometer,vehicle.Kilometraje);
    public static AsignacionLlantaPosicion? AsignacionConsistente(PosicionVehiculo posicion,Guid? esperada,IEnumerable<AsignacionLlantaPosicion> asignaciones)
    {
        var rows=asignaciones.Take(2).ToList();
        if(rows.Count>1)throw new ConflictoException($"La posición {posicion.Codigo} tiene más de una asignación activa. Requiere corrección de datos.");
        if(posicion.LlantaActualId!=esperada)throw new ConflictoException($"La posición {posicion.Codigo} cambió desde que se realizó la programación.");
        if(rows.FirstOrDefault()?.LlantaId!=esperada)throw new ConflictoException($"La posición {posicion.Codigo} no tiene una asignación activa consistente.");
        return rows.FirstOrDefault();
    }
    private static async Task<AsignacionLlantaPosicion?> AsignacionActiva(IQueryable<AsignacionLlantaPosicion> query,string referencia,CancellationToken ct)
    {
        var rows=await query.Include(a=>a.Llanta).Include(a=>a.PosicionVehiculo).ThenInclude(p=>p.EjeVehiculo).ThenInclude(e=>e.Vehiculo).Take(2).ToListAsync(ct);
        if(rows.Count>1)throw new ConflictoException($"Hay más de una asignación activa para {referencia}. Corrige la inconsistencia antes de montar.");
        return rows.FirstOrDefault();
    }
    private static TipoDestinoLlanta ParseDestino(string? value)=>Enum.TryParse<TipoDestinoLlanta>((value??"Otro").Replace("ó","o"),true,out var x)?x:TipoDestinoLlanta.Otro;
    private static string EstadoDestino(TipoDestinoLlanta destino)=>destino switch{TipoDestinoLlanta.Reparacion=>"EN_REPARACION",TipoDestinoLlanta.Reencauche=>"EN_REENCAUCHE",TipoDestinoLlanta.DisposicionFinal=>"DISPOSICION_FINAL",TipoDestinoLlanta.Traslado=>"EN_TRASLADO",_=>"DISPONIBLE"};
    private async Task<EstadoLlanta> ObtenerEstadoAsync(string code,CancellationToken ct)
    {
        var legacy=code switch{"MONTADA"=>"MON","DISPONIBLE"=>"DIS","EN_REPARACION"=>"REP","EN_REENCAUCHE"=>"REE",_=>code};
        var state=await db.EstadosLlanta.Where(x=>x.Activo&&(x.Codigo==code||x.Codigo==legacy)).OrderByDescending(x=>x.Codigo==code).FirstOrDefaultAsync(ct);
        if(state is null)throw new ValidacionException($"No está configurado el estado {code}.");
        return state;
    }
    private static MovimientoDto Map(Movimiento x)=>new(x.Id,x.Numero,x.Tipo,x.Motivo,x.FechaCreacion,x.Detalles.Select(d=>new MovimientoDetalleDto(d.LlantaId,d.Llanta?.Codigo??d.LlantaId.ToString(),d.PosicionOrigenId?.ToString(),d.PosicionDestinoId?.ToString()??d.DestinoDescripcion??d.TipoDestino.ToString())).ToList());
}

public sealed record SalidaKilometraje(string Llanta,string Posicion,decimal? KilometrajeMontaje);
public static class KilometrajeOperacion
{
 public static decimal Validar(decimal? ingresado,decimal? odometro,IEnumerable<SalidaKilometraje>? salientes=null)
 {
  if(!ingresado.HasValue||ingresado.Value<0)throw new ValidacionException("Ingresa un kilometraje válido mayor o igual a cero.");
  if(odometro.HasValue&&ingresado.Value<odometro.Value)throw new ValidacionException($"El kilometraje ingresado no puede ser menor al odómetro actual del vehículo ({Formato(odometro.Value)} km).");
  foreach(var s in salientes??[])
   if(s.KilometrajeMontaje.HasValue&&ingresado.Value<s.KilometrajeMontaje.Value)throw new ValidacionException($"La llanta {s.Llanta} de la posición {s.Posicion} fue montada en {Formato(s.KilometrajeMontaje.Value)} km. El kilometraje actual ingresado ({Formato(ingresado.Value)} km) no es válido.");
  return ingresado.Value;
 }
 private static string Formato(decimal valor)=>valor.ToString("#,0.##",System.Globalization.CultureInfo.GetCultureInfo("es-CO"));
}

