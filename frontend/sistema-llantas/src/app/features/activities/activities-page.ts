import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { Schedule, SchedulingApi, Technician } from '../scheduling/scheduling-api';
import { ActivitiesApi, Activity } from './activities-api';
import { stateLabel } from '../scheduling/work-types';
import { Filters, Row, byState, collapseGroups, countByState, daysLate, due, emptyFilters, isoDay, matching, sections } from './activity-queue';
import { TechnicianBoard } from './technician-board';
import { actions, closesByHand } from './technician-queue';
import { scopeLabel, workTypeLabel } from './work-type-labels';
// /api/programacion nombra distinto estos estados que /api/mis-actividades.
const DONE_PAGE=50;
const SERVER_STATES:Record<string,string>={Pendiente:'Programada',Cumplida:'Finalizada'};
const fromSchedule=(x:Schedule):Row=>({...x,estado:Object.keys(SERVER_STATES).find(k=>SERVER_STATES[k]===x.estado)??x.estado});
@Component({selector:'app-activities-page',imports:[FormsModule,TechnicianBoard],templateUrl:'./activities-page.html',styleUrl:'./activities-page.scss'})
export class ActivitiesPage implements OnInit{
 private personalApi=inject(ActivitiesApi);private schedulingApi=inject(SchedulingApi);private router=inject(Router);readonly auth=inject(AuthService);
 readonly label=workTypeLabel; readonly scopeLabel=scopeLabel; readonly stateLabel=stateLabel; readonly due=due; readonly daysLate=daysLate; readonly actions=actions;
 readonly counters=[{estado:'Vencida',titulo:'Vencidas'},{estado:'EnEjecucion',titulo:'En ejecución'},{estado:'Pendiente',titulo:'Pendientes'},{estado:'Cumplida',titulo:'Cumplidas'}];
 rows=signal<Row[]>([]);technicians=signal<Technician[]>([]);loading=signal(true);error=signal('');actionError=signal('');busy=signal('');view=signal<'list'|'calendar'>((sessionStorage.getItem('activities_view') as 'list'|'calendar')||'list');period=signal<'month'|'week'>('month');anchor=signal(new Date());selected=signal<Row|null>(null);filters=signal<Filters>(emptyFilters());moreFilters=signal(false);limit=signal(DONE_PAGE);
 isTech=computed(()=>this.auth.user()?.role==='TECNICO');centers=computed(()=>[...new Map(this.rows().map(x=>[x.centroId,{id:x.centroId,nombre:x.centro}])).values()].sort((a,b)=>a.nombre.localeCompare(b.nombre)));types=computed(()=>[...new Set(this.rows().map(x=>workTypeLabel(x.tipo)))].sort());
 scoped=computed(()=>matching(this.rows(),this.filters()));visible=computed(()=>this.isTech()?this.rows():byState(this.scoped(),this.filters().estado));
 counts=computed(()=>countByState(this.scoped()));groups=computed(()=>sections(this.scoped(),this.filters().estado));
 days=computed(()=>{const a=new Date(this.anchor()),start=new Date(a),count=this.period()==='week'?7:42;if(this.period()==='month'){start.setDate(1);start.setDate(start.getDate()-((start.getDay()+6)%7))}else start.setDate(start.getDate()-((start.getDay()+6)%7));return Array.from({length:count},(_,i)=>{const date=new Date(start);date.setDate(start.getDate()+i);return{date,key:isoDay(date),current:date.getMonth()===a.getMonth(),items:this.visible().filter(x=>isoDay(due(x))===isoDay(date))}})});
 hasItems=computed(()=>this.days().some(d=>d.items.length));
 async ngOnInit(){await this.load()} async load(){this.loading.set(true);this.error.set('');try{if(this.isTech()){this.rows.set((await firstValueFrom(this.personalApi.list())).map(x=>this.personal(x)))}else{const [rows,techs]=await Promise.all([firstValueFrom(this.schedulingApi.list({})),firstValueFrom(this.schedulingApi.technicians())]);this.rows.set(collapseGroups(rows.map(fromSchedule)));this.technicians.set(techs)}}catch{this.error.set('No fue posible cargar las actividades desde el servidor.')}finally{this.loading.set(false)}}
 setView(v:'list'|'calendar'){this.view.set(v);sessionStorage.setItem('activities_view',v)}
 setFilter(key:keyof Filters,value:string){this.filters.update(f=>({...f,[key]:value}));this.limit.set(DONE_PAGE)}
 toggleState(estado:string){this.setFilter('estado',this.filters().estado===estado?'':estado)}
 showToday(){this.setFilter('fecha',this.isToday()?'':isoDay(new Date()))}
 isToday(){return this.filters().fecha===isoDay(new Date())}
 clearFilters(){this.filters.set(emptyFilters());this.limit.set(DONE_PAGE)}
 hiddenFilters(){const f=this.filters();return[f.prioridad,f.tipo,f.fecha,f.estado==='Cancelada'].filter(Boolean).length}
 showMore(){this.limit.update(n=>n+DONE_PAGE)}
 async act(x:Row){if(!this.isTech()||['Cumplida','Cancelada'].includes(x.estado))return;this.actionError.set('');if(x.estado==='EnEjecucion'){await this.router.navigateByUrl(x.rutaInicio);return}this.busy.set(x.id);try{const updated=await firstValueFrom(this.personalApi.start(x.id));this.replace(updated);await this.router.navigateByUrl(updated.rutaInicio)}catch(e:any){this.actionError.set(e?.userMessage??'No fue posible iniciar la actividad.');await this.refresh()}finally{this.busy.set('')}}
 async complete(x:Row){if(x.pendienteAutorizacion)return;if(!closesByHand(x)){await this.act(x);return}if(!confirm(`¿Marcar como cumplida: ${workTypeLabel(x.tipo)}, ${x.vehiculo}?`))return;this.actionError.set('');this.busy.set(x.id);try{this.replace(await firstValueFrom(this.personalApi.complete(x.id)));this.selected.set(null)}catch(e:any){this.actionError.set(e?.userMessage??'No fue posible completar la actividad.');await this.refresh()}finally{this.busy.set('')}}
 // Tras un rechazo, la tarjeta puede estar desactualizada: se vuelve a pedir la cola sin ocultarla.
 private async refresh(){try{this.rows.set((await firstValueFrom(this.personalApi.list())).map(x=>this.personal(x)));const open=this.selected();if(open)this.selected.set(this.rows().find(x=>x.id===open.id)??null)}catch{/* se conserva lo que ya se veía */}}
 replace(a:Activity){const row=this.personal(a);this.rows.update(all=>all.map(x=>x.id===row.id?row:x))} personal(a:Activity):Row{return{id:a.id,tipo:a.tipo,inicio:a.fecha,fin:a.fechaFin??null,pendienteAutorizacion:!!a.pendienteAutorizacion,centroId:a.centro,centro:a.centro,vehiculoId:a.vehiculoId,vehiculo:a.vehiculo,tecnicoUsuarioId:null,tecnico:this.auth.user()?.username??'',tecnicoNombre:this.auth.user()?.name??'',prioridad:a.prioridad,estado:a.estado,rutaInicio:a.rutaInicio,tieneSolapamiento:false,observaciones:null,alcance:a.alcance??[],motivoCancelacion:null,fechaCumplimiento:a.fechaCumplimiento,rowVersion:''}}
 move(delta:number){const d=new Date(this.anchor());this.period()==='month'?d.setMonth(d.getMonth()+delta):d.setDate(d.getDate()+delta*7);this.anchor.set(d)} today(){this.anchor.set(new Date())} date(v:string|Date){return new Intl.DateTimeFormat('es-CO',{weekday:'short',day:'2-digit',month:'short'}).format(new Date(v))} time(v:string){return new Intl.DateTimeFormat('es-CO',{hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(v))} month(){return new Intl.DateTimeFormat('es-CO',{month:'long',year:'numeric'}).format(this.anchor())}
}
