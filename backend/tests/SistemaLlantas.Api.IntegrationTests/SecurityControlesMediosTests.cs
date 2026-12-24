using System.IO.Compression;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using SistemaLlantas.Api.Controllers;
using SistemaLlantas.Api.Security;
using SistemaLlantas.Application.Common;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Api.IntegrationTests;

/// <summary>Regresión de SEG-11, SEG-13, SEG-17, SEG-22 y SEG-33.</summary>
public sealed class SecurityControlesMediosTests(TestApplicationFactory factory) : IClassFixture<TestApplicationFactory>
{
    [Theory]
    [InlineData("1", true)]
    [InlineData("1234567", true)]
    [InlineData("12345678", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void ClaveDeAlta_ExigeElMismoMinimoQueElCambioPropio(string? clave, bool rechazada) =>
        Assert.Equal(rechazada, UsuariosController.ClaveDemasiadoCorta(clave));

    private static FormFile Archivo(byte[] bytes) => new(new MemoryStream(bytes), 0, bytes.Length, "archivo", "x.xlsx");

    [Fact]
    public void Xlsx_Corrupto_SeRechazaComoValidacion() =>
        Assert.Throws<ValidacionException>(() => LimitesArchivo.ValidarXlsx(Archivo([1, 2, 3, 4])));

    [Fact]
    public void Xlsx_QueSeExpandeDemasiado_SeRechaza()
    {
        using var memoria = new MemoryStream();
        using (var zip = new ZipArchive(memoria, ZipArchiveMode.Create, true))
        {
            using var entrada = zip.CreateEntry("xl/worksheets/sheet1.xml", CompressionLevel.SmallestSize).Open();
            var bloque = new byte[1024 * 1024];
            for (var i = 0; i <= LimitesArchivo.MaximoDescomprimido / bloque.Length; i++) entrada.Write(bloque);
        }
        Assert.True(memoria.Length < 1_000_000);
        Assert.Throws<ValidacionException>(() => LimitesArchivo.ValidarXlsx(Archivo(memoria.ToArray())));
    }

    [Fact]
    public void FilasPorEncimaDelTope_SeRechazan()
    {
        LimitesArchivo.ValidarFilas(LimitesArchivo.MaximoFilas);
        Assert.Throws<ValidacionException>(() => LimitesArchivo.ValidarFilas(LimitesArchivo.MaximoFilas + 1));
    }

    [Theory]
    [InlineData(int.MaxValue, 1_000_000)]
    [InlineData(-5, 1)]
    public void PaginaExtrema_SeAcota(int pedida, int esperada) =>
        Assert.Equal(esperada, new ConsultaPaginada(PageNumber: pedida).Pagina);

    [Fact]
    public async Task Borrado_QuedaEnAuditoria_SinAtribuirloAOtro()
    {
        _ = factory.CreateClient();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var regional = new Regional { Codigo = Guid.NewGuid().ToString("N")[..10], Nombre = "Borrable", UsuarioCreacion = "creador" };
        db.Regionales.Add(regional);
        await db.SaveChangesAsync();

        db.Regionales.Remove(regional);
        await db.SaveChangesAsync();

        var id = regional.Id.ToString();
        var fila = await db.Auditorias.AsNoTracking().SingleAsync(x => x.Identificador == id && x.Accion == "Deleted");
        Assert.Equal("no identificado", fila.Usuario);
        Assert.Contains("Borrable", fila.ValoresAnteriores);
        Assert.Null(fila.ValoresNuevos);
    }

    [Theory]
    [InlineData(false, "Content-Security-Policy")]
    [InlineData(true, "Content-Security-Policy-Report-Only")]
    public async Task FueraDeDevelopment_SeEnviaCsp(bool soloInforme, string cabecera)
    {
        // Sin la fábrica de pruebas: esta ruta no usa la base de datos.
        await using var fuera = new Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactory<Program>().WithWebHostBuilder(b =>
        {
            b.UseEnvironment("QA");
            // Valores de prueba que Program necesita al arrancar; la base la sustituye la fábrica.
            b.UseSetting("ConnectionStrings:SqlServer", @"Server=(localdb)\MSSQLLocalDB;Database=SistemaLlantas_Test_csp;Integrated Security=True");
            b.UseSetting("Authentication:Mode", "Local");
            b.UseSetting("Jwt:Key", new string('k', 64));
            b.UseSetting("Jwt:Issuer", "qa");
            b.UseSetting("Jwt:Audience", "qa");
            b.ConfigureAppConfiguration((_, c) => c.AddInMemoryCollection(new Dictionary<string, string?> { ["Security:Csp:SoloInforme"] = soloInforme.ToString() }));
        });
        using var respuesta = await fuera.CreateClient().GetAsync("/api/auth/local-config");

        var valor = Assert.Single(respuesta.Headers.GetValues(cabecera));
        Assert.Equal(CabeceraCsp.Politica, valor);
        Assert.Contains("script-src 'self';", valor);
        Assert.Contains("object-src 'none'", valor);
    }
}
