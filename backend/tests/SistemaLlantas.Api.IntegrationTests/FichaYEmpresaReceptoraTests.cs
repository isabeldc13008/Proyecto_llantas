using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Api.IntegrationTests;

public sealed class FichaYEmpresaReceptoraTests
{
 // F28: la ficha no puede depender de columnas del proveedor que no usa (bases sin el rename a SBandasJson).
 [Theory]
 [InlineData("administrador","admin123")]
 [InlineData("supervisoradmin","supadmin123")]
 public async Task F28_Ficha_AbreAunqueElProveedorNoTengaSBandasJson(string usuario,string clave)
 {
  await using var factory=new TestApplicationFactory();
  var client=factory.CreateClient();await Login(client,usuario,clave);
  Guid llantaId;
  await using(var scope=factory.Services.CreateAsyncScope())
  {
   var db=scope.ServiceProvider.GetRequiredService<LlantasDbContext>();
   var tire=await db.Llantas.FirstAsync();llantaId=tire.Id;
   var provider=new ProveedorServicio{Codigo="F28",Nombre="Receptora ficticia F28",Tipo="DisposicionFinal",UsuarioCreacion="test"};
   db.OrdenesServicioLlanta.Add(new OrdenServicioLlanta{Tipo=TipoServicioLlanta.DisposicionFinal,Estado="DISPOSICION_FINAL",LlantaId=tire.Id,CentroOrigenId=tire.CentroId,Proveedor=provider,Motivo="Prueba F28",Solicitante="test",FechaDisposicion=DateTimeOffset.UtcNow,UsuarioCreacion="test"});
   await db.SaveChangesAsync();
  }
  var url=$"/api/llantas/{llantaId}/historial";
  var normal=await client.GetAsync(url);
  Assert.Equal(HttpStatusCode.OK,normal.StatusCode);
  await using(var scope=factory.Services.CreateAsyncScope())
   await scope.ServiceProvider.GetRequiredService<LlantasDbContext>().Database.ExecuteSqlRawAsync("EXEC sp_rename 'dbo.TBL_ProveedorServicio.SBandasJson','BandasJson','COLUMN';");

  var response=await client.GetAsync(url);
  var body=await response.Content.ReadAsStringAsync();

  Assert.True(response.StatusCode==HttpStatusCode.OK,$"{(int)response.StatusCode}: {body}");
  Assert.Contains("Receptora ficticia F28",body);
  Assert.Contains("Empresa receptora: Receptora ficticia F28",body);
 }

 // F14: la empresa receptora registrada en el catalogo existente se ofrece a la propuesta.
 [Fact]
 public async Task F14_AltaDeEmpresaReceptora_SeListaYRechazaDatosInvalidos()
 {
  await using var factory=new TestApplicationFactory();
  var client=factory.CreateClient();await Login(client,"administrador","admin123");
  const string url="/api/servicios-llanta/proveedores";

  var created=await client.PostAsJsonAsync(url,new{codigo="rec-01",nombre="Receptora ficticia",tipo="DisposicionFinal"});
  Assert.Equal(HttpStatusCode.OK,created.StatusCode);
  var list=await client.GetFromJsonAsync<Provider[]>(url);
  var saved=Assert.Single(list!,x=>x.Codigo=="REC-01");
  Assert.Equal("DisposicionFinal",saved.Tipo);

  var duplicate=await client.PostAsJsonAsync(url,new{codigo="REC-01",nombre="Otra",tipo="DisposicionFinal"});
  Assert.Equal(HttpStatusCode.Conflict,duplicate.StatusCode);
  var longName=await client.PostAsJsonAsync(url,new{codigo="REC-02",nombre=new string('x',151),tipo="DisposicionFinal"});
  Assert.Equal(HttpStatusCode.BadRequest,longName.StatusCode);
  var longRename=await client.PutAsJsonAsync($"{url}/{saved.Id}",new{codigo="REC-01",nombre=new string('x',151),tipo="DisposicionFinal"});
  Assert.Equal(HttpStatusCode.BadRequest,longRename.StatusCode);
 }

 [Fact]
 public async Task AltaDeProveedorDeReencauche_GuardaLasBandas()
 {
  await using var factory=new TestApplicationFactory();
  var client=factory.CreateClient();await Login(client,"administrador","admin123");
  const string url="/api/servicios-llanta/proveedores";

  var created=await client.PostAsJsonAsync(url,new{codigo="ren-01",nombre="Reencauchadora ficticia",tipo="Reencauche",bandas=new[]{"Banda A","Banda B"}});

  Assert.Equal(HttpStatusCode.OK,created.StatusCode);
  var list=await client.GetFromJsonAsync<BandProvider[]>(url);
  var saved=Assert.Single(list!,x=>x.Codigo=="REN-01");
  Assert.Equal(["Banda A","Banda B"],saved.Bandas);
  var cleared=await client.PutAsJsonAsync($"{url}/{saved.Id}",new{codigo="REN-01",nombre=saved.Nombre,tipo="Reencauche",bandas=Array.Empty<string>()});
  Assert.Equal(HttpStatusCode.OK,cleared.StatusCode);
  list=await client.GetFromJsonAsync<BandProvider[]>(url);
  Assert.Empty(Assert.Single(list!,x=>x.Codigo=="REN-01").Bandas);
 }

 private static async Task Login(HttpClient client,string username,string password){var response=await client.PostAsJsonAsync("/api/auth/login",new{username,password});response.EnsureSuccessStatusCode();var login=await response.Content.ReadFromJsonAsync<LoginResponse>();client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",login!.AccessToken);}
 private sealed record LoginResponse(string AccessToken);
 private sealed record Provider(Guid Id,string Codigo,string Nombre,string Tipo);
 private sealed record BandProvider(Guid Id,string Codigo,string Nombre,string Tipo,string[] Bandas);
}
