import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { ActivitiesApi, Activity } from '../activities/activities-api';
import { workTypeLabel } from '../activities/work-type-labels';
import { DashboardApi, DashboardSummary } from './dashboard-api';
@Component({selector:'app-dashboard',imports:[RouterLink],templateUrl:'./dashboard.html',styleUrl:'./dashboard.scss'})
export class Dashboard implements OnInit{
 readonly auth=inject(AuthService);private readonly activitiesApi=inject(ActivitiesApi);private readonly dashboardApi=inject(DashboardApi);private readonly router=inject(Router);
 readonly label=workTypeLabel;starting=signal('');startError=signal('');
 agenda=computed(()=>this.activities().filter(a=>a.estado!=='Cumplida'&&a.estado!=='Cancelada').sort((a,b)=>new Date(this.due(a)).getTime()-new Date(this.due(b)).getTime()).slice(0,6));
 due(a:Activity){return a.fechaFin??a.fecha}
 async start(a:Activity){if(this.starting())return;this.startError.set('');if(a.estado!=='Pendiente'&&a.estado!=='Vencida'){this.open(a.rutaInicio);return}if(a.pendienteAutorizacion){this.open('/mis-actividades');return}this.starting.set(a.id);try{const updated=await firstValueFrom(this.activitiesApi.start(a.id));await this.router.navigateByUrl(updated.rutaInicio)}catch(e:any){this.startError.set(e?.userMessage??'No fue posible iniciar la actividad.')}finally{this.starting.set('')}}
 activities=signal<Activity[]>([]);summary=signal<DashboardSummary|null>(null);loading=signal(true);error=signal('');selectedCenter=signal('');
 pending=computed(()=>this.activities().filter(a=>a.estado==='Pendiente'||a.estado==='Vencida').length);running=computed(()=>this.activities().filter(a=>a.estado==='EnEjecucion'||a.estado==='En ejecución').length);urgent=computed(()=>this.activities().filter(a=>['Alta','Crítica','Critica'].includes(a.prioridad)&&a.estado!=='Cumplida').length);
 criticas=computed(()=>this.summary()?.centers.reduce((n,c)=>n+c.alertasCriticas,0)??0);
 // Lo que alguien tiene que resolver; valor nulo significa que esa consulta no respondió.
 tareas=computed(()=>{const s=this.summary();if(!s)return[];return[
  {titulo:'Cambios por aprobar',detalle:'Esperan al supervisor',valor:s.pendientes?.porAprobar??null,ruta:'/autorizaciones'},
  {titulo:'Aprobados sin ejecutar',detalle:'Falta aplicarlos',valor:s.pendientes?.aprobadasSinEjecutar??null,ruta:'/montajes'},
  {titulo:'Alertas críticas',detalle:'Abiertas o en proceso',valor:this.criticas(),grave:true,ruta:'/alertas'},
  {titulo:'Inspecciones vencidas',detalle:'Fuera de plazo',valor:s.metrics.inspeccionesVencidas,grave:true,ruta:'/programacion?estado=vencida'},
  {titulo:'Vehículos incompletos',detalle:'Con posiciones sin llanta',valor:s.metrics.vehiculosIncompletos,ruta:'/vehiculos?estado=incompleto'}]});
 llantas=computed(()=>{const d=this.summary()?.tireDistribution;return d?[
  {nombre:'Montadas',valor:d.montadas,clase:'mounted',ruta:'/llantas?estado=montada'},
  {nombre:'Disponibles',valor:d.disponibles,clase:'available',ruta:'/llantas?estado=disponible'},
  {nombre:'En reparación',valor:d.reparacion,clase:'repair',ruta:'/reparaciones'},
  {nombre:'En reencauche',valor:d.reencauche,clase:'retread',ruta:'/reencauches'},
  {nombre:'Otras',valor:d.otros,clase:'other',ruta:'/llantas'}]:[]});
 ngOnInit(){void this.load()} async load(){this.loading.set(true);this.error.set('');try{if(this.auth.user()?.role==='TECNICO')this.activities.set(await firstValueFrom(this.activitiesApi.list()));else this.summary.set(await firstValueFrom(this.dashboardApi.get(this.selectedCenter()||undefined)))}catch(e:any){this.error.set(`No fue posible cargar el resumen operativo${e?.status!==undefined?` (error ${e.status})`:''}.`)}finally{this.loading.set(false)}}
 changeCenter(event:Event){this.selectedCenter.set((event.target as HTMLSelectElement).value);void this.load()} firstName(){return this.auth.user()?.name.trim().split(/\s+/)[0]??''} greeting(){const h=new Date().getHours();return h<12?'Buenos días':h<18?'Buenas tardes':'Buenas noches'}
 date(){return new Intl.DateTimeFormat('es-CO',{weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(new Date())} subtitle(){const u=this.auth.user();if(u?.role!=='SUPERVISOR')return 'Estado general de la operación de llantas';const centers=this.summary()?.centers??[];return centers.length===1?`Operación de ${centers[0].nombre}`:'Operación de tus centros asignados'}
 open(route:string){void this.router.navigateByUrl(route)} time(value:string){return new Intl.DateTimeFormat('es-CO',{hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value))} shortDate(value:string){return new Intl.DateTimeFormat('es-CO',{day:'2-digit',month:'short'}).format(new Date(value))}
}
