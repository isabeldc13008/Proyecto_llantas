using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SistemaLlantas.Api.Security;
using SistemaLlantas.Application.Common;
using SistemaLlantas.Application.Operaciones;
using SistemaLlantas.Domain.Entities;

namespace SistemaLlantas.Api.Controllers;

public sealed partial class OperacionesController
{
 private async Task<ActionResult<SolicitudOperacionDto>> SolicitarRotacion(CrearSolicitudOperacionDto dto,CancellationToken ct)
 {
  var movimientos=dto.Rotaciones!;
  if(movimientos.Count is <2 or >100||movimientos.Any(m=>m is null))throw new ValidacionException("La rotación múltiple requiere al menos dos movimientos.");
  if(string.IsNullOrWhiteSpace(dto.Motivo)||dto.Motivo.Length>500||(dto.Observaciones?.Length??0)>1000)throw new ValidacionException("Ingresa el motivo (máximo 500 caracteres) y observaciones válidas.");
  if(!dto.KilometrajeVehiculo.HasValue||dto.KilometrajeVehiculo<0)throw new ValidacionException("Ingresa el kilometraje actual.");
  var a=User.AlcanceCentros();Guid primero=Guid.Empty;
  await db.Database.CreateExecutionStrategy().ExecuteAsync(async()=>{
   db.ChangeTracker.Clear();primero=Guid.Empty;
   await using var tx=await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable,ct);
   var origen=movimientos[0].PosicionOrigenId;
   var vehiculo=await db.PosicionesVehiculo.Where(p=>p.Id==origen).Select(p=>p.EjeVehiculo.Vehiculo).SingleOrDefaultAsync(ct)??throw new ConflictoException("La posición ya no existe. Actualiza el vehículo.");
   if(!a.Autoriza(vehiculo.CentroId))throw new UnauthorizedAccessException("El vehículo está fuera de tus centros autorizados.");
   SistemaLlantas.Infrastructure.Services.KilometrajeOperacion.Validar(dto.KilometrajeVehiculo,vehiculo.Kilometraje);
   var grupo=Guid.NewGuid();
   var filas=movimientos.Select(m=>new SolicitudOperacion{GrupoOperacionId=grupo,Tipo="Rotación",Estado=EstadoSolicitudOperacion.PENDIENTE_APROBACION,CentroId=vehiculo.CentroId,LlantaId=m.LlantaId,PosicionOrigenId=m.PosicionOrigenId,PosicionDestinoId=m.PosicionDestinoId,TipoDestino="Posicion",Motivo=dto.Motivo.Trim(),Observaciones=dto.Observaciones,KilometrajeVehiculo=dto.KilometrajeVehiculo,ActividadProgramadaId=dto.ActividadProgramadaId,Solicitante=Usuario(),UsuarioCreacion=Usuario()}).ToList();
   await service.ValidarRotacionAsync(filas,a,ct);
   var llantas=filas.Select(f=>f.LlantaId).ToArray();
   if(await db.SolicitudesOperacion.AnyAsync(s=>s.Activo&&llantas.Contains(s.LlantaId)&&(s.Estado==EstadoSolicitudOperacion.PENDIENTE_APROBACION||s.Estado==EstadoSolicitudOperacion.APROBADO),ct))throw new ConflictoException("Una de las llantas ya tiene una solicitud pendiente en Autorizaciones.");
   if(dto.ActividadProgramadaId.HasValue)await VincularRotacionMultiple(dto.ActividadProgramadaId.Value,vehiculo.Id,filas,a,ct);
   db.SolicitudesOperacion.AddRange(filas);await db.SaveChangesAsync(ct);await tx.CommitAsync(ct);primero=filas[0].Id;
  });
  return Created(string.Empty,await ObtenerSolicitud(primero,a,ct));
 }
 private async Task VincularRotacionMultiple(Guid actividadId,Guid vehiculoId,IReadOnlyList<SolicitudOperacion> filas,AlcanceCentros a,CancellationToken ct)
 {
  var activity=await db.ActividadesProgramadas.Include(x=>x.TecnicoUsuario).SingleOrDefaultAsync(x=>x.Id==actividadId&&x.Activo&&(a.VerTodos||a.CentroIds.Contains(x.CentroId)),ct)??throw new ValidacionException("La programación no es válida para esta operación.");
  if(activity.TecnicoId!=Usuario()&&activity.TecnicoId!=Usuario()+".local"&&activity.TecnicoUsuario?.Username!=Usuario())throw AccesoActividad.OtroTecnico();
  if(!TiposActividad.EsRotacion(activity.TipoActividad)||activity.Estado is EstadoActividad.Cumplida or EstadoActividad.Cancelada)throw new ValidacionException("La programación no es una rotación abierta.");
  if(activity.VehiculoId!=vehiculoId)throw new ValidacionException("Las posiciones no pertenecen al vehículo programado.");
  if((activity.LlantaId.HasValue&&!filas.Any(f=>f.LlantaId==activity.LlantaId))||(activity.PosicionVehiculoId.HasValue&&!filas.Any(f=>f.PosicionOrigenId==activity.PosicionVehiculoId||f.PosicionDestinoId==activity.PosicionVehiculoId)))throw new ValidacionException("La rotación no corresponde a la llanta o posición programada.");
  if(await db.SolicitudesOperacion.AnyAsync(s=>s.Activo&&s.ActividadProgramadaId==activity.Id&&s.Tipo!="RESERVA"&&(s.Estado==EstadoSolicitudOperacion.PENDIENTE_APROBACION||s.Estado==EstadoSolicitudOperacion.APROBADO||s.Estado==EstadoSolicitudOperacion.EJECUTADO),ct))throw new ConflictoException("La actividad ya tiene una rotación solicitada.");
  activity.Estado=EstadoActividad.EnEjecucion;activity.FechaInicioReal??=DateTimeOffset.UtcNow;activity.UsuarioModificacion=Usuario();
 }
 // Las rotaciones múltiples se aprueban o rechazan completas: media rotación dejaría dos llantas en un mismo puesto.
 private async Task ResolverRotacion(SolicitudOperacion item,ResolverSolicitudDto dto,AlcanceCentros a,CancellationToken ct)
 {
  var filas=await db.SolicitudesOperacion.Where(s=>s.Activo&&s.GrupoOperacionId==item.GrupoOperacionId).ToListAsync(ct);
  if(filas.Any(f=>f.Estado!=EstadoSolicitudOperacion.PENDIENTE_APROBACION))throw new ConflictoException("La rotación ya fue procesada. Actualiza Autorizaciones.");
  if(filas.Any(f=>f.Solicitante==Usuario())&&!User.HasClaim("permiso","operaciones.aprobar_propia"))throw new UnauthorizedAccessException("No puede resolver su propia solicitud.");
  if(!dto.Aprobar&&(string.IsNullOrWhiteSpace(dto.Motivo)||dto.Motivo.Length>500))throw new ValidacionException("El motivo de rechazo es obligatorio (máximo 500 caracteres).");
  if(dto.Aprobar)await ValidarActividadVigente(item,ct);
  foreach(var f in filas){f.Aprobador=Usuario();f.FechaDecision=DateTimeOffset.UtcNow;f.Estado=dto.Aprobar?EstadoSolicitudOperacion.APROBADO:EstadoSolicitudOperacion.RECHAZADO;f.MotivoRechazo=dto.Aprobar?null:dto.Motivo!.Trim();}
  if(!dto.Aprobar){await db.SaveChangesAsync(ct);return;}
  await service.EjecutarRotacionAsync(filas,Usuario(),a,ct);
  await CerrarRotacion(item,ct);
 }
}
