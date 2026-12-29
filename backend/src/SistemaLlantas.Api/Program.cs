using SistemaLlantas.Api.Security;
using SistemaLlantas.Api;
using SistemaLlantas.Api.Middleware;
using SistemaLlantas.Infrastructure;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddControllers();
builder.Services.AddDataProtection();
builder.Services.AddOpenApi();
builder.Services.AddProblemDetails();
builder.Services.AddSingleton(new LoginThrottle());
builder.Services.AddInfrastructure(builder.Configuration);
builder.AddApplicationAuthentication();
builder.Services.AddAuthorization(o =>
{
    o.FallbackPolicy=new Microsoft.AspNetCore.Authorization.AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build();
    o.AddPolicy("Inventario.Consultar", p =>
    p.RequireAuthenticatedUser()
     .RequireClaim("permiso", "modulos.inventario.consultar"));
    o.AddPolicy("Dashboard.Consultar",p=>p.RequireClaim("permiso","modulos.resumen.consultar"));
    o.AddPolicy("Analitica.Consultar",p=>p.RequireAuthenticatedUser().RequireClaim("permiso","modulos.analitica.consultar"));
    o.AddPolicy("Llantas.Consultar", p => p.RequireClaim("permiso", "llantas.consultar", "llantas.administrar"));
    o.AddPolicy("Llantas.Administrar", p => p.RequireClaim("permiso", "llantas.administrar"));
    o.AddPolicy("Catalogos.Administrar", p => p.RequireClaim("permiso", "catalogos.administrar"));
    o.AddPolicy("Inspecciones.Consultar", p => p.RequireClaim("permiso", "inspecciones.consultar", "inspecciones.crear", "inspecciones.autorizar_inconsistencia_llanta"));
    o.AddPolicy("Inspecciones.Crear", p => p.RequireClaim("permiso", "inspecciones.crear"));
    o.AddPolicy("Inspecciones.ReportarInconsistencia", p => p.RequireClaim("permiso", "inspecciones.reportar_inconsistencia", "inspecciones.crear"));
    o.AddPolicy("Inspecciones.AutorizarInconsistencia", p => p.RequireClaim("permiso", "inspecciones.autorizar_inconsistencia_llanta"));
    o.AddPolicy("Operaciones.Ejecutar", p => p.RequireClaim("permiso", "operaciones.ejecutar", "llantas.administrar"));
    o.AddPolicy("Actividades.ConsultarPropias", p => p.RequireAuthenticatedUser());
    o.AddPolicy("Vehiculos.Consultar", p => p.RequireClaim("permiso", "vehiculos.consultar", "vehiculos.administrar"));
    o.AddPolicy("Vehiculos.Administrar", p => p.RequireClaim("permiso", "vehiculos.administrar"));
    o.AddPolicy("Alertas.Consultar",p=>p.RequireClaim("permiso","alertas.consultar","alertas.gestionar","alertas.descartar"));
    o.AddPolicy("Alertas.Parametrizar",p=>p.RequireRole("ADMINISTRADOR","SUPERVISOR_ADMINISTRADOR").RequireClaim("permiso","alertas.parametrizar"));
    o.AddPolicy("Alertas.Gestionar",p=>p.RequireClaim("permiso","alertas.gestionar","alertas.descartar"));
    o.AddPolicy("Evidencias.Eliminar",p=>p.RequireClaim("permiso","inspecciones.gestionar_evidencias"));
    o.AddPolicy("Programacion.Consultar",p=>p.RequireClaim("permiso","programacion.consultar","programacion.administrar"));
    o.AddPolicy("Programacion.Administrar",p=>p.RequireClaim("permiso","programacion.administrar"));
    o.AddPolicy("Operaciones.Solicitar",p=>p.RequireClaim("permiso","operaciones.solicitar","operaciones.ejecutar","operaciones.aprobar"));
    o.AddPolicy("Operaciones.Aprobar",p=>p.RequireRole("ADMINISTRADOR","SUPERVISOR_ADMINISTRADOR","SUPERVISOR").RequireClaim("permiso","operaciones.aprobar"));
    o.AddPolicy("Operaciones.Montar",p=>p.RequireClaim("permiso","operaciones.montar"));
    o.AddPolicy("ServiciosLlanta.Consultar",p=>p.RequireClaim("permiso","servicios_llanta.consultar","servicios_llanta.gestionar","disposicion.primera_aprobacion","disposicion.aprobacion_final"));
    o.AddPolicy("ServiciosLlanta.Decidir",p=>p.RequireClaim("permiso","servicios_llanta.gestionar","disposicion.primera_aprobacion","disposicion.aprobacion_final"));
    o.AddPolicy("ServiciosLlanta.Gestionar",p=>p.RequireClaim("permiso","servicios_llanta.gestionar"));
    o.AddPolicy("ServiciosLlanta.Opcionar",p=>p.RequireClaim("permiso","servicios_llanta.opcionar","servicios_llanta.gestionar"));
    o.AddPolicy("CargaMasiva.Importar",p=>p.RequireClaim("permiso","carga_masiva.importar"));
    o.AddPolicy("Reportes.Exportar",p=>p.RequireClaim("permiso","reportes.exportar"));
});
builder.Services.AddCors(o => o.AddPolicy("Angular", p => p.WithOrigins(builder.Configuration["FrontendUrl"] ?? "http://localhost:4200").AllowAnyHeader().AllowAnyMethod()));

var app = builder.Build();
if(app.Environment.IsDevelopment() && builder.Configuration.GetValue<bool>("Authentication:SeedDevelopmentUsers")) await DevelopmentSecuritySeeder.SeedAsync(app.Services);
// En desarrollo los crea el sembrado, después de preparar la base.
if(!app.Environment.IsDevelopment()) await SistemaLlantas.Api.Security.PermisosDisposicion.AsegurarAsync(app.Services);
app.Use((context, next) =>
{
    context.Response.OnStarting(() =>
    {
        var headers = context.Response.Headers;
        headers.XContentTypeOptions = "nosniff";
        // SAMEORIGIN y no DENY: MSAL renueva el token en un iframe del mismo origen.
        headers.XFrameOptions = "SAMEORIGIN";
        headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
        if (!app.Environment.IsDevelopment())
            headers[CabeceraCsp.Nombre(app.Configuration)] = CabeceraCsp.Politica;
        return Task.CompletedTask;
    });
    return next(context);
});
// Trazabilidad de rechazos de autenticación y autorización. Sin query string, cuerpo ni tokens.
app.Use(async (context, next) =>
{
    await next(context);
    if (context.Response.StatusCode is 401 or 403)
        app.Logger.LogWarning("Acceso rechazado {Status} {Metodo} {Ruta} Usuario {Usuario} Origen {Origen} TraceId {TraceId}",
            context.Response.StatusCode, context.Request.Method, context.Request.Path.Value?.ReplaceLineEndings(" "),
            context.User.FindFirst("username")?.Value ?? "anónimo", context.Connection.RemoteIpAddress, context.TraceIdentifier);
});
app.UseMiddleware<ApiExceptionMiddleware>();
if (!app.Environment.IsDevelopment()) app.UseHsts();
if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.UseSwaggerUI(options => options.SwaggerEndpoint("/openapi/v1.json", "SistemaLlantas API v1"));
}
app.UseDefaultFiles();
// index.html apunta a los archivos de cada versión: el navegador debe revalidarlo para ver el despliegue nuevo.
var archivos = new StaticFileOptions
{
    OnPrepareResponse = contexto =>
    {
        if (contexto.File.Name == "index.html") contexto.Context.Response.Headers.CacheControl = "no-cache";
    }
};
app.UseStaticFiles(archivos);
app.UseCors("Angular"); app.UseAuthentication(); app.UseMiddleware<LocalPasswordChangeMiddleware>(); app.UseAuthorization(); app.MapControllers();
// Unknown API paths must remain 404 instead of returning the Angular page.
app.MapFallback("/api/{**path}", () => Results.NotFound()).AllowAnonymous();
// The SPA shell and its client-side routes must load before either login.
// APIs remain protected by the fallback authorization policy above.
app.MapFallbackToFile("index.html", archivos).AllowAnonymous();
app.Run();

public partial class Program { }
