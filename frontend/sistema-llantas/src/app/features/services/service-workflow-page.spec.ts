import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController,provideHttpClientTesting} from '@angular/common/http/testing';
import {ActivatedRoute} from '@angular/router';
import {ServiceWorkflowPage} from './service-workflow-page';

describe('Disposición final: evaluación técnica',()=>{
 let page:ServiceWorkflowPage;let http:HttpTestingController;
 beforeEach(()=>{
  TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),{provide:ActivatedRoute,useValue:{snapshot:{data:{serviceType:'DisposicionFinal'}}}}]});
  page=TestBed.runInInjectionContext(()=>new ServiceWorkflowPage());http=TestBed.inject(HttpTestingController);
 });
 afterEach(()=>http.verify());
 const orden=()=>({id:'o1',tipo:'DisposicionFinal',estado:'PENDIENTE_EVALUACION_TECNICA',llantaId:'t1',llanta:'LL-1',centro:'Centro',centroId:'c1',proveedorId:null,proveedor:null,costo:null,motivo:'Evaluar',observaciones:null,elegible:true,criterio:null,fechaEnvio:null,fechaRecepcion:null,evidencias:0});
 for(const reutilizable of [true,false])it('envía concepto obligatorio y decisión '+reutilizable,async()=>{
  spyOn(window,'prompt').and.returnValue('  Concepto técnico  ');
  const pending=page.evaluate(orden(),reutilizable);
  const request=http.expectOne('/api/servicios-llanta/o1/evaluar-disposicion');expect(request.request.body).toEqual({reutilizable,observaciones:'Concepto técnico'});request.flush({});
  await Promise.resolve();http.expectOne(r=>r.url==='/api/servicios-llanta').flush([{...orden(),estado:reutilizable?'RETORNADA_INVENTARIO':'PENDIENTE_APROBACION'}]);await pending;
  expect(page.activeCount()).toBe(reutilizable?0:1);
 });
 it('no envía una evaluación sin concepto',async()=>{spyOn(window,'prompt').and.returnValue('   ');await page.evaluate(orden(),true);http.expectNone('/api/servicios-llanta/o1/evaluar-disposicion');expect(page.message()).toContain('obligatorio');});
 it('cuenta retornadas como cerradas',()=>{page.orders.set([{...orden(),estado:'RETORNADA_INVENTARIO'},orden()]);expect(page.activeCount()).toBe(1);expect(page.closedCount()).toBe(1);});
});

describe('Reencauche: nueva orden',()=>{
 let page:ServiceWorkflowPage;let http:HttpTestingController;
 beforeEach(()=>{
  TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),{provide:ActivatedRoute,useValue:{snapshot:{data:{serviceType:'Reencauche'}}}}]});
  page=TestBed.runInInjectionContext(()=>new ServiceWorkflowPage());http=TestBed.inject(HttpTestingController);
  page.tires.set([{id:'t1',codigo:'LL-1',serial:'MARCA-111'},{id:'t2',codigo:'LL-2',serial:'MARCA-222'}]);
 });
 afterEach(()=>http.verify());
 it('ofrece la marcación en el texto que se busca',()=>{expect(page.tireOptions().map(o=>o.label)).toEqual(['MARCA-111 · LL-1','MARCA-222 · LL-2']);});
 it('muestra el error dentro del recuadro y lo deja abierto',async()=>{
  page.openModal();page.form.llantaId='t1';const pending=page.create();
  http.expectOne('/api/servicios-llanta').flush({},{status:409,statusText:'Conflict'});await pending;
  expect(page.modal()).toBeTrue();expect(page.formError()).toContain('No fue posible');expect(page.saving()).toBeFalse();
 });
 it('asigna proveedor a una orden sin enviar',async()=>{
  const order:any={id:'o9',tipo:'Reencauche',estado:'PENDIENTE_APROBACION',llanta:'LL-9',centro:'C',proveedorId:null};
  expect(page.canAssignProvider(order)).toBeTrue();expect(page.canAssignProvider({...order,estado:'ENVIADA'})).toBeFalse();
  page.openProvider(order);page.assignedProvider.set('p1');const pending=page.saveProvider();
  const request=http.expectOne('/api/servicios-llanta/o9/proveedor');expect(request.request.body).toEqual({proveedorId:'p1'});request.flush(null);
  await Promise.resolve();http.expectOne(r=>r.url==='/api/servicios-llanta').flush([]);http.expectOne('/api/servicios-llanta/reencauche/envios').flush([]);await pending;
  expect(page.assigning()).toBeNull();
 });
 it('en lote solo toma lo seleccionado que se ve y recibe cada llanta según su resultado',async()=>{
  const o=(id:string,estado:string)=>({id,tipo:'Reencauche',estado,llanta:'LL-'+id,centro:'C',proveedor:'P',proveedorId:'p1'} as any);
  page.orders.set([o('1','ENVIADA'),o('2','ENVIADA'),o('3','APROBADA')]);
  page.toggleAll();page.stateFilter.set('ENVIADA');
  expect(page.bulkSend().length).toBe(0);expect(page.bulkReceive().length).toBe(2);
  page.openReceive(page.bulkReceive());page.setRow('1',{resultado:'OK'});
  expect(page.answered().length).toBe(1);
  const pending=page.saveReceive();
  http.expectOne('/api/servicios-llanta/1/recibir').flush({});await Promise.resolve();await Promise.resolve();
  const close=http.expectOne('/api/servicios-llanta/1/cerrar');expect(close.request.body.aceptada).toBeTrue();close.flush({});
  await new Promise(r=>setTimeout(r));http.expectOne(r=>r.url==='/api/servicios-llanta').flush([]);http.expectOne('/api/servicios-llanta/reencauche/envios').flush([]);await pending;
 });
 it('crea un envío solo con las llantas aprobadas del centro elegido',async()=>{
  const o=(id:string,centroId:string,estado='APROBADA')=>({id,tipo:'Reencauche',estado,llanta:'LL-'+id,centroId,centro:centroId,elegible:true,proveedorId:'p1'} as any);
  page.orders.set([o('1','a'),o('2','a'),o('3','b'),o('4','a','ENVIADA')]);
  page.openShipment();page.toggleShipTire('2');page.shipment.remision=' R-1 ';
  const pending=page.saveShipment();
  const post=http.expectOne('/api/servicios-llanta/reencauche/envios');
  expect(post.request.body.ordenIds).toEqual(['1']);expect(post.request.body.centroOrigenId).toBe('a');expect(post.request.body.remision).toBe('R-1');
  post.flush({codigo:'REE-1'});await new Promise(r=>setTimeout(r));
  http.expectOne(r=>r.url==='/api/servicios-llanta').flush([]);http.expectOne('/api/servicios-llanta/reencauche/envios').flush([]);await pending;
  expect(page.shipping()).toBeFalse();expect(page.message()).toContain('REE-1');
 });
 it('el PDF del envío lista cada llanta con su estado y se puede generar',()=>{
  const e:any={id:'e1',codigo:'REE-1',estado:'RECEPCION_PARCIAL',centro:'C',proveedor:'P',fechaSalida:'2026-12-20T12:00:00Z',remision:'R',transportador:null,total:2,
   items:[{ordenId:'1',llanta:'LL-1',serial:'S1',estado:'CERRADA',fechaRecepcion:'2026-12-22T12:00:00Z'},{ordenId:'2',llanta:'LL-2',serial:null,estado:'ENVIADA'}]};
  const rows=page.shipmentRows(e);
  expect(rows[0].slice(1,4)).toEqual(['LL-1','S1','Reencauchada']);expect(rows[1].slice(2)).toEqual(['—','En reencauchadora','—']);
  expect(()=>page.shipmentPdf(e)).not.toThrow();
 });
});
