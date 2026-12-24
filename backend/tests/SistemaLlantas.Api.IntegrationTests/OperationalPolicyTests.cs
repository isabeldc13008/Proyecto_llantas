using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
namespace SistemaLlantas.Api.IntegrationTests;
public sealed class OperationalPolicyTests
{
 // Regla confirmada: un supervisor aprueba operaciones solo si tiene el permiso; el rol por sí solo no basta.
 [Theory]
 [InlineData("Operaciones.Aprobar","operaciones.aprobar","ADMINISTRADOR",true)]
 [InlineData("Operaciones.Aprobar","operaciones.aprobar","SUPERVISOR_ADMINISTRADOR",true)]
 [InlineData("Operaciones.Aprobar","operaciones.aprobar","SUPERVISOR",true)]
 [InlineData("Operaciones.Aprobar","operaciones.aprobar","TECNICO",false)]
 [InlineData("Alertas.Parametrizar","alertas.parametrizar","ADMINISTRADOR",true)]
 [InlineData("Alertas.Parametrizar","alertas.parametrizar","SUPERVISOR_ADMINISTRADOR",true)]
 [InlineData("Alertas.Parametrizar","alertas.parametrizar","SUPERVISOR",false)]
 [InlineData("Alertas.Parametrizar","alertas.parametrizar","TECNICO",false)]
 public async Task Policies_RequireApprovedRoleAndPermission(string policy,string permission,string role,bool allowed)
 {
  await using var factory=new WebApplicationFactory<Program>().WithWebHostBuilder(b=>{
   b.UseEnvironment("Development");b.ConfigureLogging(l=>l.ClearProviders());
   b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(new Dictionary<string,string?>{["Authentication:Mode"]="Local",["Authentication:SeedDevelopmentUsers"]="false"}));
  });
  using var scope=factory.Services.CreateScope();var authorization=scope.ServiceProvider.GetRequiredService<IAuthorizationService>();
  var user=new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Role,role),new Claim("permiso",permission)],"test"));
  Assert.Equal(allowed,(await authorization.AuthorizeAsync(user,null,policy)).Succeeded);
  var noPermission=new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Role,role)],"test"));
  Assert.False((await authorization.AuthorizeAsync(noPermission,null,policy)).Succeeded);
 }
}
