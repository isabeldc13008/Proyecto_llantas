using System.Collections.Concurrent;

namespace SistemaLlantas.Api.Security;

/// <summary>
/// Freno a la fuerza bruta del login local: solo cuenta intentos fallidos.
/// El estado es en memoria, así que aplica por instancia y se reinicia con la aplicación.
/// </summary>
public sealed class LoginThrottle(TimeProvider? clock = null)
{
    public const int MaxPorUsuario = 8;
    public const int MaxPorOrigen = 200; // Holgado: tras un proxy todos pueden compartir origen.
    public static readonly TimeSpan Ventana = TimeSpan.FromMinutes(15);

    private readonly TimeProvider time = clock ?? TimeProvider.System;
    private readonly ConcurrentDictionary<string, (int Fallos, DateTimeOffset Inicio)> intentos = new();

    public bool Bloqueado(string origen, string usuario) =>
        Fallos($"u|{origen}|{usuario}") >= MaxPorUsuario || Fallos($"o|{origen}") >= MaxPorOrigen;

    public void RegistrarFallo(string origen, string usuario)
    {
        if (intentos.Count > 10_000)
            foreach (var vencido in intentos.Where(x => time.GetUtcNow() - x.Value.Inicio >= Ventana).ToList())
                intentos.TryRemove(vencido.Key, out _);
        Sumar($"u|{origen}|{usuario}");
        Sumar($"o|{origen}");
    }

    public void RegistrarExito(string origen, string usuario) => intentos.TryRemove($"u|{origen}|{usuario}", out _);

    private int Fallos(string clave) =>
        intentos.TryGetValue(clave, out var x) && time.GetUtcNow() - x.Inicio < Ventana ? x.Fallos : 0;

    private void Sumar(string clave)
    {
        var ahora = time.GetUtcNow();
        intentos.AddOrUpdate(clave, (1, ahora), (_, x) => ahora - x.Inicio < Ventana ? (x.Fallos + 1, x.Inicio) : (1, ahora));
    }
}
