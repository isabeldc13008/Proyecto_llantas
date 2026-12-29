using Microsoft.EntityFrameworkCore;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Api.Security;

/// <summary>Disposición final se aprueba en dos pasos, cada uno con su permiso, asignable desde Roles.</summary>
public static class PermisosDisposicion
{
    public const string Primera = "disposicion.primera_aprobacion";
    public const string Final = "disposicion.aprobacion_final";

    // Los crea la primera vez y les da su rol inicial; después manda lo que se marque en Roles.
    public static async Task AsegurarAsync(IServiceProvider services)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        try
        {
            await CrearAsync(db, Primera, "Primera aprobación de disposición final", "SUPERVISOR_ADMINISTRADOR",
                "modulos.disposicion.consultar", "servicios_llanta.consultar");
            await CrearAsync(db, Final, "Autorización final de disposición final", "ADMINISTRADOR");
        }
        catch (Exception error)
        {
            scope.ServiceProvider.GetRequiredService<ILoggerFactory>().CreateLogger(nameof(PermisosDisposicion))
                .LogError(error, "No se pudieron crear los permisos de aprobación de disposición final.");
        }
    }

    private static async Task CrearAsync(LlantasDbContext db, string codigo, string nombre, string rolInicial, params string[] acompanantes)
    {
        if (await db.PermisosSistema.IgnoreQueryFilters().AnyAsync(x => x.Codigo == codigo)) return;
        var permiso = new PermisoSistema { Codigo = codigo, Nombre = nombre, UsuarioCreacion = "sistema" };
        db.PermisosSistema.Add(permiso);
        var rol = await db.RolesSistema.Include(x => x.Permisos).SingleOrDefaultAsync(x => x.Codigo == rolInicial);
        if (rol is not null)
        {
            db.RolesPermisos.Add(new() { RolId = rol.Id, PermisoId = permiso.Id });
            var extra = await db.PermisosSistema.Where(x => acompanantes.Contains(x.Codigo)).Select(x => x.Id).ToListAsync();
            foreach (var id in extra.Where(id => rol.Permisos.All(x => x.PermisoId != id)))
                db.RolesPermisos.Add(new() { RolId = rol.Id, PermisoId = id });
        }
        await db.SaveChangesAsync();
    }
}
