import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { By } from '@angular/platform-browser';
import { MovementsPage } from './movements-page';
import { MountAssignmentEditor } from './mount-assignment';
import { MountWorkList } from './mount-work-list';
import { VehicleAxleDiagram } from '../../shared/vehicle-axle-diagram';
import { AuthService } from '../../core/auth/auth.service';
describe('Montajes: distribución y flujos conservados', () => {
  let c: MovementsPage, http: HttpTestingController;
  const vehicle: any = {
    id: 'v1',
    placa: 'ABC123',
    numeroInterno: '42',
    centro: 'Centro real',
    tipo: 'Camión',
    kilometraje: 100,
    ejes: [
      {
        id: 'e1',
        nombre: 'Eje 1',
        tipoEje: 'Simple',
        posiciones: [
          {
            id: 'p1',
            codigo: 'P1',
            lado: 'Izquierda',
            ubicacion: 'Exterior',
            llantaId: 'old',
            llantaCodigo: 'LL01',
            estadoLlanta: 'Montada',
          },
          {
            id: 'p2',
            codigo: 'P2',
            lado: 'Derecha',
            ubicacion: 'Exterior',
            llantaId: null,
            llantaCodigo: null,
          },
        ],
      },
    ],
  };
  beforeEach(() => {
    spyOn(MountWorkList.prototype, 'load').and.resolveTo();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { has: () => true } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    c = TestBed.runInInjectionContext(() => new MovementsPage());
    c.acceptDetail(vehicle);
    c.vehicleId = 'v1';
  });
  afterEach(() => http.verify());
  it('presenta tres tarjetas, datos reales, editor original y diagrama interactivo', () => {
    spyOn(MovementsPage.prototype, 'ngOnInit').and.resolveTo();
    spyOn(MountWorkList.prototype, 'ngOnInit');
    const fixture = TestBed.createComponent(MovementsPage);
    fixture.componentInstance.acceptDetail(vehicle);
    fixture.detectChanges();
    http.expectOne((r) => r.url === '/api/operaciones/llantas-disponibles').flush([]);
    expect(fixture.nativeElement.querySelectorAll('.operation-card').length).toBe(3);
    expect(fixture.nativeElement.textContent).toContain('Centro real');
    const editor = fixture.debugElement.query(By.directive(MountAssignmentEditor))
      .componentInstance as MountAssignmentEditor;
    const diagram = fixture.debugElement.query(By.directive(VehicleAxleDiagram))
      .componentInstance as VehicleAxleDiagram;
    expect(diagram.axles[0].positions.length).toBe(2);
    diagram.positionSelected.emit(diagram.axles[0].positions[1]);
    fixture.detectChanges();
    expect(editor.selectedId).toBe('p2');
    expect(
      fixture.nativeElement.querySelector('.positions-table tbody tr.selected').textContent,
    ).toContain('P2');
    fixture.destroy();
  });
  it('fila 55: la placa sigue visible al escoger posiciones y confirmar', () => {
    spyOn(MovementsPage.prototype, 'ngOnInit').and.resolveTo();
    spyOn(MountWorkList.prototype, 'ngOnInit');
    const fixture = TestBed.createComponent(MovementsPage);
    const page = fixture.componentInstance;
    page.acceptDetail({ ...vehicle, placa: 'XYZ987' });
    const banner = () => fixture.nativeElement.querySelector('.vehicle-banner');
    fixture.detectChanges();
    http.expectOne((r) => r.url === '/api/operaciones/llantas-disponibles').flush([]);
    expect(banner()).toBeNull();
    for (const stage of ['positions', 'confirm'] as const) {
      page.stage = stage;
      fixture.changeDetectorRef.markForCheck();
      fixture.detectChanges();
      expect(banner().textContent).toContain('XYZ987');
    }
    fixture.destroy();
  });
  it('carga la programación seleccionada y su vehículo sin ejecutar', async () => {
    const pending = c.openSchedule('a1');
    http
      .expectOne('/api/actividades/a1/montaje')
      .flush({ tipo: 'Montaje', vehiculoId: 'v1', asignaciones: [] });
    await Promise.resolve();
    http.expectOne('/api/operaciones/vehiculos/v1').flush(vehicle);
    await pending;
    expect(c.flow).toBe('planned');
    expect(c.planned()?.vehiculoId).toBe('v1');
    http.expectNone((r) => r.method === 'POST');
  });
  it('no habilita ejecución sin posiciones aprobadas seleccionadas', () => {
    c.planned.set({
      tipo: 'Montaje',
      vehiculoId: 'v1',
      motivo: 'M',
      observaciones: '',
      asignaciones: [
        {
          posicionId: 'p1',
          llantaId: 'new',
          llantaActualId: 'old',
          solicitudId: 's1',
          estado: 'PENDIENTE_APROBACION',
        },
      ],
    });
    c.planSelected = { s1: true };
    expect(c.canExecutePlan()).toBeFalse();
    c.planned()!.asignaciones[0].estado = 'APROBADO';
    expect(c.canExecutePlan()).toBeTrue();
    c.editingPlan = true;
    expect(c.canExecutePlan()).toBeFalse();
  });
  it('no habilita envío sin motivo, odómetro o destino de retirada', () => {
    c.assignments = [{ posicionId: 'p1', llantaId: 'new', llantaActualId: 'old' }];
    expect(c.canSubmitSet()).toBeFalse();
    c.reason = 'Renovar';
    expect(c.canSubmitSet()).toBeFalse();
    c.assignments[0].destinoRetirada = 'Inventario';
    expect(c.canSubmitSet()).toBeTrue();
    c.mileage = 99;
    expect(c.canSubmitSet()).toBeFalse();
  });
  it('mantiene rotación y acceso a desmontajes y demás destinos', async () => {
    await c.chooseFlow('rotation');
    expect(c.type).toBe('Rotación');
    expect(c.setModeActive).toBeFalse();
    await c.chooseFlow('other');
    expect(c.setModeActive).toBeFalse();
    spyOn(MovementsPage.prototype, 'ngOnInit').and.resolveTo();
    spyOn(MountWorkList.prototype, 'ngOnInit');
    const f = TestBed.createComponent(MovementsPage);
    f.componentInstance.setModeActive = false;
    f.componentInstance.flow = 'other';
    f.detectChanges();
    const text = f.nativeElement.textContent;
    for (const name of [
      'Desmontaje',
      'Traslado entre centros',
      'Enviar a inventario',
      'Enviar a reparación',
      'Enviar a reencauche',
    ])
      expect(text).toContain(name);
    f.destroy();
  });
  it('filtra programaciones cerradas y agrupa cambios de juego', async () => {
    const p = c.loadSchedules();
    http.expectOne('/api/programacion').flush([
      {
        id: 'a',
        grupoProgramacionId: 'g',
        tipo: 'Cambio de juego',
        estado: 'Programada',
        vehiculo: 'ABC123',
        inicio: '2026-11-01',
      },
      { id: 'b', grupoProgramacionId: 'g', tipo: 'Cambio de juego', estado: 'Programada' },
      { id: 'c', tipo: 'Montaje', estado: 'Cancelada' },
      { id: 'd', tipo: 'Inspección', estado: 'Programada' },
    ]);
    await p;
    expect(c.schedules().map((x) => x.id)).toEqual(['a']);
  });
  it('revisa cambios de un trabajo abierto desde el panel sin perder su identidad', async () => {
    c.activityId = 'a1';
    c.planned.set({
      tipo: 'Montaje',
      vehiculoId: 'v1',
      motivo: 'M',
      observaciones: '',
      asignaciones: [],
    });
    c.planDraft = [];
    const p = c.savePlan();
    http.expectOne('/api/actividades/a1/montaje/cambios').flush({});
    await Promise.resolve();
    http
      .expectOne('/api/actividades/a1/montaje')
      .flush({
        tipo: 'Montaje',
        vehiculoId: 'v1',
        motivo: 'M',
        observaciones: '',
        asignaciones: [],
      });
    await p;
    expect(c.activityId).toBe('a1');
    expect(c.editingPlan).toBeFalse();
  });

  it('busca por placa o interno con el contrato paginado y descarta respuestas antiguas', async () => {
    c.vehicleSearch = ' ABC123 ';
    const first = c.searchVehicles();
    const old = http.expectOne((r) => r.url === '/api/operaciones/vehiculos');
    expect(old.request.params.get('search')).toBe('ABC123');
    expect(old.request.params.get('pageSize')).toBe('100');
    c.vehicleSearch = '42';
    const second = c.searchVehicles();
    http.expectOne((r) => r.params.get('search') === '42').flush({ items: [vehicle] });
    await second;
    old.flush({ items: [] });
    await first;
    expect(c.vehicles()[0].id).toBe('v1');
    expect(c.vehicleLoading()).toBeFalse();
  });
  it('no envía desmontajes ni reemplazos sin destino explícito', async () => {
    c.type = 'Desmontaje';
    c.reason = 'Retirar';
    c.tireId = 'old';
    c.selectPositionId('p1');
    await c.submit();
    expect(c.message()).toContain('destino');
    expect(c.canSubmitOperation()).toBeFalse();
    c.assignments = [{ posicionId: 'p1', llantaId: 'new', llantaActualId: 'old' }];
    await c.submitSet();
    expect(c.message()).toContain('destino');
    http.expectNone((r) => r.method === 'POST');
  });
  it('envía el destino elegido al retirar una llanta', async () => {
    c.type = 'Desmontaje';
    c.reason = 'Evaluar';
    c.selectPositionId('p1');
    c.removalDestination = 'Reencauche';
    spyOn(c, 'refresh').and.resolveTo();
    const pending = c.submit();
    const req = http.expectOne('/api/operaciones/solicitudes');
    expect(req.request.body.tipoDestino).toBe('Reencauche');
    req.flush({ estado: 'PENDIENTE_APROBACION' });
    await pending;
  });
  it('muestra etapas y llantas intervenidas sin resumen ni paneles ajenos al no programado', () => {
    spyOn(MovementsPage.prototype, 'ngOnInit').and.resolveTo();
    const f = TestBed.createComponent(MovementsPage);
    const page = f.componentInstance;
    page.acceptDetail(vehicle);
    page.assignments = [
      { posicionId: 'p1', llantaId: 'new', llantaActualId: 'old', codigo: 'LL02' },
    ];
    f.detectChanges();
    http.expectOne((r) => r.url === '/api/operaciones/llantas-disponibles').flush([]);
    expect(f.nativeElement.querySelectorAll('.mount-stages button').length).toBe(3);
    expect(f.nativeElement.querySelector('.positions-panel').hidden).toBeTrue();
    page.stage = 'positions';
    f.detectChanges();
    expect(f.nativeElement.querySelector('.positions-panel').hidden).toBeFalse();
    expect(f.nativeElement.querySelector('.intervened').textContent).toContain('LL01');
    expect(f.nativeElement.querySelector('.intervened').textContent).toContain('LL02');
    expect(f.nativeElement.querySelector('.assignment-summary')).toBeNull();
    expect(f.nativeElement.querySelector('.pending-panel')).toBeNull();
    f.destroy();
  });
  it('F54: tras ejecutar todo el montaje programado sigue visible el diagrama del vehículo', () => {
    spyOn(MovementsPage.prototype, 'ngOnInit').and.resolveTo();
    spyOn(MountWorkList.prototype, 'ngOnInit');
    const fixture = TestBed.createComponent(MovementsPage);
    const page = fixture.componentInstance;
    page.flow = 'planned';
    page.stage = 'confirm';
    page.acceptDetail({
      ...vehicle,
      ejes: [
        {
          ...vehicle.ejes[0],
          posiciones: [{ ...vehicle.ejes[0].posiciones[0], llantaCodigo: 'LL99' }],
        },
      ],
    });
    fixture.detectChanges();
    const panel = fixture.nativeElement.querySelector('.positions-panel');
    expect(panel.querySelector('app-vehicle-axle-diagram')).not.toBeNull();
    expect(panel.querySelector('.positions-table').textContent).toContain('LL99');
  });
});
