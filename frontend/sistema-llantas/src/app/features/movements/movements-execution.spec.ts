import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { VehicleDetail } from '../vehicles/vehicles-api';
import { MovementsPage } from './movements-page';

describe('Montajes: ejecución y envío', () => {
  let page: MovementsPage;
  let http: HttpTestingController;
  let route: { snapshot: { queryParamMap: ReturnType<typeof convertToParamMap> } };
  let navigate: jasmine.Spy;
  const vehicle = {
    id: 'v1',
    placa: 'ABC123',
    kilometraje: 100,
    historial: [],
    movimientos: [],
    ejes: [
      {
        id: 'e1',
        nombre: 'Eje',
        tipoEje: 'Simple',
        posiciones: [
          { id: 'p1', codigo: 'P1', lado: '', ubicacion: '', llantaId: 't1', llantaCodigo: 'LL1' },
          { id: 'p2', codigo: 'P2', lado: '', ubicacion: '', llantaId: null, llantaCodigo: null },
        ],
      },
    ],
  } as unknown as VehicleDetail;

  beforeEach(() => {
    route = { snapshot: { queryParamMap: convertToParamMap({}) } };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: route },
        { provide: AuthService, useValue: { has: () => true, user: () => ({ username: 'ana' }) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    page = TestBed.runInInjectionContext(() => new MovementsPage());
    page.centers.set([{ id: 'c1' }]);
  });
  afterEach(() => http.verify());

  async function openRepair(posicionId: string) {
    route.snapshot.queryParamMap = convertToParamMap({
      actividadId: 'a1',
      tipo: 'Despinche',
      vehiculoId: 'v1',
      posicionId,
    });
    const pending = page.ngOnInit();
    http.expectOne((r) => r.url === '/api/operaciones/vehiculos').flush({ items: [] });
    http.expectOne('/api/operaciones/vehiculos/v1').flush(vehicle);
    http.expectOne('/api/operaciones/solicitudes').flush([]);
    http.expectOne((r) => r.url === '/api/operaciones/llantas-disponibles').flush([]);
    await pending;
  }

  it('preselecciona la posición montada, registra la ejecución y vuelve a Mis actividades', async () => {
    await openRepair('p1');
    expect(page.selectedPosition()?.id).toBe('p1');
    page.notes = 'Pinchazo';
    const pending = page.confirmService();
    const request = http.expectOne('/api/actividades/a1/ejecutar');
    expect(request.request.body).toEqual({
      posicionId: 'p1',
      llantaId: 't1',
      kilometraje: 100,
      observaciones: 'Pinchazo',
    });
    request.flush({});
    await pending;
    expect(navigate).toHaveBeenCalledWith('/mis-actividades');
    expect(page.confirmMode()).toBeTrue();
  });

  it('exige una posición con llanta para reparar', async () => {
    await openRepair('p2');
    expect(page.selectedPosition()).toBeNull();
    expect(page.confirmBlockReason()).toContain('Selecciona la posición');
    await page.confirmService();
    http.expectNone((r) => r.method === 'POST');
  });

  it('preselecciona posiciones aprobadas y explica el bloqueo a otro técnico', async () => {
    const pending = page.openSchedule('a1');
    http.expectOne('/api/actividades/a1/montaje').flush({
      tipo: 'Montaje',
      tecnico: 'beto',
      vehiculoId: 'v1',
      asignaciones: [{ posicionId: 'p2', llantaId: 'n', solicitudId: 's1', estado: 'APROBADO' }],
    });
    await Promise.resolve();
    http.expectOne('/api/operaciones/vehiculos/v1').flush(vehicle);
    await pending;
    expect(page.planSelected['s1']).toBeTrue();
    expect(page.canExecutePlan()).toBeFalse();
    expect(page.planBlockReason()).toContain('beto');
  });

  it('explica el 403 al abrir un trabajo ajeno', async () => {
    const pending = page.openSchedule('a1');
    http
      .expectOne('/api/actividades/a1/montaje')
      .flush({}, { status: 403, statusText: 'Forbidden' });
    await pending;
    expect(page.message()).toContain('solo el técnico asignado');
    expect(page.messageKind()).toBe('error');
  });

  it('libera la pantalla con un mensaje seguro si el envío no responde', fakeAsync(() => {
    page.vehicleId = 'v1';
    page.acceptDetail(vehicle);
    page.reason = 'Montar';
    page.assignments = [
      { posicionId: 'p2', llantaId: 'n', llantaActualId: null, destinoRetirada: 'Inventario' },
    ];
    void page.submitSet();
    expect(page.sending()).toBeTrue();
    expect(page.canSubmitSet()).toBeFalse();
    const request = http.expectOne('/api/operaciones/solicitudes');
    tick(30000);
    expect(request.cancelled).toBeTrue();
    expect(page.busy()).toBeFalse();
    expect(page.message()).toContain('Trabajos y correcciones');
    expect(page.assignments.length).toBe(1);
  }));

  it('confirma el envío de forma persistente, recarga los trabajos y libera antes de actualizar', async () => {
    page.vehicleId = 'v1';
    page.acceptDetail(vehicle);
    page.reason = 'Montar';
    page.assignments = [
      { posicionId: 'p2', llantaId: 'n', llantaActualId: null, destinoRetirada: 'Inventario' },
    ];
    page.workList = jasmine.createSpyObj('workList', ['load']);
    spyOn(page, 'refresh').and.returnValue(new Promise<void>(() => {}));
    const pending = page.submitSet();
    http.expectOne('/api/operaciones/solicitudes').flush({});
    await pending;
    expect(page.busy()).toBeFalse();
    expect(page.reason).toBe('');
    expect(page.workList!.load).toHaveBeenCalled();
    page.setMode(true);
    expect(page.confirmation()).toContain('posiciones P2');
    expect(page.confirmation()).toContain('ABC123');
  });

  for (const [posicionId, actual, tipo] of [
    ['p1', 't1', 'Reemplazar llanta'],
    ['p2', null, 'Montaje'],
  ] as const)
    it('F51: envía una sola llanta como ' + tipo + ' y avisa que aún no está montada', async () => {
      page.vehicleId = 'v1';
      page.acceptDetail(vehicle);
      page.reason = 'Montar';
      page.assignments = [
        { posicionId, llantaId: 'n', llantaActualId: actual, destinoRetirada: 'Inventario' },
      ];
      spyOn(page, 'refresh').and.resolveTo();
      expect(page.setBlockReason()).toBe('');
      const pending = page.submitSet();
      const request = http.expectOne('/api/operaciones/solicitudes');
      expect(request.request.body.tipo).toBe(tipo);
      expect(request.request.body.asignaciones.length).toBe(1);
      request.flush({});
      await pending;
      expect(page.confirmation()).toContain('aún no está montada');
    });

  it('F54: al ejecutar un trabajo de la lista carga su vehículo y muestra las posiciones', async () => {
    const refresh = spyOn(page, 'refresh').and.callFake(async () => page.acceptDetail(vehicle));
    await page.workExecuted('v1');
    expect(page.vehicleId).toBe('v1');
    expect(refresh).toHaveBeenCalled();
    expect(page.stage).toBe('positions');
  });

  it('F54: una ejecución parcial deja visible el diagrama y F56: informa el destino', async () => {
    page.vehicleId = 'v1';
    page.activityId = 'a1';
    page.flow = 'planned';
    page.acceptDetail(vehicle);
    page.planned.set({
      tipo: 'Cambio de juego',
      vehiculoId: 'v1',
      motivo: '',
      observaciones: '',
      asignaciones: [
        {
          posicionId: 'p1',
          llantaId: 'n1',
          llantaActualId: 't1',
          codigo: 'N1',
          destinoRetirada: 'Reparacion',
          solicitudId: 's1',
          estado: 'APROBADO',
        },
        {
          posicionId: 'p2',
          llantaId: 'n2',
          llantaActualId: null,
          solicitudId: 's2',
          estado: 'APROBADO',
        },
      ],
    });
    page.planSelected = { s1: true };
    spyOn(page, 'refresh').and.resolveTo();
    spyOn(page, 'loadSchedules').and.resolveTo();
    const open = spyOn(page, 'openSchedule').and.callFake(async () => {
      page.stage = 'vehicle';
    });
    const pending = page.executePlanned();
    http.expectOne('/api/actividades/a1/montaje').flush({});
    await pending;
    expect(open).toHaveBeenCalledWith('a1');
    expect(page.stage).toBe('positions');
    expect(page.confirmation()).toContain('retirada a Reparación');
  });

  it('F56: el montaje programado exige motivo al cambiar el destino y lo envía', async () => {
    page.vehicleId = 'v1';
    page.activityId = 'a1';
    page.flow = 'planned';
    page.acceptDetail(vehicle);
    page.planned.set({
      tipo: 'Reemplazar llanta',
      vehiculoId: 'v1',
      motivo: '',
      observaciones: '',
      asignaciones: [
        {
          posicionId: 'p1',
          llantaId: 'n1',
          llantaActualId: 't1',
          destinoRetirada: 'Inventario',
          solicitudId: 's1',
          rowVersion: 'r1',
          estado: 'APROBADO',
        },
      ],
    });
    page.planSelected = { s1: true };
    const change = page.retirementChange(page.planned()!.asignaciones[0]);
    change.tipo = 'Reparacion';
    expect(page.canExecutePlan()).toBeFalse();
    expect(page.planBlockReason()).toContain('motivo');
    await page.executePlanned();
    http.expectNone('/api/actividades/a1/montaje');

    change.motivo = 'Pinchazo';
    spyOn(page, 'refresh').and.resolveTo();
    spyOn(page, 'loadSchedules').and.resolveTo();
    const pending = page.executePlanned();
    const request = http.expectOne('/api/actividades/a1/montaje');
    expect(request.request.body.posiciones).toEqual([
      {
        id: 's1',
        rowVersion: 'r1',
        destino: { tipo: 'Reparacion', posicionId: null, centroId: null },
        motivoDestino: 'Pinchazo',
      },
    ]);
    request.flush({});
    await pending;
    expect(page.confirmation()).toContain('retirada a Reparación');
  });

  it('fila 52: identifica la llanta entrante y la saliente de cada posición aprobada', () => {
    page.acceptDetail(vehicle);
    const row = {
      posicionId: 'p1',
      llantaId: 'n1',
      llantaActualId: 't1',
      codigo: 'N1',
      serial: 'S9',
      marcaReferencia: 'Marca · Ref',
      dimension: '295',
    };
    expect(page.incomingTire(row)).toBe('N1 · S9 · Marca · Ref · 295');
    expect(page.outgoingTire(row)).toBe('LL1');
    expect(page.outgoingTire({ ...row, llantaActualId: 'otra' })).toBe('');
    expect(page.outgoingTire({ ...row, posicionId: 'p2', llantaActualId: null })).toBe('');
  });

  it('F23: desde la actividad ejecuta la posición 1 de un trailer sin odómetro', async () => {
    route.snapshot.queryParamMap = convertToParamMap({
      actividadId: 'a1',
      tipo: 'Montaje',
      vehiculoId: 'v1',
    });
    const opening = page.ngOnInit();
    http.expectOne('/api/actividades/a1/montaje').flush({
      tecnico: 'ana',
      tipo: 'Montaje',
      vehiculoId: 'v1',
      asignaciones: [
        {
          posicionId: 'p2',
          llantaId: 'n',
          llantaActualId: null,
          codigo: 'PR0007',
          solicitudId: 's1',
          rowVersion: 'r1',
          estado: 'APROBADO',
        },
      ],
    });
    await Promise.resolve();
    http.expectOne('/api/operaciones/vehiculos/v1').flush({ ...vehicle, kilometraje: null });
    await opening;
    expect(page.planBlockReason()).toBe('');
    expect(page.canExecutePlan()).toBeTrue();
    spyOn(page, 'refresh').and.resolveTo();
    spyOn(page, 'loadSchedules').and.resolveTo();
    const pending = page.executePlanned();
    const request = http.expectOne('/api/actividades/a1/montaje');
    expect(request.request.body).toEqual({
      kilometraje: 0,
      posiciones: [{ id: 's1', rowVersion: 'r1' }],
    });
    request.flush({ estado: 'EJECUTADO' });
    await pending;
    expect(page.confirmation()).toContain('Montaje ejecutado');
    expect(page.busy()).toBeFalse();
  });

  it('F58: desde Actividades el técnico llega a la rotación y puede solicitarla', async () => {
    route.snapshot.queryParamMap = convertToParamMap({
      actividadId: 'a1',
      tipo: 'Rotación de llantas',
      vehiculoId: 'v1',
    });
    const opening = page.ngOnInit();
    http.expectOne((r) => r.url === '/api/operaciones/vehiculos').flush({ items: [] });
    http.expectOne('/api/operaciones/vehiculos/v1').flush(vehicle);
    http.expectOne('/api/operaciones/solicitudes').flush([]);
    http.expectOne((r) => r.url === '/api/operaciones/llantas-disponibles').flush([]);
    await new Promise((resolve) => setTimeout(resolve));
    http.expectOne('/api/mis-actividades').flush([{ id: 'a1', pendienteAutorizacion: false }]);
    await opening;
    expect(page.flow).toBe('rotation');
    expect(page.type).toBe('Rotación');
    expect(page.mileageReady()).toBeTrue();
    page.selectPositionId('p1');
    page.destinationPositionId = 'p2';
    page.reason = 'Rotar';
    expect(page.canSubmitOperation()).toBeTrue();
    spyOn(page, 'refresh').and.resolveTo();
    const pending = page.submit();
    const request = http.expectOne('/api/operaciones/solicitudes');
    expect(request.request.body).toEqual(
      jasmine.objectContaining({
        tipo: 'Rotación',
        actividadProgramadaId: 'a1',
        llantaId: 't1',
        posicionOrigenId: 'p1',
        posicionDestinoId: 'p2',
        tipoDestino: 'Posicion',
      }),
    );
    request.flush({ estado: 'PENDIENTE_APROBACION' });
    await pending;
    expect(page.activityPending()).toBeTrue();
  });

  it('deja la rotación programada pendiente y no permite reenviarla', async () => {
    page.vehicleId = 'v1';
    page.activityId = 'a1';
    page.flow = 'rotation';
    page.type = 'Rotación';
    page.acceptDetail(vehicle);
    page.selectPositionId('p1');
    page.destinationPositionId = 'p2';
    page.reason = 'Rotar';
    spyOn(page, 'refresh').and.resolveTo();
    const pending = page.submit();
    const request = http.expectOne('/api/operaciones/solicitudes');
    expect(request.request.body.actividadProgramadaId).toBe('a1');
    request.flush({ estado: 'PENDIENTE_APROBACION' });
    await pending;
    expect(page.operationTitle()).toBe('Rotación');
    expect(page.activityPending()).toBeTrue();
    expect(page.canSubmitOperation()).toBeFalse();
    await page.submit();
  });
});
