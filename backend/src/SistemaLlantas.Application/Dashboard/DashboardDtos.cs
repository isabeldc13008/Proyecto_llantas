using SistemaLlantas.Application.Common;

namespace SistemaLlantas.Application.Dashboard;

public sealed record DashboardMetricasDto(int TotalLlantas,int Montadas,int Disponibles,int AtencionRequerida,int InspeccionesVencidas,int VehiculosIncompletos,int EnReparacion,int EnReencauche,int DisposicionFinal,int ProgramacionesPendientes);
public sealed record DashboardAtencionDto(string Prioridad,string Tipo,string? LlantaCodigo,string? Placa,string Centro,string Descripcion,DateTimeOffset Fecha,string Ruta);
public sealed record DashboardHoyDto(Guid Id,string Tipo,DateTimeOffset Fecha,string Centro,string? Vehiculo,string Estado,string Ruta);
public sealed record DashboardFlotaDto(int VehiculosControlados,int VehiculosCompletos,int VehiculosIncompletos,int VehiculosConAlerta,decimal? PorcentajeCompletos);
public sealed record DashboardDistribucionDto(int Montadas,int Disponibles,int Reparacion,int Reencauche,int Otros);
public sealed record DashboardCentroDto(Guid Id,string Nombre,int Llantas,int Vehiculos,int AlertasCriticas,int InspeccionesVencidas,int Pendientes,string Estado);
public sealed record DashboardProfundidadDto(string LlantaCodigo,string Placa,string Posicion,string Centro,decimal ProfundidadMinima,DateTimeOffset FechaInspeccion);
public sealed record DashboardSinInspeccionDto(string NumeroInterno,string Placa,string Centro,DateTimeOffset? UltimaInspeccion);
public sealed record DashboardMovimientoDto(string Numero,string Tipo,string Centro,DateTimeOffset Fecha,string? LlantaCodigo,int Llantas);
public sealed record DashboardSemanaDto(int Inspecciones,int InspeccionesAnterior,int Movimientos,int MovimientosAnterior);
public sealed record DashboardNovedadesDto(IReadOnlyList<DashboardProfundidadDto> MenorProfundidad,int VehiculosSinInspeccion,IReadOnlyList<DashboardSinInspeccionDto> SinInspeccion,DashboardSemanaDto Semana,IReadOnlyList<DashboardMovimientoDto> Movimientos);
public sealed record DashboardResumenDto(DashboardMetricasDto Metrics,IReadOnlyList<DashboardAtencionDto> Attention,IReadOnlyList<DashboardHoyDto> Today,DashboardFlotaDto Fleet,DashboardDistribucionDto TireDistribution,IReadOnlyList<DashboardCentroDto> Centers,DashboardNovedadesDto Novedades);

public interface IDashboardService
{
    Task<DashboardResumenDto> ObtenerAsync(Guid? centroId,AlcanceCentros alcance,CancellationToken ct);
}
