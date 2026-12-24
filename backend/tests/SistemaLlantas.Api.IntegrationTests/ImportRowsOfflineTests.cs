using SistemaLlantas.Api.Controllers;
using SistemaLlantas.Application.Common;
using SistemaLlantas.Domain.Entities;
namespace SistemaLlantas.Api.IntegrationTests;

public class ImportRowsOfflineTests
{
    private sealed class Scenario
    {
        public Centro Center=new(){Codigo="C",Nombre="Centro"};
        public Marca Brand=new(){Codigo="MC_100",Nombre="Marca",Abreviatura="GO"};
        public Marca BrandReenc=new(){Codigo="MR_001",Nombre="MarcaReenc",Abreviatura="BR"};
        public Dimension Dimension=new(){Codigo="DM_100"};
        public TipoLlanta Type=new(){Codigo="TL_100"};
        public EstadoLlanta State=new(){Codigo="MONTADA"};
        public Referencia Reference;
        public Referencia ReferenceReenc;
        public PosicionVehiculo Position;
        public Scenario()
        {
            Reference=new(){Codigo="RF_MC_100_D200",MarcaId=Brand.Id};
            ReferenceReenc=new(){Codigo="BA_MR_001_D300",MarcaId=BrandReenc.Id};
            Position=new(){Codigo="1",EjeVehiculo=new(){Vehiculo=new(){NumeroInterno="10",Placa="AAA111",CentroId=Center.Id}}};
        }
        public Dictionary<string,string> Row()=>new(StringComparer.OrdinalIgnoreCase){["Marca"]=Brand.Codigo,["Referencia"]=Reference.Codigo,["Dimension"]=Dimension.Codigo,["TipoLlanta"]=Type.Codigo,["Centro"]=Center.Codigo,["Estado"]=State.Codigo,["Placa"]="AAA111",["Posicion"]="1",["ProfundidadInicial"]="10",["FechaMontaje"]="2026-01-01T12:00:00-05:00"};
        public (List<CargaMasivaController.ImportRow> Rows,List<CargaMasivaController.RowError> Errors,List<CargaMasivaController.RowWarning> Warnings) Validate(List<Dictionary<string,string>> rows,string mode="montaje",string[]? existingSerials=null,Guid[]? occupied=null,AlcanceCentros? scope=null)=>
            CargaMasivaController.ValidateImportRows(rows,mode,[Center],[Brand,BrandReenc],[Reference,ReferenceReenc],[Dimension],[Type],[State],existingSerials??[],[Position],occupied??[],scope??new(true,[]),"operador");
    }
    [Fact] public void PreviewDoesNotMutatePositionOrAllocateCodesAndPreservesUnknownData()
    {
        var s=new Scenario();var result=s.Validate([s.Row()]);Assert.Empty(result.Errors);
        var row=Assert.Single(result.Rows);Assert.Null(s.Position.LlantaActualId);Assert.NotNull(row.Date);Assert.Null(row.Km);
        Assert.Equal(10m,row.Tire.ProfundidadInicial);Assert.Null(row.Tire.Serial);Assert.Null(row.Tire.IdentificadorOriginal);
        Assert.Equal("PENDIENTE",row.Tire.Codigo);Assert.Equal(s.State.Id,row.Tire.EstadoLlantaId);Assert.Equal(s.Position,row.Position);
    }
    [Theory] [InlineData("Placa","NOEXISTE")] [InlineData("Interno","OTRO")] [InlineData("Posicion","99")]
    public void MissingVehicleOrMismatchingPositionIsReported(string field,string value)
    {
        var s=new Scenario();var row=s.Row();row[field]=value;var result=s.Validate([row]);Assert.Empty(result.Rows);Assert.Contains(result.Errors,e=>e.Fila==2&&e.Campo=="Posicion");
    }
    [Fact] public void OccupiedPositionIsRejectedWithoutMutation()
    {
        var s=new Scenario();var result=s.Validate([s.Row()],occupied:[s.Position.Id]);Assert.Empty(result.Rows);Assert.Contains(result.Errors,e=>e.Campo=="Posicion");Assert.Null(s.Position.LlantaActualId);
    }
    [Fact] public void RepeatedPositionInSameBatchIsRejected()
    {
        var s=new Scenario();var result=s.Validate([s.Row(),s.Row()]);Assert.Contains(result.Errors,e=>e.Fila==3&&e.Campo=="Posicion");
    }
    [Fact] public void DuplicateSerialIsRejected()
    {
        var s=new Scenario();var row=s.Row();row["Serial"]="PR0007";var result=s.Validate([row],existingSerials:["PR0007"]);Assert.Empty(result.Rows);Assert.Contains(result.Errors,e=>e.Campo=="Serial");
    }
    [Fact] public void MissingAbbreviationCannotCreateATire()
    {
        var s=new Scenario();s.Brand.Abreviatura=null;var result=s.Validate([s.Row()]);Assert.Empty(result.Rows);Assert.Contains(result.Errors,e=>e.Campo=="Marca");
    }
    [Fact] public void InventoryDoesNotCreateMountAndRespectsCenterScope()
    {
        var s=new Scenario();s.State.Codigo="DISPONIBLE";var valid=s.Validate([s.Row()],"inventario");Assert.Empty(valid.Errors);Assert.Null(Assert.Single(valid.Rows).Position);
        var denied=s.Validate([s.Row()],"inventario",scope:new(false,[]));Assert.Empty(denied.Rows);Assert.Contains(denied.Errors,e=>e.Campo=="Centro");
    }
    [Theory] [InlineData("ProfundidadInterior","-1")] [InlineData("ProfundidadInicial","-1")] [InlineData("KilometrajeMontaje","1,200")] [InlineData("FechaMontaje","2099-01-01T00:00:00+00:00")]
    public void InvalidMeasurementIsReportedByColumn(string field,string value)
    {
        var s=new Scenario();var row=s.Row();row[field]=value;var result=s.Validate([row]);Assert.Empty(result.Rows);Assert.Contains(result.Errors,e=>e.Campo==field);
    }
    // Regla confirmada: no hay montaje sin fecha de inicio de asignación.
    [Theory] [InlineData("")] [InlineData(null)] [InlineData("01/01/2026")]
    public void MountWithoutValidStartDateIsRejected(string? value)
    {
        var s=new Scenario();var row=s.Row();if(value is null)row.Remove("FechaMontaje");else row["FechaMontaje"]=value;
        var result=s.Validate([row]);Assert.Empty(result.Rows);Assert.Contains(result.Errors,e=>e.Campo=="FechaMontaje");
    }
    [Fact] public void SuppliedMountDateAndKmAndLifeArePreserved()
    {
        var s=new Scenario();var row=s.Row();row["FechaMontaje"]="2026-01-01T12:00:00-05:00";row["KilometrajeMontaje"]="123.45";row["Vida"]="3";row["MarcaReencauche"]=s.BrandReenc.Codigo;row["BandaReencauche"]=s.ReferenceReenc.Codigo;
        var result=s.Validate([row]);Assert.Empty(result.Errors);var found=Assert.Single(result.Rows);Assert.Equal(123.45m,found.Km);Assert.Equal(TimeSpan.FromHours(-5),found.Date!.Value.Offset);Assert.Equal(2,found.Tire.NumeroReencauches);
    }
    [Fact] public void ReencaucheRequiresMarcaAndBandaReencauche()
    {
        var s=new Scenario();s.State.Codigo="DISPONIBLE";var row=s.Row();row["Vida"]="2";
        var result=s.Validate([row],"inventario");
        Assert.Empty(result.Rows);Assert.Contains(result.Errors,e=>e.Campo=="MarcaReencauche");Assert.Contains(result.Errors,e=>e.Campo=="BandaReencauche");
    }
    [Fact] public void OriginalTireRejectsMarcaReencauche()
    {
        var s=new Scenario();s.State.Codigo="DISPONIBLE";var row=s.Row();row["Vida"]="1";row["MarcaReencauche"]=s.BrandReenc.Codigo;row["BandaReencauche"]=s.ReferenceReenc.Codigo;
        var result=s.Validate([row],"inventario");
        Assert.Empty(result.Rows);Assert.Contains(result.Errors,e=>e.Campo=="MarcaReencauche");Assert.Contains(result.Errors,e=>e.Campo=="BandaReencauche");
    }
    [Fact] public void ValidReencaucheDataIsStoredOnTire()
    {
        var s=new Scenario();s.State.Codigo="DISPONIBLE";var row=s.Row();row["Vida"]="2";row["MarcaReencauche"]=s.BrandReenc.Codigo;row["BandaReencauche"]=s.ReferenceReenc.Codigo;
        var result=s.Validate([row],"inventario");
        Assert.Empty(result.Errors);var tire=Assert.Single(result.Rows).Tire;
        Assert.Equal(s.BrandReenc.Id,tire.MarcaReencaucheId);Assert.Equal(s.ReferenceReenc.Id,tire.ReferenciaReencaucheId);Assert.Equal(1,tire.NumeroReencauches);
    }
}