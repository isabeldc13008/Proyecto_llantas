using SistemaLlantas.Application.Common;

namespace SistemaLlantas.Application.Dashboard;

public sealed record DashboardMetricasDto(int TotalLlantas,int Montadas,int Disponibles,int AtencionRequerida,int InspeccionesVencidas,int VehiculosIncompletos,int EnReparacion,int EnReencauche,int DisposicionFinal,int ProgramacionesPendientes);
public sealed record DashboardAtencionDto(string Prioridad,string Tipo,string? LlantaCodigo,string? Placa,string Centro,string Descripcion,DateTimeOffset Fecha,string Ruta);
public sealed record DashboardHoyDto(Guid Id,string Tipo,DateTimeOffset Fecha,string Centro,string? Vehiculo,string Estado,string Ruta);
public sealed record DashboardFlotaDto(int VehiculosControlados,int VehiculosCompletos,int VehiculosIncompletos,int VehiculosConAlerta,decimal? PorcentajeCompletos);
public sealed record DashboardDistribucionDto(int Montadas,int Disponibles,int Reparacion,int Reencauche,int Otros);
public sealed record DashboardCentroDto(Guid Id,string Nombre,int Llantas,int Vehiculos,int AlertasCriticas,int InspeccionesVencidas,int Pendientes,string Estado);
public sealed record DashboardProfundidadDto(string LlantaCodigo,string Placa,string Posicion,string Centro,decimal ProfundidadMinima,DateTimeOffset FechaInspeccion);
public sealed record DashboardPendientesDto(int PorAprobar,int AprobadasSinEjecutar);
public sealed record DashboardRecomendacionDto(string Nombre,int Llantas,bool CandidataReencauche);
public sealed record DashboardSinInspeccionDto(string NumeroInterno,string Placa,string Centro,DateTimeOffset? UltimaInspeccion);
public sealed record DashboardInspeccionesDto(int Ultimos7Dias,int Anteriores7Dias,int Vehiculos,int SinInspeccion30Dias,IReadOnlyList<DashboardRecomendacionDto> Recomendaciones,IReadOnlyList<DashboardSinInspeccionDto> MasAtrasados);
// Pendientes, MenorProfundidad e Inspecciones llegan nulos si su consulta falla: el resto del tablero se muestra igual.
public sealed record DashboardResumenDto(DashboardMetricasDto Metrics,IReadOnlyList<DashboardAtencionDto> Attention,IReadOnlyList<DashboardHoyDto> Today,DashboardFlotaDto Fleet,DashboardDistribucionDto TireDistribution,IReadOnlyList<DashboardCentroDto> Centers,DashboardPendientesDto? Pendientes,IReadOnlyList<DashboardProfundidadDto>? MenorProfundidad,DashboardInspeccionesDto? Inspecciones);

public interface IDashboardService
{
    Task<DashboardResumenDto> ObtenerAsync(Guid? centroId,AlcanceCentros alcance,CancellationToken ct);
}
