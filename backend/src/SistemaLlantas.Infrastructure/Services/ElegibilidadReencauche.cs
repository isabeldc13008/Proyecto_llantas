using Microsoft.EntityFrameworkCore;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Infrastructure.Services;

// Llantas para las que se puede pedir reencauche: disponibles, ya retiradas para reencauche o montadas,
// siempre sin otra orden activa. La montada se desmonta después de aprobar y no se envía antes.
public static class ElegibilidadReencauche
{
    public static IQueryable<Llanta> Consulta(LlantasDbContext db)
    {
        var libres = LlantasDisponibles.Consulta(db).Select(x => x.Id);
        return db.Llantas.AsNoTracking().Where(x => x.Activo && !x.EstadoLlanta.EsDisposicionFinal
            && (libres.Contains(x.Id)
                || db.AsignacionesLlantaPosicion.Any(a => a.LlantaId == x.Id && a.EsActiva)
                || ((x.EstadoLlanta.Codigo == "EN_REENCAUCHE" || x.EstadoLlanta.Codigo == "REE")
                    && !db.PosicionesVehiculo.Any(p => p.LlantaActualId == x.Id)))
            && !db.OrdenesServicioLlanta.Any(o => o.Activo && o.LlantaId == x.Id && o.Estado != "CERRADA" && o.Estado != "RECHAZADA"
                && o.Estado != "NO_REPARABLE" && o.Estado != "DISPOSICION_FINAL" && o.Estado != "RETORNADA_INVENTARIO"));
    }
}
