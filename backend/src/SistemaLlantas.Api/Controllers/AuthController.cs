using Microsoft.AspNetCore.Authentication;
using System.ComponentModel.DataAnnotations;
using SistemaLlantas.Api.Security;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Api.Controllers;

[ApiController,Route("api/auth")]
public sealed class AuthController(LlantasDbContext db,IConfiguration config):ControllerBase
{
    [AllowAnonymous,HttpGet("local-config")]
    public IActionResult LocalConfig() => Ok(new {
        enabled=EntraAuthentication.Enabled(config),mode=EntraAuthentication.Enabled(config)?"EntraThenLocal":"Local",clientId=config["Entra:ClientId"],tenantId=config["Entra:TenantId"],
        scope=config["Entra:Scope"],redirectUri=config["Entra:RedirectUri"],postLogoutRedirectUri=config["Entra:PostLogoutRedirectUri"]
    });
    [AllowAnonymous,HttpPost("login-entra")]
    public async Task<ActionResult<LoginResponse>> LoginEntra(CancellationToken ct)
    {
        if(!EntraAuthentication.Enabled(config))
            return BadRequest(new { code="entra_not_enabled", message="El inicio de sesión con Microsoft no está configurado." });
        var entra=await HttpContext.AuthenticateAsync(EntraAuthentication.Scheme);
        if(!entra.Succeeded)
            return Unauthorized(new { code=entra.Failure is null ? "entra_token_rejected" : EntraAuthentication.AuthenticationFailureCode(entra.Failure), message="La autenticación Microsoft Entra fue rechazada por la API." });
        var identityFailure=EntraAuthentication.DelegatedIdentityFailure(entra.Principal!,config);
        if(identityFailure is not null)
            return Unauthorized(new { code=identityFailure, message="La identidad Microsoft Entra no está autorizada." });
        var email=(entra.Principal!.FindFirstValue("preferred_username")
            ??entra.Principal.FindFirstValue("upn")
            ??entra.Principal.FindFirstValue("email")
            ??string.Empty).Trim().ToLowerInvariant();
        if(string.IsNullOrEmpty(email))
            return Unauthorized(new { code="email_missing", message="El token Microsoft no incluye el correo del usuario." });
        // Busca primero por correo exacto; si no hay coincidencia intenta por la parte local
        // para cubrir el caso donde el login corporativo es @postobon.com pero el registro es @edinsa.com.co.
        var localPart=email.Contains('@')?email[..email.IndexOf('@')]:"";
        var query=db.UsuariosSistema.AsNoTracking().AsSplitQuery().Include(x=>x.Centros).ThenInclude(x=>x.Centro).Include(x=>x.Rol).ThenInclude(x=>x.Permisos).ThenInclude(x=>x.Permiso);
        var user=await query.SingleOrDefaultAsync(x=>x.Username==email&&x.Activo&&x.Rol.Activo,ct);
        if(user is null&&!string.IsNullOrEmpty(localPart))
            user=await query.SingleOrDefaultAsync(x=>x.Username.StartsWith(localPart+"@")&&x.Activo&&x.Rol.Activo,ct);
        if(user is null)
            return Unauthorized(new { code="user_not_found", message=$"No existe un usuario activo registrado con el correo {email}. Contacta al administrador para que te asigne acceso." });
        var claims=new List<Claim>{new(JwtRegisteredClaimNames.Sub,user.Id.ToString()),new(ClaimTypes.NameIdentifier,user.Id.ToString()),new("username",user.Username),new(ClaimTypes.Name,user.Nombre),new(ClaimTypes.Role,user.Rol.Codigo),new("rol_nombre",user.Rol.Nombre)};
        claims.Add(new(EntraAuthentication.TenantClaim,entra.Principal.FindFirstValue("tid")!));
        claims.Add(new(EntraAuthentication.ObjectClaim,entra.Principal.FindFirstValue("oid")!));
        claims.AddRange(user.Centros.Where(x=>x.Activo && x.Centro.Activo).Select(x=>new Claim("centro_id",x.CentroId.ToString())));
        claims.AddRange(user.Rol.Permisos.Where(x=>x.Permiso.Activo).Select(x=>new Claim("permiso",x.Permiso.Codigo)));
        var key=config["Jwt:Key"]??throw new InvalidOperationException("Jwt:Key no configurada.");var expires=DateTime.UtcNow.AddHours(8);
        var token=new JwtSecurityToken(config["Jwt:Issuer"],config["Jwt:Audience"],claims,expires:expires,signingCredentials:new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(key)),SecurityAlgorithms.HmacSha256));
        return new LoginResponse(new JwtSecurityTokenHandler().WriteToken(token),expires,user.Nombre,user.Username,user.Rol.Codigo,user.Rol.Nombre,Initials(user.Nombre),claims.Where(x=>x.Type=="permiso").Select(x=>x.Value).ToArray(),user.Centros.Where(x=>x.Activo && x.Centro.Activo).Select(x=>x.CentroId).ToArray(),claims.Any(x=>x.Type=="permiso"&&x.Value=="centros.ver_todos"),false);
    }
    [AllowAnonymous,HttpPost("login")]
    public async Task<ActionResult<LoginResponse>> Login(LoginRequest request,CancellationToken ct)
    {
        ClaimsPrincipal? entraUser=null;
        if(EntraAuthentication.Enabled(config))
        {
            var hasEntraHeader=Request.Headers.ContainsKey(EntraAuthentication.Header)
                || (Request.Path.Equals("/api/auth/login") && Request.Headers.ContainsKey("Authorization"));
            if(!hasEntraHeader)
                return Unauthorized(new { code="entra_token_missing", message="No se recibió la autenticación Microsoft Entra para continuar." });
            var entra=await HttpContext.AuthenticateAsync(EntraAuthentication.Scheme);
            if(!entra.Succeeded)
                return Unauthorized(new { code=entra.Failure is null ? "entra_token_rejected" : EntraAuthentication.AuthenticationFailureCode(entra.Failure), message="La autenticación Microsoft Entra fue rechazada por la API." });
            var identityFailure=EntraAuthentication.DelegatedIdentityFailure(entra.Principal!,config);
            if(identityFailure is not null)
                return Unauthorized(new { code=identityFailure, message="La identidad Microsoft Entra no está autorizada para este registro." });
            entraUser=entra.Principal;
        }
        var username=request.Username.Trim().ToLowerInvariant();
        var user=await db.UsuariosSistema.AsNoTracking().AsSplitQuery().Include(x=>x.Centros).ThenInclude(x=>x.Centro).Include(x=>x.Rol).ThenInclude(x=>x.Permisos).ThenInclude(x=>x.Permiso).SingleOrDefaultAsync(x=>x.Username==username&&x.Activo&&x.Rol.Activo,ct);
        if(user is null||string.IsNullOrEmpty(user.PasswordHash)||new PasswordHasher<UsuarioSistema>().VerifyHashedPassword(user,user.PasswordHash,request.Password)==PasswordVerificationResult.Failed)
            return Unauthorized(new { code="internal_credentials_invalid", message="Las credenciales internas no son correctas." });
        var claims=new List<Claim>{new(JwtRegisteredClaimNames.Sub,user.Id.ToString()),new(ClaimTypes.NameIdentifier,user.Id.ToString()),new("username",user.Username),new(ClaimTypes.Name,user.Nombre),new(ClaimTypes.Role,user.Rol.Codigo),new("rol_nombre",user.Rol.Nombre)};
        if(entraUser is not null)
        {
            claims.Add(new(EntraAuthentication.TenantClaim,entraUser.FindFirstValue("tid")!));
            claims.Add(new(EntraAuthentication.ObjectClaim,entraUser.FindFirstValue("oid")!));
        }
        claims.AddRange(user.Centros.Where(x=>x.Activo && x.Centro.Activo).Select(x=>new Claim("centro_id",x.CentroId.ToString())));
        claims.AddRange(user.Rol.Permisos.Where(x=>x.Permiso.Activo).Select(x=>new Claim("permiso",x.Permiso.Codigo)));
        var key=config["Jwt:Key"]??throw new InvalidOperationException("Jwt:Key no configurada.");var expires=DateTime.UtcNow.AddHours(8);
        var token=new JwtSecurityToken(config["Jwt:Issuer"],config["Jwt:Audience"],claims,expires:expires,signingCredentials:new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(key)),SecurityAlgorithms.HmacSha256));
        return new LoginResponse(new JwtSecurityTokenHandler().WriteToken(token),expires,user.Nombre,user.Username,user.Rol.Codigo,user.Rol.Nombre,Initials(user.Nombre),claims.Where(x=>x.Type=="permiso").Select(x=>x.Value).ToArray(),user.Centros.Where(x=>x.Activo && x.Centro.Activo).Select(x=>x.CentroId).ToArray(),claims.Any(x=>x.Type=="permiso"&&x.Value=="centros.ver_todos"),LocalPasswordChangeMiddleware.EsLocal(config)&&user.DebeCambiarClave);
    }
    [Authorize,HttpGet("me")]
    public object Me() => new
    {
        Name=User.Identity!.Name, Username=User.FindFirstValue("username"),
        Role=User.FindFirstValue(ClaimTypes.Role), RoleName=User.FindFirstValue("rol_nombre"),
        Initials=Initials(User.Identity.Name!), Permissions=User.FindAll("permiso").Select(x=>x.Value).ToArray(),
        CenterIds=User.FindAll("centro_id").Select(x=>Guid.Parse(x.Value)).ToArray(),
        CanViewAllCenters=User.HasClaim("permiso","centros.ver_todos"),
        RequiereCambioClave=LocalPasswordChangeMiddleware.EsLocal(config)&&User.HasClaim("requiere_cambio_clave","true")
    };
    [Authorize,HttpPost("cambiar-clave")]
    public async Task<IActionResult> CambiarClave(CambiarClaveRequest request,CancellationToken ct)
    {
        if(!LocalPasswordChangeMiddleware.EsLocal(config))return NotFound();
        if(!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier),out var id))return Unauthorized();
        var user=await db.UsuariosSistema.SingleOrDefaultAsync(x=>x.Id==id&&x.Activo,ct);
        var hasher=new PasswordHasher<UsuarioSistema>();
        if(user is null||string.IsNullOrEmpty(user.PasswordHash)||hasher.VerifyHashedPassword(user,user.PasswordHash,request.Actual)==PasswordVerificationResult.Failed)
            return BadRequest(new{message="La contraseña actual no es correcta."});
        if(request.Nueva!=request.Confirmacion)return BadRequest(new{message="La confirmación no coincide."});
        if(hasher.VerifyHashedPassword(user,user.PasswordHash,request.Nueva)!=PasswordVerificationResult.Failed)
            return BadRequest(new{message="La nueva contraseña debe ser diferente de la actual."});
        user.PasswordHash=hasher.HashPassword(user,request.Nueva);
        user.DebeCambiarClave=false;
        user.UsuarioModificacion=User.Username();user.FechaModificacion=DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        return NoContent();
    }
    public sealed record CambiarClaveRequest([Required,MaxLength(256)] string Actual,
        [Required,MinLength(8),MaxLength(256)] string Nueva,[Required,MaxLength(256)] string Confirmacion);
    private static string Initials(string name)=>string.Concat(name.Split(' ',StringSplitOptions.RemoveEmptyEntries).Take(2).Select(x=>char.ToUpperInvariant(x[0])));
    public sealed record LoginRequest([Required, MaxLength(150)] string Username,[Required, MaxLength(256)] string Password);
    public sealed record LoginResponse(string AccessToken,DateTime ExpiresAt,string Name,string Username,string Role,string RoleName,string Initials,string[] Permissions,Guid[] CenterIds,bool CanViewAllCenters,bool RequiereCambioClave);
}
