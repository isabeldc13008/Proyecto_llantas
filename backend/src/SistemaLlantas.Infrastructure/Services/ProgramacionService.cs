using Microsoft.EntityFrameworkCore;
using SistemaLlantas.Application.Common;
using SistemaLlantas.Application.Programacion;
using SistemaLlantas.Application.Operaciones;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Infrastructure.Services;

public sealed partial class ProgramacionService(LlantasDbContext db):IProgramacionService
{
    public async Task<IReadOnlyList<ProgramacionDto>> ListarAsync(ProgramacionFiltro f,AlcanceCentros alcance,CancellationToken ct)
    {
        var q=Base(alcance);
        if(f.CentroId.HasValue)q=q.Where(x=>x.CentroId==f.CentroId);
        if(f.VehiculoId.HasValue)q=q.Where(x=>x.VehiculoId==f.VehiculoId);
        if(f.TecnicoUsuarioId.HasValue)q=q.Where(x=>x.TecnicoUsuarioId==f.TecnicoUsuarioId);
        if(!string.IsNullOrWhiteSpace(f.Tipo))q=q.Where(x=>x.TipoActividad.Contains(f.Tipo));
        if(!string.IsNullOrWhiteSpace(f.Prioridad))q=q.Where(x=>x.Prioridad==f.Prioridad);
        if(f.Desde.HasValue)q=q.Where(x=>(x.FechaFinProgramada??x.FechaProgramada)>=f.Desde);
        if(f.Hasta.HasValue)q=q.Where(x=>(x.FechaFinProgramada??x.FechaProgramada)<=f.Hasta);
        if(!string.IsNullOrWhiteSpace(f.Estado))
        {
            if(f.Estado.Equals("Vencida",StringComparison.OrdinalIgnoreCase))q=q.Where(x=>x.Estado==EstadoActividad.Vencida||(x.Estado==EstadoActividad.Pendiente&&(x.FechaFinProgramada??x.FechaProgramada)<DateTimeOffset.UtcNow));
            else if(f.Estado.Equals("Programada",StringComparison.OrdinalIgnoreCase))q=q.Where(x=>x.Estado==EstadoActividad.Pendiente&&(x.FechaFinProgramada??x.FechaProgramada)>=DateTimeOffset.UtcNow);
            else if(f.Estado.Equals("Finalizada",StringComparison.OrdinalIgnoreCase))q=q.Where(x=>x.Estado==EstadoActividad.Cumplida);
            else if(Enum.TryParse<EstadoActividad>(f.Estado.Replace(" ",string.Empty),true,out var state))q=q.Where(x=>x.Estado==state);
        }
        var rows=await q.OrderBy(x=>x.FechaFinProgramada??x.FechaProgramada).ToListAsync(ct);
        return rows.Select(Map).ToList();
    }

    public async Task<IReadOnlyList<TecnicoProgramacionDto>> TecnicosAsync(AlcanceCentros alcance,CancellationToken ct)=>await db.UsuariosSistema.AsNoTracking()
        .Where(x=>x.Activo&&x.Rol.Codigo=="TECNICO"&&(alcance.VerTodos||x.Centros.Any(c=>c.Activo&&alcance.CentroIds.Contains(c.CentroId))))
        .OrderBy(x=>x.Nombre).Select(x=>new TecnicoProgramacionDto(x.Id,x.Username,x.Nombre,x.Centros.Where(c=>c.Activo).Select(c=>c.CentroId).ToList())).ToListAsync(ct);

    public async Task<ProgramacionDto> CrearAsync(GuardarProgramacionDto dto,string usuario,AlcanceCentros alcance,CancellationToken ct)
    {
        return await Transaccion(async()=>{
        // Una clave de una actividad cancelada o eliminada no cuenta: se vuelve a programar.
        if(!string.IsNullOrWhiteSpace(dto.IdempotencyKey)){var existing=await Base(alcance).SingleOrDefaultAsync(x=>x.IdempotencyKey==dto.IdempotencyKey&&x.Estado!=EstadoActividad.Cancelada,ct);if(existing is not null)return Map(existing);}
        await Validar(dto,alcance,null,ct);var item=await CrearTrabajo(dto,usuario,alcance,ct);return await Obtener(item.Id,alcance,ct);
        },ct);
    }

    public async Task<IReadOnlyList<ProgramacionDto>> CrearMasivaAsync(ProgramacionMasivaDto dto,string usuario,AlcanceCentros alcance,CancellationToken ct)
    {
        if(dto.Actividades.Count==0)throw new ValidacionException("Incluya al menos una actividad.");
        var duplicates=dto.Actividades.GroupBy(Key).Where(x=>x.Count()>1).Select(x=>x.Key).ToList();if(duplicates.Count>0)throw new ConflictoException("La carga contiene programaciones duplicadas.");
        return await Transaccion<IReadOnlyList<ProgramacionDto>>(async()=>{var ids=new List<Guid>();
        foreach(var input in dto.Actividades){await Validar(input,alcance,null,ct);var item=await CrearTrabajo(input,usuario,alcance,ct);ids.Add(item.Id);}
        var rows=await Base(alcance).Where(x=>ids.Contains(x.Id)).OrderBy(x=>x.FechaProgramada).ToListAsync(ct);return rows.Select(Map).ToList();},ct);
    }

    public async Task<ProgramacionDto> ActualizarAsync(Guid id,GuardarProgramacionDto dto,string usuario,AlcanceCentros alcance,CancellationToken ct)
    {
        var item=await db.ActividadesProgramadas.SingleOrDefaultAsync(x=>x.Id==id&&(alcance.VerTodos||alcance.CentroIds.Contains(x.CentroId)),ct)??throw new KeyNotFoundException("Programación no encontrada.");
        if(EsMontaje(item.TipoActividad)||EsMontaje(dto.Tipo))throw new ConflictoException("Cancela el trabajo completo y prográmalo de nuevo para cambiar una asignación de montaje.");
        if(item.Estado is EstadoActividad.Cumplida or EstadoActividad.Cancelada)throw new ConflictoException("Una actividad cumplida o cancelada no puede editarse.");
        if(await db.SolicitudesOperacion.AnyAsync(s=>s.Activo&&s.ActividadProgramadaId==id&&(s.Estado==EstadoSolicitudOperacion.PENDIENTE_APROBACION||s.Estado==EstadoSolicitudOperacion.APROBADO),ct))throw new ConflictoException("La actividad tiene una solicitud en autorización; no puede editarse.");
        if(item.TecnicoUsuarioId!=dto.TecnicoUsuarioId)throw new ValidacionException("Para cambiar el técnico usa la opción Reasignar e indica el motivo.");
        var inicio=await Validar(dto,alcance,item,ct);if(dto.RowVersion is {Length:>0})db.Entry(item).Property(x=>x.RowVersion).OriginalValue=dto.RowVersion;
        var tech=await db.UsuariosSistema.SingleAsync(x=>x.Id==dto.TecnicoUsuarioId,ct);item.TipoActividad=TipoCanonico(dto.Tipo);item.FechaProgramada=inicio;item.FechaFinProgramada=dto.Fin;item.CentroId=dto.CentroId;item.VehiculoId=dto.VehiculoId;item.TecnicoUsuarioId=tech.Id;item.TecnicoId=tech.Username;item.Prioridad=dto.Prioridad;item.Observaciones=dto.Observaciones;if(dto.Alcance is not null)item.AlcanceIntervencion=NormalizarAlcance(dto.Alcance);if(dto.Origen is not null){item.Origen=NormalizarOrigen(dto.Origen);item.OrigenEntidadId=dto.OrigenEntidadId;}item.LlantaId=dto.LlantaId;item.PosicionVehiculoId=dto.PosicionVehiculoId;item.UsuarioModificacion=usuario;item.FechaModificacion=DateTimeOffset.UtcNow;await db.SaveChangesAsync(ct);return await Obtener(id,alcance,ct);
    }

    public async Task<ProgramacionDto> CancelarAsync(Guid id,CancelarProgramacionDto dto,string usuario,AlcanceCentros alcance,CancellationToken ct)
    {
        if(string.IsNullOrWhiteSpace(dto.Motivo))throw new ValidacionException("El motivo de cancelación es obligatorio.");
        return await Transaccion(async()=>{await CancelarTrabajo(id,dto.Motivo,usuario,alcance,ct);return await Obtener(id,alcance,ct);},ct);
    }

    public async Task EliminarAsync(Guid id,string usuario,AlcanceCentros alcance,CancellationToken ct)
    {
        var item=await db.ActividadesProgramadas.SingleOrDefaultAsync(x=>x.Id==id&&(alcance.VerTodos||alcance.CentroIds.Contains(x.CentroId)),ct)??throw new KeyNotFoundException("Programación no encontrada.");if(EsMontaje(item.TipoActividad)){await CancelarAsync(id,new("Programación eliminada por el administrador"),usuario,alcance,ct);return;}if(item.Estado!=EstadoActividad.Pendiente||item.FechaInicioReal.HasValue)throw new ConflictoException("Sólo puede eliminarse una actividad pendiente que no haya iniciado.");item.Activo=false;item.UsuarioModificacion=usuario;item.FechaModificacion=DateTimeOffset.UtcNow;await db.SaveChangesAsync(ct);
    }

    private IQueryable<ActividadProgramada> Base(AlcanceCentros scope)=>db.ActividadesProgramadas.AsNoTracking().Where(x=>x.Activo&&(scope.VerTodos||scope.CentroIds.Contains(x.CentroId))).Include(x=>x.Centro).Include(x=>x.Vehiculo).Include(x=>x.TecnicoUsuario);
    private async Task<ProgramacionDto> Obtener(Guid id,AlcanceCentros scope,CancellationToken ct)=>Map(await Base(scope).SingleAsync(x=>x.Id==id,ct));
    // Devuelve la fecha de inicio efectiva.
    private async Task<DateTimeOffset> Validar(GuardarProgramacionDto dto,AlcanceCentros alcance,ActividadProgramada? actual,CancellationToken ct)
    {
        var exclude=actual?.Id;var tipo=TipoCanonico(dto.Tipo);
        if((actual is null||!tipo.Equals(actual.TipoActividad,StringComparison.OrdinalIgnoreCase))&&!TiposNuevos.Contains(tipo))throw new ValidacionException("Tipo de trabajo no permitido para una programación nueva.");
        if(EsMontaje(dto.Tipo)){AsignacionesMontaje.ValidarNueva(dto.Tipo.Trim(),dto.Asignaciones);if(string.IsNullOrWhiteSpace(dto.Motivo))throw new ValidacionException("El motivo del montaje es obligatorio.");}
        NormalizarAlcance(dto.Alcance);
        var now=DateTimeOffset.UtcNow;var inicio=dto.Inicio??actual?.FechaProgramada??now;
        if(dto.Fin==default)throw new ValidacionException("La fecha límite es obligatoria.");
        // Al mover la fecha límite antes de un inicio futuro heredado, el inicio pasa a ser ahora.
        if(!dto.Inicio.HasValue&&dto.Fin<=inicio&&inicio>now)inicio=now;
        if(dto.Fin<=inicio)throw new ValidacionException("La fecha límite debe ser posterior a la fecha de inicio.");
        if(!alcance.Autoriza(dto.CentroId))throw new UnauthorizedAccessException("Centro no autorizado.");
        var origen=dto.Origen is null?actual?.Origen??"MANUAL":NormalizarOrigen(dto.Origen);
        var origenEntidad=dto.Origen is null?actual?.OrigenEntidadId:dto.OrigenEntidadId;
        if(origen is "ALERTA" or "INCONSISTENCIA")
        {
            if(actual is null&&!origenEntidad.HasValue)throw new ValidacionException("Este origen se asigna al programar desde una necesidad pendiente.");
            var cambioVinculo=actual is null||actual.Origen!=origen||actual.OrigenEntidadId!=origenEntidad;
            if(cambioVinculo&&origenEntidad.HasValue&&await db.ActividadesProgramadas.AnyAsync(x=>x.Activo&&x.Id!=exclude&&x.Origen==origen&&x.OrigenEntidadId==origenEntidad&&x.Estado!=EstadoActividad.Cancelada,ct))
                throw new ConflictoException(origen=="ALERTA"?"Ya existe una actividad vinculada a esta alerta. Su cierre no resuelve automáticamente el motivo.":"Ya existe una actividad vinculada a esta inconsistencia.");
        }
        if(!await db.Centros.AnyAsync(x=>x.Id==dto.CentroId&&x.Activo,ct))throw new KeyNotFoundException("Centro no encontrado.");
        if(dto.VehiculoId.HasValue){
            var veh=await db.Vehiculos.AsNoTracking().Where(x=>x.Id==dto.VehiculoId).Select(x=>new{x.CentroId,x.SGrupoOperativo}).FirstOrDefaultAsync(ct)??throw new KeyNotFoundException("Vehículo no encontrado.");
            var esT1=veh.SGrupoOperativo=="T1";
            if(!esT1&&veh.CentroId!=dto.CentroId)throw new ValidacionException("El vehículo T2 solo puede programarse para su propio centro.");
            if(!alcance.Autoriza(veh.CentroId))throw new UnauthorizedAccessException("Centro del vehículo no autorizado.");
        }
        if(!dto.VehiculoId.HasValue&&!dto.Tipo.Contains("administr",StringComparison.OrdinalIgnoreCase))throw new ValidacionException("El vehículo es obligatorio para esta actividad.");
        if(dto.LlantaId.HasValue || dto.PosicionVehiculoId.HasValue)
        {
            if(!dto.LlantaId.HasValue || !dto.PosicionVehiculoId.HasValue || !dto.VehiculoId.HasValue)
                throw new ValidacionException("El contexto de mantenimiento requiere llanta, posición y vehículo.");
            var mounts = db.AsignacionesLlantaPosicion.Where(x=>x.Activo && x.EsActiva && x.LlantaId==dto.LlantaId);
            if(await mounts.CountAsync(ct)!=1 || !await mounts.AnyAsync(x=>x.PosicionVehiculoId==dto.PosicionVehiculoId
                && x.PosicionVehiculo.EjeVehiculo.VehiculoId==dto.VehiculoId && x.PosicionVehiculo.EjeVehiculo.Vehiculo.CentroId==dto.CentroId
                && x.Llanta.CentroId==dto.CentroId && x.Llanta.Activo,ct))
                throw new ValidacionException("El montaje cambió o no es inequívoco. Actualiza el contexto de mantenimiento.");
            if(origen=="ALERTA")
            {
                if(!await db.AlertasInspeccion.AnyAsync(x=>x.Activo && x.Id==origenEntidad && x.LlantaId==dto.LlantaId
                    && x.PosicionVehiculoId==dto.PosicionVehiculoId && x.VehiculoId==dto.VehiculoId && x.CentroId==dto.CentroId
                    && (x.Estado==EstadoAlerta.ABIERTA || x.Estado==EstadoAlerta.EN_PROCESO),ct))
                    throw new ValidacionException("La alerta no corresponde al contexto de mantenimiento activo.");
            }
        }
        if(!await db.UsuariosSistema.AnyAsync(x=>x.Id==dto.TecnicoUsuarioId&&x.Activo&&x.Rol.Codigo=="TECNICO"&&x.Centros.Any(c=>c.Activo&&c.CentroId==dto.CentroId),ct))throw new ValidacionException("El técnico no está activo o no pertenece al centro.");
        // Los montajes guardan sus posiciones en las solicitudes; ValidarAsignacionesAsync ya impide repetirlas.
        var esMontaje=EsMontaje(tipo);
        if(await db.ActividadesProgramadas.AnyAsync(x=>x.Activo&&x.Id!=exclude&&x.Estado!=EstadoActividad.Cancelada&&x.TecnicoUsuarioId==dto.TecnicoUsuarioId&&x.TipoActividad==tipo&&x.VehiculoId==dto.VehiculoId
            &&(x.FechaProgramada==inicio||(!esMontaje&&x.Estado!=EstadoActividad.Cumplida&&x.FechaFinProgramada==dto.Fin&&x.PosicionVehiculoId==dto.PosicionVehiculoId&&x.OrigenEntidadId==origenEntidad)),ct))throw new ConflictoException("Ya existe una programación igual para el técnico, vehículo y fecha.");
        return inicio;
    }
    private async Task<ActividadProgramada> Construir(GuardarProgramacionDto dto,string usuario,CancellationToken ct){var tech=await db.UsuariosSistema.SingleAsync(x=>x.Id==dto.TecnicoUsuarioId,ct);return new(){TipoActividad=TipoCanonico(dto.Tipo),FechaProgramada=dto.Inicio??DateTimeOffset.UtcNow,AlcanceIntervencion=NormalizarAlcance(dto.Alcance),FechaFinProgramada=dto.Fin,CentroId=dto.CentroId,VehiculoId=dto.VehiculoId,TecnicoUsuarioId=tech.Id,TecnicoId=tech.Username,Prioridad=dto.Prioridad,Observaciones=dto.Observaciones,Origen=NormalizarOrigen(dto.Origen),OrigenEntidadId=dto.OrigenEntidadId,LlantaId=dto.LlantaId,PosicionVehiculoId=dto.PosicionVehiculoId,IdempotencyKey=dto.IdempotencyKey,UsuarioCreacion=usuario};}
    private ProgramacionDto Map(ActividadProgramada x){var end=x.FechaFinProgramada??x.FechaProgramada;var state=x.Estado switch{EstadoActividad.Pendiente when end<DateTimeOffset.UtcNow=>"Vencida",EstadoActividad.Pendiente=>"Programada",EstadoActividad.Cumplida=>"Finalizada",EstadoActividad.EnEjecucion=>"EnEjecucion",_=>x.Estado.ToString()};return new(x.Id,x.TipoActividad,x.FechaProgramada,x.FechaFinProgramada,x.CentroId,x.Centro.Nombre,x.VehiculoId,x.Vehiculo is null?"Sin vehículo":$"Interno {x.Vehiculo.NumeroInterno} - {x.Vehiculo.Placa}",x.TecnicoUsuarioId,x.TecnicoId,x.TecnicoUsuario?.Nombre??x.TecnicoId,x.Prioridad,state,Ruta(x),false,x.Observaciones,x.MotivoCancelacion,x.FechaFinReal,x.Origen,x.OrigenEntidadId,x.RowVersion,x.GrupoProgramacionId,x.LlantaId,x.PosicionVehiculoId){Alcance=AlcanceActividad.Codigos(x.AlcanceIntervencion)};}
    private static string NormalizarOrigen(string? value){var origin=(value??"MANUAL").Trim().ToUpperInvariant();return new[]{"PREVENTIVO","CORRECTIVO","AUDITORIA","NOVEDAD_VIA","ALERTA","INCONSISTENCIA","INSPECCION","SOLICITUD","MANUAL"}.Contains(origin)?origin:throw new ValidacionException("Origen de programación inválido.");}
    // Tipos admitidos al crear; Los heredados (incluida 'Inspección') solo se conservan.
    private static readonly string[] TiposNuevos=["Montaje","Reemplazar llanta","Cambio de juego","Reparación","Rotación de llantas"];
    private static readonly string[] CodigosAlcance=["DESMONTAJE","MONTAJE","ROTACION","REPARACION","OTRO"];
    private static string TipoCanonico(string tipo)=>TiposNuevos.FirstOrDefault(x=>x.Equals(tipo.Trim(),StringComparison.OrdinalIgnoreCase))??tipo.Trim();
    private static string? NormalizarAlcance(IReadOnlyList<string>? alcance)
    {
        var codes=(alcance??[]).Select(x=>(x??string.Empty).Trim().ToUpperInvariant()).Distinct().ToList();
        if(codes.Any(x=>!CodigosAlcance.Contains(x)))throw new ValidacionException("Alcance de la intervención inválido.");
        return codes.Count==0?null:string.Join(',',codes);
    }
    private static string Ruta(ActividadProgramada x){var query=$"actividadId={x.Id}&vehiculoId={x.VehiculoId}&tipo={Uri.EscapeDataString(x.TipoActividad)}";var tipo=x.TipoActividad.ToLowerInvariant();return tipo.Contains("inspe")?$"/inspecciones?{query}":tipo.Contains("mov")?$"/movimientos?{query}":$"/montajes?{query}";}
    private static string Key(GuardarProgramacionDto x)=>$"{x.TecnicoUsuarioId:N}|{x.VehiculoId:N}|{x.Tipo.Trim().ToUpperInvariant()}|{(x.Inicio??x.Fin):O}|{x.PosicionVehiculoId:N}|{x.OrigenEntidadId:N}|{string.Join(',',(x.Asignaciones??[]).Select(a=>a.PosicionId).Order())}";
}

