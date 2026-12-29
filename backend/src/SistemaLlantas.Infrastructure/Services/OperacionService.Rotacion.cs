using Microsoft.EntityFrameworkCore;
using SistemaLlantas.Application.Common;
using SistemaLlantas.Domain.Entities;

namespace SistemaLlantas.Infrastructure.Services;

public sealed partial class OperacionService
{
    // Varias llantas cambian de posición a la vez: A→B, B→C, C→A. Nada se intercambia solo;
    // cada llanta desplazada debe traer su propio destino.
    public async Task ValidarRotacionAsync(IReadOnlyList<SolicitudOperacion> filas,AlcanceCentros alcance,CancellationToken ct)
    {
        if(filas.Count is <2 or >100)throw new ValidacionException("La rotación múltiple requiere al menos dos movimientos.");
        if(filas.Any(f=>!f.PosicionOrigenId.HasValue||!f.PosicionDestinoId.HasValue||f.PosicionOrigenId==f.PosicionDestinoId))throw new ValidacionException("Cada llanta necesita una posición de origen y otra distinta de destino.");
        var llantas=filas.Select(f=>f.LlantaId).ToArray();var origenes=filas.Select(f=>f.PosicionOrigenId!.Value).ToArray();var destinos=filas.Select(f=>f.PosicionDestinoId!.Value).ToArray();
        if(llantas.Distinct().Count()!=filas.Count||origenes.Distinct().Count()!=filas.Count)throw new ValidacionException("Cada llanta solo puede moverse una vez.");
        if(destinos.Distinct().Count()!=filas.Count)throw new ValidacionException("Dos llantas no pueden ir a la misma posición.");
        await ReglaLlantaTerminal.ValidarAsync(db,llantas,ct);
        var ids=origenes.Concat(destinos).Distinct().ToArray();
        var posiciones=await db.PosicionesVehiculo.AsNoTracking().Where(p=>ids.Contains(p.Id)&&p.Activo&&(alcance.VerTodos||alcance.CentroIds.Contains(p.EjeVehiculo.Vehiculo.CentroId))).Select(p=>new{p.Id,p.Codigo,p.EjeVehiculo.VehiculoId}).ToListAsync(ct);
        if(posiciones.Count!=ids.Length||posiciones.Select(p=>p.VehiculoId).Distinct().Count()!=1)throw new ValidacionException("La rotación requiere posiciones del mismo vehículo.");
        var activas=await db.AsignacionesLlantaPosicion.AsNoTracking().Where(a=>a.EsActiva&&ids.Contains(a.PosicionVehiculoId)).Select(a=>new{a.LlantaId,a.PosicionVehiculoId}).ToListAsync(ct);
        foreach(var f in filas)
            if(!activas.Any(a=>a.LlantaId==f.LlantaId&&a.PosicionVehiculoId==f.PosicionOrigenId))throw new ConflictoException("Una llanta ya no está en su posición de origen. Actualiza el vehículo.");
        foreach(var ocupada in activas.Where(a=>destinos.Contains(a.PosicionVehiculoId)&&!llantas.Contains(a.LlantaId)))
            throw new ConflictoException($"La posición {posiciones.Single(p=>p.Id==ocupada.PosicionVehiculoId).Codigo} está ocupada: indica a dónde va esa llanta.");
        if(await db.Llantas.AnyAsync(t=>llantas.Contains(t.Id)&&(!t.Activo||!t.EstadoLlanta.Activo||t.EstadoLlanta.EsDisposicionFinal),ct))throw new ConflictoException("El estado de una llanta no permite rotación.");
    }

    public async Task EjecutarRotacionAsync(IReadOnlyList<SolicitudOperacion> filas,string usuario,AlcanceCentros alcance,CancellationToken ct)
    {
        if(db.Database.CurrentTransaction is null)throw new InvalidOperationException("La rotación requiere una transacción.");
        await ValidarRotacionAsync(filas,alcance,ct);
        var kilometraje=filas[0].KilometrajeVehiculo??throw new ValidacionException("Ingresa el kilometraje actual.");
        var ids=filas.SelectMany(f=>new[]{f.PosicionOrigenId!.Value,f.PosicionDestinoId!.Value}).Distinct().ToArray();
        var posiciones=await db.PosicionesVehiculo.Include(p=>p.EjeVehiculo).ThenInclude(e=>e.Vehiculo).Where(p=>ids.Contains(p.Id)).ToDictionaryAsync(p=>p.Id,ct);
        var vehiculo=posiciones[ids[0]].EjeVehiculo.Vehiculo;
        var origenes=filas.Select(f=>f.PosicionOrigenId!.Value).ToArray();
        var activas=await db.AsignacionesLlantaPosicion.Include(a=>a.Llanta).Include(a=>a.PosicionVehiculo).ThenInclude(p=>p.EjeVehiculo).ThenInclude(e=>e.Vehiculo).Where(a=>a.EsActiva&&origenes.Contains(a.PosicionVehiculoId)).ToListAsync(ct);
        KilometrajeOperacion.Validar(kilometraje,vehiculo.Kilometraje,activas.Select(a=>new SalidaKilometraje((string.IsNullOrEmpty(a.Llanta.Serial)?a.Llanta.Codigo:a.Llanta.Serial),a.PosicionVehiculo.Codigo,a.KilometrajeMontaje)));
        var montada=await ObtenerEstadoAsync("MONTADA",ct);
        var movimiento=new Movimiento{Numero=$"MOV-{Guid.NewGuid():N}"[..28],Tipo="ROTACION",Motivo=filas[0].Motivo,Observaciones=filas[0].Observaciones,CentroId=activas[0].Llanta.CentroId,Usuario=usuario,UsuarioCreacion=usuario};
        var llantas=new Dictionary<Guid,Llanta>();
        foreach(var a in activas){llantas[a.LlantaId]=a.Llanta;CerrarAsignacion(a,kilometraje,a.Llanta,usuario);a.PosicionVehiculo.LlantaActualId=null;}
        foreach(var f in filas)movimiento.Detalles.Add(new(){LlantaId=f.LlantaId,PosicionOrigenId=f.PosicionOrigenId,PosicionDestinoId=f.PosicionDestinoId,TipoDestino=TipoDestinoLlanta.Posicion,DestinoDescripcion="Posicion",UsuarioCreacion=usuario});
        db.Movimientos.Add(movimiento);
        // Se liberan los índices únicos de asignación activa antes de volver a montar.
        await db.SaveChangesAsync(ct);
        foreach(var f in filas)
        {
            var destino=posiciones[f.PosicionDestinoId!.Value];var llanta=llantas[f.LlantaId];
            db.AsignacionesLlantaPosicion.Add(new(){LlantaId=llanta.Id,PosicionVehiculoId=destino.Id,MovimientoOrigenId=movimiento.Id,KilometrajeMontaje=kilometraje,UsuarioCreacion=usuario});
            destino.LlantaActualId=llanta.Id;llanta.EstadoLlanta=montada;llanta.EstadoLlantaId=montada.Id;llanta.UbicacionActual=$"{vehiculo.Placa} / {destino.Codigo}";
            f.MovimientoEjecutadoId=movimiento.Id;f.Estado=EstadoSolicitudOperacion.EJECUTADO;f.UsuarioModificacion=usuario;f.FechaModificacion=DateTimeOffset.UtcNow;
        }
        ActualizarOdometro(vehiculo,kilometraje);
        await db.SaveChangesAsync(ct);
    }
}
