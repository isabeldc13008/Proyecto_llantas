using Microsoft.EntityFrameworkCore;
using SistemaLlantas.Application.Common;
using SistemaLlantas.Application.Operaciones;
using SistemaLlantas.Application.Programacion;
using SistemaLlantas.Domain.Entities;
namespace SistemaLlantas.Infrastructure.Services;
public sealed partial class ProgramacionService
{
 private static bool EsMontaje(string tipo)=>tipo.Trim().Equals("Montaje",StringComparison.OrdinalIgnoreCase)||tipo.Trim().Equals("Cambio de juego",StringComparison.OrdinalIgnoreCase)||tipo.Trim().Equals("Reemplazar llanta",StringComparison.OrdinalIgnoreCase);
 private async Task<T> Transaccion<T>(Func<Task<T>> action,CancellationToken ct)
 {
  if(db.Database.CurrentTransaction is not null)return await action();
  return await db.Database.CreateExecutionStrategy().ExecuteAsync(async()=>{db.ChangeTracker.Clear();await using var tx=await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable,ct);var result=await action();await tx.CommitAsync(ct);return result;});
 }
 private async Task<ActividadProgramada> CrearTrabajo(GuardarProgramacionDto dto,string usuario,AlcanceCentros alcance,CancellationToken ct)
 {
  if(!string.IsNullOrWhiteSpace(dto.IdempotencyKey))
  {
   // Libera la clave única de una actividad cancelada o eliminada.
   var previas=await db.ActividadesProgramadas.IgnoreQueryFilters().Where(x=>x.IdempotencyKey==dto.IdempotencyKey&&(!x.Activo||x.Estado==EstadoActividad.Cancelada)&&(alcance.VerTodos||alcance.CentroIds.Contains(x.CentroId))).ToListAsync(ct);
   if(previas.Count>0){foreach(var previa in previas)previa.IdempotencyKey=null;await db.SaveChangesAsync(ct);}
  }
  if(!EsMontaje(dto.Tipo)){var regular=await Construir(dto,usuario,ct);db.ActividadesProgramadas.Add(regular);await db.SaveChangesAsync(ct);return regular;}
  await new OperacionService(db).ValidarAsignacionesAsync(dto.VehiculoId??Guid.Empty,dto.Asignaciones!,alcance,null,ct);
  var group=Guid.NewGuid();
  var activity=await Construir(dto,usuario,ct);
  activity.TipoActividad=dto.Tipo.Trim().Equals("Montaje",StringComparison.OrdinalIgnoreCase)?"Montaje":dto.Tipo.Trim().Equals("Reemplazar llanta",StringComparison.OrdinalIgnoreCase)?"Reemplazar llanta":"Cambio de juego";
  activity.GrupoProgramacionId=group;
  db.ActividadesProgramadas.Add(activity);
  foreach(var fila in dto.Asignaciones!)
  {
   var solicitud=new SolicitudOperacion(){Tipo=activity.TipoActividad,GrupoOperacionId=group,ActividadProgramadaId=activity.Id,CentroId=activity.CentroId,LlantaId=fila.LlantaId,PosicionDestinoId=fila.PosicionId,LlantaDesplazadaId=fila.LlantaActualId,TipoDestino="Posicion",DestinoDesplazada="Inventario",Motivo=dto.Motivo!.Trim(),Observaciones=dto.Observaciones,Estado=EstadoSolicitudOperacion.APROBADO,Solicitante=usuario,Aprobador=usuario,FechaDecision=DateTimeOffset.UtcNow,UsuarioCreacion=usuario};
   // Sin destino explícito la llanta retirada sigue yendo a Inventario.
   RevisionPosicionMontaje.AplicarDestino(solicitud,new(fila.DestinoRetirada??"Inventario",fila.PosicionRetiradaId,fila.CentroRetiradaId));
   solicitud.DestinoSolicitadoJson=System.Text.Json.JsonSerializer.Serialize(RevisionPosicionMontaje.Destino(solicitud));
   db.SolicitudesOperacion.Add(solicitud);
  }
  await new OperacionService(db).ValidarDestinosMontajeAsync(db.SolicitudesOperacion.Local.Where(s=>s.GrupoOperacionId==group).ToList(),alcance,ct);
  await db.SaveChangesAsync(ct);return activity;
 }
 private async Task CancelarTrabajo(Guid id,string motivo,string usuario,AlcanceCentros alcance,CancellationToken ct)
 {
  var item=await db.ActividadesProgramadas.SingleOrDefaultAsync(a=>a.Id==id&&a.Activo&&(alcance.VerTodos||alcance.CentroIds.Contains(a.CentroId)),ct)??throw new KeyNotFoundException("Programación no encontrada.");
  var rows=EsMontaje(item.TipoActividad)&&item.GrupoProgramacionId.HasValue?await db.ActividadesProgramadas.Where(a=>a.GrupoProgramacionId==item.GrupoProgramacionId&&a.Activo).ToListAsync(ct):[item];
  if(rows.Any(a=>!alcance.Autoriza(a.CentroId)))throw new UnauthorizedAccessException();
  if(rows.Any(a=>a.Estado==EstadoActividad.Cumplida))throw new ConflictoException("Una actividad cumplida no puede cancelarse.");
  var ids=rows.Select(a=>a.Id).ToArray();
  foreach(var a in rows){a.Estado=EstadoActividad.Cancelada;a.MotivoCancelacion=motivo.Trim();a.UsuarioModificacion=usuario;a.FechaModificacion=DateTimeOffset.UtcNow;}
  foreach(var s in await db.SolicitudesOperacion.Where(s=>s.ActividadProgramadaId.HasValue&&ids.Contains(s.ActividadProgramadaId.Value)&&(s.Estado==EstadoSolicitudOperacion.APROBADO||s.Estado==EstadoSolicitudOperacion.PENDIENTE_APROBACION||s.Estado==EstadoSolicitudOperacion.DEVUELTO)).ToListAsync(ct))
  {
   var before=RevisionPosicionMontaje.Foto(s);s.Estado=EstadoSolicitudOperacion.RECHAZADO;s.MotivoRechazo=motivo.Trim();s.FechaModificacion=DateTimeOffset.UtcNow;
   RevisionPosicionMontaje.Registrar(s,"CANCELAR_PROGRAMACION",usuario,motivo.Trim(),before);
  }
  await db.SaveChangesAsync(ct);
 }
 public async Task<ProgramacionDto> ReasignarAsync(Guid id,ReasignarProgramacionDto dto,string usuario,AlcanceCentros alcance,CancellationToken ct)
 {
  var motivo=dto.Motivo?.Trim();
  if(string.IsNullOrEmpty(motivo)||motivo.Length>500)throw new ValidacionException("El motivo de la reasignación es obligatorio (máximo 500 caracteres).");
  return await Transaccion(async()=>{
   var item=await db.ActividadesProgramadas.SingleOrDefaultAsync(a=>a.Id==id&&a.Activo&&(alcance.VerTodos||alcance.CentroIds.Contains(a.CentroId)),ct)??throw new KeyNotFoundException("Programación no encontrada.");
   var rows=item.GrupoProgramacionId.HasValue?await db.ActividadesProgramadas.Where(a=>a.GrupoProgramacionId==item.GrupoProgramacionId&&a.Activo).ToListAsync(ct):[item];
   if(rows.Any(a=>!alcance.Autoriza(a.CentroId)))throw new UnauthorizedAccessException();
   var open=rows.Where(a=>a.Estado is not (EstadoActividad.Cumplida or EstadoActividad.Cancelada)).ToList();
   if(!open.Contains(item))throw new ConflictoException("Una actividad cumplida o cancelada no puede reasignarse.");
   if(dto.RowVersion is {Length:>0}&&!item.RowVersion.SequenceEqual(dto.RowVersion))throw new ConflictoException("La programación fue modificada por otro usuario. Recarga e intenta de nuevo.");
   if(item.TecnicoUsuarioId==dto.TecnicoUsuarioId)throw new ValidacionException("Selecciona un técnico diferente al actual.");
   var tech=await db.UsuariosSistema.SingleOrDefaultAsync(x=>x.Id==dto.TecnicoUsuarioId&&x.Activo&&x.Rol.Codigo=="TECNICO"&&x.Centros.Any(c=>c.Activo&&c.CentroId==item.CentroId),ct)??throw new ValidacionException("El técnico no está activo o no pertenece al centro.");
   foreach(var a in open)
   {
    if(await db.ActividadesProgramadas.AnyAsync(x=>x.Activo&&x.Id!=a.Id&&x.Estado!=EstadoActividad.Cancelada&&x.TecnicoUsuarioId==tech.Id&&x.TipoActividad==a.TipoActividad&&x.VehiculoId==a.VehiculoId&&x.FechaProgramada==a.FechaProgramada&&x.PosicionVehiculoId==a.PosicionVehiculoId,ct))throw new ConflictoException("El técnico ya tiene una programación igual.");
    var nota=$"Reasignado de {a.TecnicoId} a {tech.Username} por {usuario} ({DateTimeOffset.UtcNow:yyyy-MM-dd}): {motivo}";
    var texto=string.IsNullOrWhiteSpace(a.Observaciones)?nota:$"{a.Observaciones}\n{nota}";
    // La columna admite 1000 caracteres: se conserva lo más reciente.
    a.Observaciones=texto.Length>1000?texto[^1000..]:texto;
    a.TecnicoUsuarioId=tech.Id;a.TecnicoId=tech.Username;a.ReasignadoPor=usuario;a.UsuarioModificacion=usuario;a.FechaModificacion=DateTimeOffset.UtcNow;
   }
   // Quien corrige una posición devuelta es el solicitante: pasa al nuevo técnico.
   var openIds=open.Select(a=>a.Id).ToArray();
   var porCorregir=await db.SolicitudesOperacion.Where(s=>s.Activo&&s.ActividadProgramadaId.HasValue&&openIds.Contains(s.ActividadProgramadaId.Value)&&(s.Estado==EstadoSolicitudOperacion.DEVUELTO||s.Estado==EstadoSolicitudOperacion.PENDIENTE_APROBACION)).ToListAsync(ct);
   foreach(var s in porCorregir.Where(RevisionPosicionMontaje.EsMontaje))
   {
    var before=RevisionPosicionMontaje.Foto(s);s.Solicitante=tech.Username;s.FechaModificacion=DateTimeOffset.UtcNow;
    RevisionPosicionMontaje.Registrar(s,"REASIGNAR",usuario,motivo,before);
   }
   await db.SaveChangesAsync(ct);return await Obtener(id,alcance,ct);
  },ct);
 }
}
