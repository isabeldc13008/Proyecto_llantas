using System.Globalization;

namespace SistemaLlantas.Api.Security;

public static class Csv
{
    /// <summary>Entrecomilla un valor y neutraliza las fórmulas que Excel ejecutaría al abrir el CSV.</summary>
    public static string Celda(string? valor)
    {
        var texto = valor ?? string.Empty;
        if (texto.Length > 0 && "=+-@\t\r".Contains(texto[0])
            && !decimal.TryParse(texto, NumberStyles.Number, CultureInfo.InvariantCulture, out _))
            texto = "'" + texto;
        return $"\"{texto.Replace("\"", "\"\"")}\"";
    }
}
