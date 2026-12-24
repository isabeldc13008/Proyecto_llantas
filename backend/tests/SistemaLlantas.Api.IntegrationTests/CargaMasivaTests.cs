using System.Security.Claims;
using System.Text;
using System.Text.Json;
using ClosedXML.Excel;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using SistemaLlantas.Api.Controllers;
using SistemaLlantas.Api.Middleware;
using SistemaLlantas.Application.Vehiculos;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Api.IntegrationTests;

public sealed class CargaMasivaTests(TestApplicationFactory factory) : IClassFixture<TestApplicationFactory>
{
    // Columnas de la plantilla vigente: el código lo genera el sistema (no se importa).
    private static readonly string[] Headers = ["Serial", "Marca", "Referencia", "Dimension", "TipoLlanta", "Estado", "Centro", "Vida", "ProfundidadInicial"];

    // SAbreviatura es única: dos letras consecutivas por marca creada en la clase.
    private static int marcas;
    private static string Abreviatura()
    {
        var n = Interlocked.Increment(ref marcas);
        return string.Concat((char)('J' + n / 26), (char)('A' + n % 26));
    }

    private async Task<Scenario> Setup()
    {
        _ = factory.CreateClient();
        var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
        var suffix = Guid.NewGuid().ToString("N")[..10];
        var brand = new Marca { Codigo = "BM" + suffix, Nombre = "Marca " + suffix, Abreviatura = Abreviatura() };
        var other = new Marca { Codigo = "BO" + suffix, Nombre = "Otra " + suffix, Abreviatura = Abreviatura() };
        var reference = new Referencia { Codigo = "RF" + suffix, Nombre = "Referencia " + suffix, MarcaId = brand.Id };
        var center = new Centro { Codigo = "CE" + suffix, Nombre = "Centro " + suffix };
        var dimension = new Dimension { Codigo = "DM" + suffix, Nombre = "Dimension " + suffix };
        var type = new TipoLlanta { Codigo = "TP" + suffix, Nombre = "Tipo " + suffix };
        var state = new EstadoLlanta { Codigo = "ES" + suffix, Nombre = "Estado " + suffix };
        db.AddRange(brand, other, reference, center, dimension, type, state);
        await db.SaveChangesAsync();
        var controller = new CargaMasivaController(db, scope.ServiceProvider.GetRequiredService<IVehiculoService>())
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext {
                RequestServices = scope.ServiceProvider,
                User = new ClaimsPrincipal(new ClaimsIdentity([
                    new Claim("username", "bulk-" + suffix), new Claim("permiso", "centros.ver_todos")], "test"))
            }}
        };
        return new Scenario(scope, db, controller, brand, other, reference, center, dimension, type, state, suffix);
    }

    [Theory]
    [InlineData(1, false, false)]
    [InlineData(1, true, true)]
    [InlineData(12, true, false)]
    public async Task ValidRows_PreviewAndConfirm_WithOptionalFieldsAbsent(int count, bool xlsx, bool names)
    {
        await using var s = await Setup();
        var rows = Enumerable.Range(0, count).Select(s.Row).ToArray();
        if (names)
        {
            rows[0][1] = s.Brand.Nombre;
            rows[0][2] = s.Reference.Nombre;
            rows[0][3] = s.Dimension.Nombre;
            rows[0][4] = s.Type.Nombre;
            rows[0][5] = s.State.Nombre;
            rows[0][6] = s.Center.Nombre;
        }
        foreach (var row in rows)
            for (var i = 1; i <= 6; i++) row[i] = "  " + row[i].ToLowerInvariant() + "  ";
        var file = Archivo(rows, xlsx);
        var preview = await Preview(s, file);
        Assert.Equal(count, preview.Validas);
        Assert.Equal(0, preview.ConError);
        var result = await Confirm(s, preview, file);
        Assert.Equal(count, result.Procesadas);
        var tires = await Importadas(s);
        Assert.Equal(count, tires.Count);
        Assert.Equal(count, tires.Select(x => x.Codigo).Distinct().Count());
        Assert.All(tires, tire => {
            Assert.Equal(s.Brand.Id, tire.MarcaId);
            Assert.Equal(s.Reference.Id, tire.ReferenciaId);
            Assert.Contains("_" + s.Brand.Abreviatura + "_", tire.Codigo);
            Assert.Equal("Inventario", tire.UbicacionActual);
            Assert.Null(tire.FechaCompra);
            Assert.Null(tire.Costo);
            Assert.Null(tire.Observaciones);
            Assert.NotEqual(default, tire.FechaIngreso);
        });
    }

    [Theory]
    [InlineData("Marca", "missing")]
    [InlineData("Referencia", "missing")]
    [InlineData("Centro", "missing")]
    [InlineData("Dimension", "missing")]
    [InlineData("TipoLlanta", "missing")]
    [InlineData("Estado", "missing")]
    [InlineData("ProfundidadInicial", "-1")]
    [InlineData("ProfundidadInicial", "25.01")]
    [InlineData("ProfundidadInicial", "abc")]
    [InlineData("ProfundidadInicial", "")]
    [InlineData("Serial", "long")]
    [InlineData("Vida", "0")]
    [InlineData("Vida", "6")]
    public async Task InvalidValue_IsRejectedInPreview(string field, string value)
    {
        await using var s = await Setup();
        var row = s.Row(0);
        row[Array.IndexOf(Headers, field)] = value == "long" ? new string('X', 151) : value;
        var preview = await Preview(s, Archivo([row]));
        Assert.Equal(0, preview.Validas);
        Assert.Equal(1, preview.ConError);
        Assert.Contains(preview.Errores, e => e.Fila == 2 && e.Campo == field);
    }

    [Theory]
    [InlineData("0")]
    [InlineData("25")]
    public async Task DepthBoundaries_AreAccepted(string depth)
    {
        await using var s = await Setup();
        var row = s.Row(0); row[8] = depth;
        var file = Archivo([row]);
        var preview = await Preview(s, file);
        Assert.Equal(1, preview.Validas);
        Assert.Equal(1, (await Confirm(s, preview, file)).Procesadas);
    }

    [Fact]
    public async Task ReferenceFromOtherBrand_IsRejectedInPreview()
    {
        await using var s = await Setup();
        var row = s.Row(0); row[1] = s.Other.Codigo;
        var preview = await Preview(s, Archivo([row]));
        Assert.Equal(0, preview.Validas);
        Assert.Contains(preview.Errores, e => e.Campo == "Referencia");
    }

    [Fact]
    public async Task UnauthorizedCenter_IsRejectedInPreview()
    {
        await using var s = await Setup();
        s.Controller.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity([new Claim("username", "restricted")], "test"));
        var preview = await Preview(s, Archivo([s.Row(0)]));
        Assert.Contains(preview.Errores, e => e.Campo == "Centro" && e.Error.Contains("alcance"));
        Assert.Equal(0, preview.Validas);
    }

    [Theory]
    [InlineData("Marca")]
    [InlineData("Referencia")]
    [InlineData("Centro")]
    [InlineData("Dimension")]
    [InlineData("TipoLlanta")]
    [InlineData("Estado")]
    public async Task InactiveCatalog_IsRejected(string field)
    {
        await using var s = await Setup();
        CatalogoBase entity = field switch {
            "Marca" => s.Brand, "Referencia" => s.Reference, "Centro" => s.Center,
            "Dimension" => s.Dimension, "TipoLlanta" => s.Type, _ => s.State
        };
        entity.Activo = false;
        await s.Db.SaveChangesAsync();
        var preview = await Preview(s, Archivo([s.Row(0)]));
        Assert.Equal(0, preview.Validas);
        Assert.Contains(preview.Errores, e => e.Campo == field);
    }

    [Fact]
    public async Task AmbiguousName_IsRejectedInPreview()
    {
        await using var s = await Setup();
        s.Other.Nombre = s.Brand.Nombre;
        await s.Db.SaveChangesAsync();
        var row = s.Row(0); row[1] = s.Brand.Nombre;
        var preview = await Preview(s, Archivo([row]));
        Assert.Equal(0, preview.Validas);
        Assert.Contains(preview.Errores, e => e.Campo == "Marca" && e.Error.Contains("ambiguo"));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task DuplicateSerial_IsRejected(bool existing)
    {
        await using var s = await Setup();
        var first = s.Row(0);
        var second = s.Row(1);
        second[0] = " " + first[0].ToLowerInvariant() + " ";
        if (existing)
        {
            var file = Archivo([first]);
            await Confirm(s, await Preview(s, file), file);
            // Inactive tires still reserve their unique identifiers.
            var tire = Assert.Single(await Importadas(s));
            tire.Activo = false;
            await s.Db.SaveChangesAsync();
        }
        var preview = await Preview(s, Archivo(existing ? [second] : [first, second]));
        Assert.Equal(existing ? 0 : 1, preview.Validas);
        Assert.Contains(preview.Errores, e => e.Campo == "Serial" && e.Error.Contains("duplicado"));
    }

    [Fact]
    public async Task ConfirmValidation_ReturnsUseful400_OriginalRow_AndLeavesLoadUnprocessed()
    {
        await using var s = await Setup();
        var invalid = s.Row(0); invalid[8] = "-1";
        var file = Archivo([invalid, s.Row(1), s.Row(2)]);
        var preview = await Preview(s, file);
        Assert.Equal(2, preview.Validas);
        var context = new DefaultHttpContext();
        context.Response.Body = new MemoryStream();
        var middleware = new ApiExceptionMiddleware(async _ => { await Confirm(s, preview, file); },
            NullLogger<ApiExceptionMiddleware>.Instance);
        await middleware.InvokeAsync(context);
        Assert.Equal(400, context.Response.StatusCode);
        context.Response.Body.Position = 0;
        using var response = await JsonDocument.ParseAsync(context.Response.Body);
        Assert.Equal("VALIDATION_ERROR", response.RootElement.GetProperty("code").GetString());
        Assert.Contains("Fila 2", response.RootElement.GetRawText());
        s.Db.ChangeTracker.Clear();
        Assert.Empty(await Importadas(s));
        Assert.False(await s.Db.CargasMasivas.AnyAsync(x => x.Id == preview.Id));
    }

    [Theory]
    [InlineData("token-alterado")]
    [InlineData("otro-usuario")]
    [InlineData("otro-archivo")]
    public async Task Confirm_RejectsTamperedTokenForeignUserOrChangedFile(string caso)
    {
        await using var s = await Setup();
        var file = Archivo([s.Row(0)]);
        var preview = await Preview(s, file);
        if (caso == "token-alterado") preview = preview with { Token = preview.Token[..^4] + "AAAA" };
        if (caso == "otro-archivo") file = Archivo([s.Row(1)]);
        if (caso == "otro-usuario")
            s.Controller.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity([
                new Claim("username", "intruso"), new Claim("permiso", "centros.ver_todos")], "test"));
        await Assert.ThrowsAsync<SistemaLlantas.Application.Common.ValidacionException>(() => Confirm(s, preview, file));
        Assert.Empty(await Importadas(s));
    }

    [Fact]
    public async Task Vehicles_StillPreviewAndConfirm()
    {
        await using var s = await Setup();
        var config = new ConfiguracionVehiculo { Codigo = "CV" + s.Suffix, Nombre = "Configuración " + s.Suffix, TipoVehiculo = "Camión" };
        s.Db.ConfiguracionesVehiculo.Add(config);
        await s.Db.SaveChangesAsync();
        var csv = "Interno,Placa,Centro,TipoVehiculo,ConfiguracionEjes,Kilometraje,Estado\n"
            + $"V{s.Suffix},QA123,{s.Center.Codigo},{config.TipoVehiculo},{config.Codigo},100,Activo";
        using var stream = new MemoryStream(Encoding.UTF8.GetBytes(csv));
        var file = new FormFile(stream, 0, stream.Length, "archivo", "vehicles.csv");
        var preview = (await s.Controller.Preview("vehiculos", file, default)).Value!;
        Assert.Equal(1, preview.Validas);
        Assert.Equal(1, (await s.Controller.Confirm(preview.Id, default)).Procesadas);
        Assert.True(await s.Db.Vehiculos.AnyAsync(x => x.NumeroInterno == "V" + s.Suffix));
    }

    private static (byte[] Bytes, string Nombre) Archivo(string[][] rows, bool xlsx = false)
    {
        using var stream = new MemoryStream();
        if (xlsx)
        {
            using var book = new XLWorkbook();
            var sheet = book.AddWorksheet("Llantas");
            for (var c = 0; c < Headers.Length; c++) sheet.Cell(1, c + 1).Value = Headers[c].ToLowerInvariant();
            for (var r = 0; r < rows.Length; r++)
                for (var c = 0; c < rows[r].Length; c++) sheet.Cell(r + 2, c + 1).Value = rows[r][c];
            book.SaveAs(stream);
        }
        else
        {
            var csv = string.Join(',', Headers) + "\n" + string.Join("\n", rows.Select(r => string.Join(',', r)));
            stream.Write(Encoding.UTF8.GetBytes(csv));
        }
        return (stream.ToArray(), xlsx ? "tires.xlsx" : "tires.csv");
    }

    private static FormFile Formulario((byte[] Bytes, string Nombre) a) => new(new MemoryStream(a.Bytes), 0, a.Bytes.Length, "archivo", a.Nombre);

    private static Task<CargaMasivaController.Vista> Preview(Scenario s, (byte[] Bytes, string Nombre) a) =>
        s.Controller.PreviewLlantas("inventario", Formulario(a), default);

    private static Task<CargaMasivaController.ResultadoDto> Confirm(Scenario s, CargaMasivaController.Vista vista, (byte[] Bytes, string Nombre) a) =>
        s.Controller.ConfirmLlantas(vista.Token, Formulario(a), default);

    private static Task<List<Llanta>> Importadas(Scenario s) => s.Db.Llantas.IgnoreQueryFilters().Where(x => x.CentroId == s.Center.Id).ToListAsync();

    private sealed record Scenario(AsyncServiceScope Scope, LlantasDbContext Db, CargaMasivaController Controller,
        Marca Brand, Marca Other, Referencia Reference, Centro Center, Dimension Dimension, TipoLlanta Type,
        EstadoLlanta State, string Suffix) : IAsyncDisposable
    {
        public string[] Row(int index) => ["S" + Suffix + index, Brand.Codigo, Reference.Codigo,
            Dimension.Codigo, Type.Codigo, State.Codigo, Center.Codigo, "", "12.5"];
        public ValueTask DisposeAsync() => Scope.DisposeAsync();
    }
}
