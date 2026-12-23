using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SistemaLlantas.Api.Controllers;
using SistemaLlantas.Application.Common;
using SistemaLlantas.Application.Llantas;
using SistemaLlantas.Application.Operaciones;
using SistemaLlantas.Application.Programacion;
using SistemaLlantas.Domain.Entities;
using SistemaLlantas.Infrastructure.Persistence;

namespace SistemaLlantas.Api.IntegrationTests;

// Hallazgos PRG-001..016: comportamiento del servidor sobre la base temporal de pruebas.
public sealed class PrgProgramacionTests(TestApplicationFactory factory):IClassFixture<TestApplicationFactory>
{
    private static readonly CancellationToken Ct=CancellationToken.None;

    [Fact]
    public async Task CrearSinInicio_AlcanceOrigenYTiposPermitidos()
    {
        await using var e=await Escenario.CrearAsync(factory);
        var antes=DateTimeOffset.UtcNow.AddSeconds(-5);
        var plan=await e.Scheduling.CrearAsync(e.Input("Reparación",alcance:["REPARACION","OTRO"],origen:"AUDITORIA"),"planner",e.Access,Ct);
        Assert.True(plan.Inicio>=antes);Assert.Equal("Programada",plan.Estado);Assert.Equal(["REPARACION","OTRO"],plan.Alcance);Assert.Equal("AUDITORIA",plan.Origen);

        var editada=await e.Scheduling.ActualizarAsync(plan.Id,e.Input("Reparación",fin:plan.Fin!.Value.AddDays(1)),"planner",e.Access,Ct);
        Assert.Equal(plan.Inicio,editada.Inicio);Assert.Equal(["REPARACION","OTRO"],editada.Alcance);Assert.Equal("AUDITORIA",editada.Origen);

        await Assert.ThrowsAsync<ValidacionException>(()=>e.Scheduling.CrearAsync(e.Input("Movimiento"),"planner",e.Access,Ct));
        await Assert.ThrowsAsync<ValidacionException>(()=>e.Scheduling.CrearAsync(e.Input("Inspección"),"planner",e.Access,Ct));
        await Assert.ThrowsAsync<ValidacionException>(()=>e.Scheduling.CrearAsync(e.Input("Reparación",alcance:["PINTURA"]),"planner",e.Access,Ct));
        await Assert.ThrowsAsync<ValidacionException>(()=>e.Scheduling.CrearAsync(e.Input("Reparación",origen:"ALERTA"),"planner",e.Access,Ct));
        await Assert.ThrowsAsync<ValidacionException>(()=>e.Scheduling.CrearAsync(e.Input("Reparación",fin:DateTimeOffset.UtcNow.AddDays(-1)),"planner",e.Access,Ct));

        // Un tipo heredado ya guardado se edita sin obligar a cambiarlo.
        var fila=await e.Db.ActividadesProgramadas.SingleAsync(x=>x.Id==plan.Id);fila.TipoActividad="Despinche";await e.Db.SaveChangesAsync();e.Db.ChangeTracker.Clear();
        var heredada=await e.Scheduling.ActualizarAsync(plan.Id,e.Input("Despinche",fin:plan.Fin!.Value.AddDays(2)),"planner",e.Access,Ct);
        Assert.Equal("Despinche",heredada.Tipo);
    }

    [Fact]
    public async Task CancelarYReprogramar_ConLaMismaClave_CreaActividadNueva()
    {
        await using var e=await Escenario.CrearAsync(factory);
        var entidad=Guid.NewGuid();var input=e.Input("Reparación",origen:"INCONSISTENCIA",entidad:entidad,clave:"plan-"+entidad.ToString("N"));
        var primera=await e.Scheduling.CrearAsync(input,"planner",e.Access,Ct);
        Assert.Equal(primera.Id,(await e.Scheduling.CrearAsync(input,"planner",e.Access,Ct)).Id);
        await Assert.ThrowsAsync<ConflictoException>(()=>e.Scheduling.CrearAsync(e.Input("Reparación",origen:"INCONSISTENCIA",entidad:entidad),"planner",e.Access,Ct));
        await e.Scheduling.CancelarAsync(primera.Id,new("Se replanifica"),"planner",e.Access,Ct);
        var segunda=await e.Scheduling.CrearAsync(input,"planner",e.Access,Ct);
        Assert.NotEqual(primera.Id,segunda.Id);Assert.Equal("Programada",segunda.Estado);
    }

    [Fact]
    public async Task Reasignar_CambiaTecnicoYSoloElAsignadoEjecutaLaReparacion()
    {
        await using var e=await Escenario.CrearAsync(factory);
        var plan=await e.Scheduling.CrearAsync(e.Input("Reparación"),"planner",e.Access,Ct);
        var otro=await e.OtroTecnicoAsync();
        await Assert.ThrowsAsync<ValidacionException>(()=>e.Scheduling.ReasignarAsync(plan.Id,new(otro.Id," ",null),"planner",e.Access,Ct));
        await Assert.ThrowsAsync<ValidacionException>(()=>e.Scheduling.ActualizarAsync(plan.Id,new(){Tipo="Reparación",Fin=plan.Fin!.Value,CentroId=e.Centro,VehiculoId=e.Vehiculo.Id,TecnicoUsuarioId=otro.Id},"planner",e.Access,Ct));
        var reasignada=await e.Scheduling.ReasignarAsync(plan.Id,new(otro.Id,"Incapacidad",plan.RowVersion),"planner",e.Access,Ct);
        Assert.Equal(otro.Id,reasignada.TecnicoUsuarioId);Assert.Contains("Incapacidad",reasignada.Observaciones);

        var datos=new EjecutarActividadDto{PosicionId=e.Posiciones[0].Id,LlantaId=e.Llantas[0].Id,Kilometraje=100500,Observaciones="Parche"};
        var error=await Assert.ThrowsAsync<UnauthorizedAccessException>(()=>e.Operations.EjecutarReparacionAsync(plan.Id,datos,e.Tecnico.Username,e.Access,Ct));
        Assert.True(error.Data.Contains(AccesoActividad.MensajePublico));
        await Assert.ThrowsAsync<ValidacionException>(()=>e.Operations.EjecutarReparacionAsync(plan.Id,new(){PosicionId=e.Posiciones[0].Id,LlantaId=e.Llantas[0].Id,Kilometraje=1},otro.Username,e.Access,Ct));
        await e.Operations.IniciarActividadAsync(plan.Id,otro.Username,e.Access,Ct);
        await Assert.ThrowsAsync<ConflictoException>(()=>e.Operations.CompletarActividadAsync(plan.Id,otro.Username,e.Access,Ct));

        var hecha=await e.Operations.EjecutarReparacionAsync(plan.Id,datos,otro.Username,e.Access,Ct);
        Assert.Equal("Cumplida",hecha.Estado);Assert.NotNull(hecha.FechaFin);Assert.False(hecha.PendienteAutorizacion);
        e.Db.ChangeTracker.Clear();
        var solicitud=await e.Db.SolicitudesOperacion.SingleAsync(s=>s.ActividadProgramadaId==plan.Id);
        Assert.Equal(EstadoSolicitudOperacion.EJECUTADO,solicitud.Estado);Assert.Equal(100500,solicitud.KilometrajeVehiculo);
        Assert.Equal("REPARACION",(await e.Db.Movimientos.SingleAsync(m=>m.Id==solicitud.MovimientoEjecutadoId)).Tipo);
        Assert.Equal(100500,(await e.Db.Vehiculos.SingleAsync(v=>v.Id==e.Vehiculo.Id)).Kilometraje);
    }

    [Theory][InlineData("aprobar")][InlineData("cancelar")]
    public async Task RotacionProgramada_QuedaPendienteHastaAprobarse(string camino)
    {
        await using var e=await Escenario.CrearAsync(factory);
        var plan=await e.Scheduling.CrearAsync(e.Input("Rotación de llantas"),"planner",e.Access,Ct);
        var controller=e.Controller(e.Tecnico.Username);
        var dto=new CrearSolicitudOperacionDto{Tipo="Rotación",ActividadProgramadaId=plan.Id,LlantaId=e.Llantas[0].Id,PosicionOrigenId=e.Posiciones[0].Id,PosicionDestinoId=e.Posiciones[1].Id,TipoDestino="Posicion",LlantaDesplazadaId=e.Llantas[1].Id,DestinoDesplazada="Posicion",Motivo="Rotación programada",KilometrajeVehiculo=100100};
        await controller.Solicitar(dto,Ct);e.Db.ChangeTracker.Clear();
        var solicitud=await e.Db.SolicitudesOperacion.AsNoTracking().SingleAsync(s=>s.ActividadProgramadaId==plan.Id);
        Assert.Equal(EstadoSolicitudOperacion.PENDIENTE_APROBACION,solicitud.Estado);
        Assert.True(Assert.Single(await e.Operations.MisActividadesAsync(e.Tecnico.Username,e.Access,Ct),x=>x.Id==plan.Id).PendienteAutorizacion);
        await Assert.ThrowsAsync<ConflictoException>(()=>controller.Solicitar(dto,Ct));
        await Assert.ThrowsAsync<ConflictoException>(()=>e.Operations.CompletarActividadAsync(plan.Id,e.Tecnico.Username,e.Access,Ct));
        e.Db.ChangeTracker.Clear();
        var aprobador=e.Controller("aprobador");
        if(camino=="cancelar")
        {
            await e.Scheduling.CancelarAsync(plan.Id,new("No se hará"),"planner",e.Access,Ct);e.Db.ChangeTracker.Clear();
            Assert.Equal(EstadoSolicitudOperacion.RECHAZADO,(await e.Db.SolicitudesOperacion.AsNoTracking().SingleAsync(s=>s.Id==solicitud.Id)).Estado);
            // Huérfana heredada: pendiente bajo una actividad cancelada no se puede aprobar.
            var fila=await e.Db.SolicitudesOperacion.SingleAsync(s=>s.Id==solicitud.Id);fila.Estado=EstadoSolicitudOperacion.PENDIENTE_APROBACION;await e.Db.SaveChangesAsync();
            await Assert.ThrowsAsync<ConflictoException>(()=>aprobador.Resolver(solicitud.Id,new(true,null),Ct));
            return;
        }
        await aprobador.Resolver(solicitud.Id,new(true,null),Ct);e.Db.ChangeTracker.Clear();
        Assert.Equal(EstadoActividad.Cumplida,(await e.Db.ActividadesProgramadas.SingleAsync(a=>a.Id==plan.Id)).Estado);
        Assert.Equal(e.Llantas[0].Id,(await e.Db.PosicionesVehiculo.SingleAsync(p=>p.Id==e.Posiciones[1].Id)).LlantaActualId);
    }

    [Fact]
    public async Task EjecucionParcial_MantieneLaActividadAbiertaHastaTerminar()
    {
        await using var e=await Escenario.CrearAsync(factory);
        var plan=await e.Scheduling.CrearAsync(e.InputJuego(),"planner",e.Access,Ct);
        Assert.Equal("Montaje programado",(await e.Llantas_.ObtenerAsync(e.Llantas[2].Id,e.Access,Ct))!.Compromiso);
        var controller=e.Controller(e.Tecnico.Username);
        var work=await controller.TrabajoMontaje(plan.Id,Ct);
        VersionPosicion Version(AsignacionMontajeDto x)=>new(x.SolicitudId!.Value,x.RowVersion!);
        await controller.EjecutarTrabajo(plan.Id,new(100200,[Version(work.Asignaciones[0])]),Ct);e.Db.ChangeTracker.Clear();
        Assert.Equal(EstadoActividad.EnEjecucion,(await e.Db.ActividadesProgramadas.SingleAsync(a=>a.Id==plan.Id)).Estado);
        e.Db.ChangeTracker.Clear();
        var resto=(await controller.TrabajoMontaje(plan.Id,Ct)).Asignaciones.Single(x=>x.Estado=="APROBADO");
        await controller.EjecutarTrabajo(plan.Id,new(100300,[Version(resto)]),Ct);e.Db.ChangeTracker.Clear();
        Assert.Equal(EstadoActividad.Cumplida,(await e.Db.ActividadesProgramadas.SingleAsync(a=>a.Id==plan.Id)).Estado);
    }

    [Fact]
    public async Task MontajeIndividualProgramado_SoloLoEjecutaElTecnicoAsignado()
    {
        await using var e=await Escenario.CrearAsync(factory);
        var plan=await e.Scheduling.CrearAsync(new(){Tipo="Reemplazar llanta",Fin=DateTimeOffset.UtcNow.AddDays(3),CentroId=e.Centro,VehiculoId=e.Vehiculo.Id,TecnicoUsuarioId=e.Tecnico.Id,Motivo="Reemplazo",Asignaciones=[new(e.Posiciones[0].Id,e.Llantas[2].Id,e.Llantas[0].Id)]},"planner",e.Access,Ct);
        var otro=await e.OtroTecnicoAsync();
        await Assert.ThrowsAsync<UnauthorizedAccessException>(()=>e.Controller(otro.Username).TrabajoMontaje(plan.Id,Ct));
        var controller=e.Controller(e.Tecnico.Username);var fila=Assert.Single((await controller.TrabajoMontaje(plan.Id,Ct)).Asignaciones);
        await controller.EjecutarTrabajo(plan.Id,new(100100,[new(fila.SolicitudId!.Value,fila.RowVersion!)]),Ct);e.Db.ChangeTracker.Clear();
        Assert.Equal(e.Llantas[2].Id,(await e.Db.PosicionesVehiculo.SingleAsync(p=>p.Id==e.Posiciones[0].Id)).LlantaActualId);
        Assert.Equal("Inventario",(await e.Db.Llantas.SingleAsync(t=>t.Id==e.Llantas[0].Id)).UbicacionActual);
        Assert.Equal(EstadoActividad.Cumplida,(await e.Db.ActividadesProgramadas.SingleAsync(a=>a.Id==plan.Id)).Estado);
    }

    [Fact]
    public async Task CancelarTrabajoDeMontaje_LiberaDevueltasYPendientes()
    {
        await using var e=await Escenario.CrearAsync(factory);
        var plan=await e.Scheduling.CrearAsync(e.InputJuego(),"planner",e.Access,Ct);
        var filas=await e.Db.SolicitudesOperacion.Where(s=>s.ActividadProgramadaId==plan.Id).ToListAsync();
        filas[0].Estado=EstadoSolicitudOperacion.PENDIENTE_APROBACION;filas[1].Estado=EstadoSolicitudOperacion.DEVUELTO;await e.Db.SaveChangesAsync();e.Db.ChangeTracker.Clear();
        await e.Scheduling.CancelarAsync(plan.Id,new("Cancelar"),"planner",e.Access,Ct);e.Db.ChangeTracker.Clear();
        Assert.All(await e.Db.SolicitudesOperacion.Where(s=>s.ActividadProgramadaId==plan.Id).ToListAsync(),s=>Assert.Equal(EstadoSolicitudOperacion.RECHAZADO,s.Estado));
        Assert.Null((await e.Llantas_.ObtenerAsync(e.Llantas[2].Id,e.Access,Ct))!.Compromiso);
    }

    [Fact]
    public async Task MontajesConLaMismaFechaLimite_EnPosicionesDistintas_SeAceptan()
    {
        await using var e=await Escenario.CrearAsync(factory);var fin=DateTimeOffset.UtcNow.AddDays(3);
        GuardarProgramacionDto Montaje(int i)=>new(){Tipo="Reemplazar llanta",Fin=fin,CentroId=e.Centro,VehiculoId=e.Vehiculo.Id,TecnicoUsuarioId=e.Tecnico.Id,Motivo="Reemplazo",Alcance=["MONTAJE"],Asignaciones=[new(e.Posiciones[i].Id,e.Llantas[2+i].Id,e.Llantas[i].Id)]};
        var primero=await e.Scheduling.CrearAsync(Montaje(0),"planner",e.Access,Ct);
        var segundo=await e.Scheduling.CrearAsync(Montaje(1),"planner",e.Access,Ct);
        Assert.NotEqual(primero.Id,segundo.Id);
        Assert.Equal(["MONTAJE"],(await e.Controller(e.Tecnico.Username).TrabajoMontaje(primero.Id,Ct)).Alcance);
    }

    [Fact]
    public async Task PendienteConFechaLimitePasada_SeInformaVencidaAlTecnico()
    {
        await using var e=await Escenario.CrearAsync(factory);
        var plan=await e.Scheduling.CrearAsync(e.Input("Reparación",alcance:["OTRO"]),"planner",e.Access,Ct);
        var fila=await e.Db.ActividadesProgramadas.SingleAsync(x=>x.Id==plan.Id);fila.FechaProgramada=DateTimeOffset.UtcNow.AddDays(-2);fila.FechaFinProgramada=DateTimeOffset.UtcNow.AddDays(-1);await e.Db.SaveChangesAsync();e.Db.ChangeTracker.Clear();
        var mia=Assert.Single(await e.Operations.MisActividadesAsync(e.Tecnico.Username,e.Access,Ct),x=>x.Id==plan.Id);
        Assert.Equal("Vencida",mia.Estado);Assert.Equal(["OTRO"],mia.Alcance);
    }

    [Fact]
    public async Task ReasignarTrabajoDevuelto_PermiteCorregirAlNuevoTecnico()
    {
        await using var e=await Escenario.CrearAsync(factory);
        var plan=await e.Scheduling.CrearAsync(e.InputJuego(),"planner",e.Access,Ct);
        var filas=await e.Db.SolicitudesOperacion.Where(s=>s.ActividadProgramadaId==plan.Id).ToListAsync();
        filas[0].Estado=EstadoSolicitudOperacion.DEVUELTO;await e.Db.SaveChangesAsync();e.Db.ChangeTracker.Clear();
        var otro=await e.OtroTecnicoAsync();
        await e.Scheduling.ReasignarAsync(plan.Id,new(otro.Id,"Incapacidad",null),"planner",e.Access,Ct);e.Db.ChangeTracker.Clear();
        Assert.Equal(otro.Username,(await e.Db.SolicitudesOperacion.AsNoTracking().SingleAsync(s=>s.Id==filas[0].Id)).Solicitante);
    }

    // Vehículo propio con dos posiciones ocupadas y dos llantas libres por prueba.
    private sealed class Escenario:IAsyncDisposable
    {
        private AsyncServiceScope scope;
        public LlantasDbContext Db=null!;public IOperacionService Operations=null!;public IProgramacionService Scheduling=null!;public ILlantaService Llantas_=null!;
        public UsuarioSistema Tecnico=null!;public Guid Centro;public AlcanceCentros Access=null!;public Vehiculo Vehiculo=null!;public PosicionVehiculo[] Posiciones=null!;public Llanta[] Llantas=null!;

        public static async Task<Escenario> CrearAsync(TestApplicationFactory factory)
        {
            _=factory.CreateClient();var e=new Escenario{scope=factory.Services.CreateAsyncScope()};var sp=e.scope.ServiceProvider;
            e.Db=sp.GetRequiredService<LlantasDbContext>();e.Operations=sp.GetRequiredService<IOperacionService>();e.Scheduling=sp.GetRequiredService<IProgramacionService>();e.Llantas_=sp.GetRequiredService<ILlantaService>();
            e.Tecnico=await e.Db.UsuariosSistema.Include(t=>t.Centros).SingleAsync(t=>t.Username=="tecnico-pruebas");e.Centro=e.Tecnico.Centros.First(c=>c.Activo).CentroId;e.Access=new(false,[e.Centro]);
            var sample=await e.Db.Llantas.FirstAsync();var state=await e.Db.EstadosLlanta.FirstAsync(s=>s.Activo&&s.PermiteMontaje&&!s.EsDisposicionFinal&&s.Codigo!="EN_TRASLADO");var suffix=Guid.NewGuid().ToString("N")[..10];
            e.Vehiculo=new(){CentroId=e.Centro,NumeroInterno="PRG-"+suffix,Placa=suffix,Tipo="Camión",Kilometraje=100000};var axle=new EjeVehiculo{Numero=1,Orden=1,Nombre="Eje",TipoEje="Direccional"};
            e.Posiciones=[new(){Codigo="P1",Lado="Izquierda",Orden=1},new(){Codigo="P2",Lado="Derecha",Orden=2}];foreach(var p in e.Posiciones)axle.Posiciones.Add(p);e.Vehiculo.Ejes.Add(axle);e.Db.Vehiculos.Add(e.Vehiculo);
            e.Llantas=Enumerable.Range(0,4).Select(i=>new Llanta($"PRG-{suffix}-{i}",$"SER-{suffix}-{i}"){CentroId=e.Centro,MarcaId=sample.MarcaId,ReferenciaId=sample.ReferenciaId,DimensionId=sample.DimensionId,TipoLlantaId=sample.TipoLlantaId,EstadoLlantaId=state.Id,ProfundidadInicial=12,UbicacionActual="Inventario"}).ToArray();e.Db.Llantas.AddRange(e.Llantas);await e.Db.SaveChangesAsync();
            for(var i=0;i<2;i++)await e.Operations.MoverAsync(new(){LlantaId=e.Llantas[i].Id,PosicionDestinoId=e.Posiciones[i].Id,TipoDestino="Posicion",Motivo="Preparar prueba",KilometrajeVehiculo=100000},e.Tecnico.Username,e.Access,Ct);
            e.Db.ChangeTracker.Clear();return e;
        }
        public GuardarProgramacionDto Input(string tipo,DateTimeOffset? fin=null,string[]? alcance=null,string? origen=null,Guid? entidad=null,string? clave=null)=>new(){Tipo=tipo,Fin=fin??DateTimeOffset.UtcNow.AddDays(3),CentroId=Centro,VehiculoId=Vehiculo.Id,TecnicoUsuarioId=Tecnico.Id,Prioridad="Media",Alcance=alcance,Origen=origen,OrigenEntidadId=entidad,IdempotencyKey=clave};
        public GuardarProgramacionDto InputJuego()=>new(){Tipo="Cambio de juego",Fin=DateTimeOffset.UtcNow.AddDays(3),CentroId=Centro,VehiculoId=Vehiculo.Id,TecnicoUsuarioId=Tecnico.Id,Motivo="Renovar",Asignaciones=[new(Posiciones[0].Id,Llantas[2].Id,Llantas[0].Id),new(Posiciones[1].Id,Llantas[3].Id,Llantas[1].Id)]};
        public async Task<UsuarioSistema> OtroTecnicoAsync()
        {
            var user=new UsuarioSistema{Username="tec-"+Guid.NewGuid().ToString("N")[..10],Nombre="Otro técnico",RolId=Tecnico.RolId,Activo=true,PasswordHash="x",UsuarioCreacion="qa"};
            Db.UsuariosSistema.Add(user);Db.UsuariosCentros.Add(new(){UsuarioId=user.Id,CentroId=Centro,Activo=true,UsuarioCreacion="qa"});await Db.SaveChangesAsync();Db.ChangeTracker.Clear();return user;
        }
        public OperacionesController Controller(string usuario)=>new(Operations,scope.ServiceProvider.GetRequiredService<ICicloVidaLlantaService>(),Db){ControllerContext=new(){HttpContext=new DefaultHttpContext{User=new ClaimsPrincipal(new ClaimsIdentity([new Claim("username",usuario),new Claim("centro_id",Centro.ToString()),new Claim("permiso","operaciones.montar"),new Claim("permiso","operaciones.solicitar"),new Claim("permiso","operaciones.aprobar")],"test"))}}};
        public ValueTask DisposeAsync()=>scope.DisposeAsync();
    }
}
