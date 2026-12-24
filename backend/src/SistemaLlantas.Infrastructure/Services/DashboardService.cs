using Microsoft.EntityFrameworkCore;
using SistemaLlantas.Application.Common;
using SistemaLlantas.Application.Dashboard;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Infrastructure.Services;

public sealed class DashboardService(LlantasDbContext db):IDashboardService
{
 public async Task<DashboardResumenDto> ObtenerAsync(Guid? centroId,AlcanceCentros alcance,CancellationToken ct)
 {
  if(centroId.HasValue&&(!alcance.Autoriza(centroId.Value)||!await db.Centros.AnyAsync(x=>x.Id==centroId&&x.Activo,ct)))throw new UnauthorizedAccessException("El centro solicitado no pertenece a su alcance.");
  var allowed=await db.Centros.AsNoTracking().Where(x=>x.Activo&&(alcance.VerTodos||alcance.CentroIds.Contains(x.Id))).Select(x=>x.Id).ToListAsync(ct);
  if(centroId.HasValue)allowed=allowed.Where(x=>x==centroId.Value).ToList();
  var now=DateTimeOffset.UtcNow;var start=now.Date;var end=start.AddDays(1);
  var tires=db.Llantas.AsNoTracking().Where(x=>allowed.Contains(x.CentroId));
  var vehicles=db.Vehiculos.AsNoTracking().Where(x=>x.Activo&&allowed.Contains(x.CentroId));
  var activities=db.ActividadesProgramadas.AsNoTracking().Where(x=>x.Activo&&allowed.Contains(x.CentroId));
  var openAlerts=db.AlertasInspeccion.AsNoTracking().Where(x=>x.Activo&&allowed.Contains(x.CentroId)&&(x.Estado==EstadoAlerta.ABIERTA||x.Estado==EstadoAlerta.EN_PROCESO));
  var mounted=await db.AsignacionesLlantaPosicion.AsNoTracking().CountAsync(x=>x.Activo&&x.EsActiva&&allowed.Contains(x.Llanta.CentroId),ct);
  var libres=LlantasDisponibles.Consulta(db).Select(d=>d.Id);
  var available=await tires.CountAsync(x=>libres.Contains(x.Id),ct);
  var repair=await tires.CountAsync(x=>x.EstadoLlanta.Codigo.Contains("REPAR"),ct);var retread=await tires.CountAsync(x=>x.EstadoLlanta.Codigo.Contains("REENCAUCH"),ct);var disposal=await tires.CountAsync(x=>x.EstadoLlanta.EsDisposicionFinal||x.EstadoLlanta.Codigo.Contains("DISPOS"),ct);
  var vehicleState=vehicles.Select(v=>new{v.Id,v.CentroId,Required=v.Ejes.SelectMany(e=>e.Posiciones).Count(p=>p.Activo),Covered=v.Ejes.SelectMany(e=>e.Posiciones).Count(p=>p.Activo&&p.LlantaActualId!=null)});
  var controlled=await vehicleState.CountAsync(ct);var incomplete=await vehicleState.CountAsync(x=>x.Required>0&&x.Covered<x.Required,ct);var complete=await vehicleState.CountAsync(x=>x.Required>0&&x.Covered==x.Required,ct);
  var overdue=activities.Where(x=>(x.Estado==EstadoActividad.Pendiente||x.Estado==EstadoActividad.Vencida)&&(x.FechaFinProgramada??x.FechaProgramada)<now);
  var inspectionsOverdue=await overdue.CountAsync(x=>x.TipoActividad.Contains("Inspe"),ct);var pending=await activities.CountAsync(x=>x.Estado==EstadoActividad.Pendiente||x.Estado==EstadoActividad.EnEjecucion||x.Estado==EstadoActividad.Vencida,ct);
  var alertCount=await openAlerts.CountAsync(ct);var attentionCount=alertCount+incomplete+await overdue.CountAsync(ct);
  var alertVehicleIds=openAlerts.Select(x=>x.VehiculoId).Distinct();var vehiclesAlert=await vehicleState.CountAsync(x=>alertVehicleIds.Contains(x.Id),ct);
  var attention=await openAlerts.OrderByDescending(x=>x.Tipo.Contains("CRIT")).ThenBy(x=>x.FechaCreacion).Take(6).Select(x=>new DashboardAtencionDto(x.Tipo.Contains("CRIT")||x.Tipo.Contains("PROFUNDIDAD")?"CRITICA":"ALTA","ALERTA",x.InspeccionDetalle.Llanta!=null?x.InspeccionDetalle.Llanta.Codigo:null,x.Inspeccion.Vehiculo.Placa,x.Inspeccion.Centro.Nombre,x.Descripcion,x.FechaCreacion,"/alertas")).ToListAsync(ct);
  if(attention.Count<8)attention.AddRange(await vehicles.Where(v=>v.Ejes.SelectMany(e=>e.Posiciones).Any()&&v.Ejes.SelectMany(e=>e.Posiciones).Any(p=>p.Activo&&p.LlantaActualId==null)).OrderBy(v=>v.Placa).Take(8-attention.Count).Select(v=>new DashboardAtencionDto("ALTA","VEHICULO",null,v.Placa,v.Centro.Nombre,"Vehículo con una o más posiciones sin llanta",v.FechaModificacion??v.FechaCreacion,"/vehiculos?estado=incompleto")).ToListAsync(ct));
  if(attention.Count<8)attention.AddRange(await overdue.OrderBy(x=>x.FechaFinProgramada??x.FechaProgramada).Take(8-attention.Count).Select(x=>new DashboardAtencionDto("MEDIA","PROGRAMACION",x.LlantaId.HasValue?db.Llantas.Where(t=>t.Id==x.LlantaId).Select(t=>t.Codigo).FirstOrDefault():null,x.Vehiculo!=null?x.Vehiculo.Placa:null,x.Centro.Nombre,x.TipoActividad+" vencida",x.FechaFinProgramada??x.FechaProgramada,"/programacion?estado=vencida")).ToListAsync(ct));
  var today=await activities.Where(x=>(x.FechaFinProgramada??x.FechaProgramada)>=start&&(x.FechaFinProgramada??x.FechaProgramada)<end||((x.Estado==EstadoActividad.Pendiente||x.Estado==EstadoActividad.Vencida)&&(x.FechaFinProgramada??x.FechaProgramada)<start)).OrderBy(x=>x.FechaFinProgramada??x.FechaProgramada).Take(8).Select(x=>new DashboardHoyDto(x.Id,x.TipoActividad,x.FechaFinProgramada??x.FechaProgramada,x.Centro.Nombre,x.Vehiculo!=null?x.Vehiculo.NumeroInterno+" · "+x.Vehiculo.Placa:null,x.Estado==EstadoActividad.Pendiente&&(x.FechaFinProgramada??x.FechaProgramada)<now?"Vencida":x.Estado.ToString(),"/programacion")).ToListAsync(ct);
  var centerRows=await db.Centros.AsNoTracking().Where(c=>allowed.Contains(c.Id)).OrderBy(c=>c.Nombre).Select(c=>new{c.Id,c.Nombre,Llantas=db.Llantas.Count(t=>t.CentroId==c.Id),Vehiculos=db.Vehiculos.Count(v=>v.Activo&&v.CentroId==c.Id),Criticas=db.AlertasInspeccion.Count(a=>a.Activo&&a.CentroId==c.Id&&(a.Estado==EstadoAlerta.ABIERTA||a.Estado==EstadoAlerta.EN_PROCESO)&&(a.Tipo.Contains("CRIT")||a.Tipo.Contains("PROFUNDIDAD"))),Vencidas=db.ActividadesProgramadas.Count(a=>a.Activo&&a.CentroId==c.Id&&a.TipoActividad.Contains("Inspe")&&(a.FechaFinProgramada??a.FechaProgramada)<now&&(a.Estado==EstadoActividad.Pendiente||a.Estado==EstadoActividad.Vencida)),Pendientes=db.ActividadesProgramadas.Count(a=>a.Activo&&a.CentroId==c.Id&&(a.Estado==EstadoActividad.Pendiente||a.Estado==EstadoActividad.EnEjecucion||a.Estado==EstadoActividad.Vencida))}).ToListAsync(ct);
  var centers=centerRows.Select(x=>new DashboardCentroDto(x.Id,x.Nombre,x.Llantas,x.Vehiculos,x.Criticas,x.Vencidas,x.Pendientes,x.Criticas>0?"Crítico":x.Vencidas>0||x.Pendientes>0?"Atención":"Estable")).ToList();
  var total=await tires.CountAsync(ct);var other=Math.Max(0,total-mounted-available-repair-retread);
  var novedades=await NovedadesAsync(allowed,vehicles,now,ct);
  return new(new(total,mounted,available,attentionCount,inspectionsOverdue,incomplete,repair,retread,disposal,pending),attention.OrderBy(x=>x.Prioridad=="CRITICA"?0:x.Prioridad=="ALTA"?1:2).Take(8).ToList(),today,new(controlled,complete,incomplete,vehiclesAlert,controlled>0?Math.Round(complete*100m/controlled,1):null),new(mounted,available,repair,retread,other),centers,novedades);
 }

 // Datos informativos; no aplica umbrales de reemplazo, solo ordena lo registrado.
 private async Task<DashboardNovedadesDto> NovedadesAsync(List<Guid> allowed,IQueryable<Vehiculo> vehicles,DateTimeOffset now,CancellationToken ct)
 {
  var finalizadas=db.Inspecciones.AsNoTracking().Where(i=>i.Activo&&i.Estado==EstadoInspeccion.Finalizada&&allowed.Contains(i.CentroId));
  var montadas=await db.AsignacionesLlantaPosicion.AsNoTracking().Where(a=>a.Activo&&a.EsActiva&&allowed.Contains(a.Llanta.CentroId))
   .Select(a=>new{a.Llanta.Codigo,a.PosicionVehiculo.EjeVehiculo.Vehiculo.Placa,Posicion=a.PosicionVehiculo.Codigo,Centro=a.Llanta.Centro.Nombre,
    Ultima=db.InspeccionesDetalle.Where(d=>d.LlantaId==a.LlantaId&&d.Inspeccion.Activo&&d.Inspeccion.Estado==EstadoInspeccion.Finalizada&&(d.ProfundidadExterior!=null||d.ProfundidadCentro!=null||d.ProfundidadInterior!=null))
     .OrderByDescending(d=>d.Inspeccion.FechaCreacion).Select(d=>new{d.ProfundidadExterior,d.ProfundidadCentro,d.ProfundidadInterior,d.Inspeccion.FechaCreacion}).FirstOrDefault()}).ToListAsync(ct);
  var menor=montadas.Where(x=>x.Ultima!=null).Select(x=>new DashboardProfundidadDto(x.Codigo,x.Placa,x.Posicion,x.Centro,
    new[]{x.Ultima!.ProfundidadExterior,x.Ultima.ProfundidadCentro,x.Ultima.ProfundidadInterior}.Min()!.Value,x.Ultima.FechaCreacion))
   .OrderBy(x=>x.ProfundidadMinima).ThenBy(x=>x.LlantaCodigo).Take(5).ToList();

  var limite=now.AddDays(-30);
  var sinInspeccion=vehicles.Where(v=>!finalizadas.Any(i=>i.VehiculoId==v.Id&&i.FechaCreacion>=limite));
  var cuantos=await sinInspeccion.CountAsync(ct);
  var lista=await sinInspeccion.Select(v=>new{v.NumeroInterno,v.Placa,Centro=v.Centro.Nombre,Ultima=finalizadas.Where(i=>i.VehiculoId==v.Id).Max(i=>(DateTimeOffset?)i.FechaCreacion)})
   .OrderBy(x=>x.Ultima).ThenBy(x=>x.Placa).Take(5).ToListAsync(ct);

  var semana=now.AddDays(-7);var anterior=now.AddDays(-14);
  var movimientos=db.Movimientos.AsNoTracking().Where(m=>m.Activo&&allowed.Contains(m.CentroId));
  var cifras=new DashboardSemanaDto(
   await finalizadas.CountAsync(i=>i.FechaCreacion>=semana,ct),await finalizadas.CountAsync(i=>i.FechaCreacion>=anterior&&i.FechaCreacion<semana,ct),
   await movimientos.CountAsync(m=>m.FechaCreacion>=semana,ct),await movimientos.CountAsync(m=>m.FechaCreacion>=anterior&&m.FechaCreacion<semana,ct));
  var ultimos=await movimientos.OrderByDescending(m=>m.FechaCreacion).Take(5)
   .Select(m=>new DashboardMovimientoDto(m.Numero,m.Tipo,m.Centro.Nombre,m.FechaCreacion,m.Detalles.Select(d=>d.Llanta.Codigo).FirstOrDefault(),m.Detalles.Count)).ToListAsync(ct);

  return new(menor,cuantos,lista.Select(x=>new DashboardSinInspeccionDto(x.NumeroInterno,x.Placa,x.Centro,x.Ultima)).ToList(),cifras,ultimos);
 }
}
