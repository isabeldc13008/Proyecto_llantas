import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { By } from '@angular/platform-browser';
import { SchedulingPage } from './scheduling-page';
import { SingleSelectFilter } from '../../shared/single-select-filter';
import { AuthService } from '../../core/auth/auth.service';
import { VehicleSummary } from '../vehicles/vehicles-api';
import { Schedule } from './scheduling-api';

describe('Formulario de Programación', () => {
  let fixture: ComponentFixture<SchedulingPage>, c: SchedulingPage, http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { has: () => true } },
      ],
    });
    spyOn(SchedulingPage.prototype, 'ngOnInit').and.resolveTo();
    fixture = TestBed.createComponent(SchedulingPage);
    c = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    c.technicians.set([
      { id: 't1', username: 'one', nombre: 'Uno', centroIds: ['c1'] },
      { id: 't2', username: 'two', nombre: 'Dos', centroIds: ['c2'] },
    ]);
    c.vehicles.set([
      {
        id: 'v1',
        centroId: 'c1',
        placa: 'ABC',
        numeroInterno: '1',
        centro: 'Centro 1',
      } as VehicleSummary,
    ]);
    c.openNew();
  });
  afterEach(() => http.verify());
  function valid() {
    Object.assign(c.form, {
      vehicleId: 'v1',
      centroId: 'c1',
      tecnicoUsuarioId: 't1',
      tipo: 'Reparación',
      origen: 'PREVENTIVO',
      fin: '2099-11-01T11:00',
    });
  }
  async function flushRefresh(rows: unknown[] = []) {
    await Promise.resolve();
    await Promise.resolve();
    http.expectOne('/api/programacion/necesidades').flush([]);
    http.expectOne('/api/programacion').flush(rows);
  }
  const row = (extra: Partial<Schedule>): Schedule =>
    ({
      id: 'a1',
      tipo: 'Reparación',
      inicio: '2026-11-01T10:00:00Z',
      fin: new Date().toISOString(),
      centroId: 'c1',
      centro: 'Centro 1',
      vehiculoId: 'v1',
      vehiculo: 'Interno 1 - ABC',
      tecnicoUsuarioId: 't1',
      tecnicoNombre: 'Uno',
      prioridad: 'Media',
      estado: 'Programada',
      rowVersion: 'rv',
      ...extra,
    }) as Schedule;
  const need = {
    id: 'n1',
    origen: 'ALERTA',
    tipo: 'DIFERENCIA_HOMBROS',
    motivo: 'Desgaste irregular',
    centroId: 'c1',
    centro: 'Centro 1',
    vehiculoId: 'v1',
    vehiculo: 'Interno 1 - ABC',
    posicionId: 'p1',
    posicion: 'P1',
    llantaId: 'l1',
    llanta: 'PR1',
    prioridad: 'Baja',
    fechaOrigen: '2026-11-01',
  };
  it('actualiza los técnicos cuando cambia el centro', () => {
    c.form.centroId = 'c1';
    expect(c.technicianOptions().map((x) => x.value)).toEqual(['t1']);
    c.form.centroId = 'c2';
    expect(c.technicianOptions().map((x) => x.value)).toEqual(['t2']);
  });
  it('asigna el centro al seleccionar vehículo', () => {
    fixture.detectChanges();
    const select = fixture.debugElement
      .queryAll(By.directive(SingleSelectFilter))
      .find((x) => x.componentInstance.label === 'Vehículo')!;
    select.componentInstance.valueChange.emit('v1');
    expect(c.form.centroId).toBe('c1');
  });
  it('muestra campos faltantes dentro del formulario', async () => {
    await c.save();
    fixture.detectChanges();
    const alert = fixture.nativeElement.querySelector('form [role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain('vehículo');
    expect(alert?.textContent).toContain('técnico');
    http.expectNone((r) => r.method === 'POST');
  });
  it('rechaza una fecha fin pasada antes de enviar', async () => {
    valid();
    c.form.fin = '2020-11-01T09:00';
    await c.save();
    expect(c.formError()).toContain('fecha fin');
    http.expectNone((r) => r.method === 'POST');
  });
  it('guarda una sola vez y cierra antes de mostrar éxito', async () => {
    valid();
    const p = c.save();
    void c.save();
    const requests = http.match((r) => r.method === 'POST');
    expect(requests.length).toBe(1);
    requests.forEach((r) => r.flush({ id: 'ok' }));
    await Promise.resolve();
    await Promise.resolve();
    http.match((r) => r.method === 'GET').forEach((r) => r.flush([]));
    await p;
    expect(c.modal()).toBeFalse();
    expect(c.message()).toContain('guardada');
  });
  for (const status of [403, 409])
    it('conserva información HTTP ' + status + ' dentro del modal', async () => {
      valid();
      const p = c.save();
      http
        .expectOne((r) => r.method === 'POST')
        .flush(
          {
            message: 'Condición incumplida',
            errors: { tecnico: ['Revisa el centro'] },
            traceId: 'trace-test',
          },
          { status, statusText: 'Error' },
        );
      await p;
      fixture.detectChanges();
      const alert = fixture.nativeElement.querySelector('form [role="alert"]');
      expect(alert?.textContent).toContain('Condición incumplida');
      expect(alert?.textContent).toContain('Revisa el centro');
      expect(c.modal()).toBeTrue();
    });
  it('informa cuando el centro no tiene técnicos', () => {
    c.form.centroId = 'sin-tecnicos';
    c.modal.set(true);
    c.modalStep.set(2);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('form').textContent).toContain(
      'No hay técnicos activos',
    );
  });

  it('conserva una actividad heredada sin vehículo al editarla', async () => {
    c.edit(row({ tipo: 'Administrativa', vehiculoId: null, origen: 'MANUAL', fin: '2020-01-01' }));
    expect(c.typeOptions().map((x) => x.value)).toContain('Administrativa');
    const p = c.save();
    const req = http.expectOne((r) => r.method === 'PUT');
    expect(req.request.body.tipo).toBe('Administrativa');
    expect(req.request.body.origen).toBe('MANUAL');
    expect(req.request.body.vehiculoId).toBeNull();
    expect(req.request.body.inicio).toBeUndefined();
    http.expectOne((r) => r.url === '/api/operaciones/vehiculos').flush({ items: [] });
    req.flush({ id: 'ok' });
    await flushRefresh();
    await p;
    expect(c.modal()).toBeFalse();
  });
  it('no envía un técnico ajeno al centro', async () => {
    valid();
    c.form.tecnicoUsuarioId = 't2';
    await c.save();
    expect(c.formError()).toContain('no pertenece');
    http.expectNone((r) => r.method === 'POST');
  });
  it('no pierde éxito si falla el refresco', async () => {
    valid();
    const p = c.save();
    http.expectOne((r) => r.method === 'POST').flush({ id: 'ok' });
    await Promise.resolve();
    await Promise.resolve();
    http.expectOne('/api/programacion/necesidades').flush([]);
    http.expectOne('/api/programacion').flush({}, { status: 500, statusText: 'Error' });
    await p;
    expect(c.modal()).toBeFalse();
    expect(c.message()).toContain('guardada');
    expect(c.message()).toContain('actualizar');
  });
  it('conserva la clave al reintentar una respuesta perdida', async () => {
    valid();
    const p = c.save();
    const req = http.expectOne((r) => r.method === 'POST');
    const key = req.request.body.idempotencyKey;
    req.flush({}, { status: 503, statusText: 'Error' });
    await p;
    const retry = c.save();
    const second = http.expectOne((r) => r.method === 'POST');
    expect(second.request.body.idempotencyKey).toBe(key);
    second.flush({}, { status: 503, statusText: 'Error' });
    await retry;
  });
  for (const tipo of ['Montaje', 'Reemplazar llanta', 'Cambio de juego'])
    it('envía ' + tipo + ' con asignaciones y evita doble envío', async () => {
      c.modal.set(false);
      c.openMount();
      valid();
      c.form.tipo = tipo;
      c.mountReason = 'Renovación';
      const destinoRetirada = 'Inventario';
      c.mountRows = [
        { posicionId: 'p1', llantaId: 'n1', llantaActualId: 'old1', destinoRetirada },
      ];
      if (tipo === 'Cambio de juego')
        c.mountRows.push({
          posicionId: 'p2',
          llantaId: 'n2',
          llantaActualId: 'old2',
          destinoRetirada,
        });
      const p = c.saveMount();
      await c.saveMount();
      const req = http.expectOne((r) => r.method === 'POST');
      expect(req.request.body.tipo).toBe(
        tipo === 'Cambio de juego' ? tipo : 'Reemplazar llanta',
      );
      expect(req.request.body.inicio).toBeUndefined();
      expect(req.request.body.asignaciones.length).toBe(tipo === 'Cambio de juego' ? 2 : 1);
      req.flush({ id: 'ok' });
      await flushRefresh();
      await p;
      expect(c.mountModal()).toBeFalse();
    });
  it('muestra el conflicto de montaje exclusivamente dentro de su modal', async () => {
    c.modal.set(false);
    c.openMount();
    valid();
    c.mountReason = 'Renovar';
    c.mountRows = [
      { posicionId: 'p', llantaId: 'new', llantaActualId: 'old', destinoRetirada: 'Inventario' },
    ];
    const p = c.saveMount();
    http
      .expectOne((r) => r.method === 'POST')
      .flush({ message: 'Llanta comprometida' }, { status: 409, statusText: 'Conflict' });
    await p;
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('.mount-wizard [role="alert"]').textContent,
    ).toContain('Llanta comprometida');
    expect(fixture.nativeElement.querySelector('.page-message')).toBeNull();
  });
  it('limpiar vehículo invalida una respuesta pendiente', async () => {
    c.openMount();
    const p = c.pickMountVehicle('v1');
    await c.pickMountVehicle('');
    http.expectOne('/api/operaciones/vehiculos/v1').flush({ id: 'v1', centroId: 'c1', ejes: [] });
    await p;
    expect(c.mountLoading()).toBeFalse();
    expect(c.mountVehicle()).toBeNull();
    expect(c.form.centroId).toBe('');
  });
  it('ofrece exactamente cuatro tipos y cuatro orígenes al crear', () => {
    expect(c.typeOptions().map((x) => x.label)).toEqual([
      'Cambio individual',
      'Cambio de tendido',
      'Reparación',
      'Rotación',
    ]);
    expect(c.originOptions().map((x) => x.value)).toEqual([
      'PREVENTIVO',
      'CORRECTIVO',
      'AUDITORIA',
      'NOVEDAD_VIA',
    ]);
  });
  it('programa una necesidad conservando el vínculo y envía el alcance', async () => {
    c.needs.set([need]);
    c.openFromNeed(need);
    http
      .expectOne((r) => r.url === '/api/operaciones/vehiculos')
      .flush({ items: [], totalItems: 0 });
    http.expectOne('/api/operaciones/vehiculos/v1').flush({ id: 'v1', centroId: 'c1' });
    Object.assign(c.form, { tipo: 'Reparación', tecnicoUsuarioId: 't1', fin: '2099-01-01T10:00' });
    c.toggleScope('REPARACION');
    const p = c.save();
    const req = http.expectOne((r) => r.method === 'POST');
    expect(req.request.body).toEqual(
      jasmine.objectContaining({
        origen: 'ALERTA',
        origenEntidadId: 'n1',
        llantaId: 'l1',
        posicionVehiculoId: 'p1',
        prioridad: 'Baja',
        alcance: ['REPARACION'],
      }),
    );
    req.flush({ id: 'ok' });
    await flushRefresh();
    await p;
    expect(c.needs()).toEqual([]);
  });
  it('mantiene la necesidad al pasar al asistente de montaje', () => {
    c.openFromNeed({ ...need, vehiculoId: null });
    http.expectOne((r) => r.url === '/api/operaciones/vehiculos').flush({ items: [] });
    c.changeType('Montaje');
    expect(c.mountModal()).toBeTrue();
    expect(c.form.origen).toBe('ALERTA');
    expect(c.form.origenEntidadId).toBe('n1');
    expect(c.form.centroId).toBe('c1');
  });
  it('desvincula la necesidad si se elige otro vehículo y la recupera al volver', () => {
    c.openFromNeed(need);
    http.expectOne((r) => r.url === '/api/operaciones/vehiculos').flush({ items: [] });
    http.expectOne('/api/operaciones/vehiculos/v1').flush({ id: 'v1', centroId: 'c1' });
    c.pickVehicle('v2');
    expect(c.form.origen).toBe('');
    expect(c.form.origenEntidadId).toBe('');
    expect(c.needUnlinked()).toBeTrue();
    c.pickVehicle('v1');
    expect(c.form.origenEntidadId).toBe('n1');
    expect(c.form.llantaId).toBe('l1');
  });
  it('muestra el error de consulta de vehículos dentro del formulario', async () => {
    const p = c.loadVehicles('c1');
    http
      .expectOne((r) => r.url === '/api/operaciones/vehiculos')
      .flush({ message: 'Servicio caído' }, { status: 500, statusText: 'Error' });
    await p;
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('form').textContent).toContain('Servicio caído');
  });
  it('agrupa las necesidades por vehículo y permite marcar posiciones', () => {
    c.modal.set(false);
    c.needs.set([need, { ...need, id: 'n2' }, { ...need, id: 'n3', posicionId: 'p2', posicion: 'P2' }]);
    c.setTab('Pendiente');
    c.loading.set(false);
    fixture.detectChanges();
    const board: HTMLElement = fixture.nativeElement.querySelector('app-needs-board');
    expect(board.textContent).toContain('1 vehículos');
    expect(board.textContent).toContain('2 posiciones');
    board.querySelector<HTMLButtonElement>('.head')!.click();
    fixture.detectChanges();
    board.querySelector<HTMLInputElement>('thead input')!.click();
    fixture.detectChanges();
    expect(board.textContent).toContain('Programar cambio (2)');
    expect(board.textContent).toContain('Descartar (3)');
  });
  it('programa varias posiciones como un cambio de tendido vinculado a la alerta', () => {
    c.openWork([need, { ...need, id: 'n3', posicionId: 'p2', posicion: 'P2' }]);
    http.expectOne((r) => r.url === '/api/operaciones/vehiculos').flush({ items: [] });
    http.expectOne('/api/operaciones/vehiculos/v1').flush({ id: 'v1', centroId: 'c1' });
    expect(c.mountModal()).toBeTrue();
    expect(c.form.tipo).toBe('Cambio de juego');
    expect(c.form.origen).toBe('ALERTA');
    expect(c.mountPositions).toContain('P2');
  });
  it('actualiza la lista y el calendario al cambiar pestaña y búsqueda', () => {
    c.rows.set([
      row({ id: 'a' }),
      row({ id: 'b', estado: 'Vencida' }),
      row({ id: 'c', estado: 'EnEjecucion', vehiculo: 'Otro' }),
      row({ id: 'd', estado: 'Cancelada' }),
    ]);
    expect(c.visibleRows().map((x) => x.id)).toEqual(['a']);
    c.setTab('Vencida');
    expect(c.visibleRows().map((x) => x.id)).toEqual(['b']);
    expect(c.calendarRows().length).toBe(3);
    expect(c.days().flatMap((d) => d.items).length).toBe(3);
    c.search = 'otro';
    expect(c.calendarRows().map((x) => x.id)).toEqual(['c']);
    c.filterValues = { fechaMax: '2000-01-01' };
    expect(c.calendarRows()).toEqual([]);
  });
  it('envía centro y activo, e ignora respuestas atrasadas', async () => {
    const first = c.loadVehicles('c1');
    const second = c.loadVehicles('c2', 'x');
    const [a, b] = http.match((r) => r.url === '/api/operaciones/vehiculos');
    expect(a.request.params.get('centroId')).toBe('c1');
    expect(a.request.params.get('activo')).toBe('true');
    expect(b.request.params.get('search')).toBe('x');
    b.flush({ items: [{ id: 'v2' }], totalItems: 1 });
    a.flush({ items: [{ id: 'v1' }], totalItems: 1 });
    await Promise.all([first, second]);
    expect(c.vehicles().map((v) => v.id)).toEqual(['v2']);
  });
  it('muestra el error al cancelar', async () => {
    c.modal.set(false);
    spyOn(window, 'prompt').and.returnValue('Motivo');
    const p = c.cancel(row({}));
    http
      .expectOne('/api/programacion/a1/cancelar')
      .flush({ message: 'No se puede cancelar' }, { status: 409, statusText: 'Conflict' });
    await p;
    expect(c.message()).toContain('No se puede cancelar');
  });
  it('reasigna solo con técnico y motivo', async () => {
    c.modal.set(false);
    c.openReassign(row({ estado: 'Vencida' }));
    await c.saveReassign();
    expect(c.reassignError()).toContain('motivo');
    c.reassignTechnician = 't2';
    c.reassignReason = ' Incapacidad ';
    const p = c.saveReassign();
    const req = http.expectOne('/api/programacion/a1/reasignar');
    expect(req.request.body).toEqual({
      tecnicoUsuarioId: 't2',
      motivo: 'Incapacidad',
      rowVersion: 'rv',
    });
    req.flush({ id: 'a1' });
    await flushRefresh();
    await p;
    expect(c.reassigning()).toBeNull();
  });
  it('reinicia la búsqueda del servidor al cerrar el selector', () => {
    const select = TestBed.createComponent(SingleSelectFilter).componentInstance;
    const terms: string[] = [];
    select.serverSearch = true;
    select.options = [{ value: 'v1', label: 'ABC' }];
    select.searchChange.subscribe((x) => terms.push(x));
    select.searchVisible.set(true);
    select.onSearch('zzz');
    expect(select.filtered().length).toBe(1);
    select.close();
    expect(terms).toEqual(['zzz', '']);
  });
});
