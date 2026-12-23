import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController,provideHttpClientTesting} from '@angular/common/http/testing';
import {MountWorkList} from './mount-work-list';
import {RetirementChangeEditor,emptyRetirementChange,executionChange,retirementBlock,retirementPayload} from './retirement-change';

describe('Cambio de destino al ejecutar (F56)',()=>{
 const approved={tipo:'Inventario',posicionId:null,centroId:null};
 const change=(tipo:string,motivo='')=>({...emptyRetirementChange(),tipo,motivo});

 it('no envía nada ni exige motivo cuando el destino no cambia',()=>{
  for(const c of [undefined,emptyRetirementChange(),change('Inventario')]){
   expect(retirementBlock(approved,c)).toBe('');
   expect(retirementPayload(approved,c)).toEqual({});
  }
 });
 it('exige motivo y destino completo cuando cambia',()=>{
  expect(retirementBlock(approved,change('Reparacion','   '))).toContain('motivo');
  expect(retirementBlock(approved,change('Posicion','x'))).toContain('posición');
  expect(retirementBlock(approved,change('Traslado','x'))).toContain('centro');
  expect(retirementPayload(approved,change('Reparacion','  Pinchazo '))).toEqual({destino:{tipo:'Reparacion',posicionId:null,centroId:null},motivoDestino:'Pinchazo'});
 });
 it('permite otra posición cuando el destino aprobado ya es una posición',()=>{
  TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting()]});
  const fixture=TestBed.createComponent(RetirementChangeEditor);const editor=fixture.componentInstance;
  const aprobado={tipo:'Posicion',posicionId:'p2',centroId:null};const cambio=emptyRetirementChange();
  fixture.componentRef.setInput('approved',aprobado);fixture.componentRef.setInput('change',cambio);fixture.componentRef.setInput('vehicleId','v1');
  fixture.detectChanges();
  TestBed.inject(HttpTestingController).expectOne('/api/operaciones/vehiculos/v1').flush({ejes:[{posiciones:[{id:'p2',codigo:'P2'},{id:'p3',codigo:'P3'}]}]});
  editor.pick('p3',null);cambio.motivo='Repuesto';
  expect(retirementPayload(aprobado,cambio)).toEqual({destino:{tipo:'Posicion',posicionId:'p3',centroId:null},motivoDestino:'Repuesto'});
  editor.pick('p2',null);
  expect(retirementPayload(aprobado,cambio)).toEqual({});
 });
 it('lee el cambio registrado en el historial',()=>{
  expect(executionChange(JSON.stringify([{Accion:'CAMBIO_DESTINO_EJECUCION',Detalle:'Reparación',Usuario:'ana',Fecha:'2026-12-23'}]))?.detalle).toBe('Reparación');
  expect(executionChange('{"OrigenMontaje":1}')).toBeNull();
  expect(executionChange(null)).toBeNull();
 });

 it('Trabajos y correcciones bloquea sin motivo y envía el destino nuevo con él',async()=>{
  TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting()]});
  const fixture=TestBed.createComponent(MountWorkList);const list=fixture.componentInstance;
  fixture.detectChanges();
  const http=TestBed.inject(HttpTestingController);
  http.expectOne('/api/operaciones/trabajos-montaje').flush([{id:'w1',posiciones:[{id:'s1',rowVersion:'r1',estado:'APROBADO',vehiculoId:'v1',llantaDesplazadaId:'t1',destinoDesplazada:'Inventario',actividadProgramadaId:null}]}]);
  await fixture.whenStable();
  list.selected['s1']=true;list.mileages['w1']=10;list.changes['s1']=change('Reparacion');
  fixture.detectChanges();
  expect(fixture.nativeElement.textContent).toContain('Motivo del cambio de destino');

  await list.execute(list.works()[0]);
  http.expectNone('/api/operaciones/trabajos-montaje/w1/ejecutar');
  expect(list.message()).toContain('motivo');

  list.changes['s1'].motivo='Pinchazo';
  const pending=list.execute(list.works()[0]);
  const request=http.expectOne('/api/operaciones/trabajos-montaje/w1/ejecutar');
  expect(request.request.body.posiciones).toEqual([{id:'s1',rowVersion:'r1',destino:{tipo:'Reparacion',posicionId:null,centroId:null},motivoDestino:'Pinchazo'}]);
  request.flush({});
  await Promise.resolve();
  http.expectOne('/api/operaciones/trabajos-montaje').flush([]);
  await pending;
 });
});
