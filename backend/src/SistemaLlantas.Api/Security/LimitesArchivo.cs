using System.IO.Compression;
using SistemaLlantas.Application.Common;

namespace SistemaLlantas.Api.Security;

/// <summary>Topes para archivos de carga: evitan agotar memoria con un XLSX muy comprimido.</summary>
public static class LimitesArchivo
{
    public const long MaximoDescomprimido = 100L * 1024 * 1024;
    public const int MaximoEntradas = 1000;
    public const int MaximoFilas = 20_000;

    public static void ValidarXlsx(IFormFile archivo)
    {
        try
        {
            using var stream = archivo.OpenReadStream();
            using var zip = new ZipArchive(stream, ZipArchiveMode.Read);
            if (zip.Entries.Count > MaximoEntradas || zip.Entries.Sum(x => x.Length) > MaximoDescomprimido)
                throw new ValidacionException("El archivo XLSX supera el tamaño permitido al descomprimirse.");
        }
        catch (Exception ex) when (ex is not ValidacionException) { throw new ValidacionException("El archivo no es un XLSX válido."); }
    }

    public static void ValidarFilas(int filas)
    {
        if (filas > MaximoFilas) throw new ValidacionException($"El archivo supera el máximo de {MaximoFilas} filas.");
    }
}
