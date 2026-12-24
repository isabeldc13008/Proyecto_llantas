namespace SistemaLlantas.Api.Security;

/// <summary>Content-Security-Policy de la SPA y la API. Se aplica fuera de Development (Swagger usa script en línea).</summary>
public static class CabeceraCsp
{
    public const string Politica =
        "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; "
        + "script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        + "font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob:; "
        + "connect-src 'self' https://login.microsoftonline.com; "
        + "frame-src 'self' blob: https://login.microsoftonline.com; worker-src 'self' blob:";

    /// <summary>Con Security:Csp:SoloInforme=true el navegador informa las violaciones sin bloquear.</summary>
    public static string Nombre(IConfiguration config) =>
        config.GetValue<bool>("Security:Csp:SoloInforme") ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy";
}
