using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using SistemaLlantas.Application.Common;
using SistemaLlantas.Application.Dashboard;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Infrastructure.Services;

public sealed class DashboardService(LlantasDbContext db,ILogger<DashboardService>? logger=null):IDashboardService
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
  // Una sola consulta agrupada: las subconsultas repetidas por vehículo agotaban el tiempo de espera en QA.
  var posiciones=await db.PosicionesVehiculo.AsNoTracking().Where(p=>p.Activo&&vehicles.Any(v=>v.Id==p.EjeVehiculo.VehiculoId))
   .GroupBy(p=>p.EjeVehiculo.VehiculoId).Select(g=>new{Requeridas=g.Count(),Cubiertas=g.Count(p=>p.LlantaActualId!=null)}).ToListAsync(ct);
  var controlled=await vehicles.CountAsync(ct);var incomplete=posiciones.Count(x=>x.Cubiertas<x.Requeridas);var complete=posiciones.Count(x=>x.Cubiertas==x.Requeridas);
  var overdue=activities.Where(x=>(x.Estado==EstadoActividad.Pendiente||x.Estado==EstadoActividad.Vencida)&&(x.FechaFinProgramada??x.FechaProgramada)<now);
  var inspectionsOverdue=await overdue.CountAsync(x=>x.TipoActividad.Contains("Inspe"),ct);var pending=await activities.CountAsync(x=>x.Estado==EstadoActividad.Pendiente||x.Estado==EstadoActividad.EnEjecucion||x.Estado==EstadoActividad.Vencida,ct);
  var alertCount=await openAlerts.CountAsync(ct);var attentionCount=alertCount+incomplete+await overdue.CountAsync(ct);
  var alertVehicleIds=openAlerts.Select(x=>x.VehiculoId).Distinct();var vehiclesAlert=await vehicles.CountAsync(x=>alertVehicleIds.Contains(x.Id),ct);
  var attention=await openAlerts.OrderByDescending(x=>x.Tipo.Contains("CRIT")).ThenBy(x=>x.FechaCreacion).Take(6).Select(x=>new DashboardAtencionDto(x.Tipo.Contains("CRIT")||x.Tipo.Contains("PROFUNDIDAD")?"CRITICA":"ALTA","ALERTA",x.InspeccionDetalle.Llanta!=null?(string.IsNullOrEmpty(x.InspeccionDetalle.Llanta.Serial)?x.InspeccionDetalle.Llanta.Codigo:x.InspeccionDetalle.Llanta.Serial):null,x.Inspeccion.Vehiculo.Placa,x.Inspeccion.Centro.Nombre,x.Descripcion,x.FechaCreacion,"/alertas")).ToListAsync(ct);
  if(attention.Count<8)attention.AddRange(await vehicles.Where(v=>v.Ejes.SelectMany(e=>e.Posiciones).Any()&&v.Ejes.SelectMany(e=>e.Posiciones).Any(p=>p.Activo&&p.LlantaActualId==null)).OrderBy(v=>v.Placa).Take(8-attention.Count).Select(v=>new DashboardAtencionDto("ALTA","VEHICULO",null,v.Placa,v.Centro.Nombre,"Vehículo con una o más posiciones sin llanta",v.FechaModificacion??v.FechaCreacion,"/vehiculos?estado=incompleto")).ToListAsync(ct));
  if(attention.Count<8)attention.AddRange(await overdue.OrderBy(x=>x.FechaFinProgramada??x.FechaProgramada).Take(8-attention.Count).Select(x=>new DashboardAtencionDto("MEDIA","PROGRAMACION",x.LlantaId.HasValue?db.Llantas.Where(t=>t.Id==x.LlantaId).Select(t=>t.Codigo).FirstOrDefault():null,x.Vehiculo!=null?x.Vehiculo.Placa:null,x.Centro.Nombre,x.TipoActividad+" vencida",x.FechaFinProgramada??x.FechaProgramada,"/programacion?estado=vencida")).ToListAsync(ct));
  var today=await activities.Where(x=>(x.FechaFinProgramada??x.FechaProgramada)>=start&&(x.FechaFinProgramada??x.FechaProgramada)<end||((x.Estado==EstadoActividad.Pendiente||x.Estado==EstadoActividad.Vencida)&&(x.FechaFinProgramada??x.FechaProgramada)<start)).OrderBy(x=>x.FechaFinProgramada??x.FechaProgramada).Take(8).Select(x=>new DashboardHoyDto(x.Id,x.TipoActividad,x.FechaFinProgramada??x.FechaProgramada,x.Centro.Nombre,x.Vehiculo!=null?x.Vehiculo.NumeroInterno+" · "+x.Vehiculo.Placa:null,x.Estado==EstadoActividad.Pendiente&&(x.FechaFinProgramada??x.FechaProgramada)<now?"Vencida":x.Estado.ToString(),"/programacion")).ToListAsync(ct);
  var centerRows=await db.Centros.AsNoTracking().Where(c=>allowed.Contains(c.Id)).OrderBy(c=>c.Nombre).Select(c=>new{c.Id,c.Nombre,Llantas=db.Llantas.Count(t=>t.CentroId==c.Id),Vehiculos=db.Vehiculos.Count(v=>v.Activo&&v.CentroId==c.Id),Criticas=db.AlertasInspeccion.Count(a=>a.Activo&&a.CentroId==c.Id&&(a.Estado==EstadoAlerta.ABIERTA||a.Estado==EstadoAlerta.EN_PROCESO)&&(a.Tipo.Contains("CRIT")||a.Tipo.Contains("PROFUNDIDAD"))),Vencidas=db.ActividadesProgramadas.Count(a=>a.Activo&&a.CentroId==c.Id&&a.TipoActividad.Contains("Inspe")&&(a.FechaFinProgramada??a.FechaProgramada)<now&&(a.Estado==EstadoActividad.Pendiente||a.Estado==EstadoActividad.Vencida)),Pendientes=db.ActividadesProgramadas.Count(a=>a.Activo&&a.CentroId==c.Id&&(a.Estado==EstadoActividad.Pendiente||a.Estado==EstadoActividad.EnEjecucion||a.Estado==EstadoActividad.Vencida))}).ToListAsync(ct);
  var centers=centerRows.Select(x=>new DashboardCentroDto(x.Id,x.Nombre,x.Llantas,x.Vehiculos,x.Criticas,x.Vencidas,x.Pendientes,x.Criticas>0?"Crítico":x.Vencidas>0||x.Pendientes>0?"Atención":"Estable")).ToList();
  var total=await tires.CountAsync(ct);var other=Math.Max(0,total-mounted-available-repair-retread);
  var pendientes=await OpcionalAsync("pendientes",()=>PendientesAsync(allowed,ct),ct);
  var menorProfundidad=await OpcionalAsync("menor profundidad",()=>MenorProfundidadAsync(allowed,ct),ct);
  var inspecciones=await OpcionalAsync("inspecciones",()=>InspeccionesAsync(allowed,vehicles,now,ct),ct);
  return new(new(total,mounted,available,attentionCount,inspectionsOverdue,incomplete,repair,retread,disposal,pending),attention.OrderBy(x=>x.Prioridad=="CRITICA"?0:x.Prioridad=="ALTA"?1:2).Take(8).ToList(),today,new(controlled,complete,incomplete,vehiclesAlert,controlled>0?Math.Round(complete*100m/controlled,1):null),new(mounted,available,repair,retread,other),centers,pendientes,menorProfundidad,inspecciones);
 }

 // Consultas planas y el cruce en memoria: las subconsultas por vehículo agotan el tiempo de espera.
 private async Task<DashboardInspeccionesDto> InspeccionesAsync(List<Guid> allowed,IQueryable<Vehiculo> vehicles,DateTimeOffset now,CancellationToken ct)
 {
  var limite=now.AddDays(-30);var semana=now.AddDays(-7);var anterior=now.AddDays(-14);
  var finalizadas=db.Inspecciones.AsNoTracking().Where(i=>i.Activo&&i.Estado==EstadoInspeccion.Finalizada&&allowed.Contains(i.CentroId));
  var recientes=await finalizadas.CountAsync(i=>i.FechaCreacion>=semana,ct);
  var previas=await finalizadas.CountAsync(i=>i.FechaCreacion>=anterior&&i.FechaCreacion<semana,ct);

  var flota=await vehicles.Select(v=>new{v.Id,v.NumeroInterno,v.Placa,Centro=v.Centro.Nombre}).ToListAsync(ct);
  var ultimas=await db.Inspecciones.AsNoTracking().Where(i=>i.Activo&&i.Estado==EstadoInspeccion.Finalizada&&vehicles.Any(v=>v.Id==i.VehiculoId))
   .GroupBy(i=>i.VehiculoId).Select(g=>new{VehiculoId=g.Key,Fecha=g.Max(i=>i.FechaCreacion)}).ToDictionaryAsync(x=>x.VehiculoId,x=>x.Fecha,ct);
  var sinInspeccion=flota.Select(v=>new DashboardSinInspeccionDto(v.NumeroInterno,v.Placa,v.Centro,ultimas.TryGetValue(v.Id,out var fecha)?fecha:null))
   .Where(v=>v.UltimaInspeccion==null||v.UltimaInspeccion<limite).OrderBy(v=>v.UltimaInspeccion).ThenBy(v=>v.Placa).ToList();

  // Cuenta cada llanta una vez, con la recomendación de su inspección más reciente.
  var detalles=await db.InspeccionesDetalle.AsNoTracking()
   .Where(d=>d.LlantaId!=null&&d.RecomendacionId!=null&&d.Inspeccion.Activo&&d.Inspeccion.Estado==EstadoInspeccion.Finalizada&&d.Inspeccion.FechaCreacion>=limite&&allowed.Contains(d.Inspeccion.CentroId))
   .Select(d=>new{d.LlantaId,d.Inspeccion.FechaCreacion,d.Recomendacion!.Nombre,d.Recomendacion.EsCandidataReencauche}).ToListAsync(ct);
  var recomendaciones=detalles.GroupBy(d=>d.LlantaId).Select(g=>g.OrderByDescending(d=>d.FechaCreacion).First())
   .GroupBy(d=>new{d.Nombre,d.EsCandidataReencauche}).Select(g=>new DashboardRecomendacionDto(g.Key.Nombre,g.Count(),g.Key.EsCandidataReencauche))
   .OrderByDescending(r=>r.Llantas).ThenBy(r=>r.Nombre).Take(5).ToList();

  return new(recientes,previas,flota.Count,sinInspeccion.Count,recomendaciones,sinInspeccion.Take(5).ToList());
 }

 // Una sección secundaria que falle queda en el registro y no tumba el tablero completo.
 private async Task<T?> OpcionalAsync<T>(string seccion,Func<Task<T>> consulta,CancellationToken ct) where T:class
 {
  try{return await consulta();}
  catch(Exception ex)when(!ct.IsCancellationRequested){logger?.LogError(ex,"Tablero: no se pudo consultar {Seccion}.",seccion);return null;}
 }

 private async Task<DashboardPendientesDto> PendientesAsync(List<Guid> allowed,CancellationToken ct)
 {
  var solicitudes=db.SolicitudesOperacion.AsNoTracking().Where(s=>s.Activo&&allowed.Contains(s.CentroId));
  return new(await solicitudes.CountAsync(s=>s.Estado==EstadoSolicitudOperacion.PENDIENTE_APROBACION,ct),
   await solicitudes.CountAsync(s=>s.Estado==EstadoSolicitudOperacion.APROBADO,ct));
 }

 // Informativo: no aplica umbrales de reemplazo, solo ordena lo registrado.
 private async Task<IReadOnlyList<DashboardProfundidadDto>> MenorProfundidadAsync(List<Guid> allowed,CancellationToken ct)
 {
  var montadas=await db.AsignacionesLlantaPosicion.AsNoTracking().Where(a=>a.Activo&&a.EsActiva&&allowed.Contains(a.Llanta.CentroId))
   .Select(a=>new{Codigo=(string.IsNullOrEmpty(a.Llanta.Serial)?a.Llanta.Codigo:a.Llanta.Serial),a.PosicionVehiculo.EjeVehiculo.Vehiculo.Placa,Posicion=a.PosicionVehiculo.Codigo,Centro=a.Llanta.Centro.Nombre,
    Ultima=db.InspeccionesDetalle.Where(d=>d.LlantaId==a.LlantaId&&d.Inspeccion.Activo&&d.Inspeccion.Estado==EstadoInspeccion.Finalizada&&(d.ProfundidadExterior!=null||d.ProfundidadCentro!=null||d.ProfundidadInterior!=null))
     .OrderByDescending(d=>d.Inspeccion.FechaCreacion).Select(d=>new{d.ProfundidadExterior,d.ProfundidadCentro,d.ProfundidadInterior,d.Inspeccion.FechaCreacion}).FirstOrDefault()}).ToListAsync(ct);
  var menor=montadas.Where(x=>x.Ultima!=null).Select(x=>new DashboardProfundidadDto(x.Codigo,x.Placa,x.Posicion,x.Centro,
    new[]{x.Ultima!.ProfundidadExterior,x.Ultima.ProfundidadCentro,x.Ultima.ProfundidadInterior}.Min()!.Value,x.Ultima.FechaCreacion))
   .OrderBy(x=>x.ProfundidadMinima).ThenBy(x=>x.LlantaCodigo).Take(5).ToList();
  return menor;
 }
}
