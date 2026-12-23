import { provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { SchedulingPage } from './scheduling-page';
import { AuthService } from '../../core/auth/auth.service';
import { VehicleDetail } from '../vehicles/vehicles-api';
describe('Programar montaje asignado', () => {
  let c: SchedulingPage;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { has: () => true } },
      ],
    });
    c = TestBed.createComponent(SchedulingPage).componentInstance;
    http = TestBed.inject(HttpTestingController);
    c.openMount();
    c.technicians.set([{ id: 'tech', username: 'tech', nombre: 'Técnico', centroIds: ['c'] }]);
  });
  afterEach(() => http.verify());
  it('carga contexto de mantenimiento sin depender del permiso de Vehículos', async () => {
    const context = spyOn(c, 'applyMaintenanceContext').and.resolveTo();
    const pending = c.ngOnInit();
    http.expectOne((r) => r.url === '/api/catalogos/centros').flush({ items: [], totalPages: 1 });
    http.expectOne((r) => r.url === '/api/operaciones/vehiculos').flush({ items: [] });
    http.expectNone((r) => r.url === '/api/vehiculos');
    http.expectOne('/api/programacion/tecnicos').flush([]);
    http.expectOne('/api/programacion/necesidades').flush([]);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    http.expectOne('/api/programacion').flush([]);
    await pending;
    expect(context).toHaveBeenCalled();
  });
  it('no avanza sin llanta asignada', () => {
    c.mountStep.set(2);
    c.mountNext();
    expect(c.mountStep()).toBe(2);
    expect(c.mountError()).toContain('Asigna');
  });
  it('conserva llanta, posición y ocupante esperado al guardar', async () => {
    c.form.vehicleId = 'v';
    c.form.centroId = 'c';
    c.form.tecnicoUsuarioId = 'tech';
    c.form.origen = 'CORRECTIVO';
    c.form.fin = '2099-10-01T11:00';
    c.mountReason = 'Cambio';
    c.mountRows = [
      { posicionId: 'p', llantaId: 'new', llantaActualId: 'old', destinoRetirada: 'Reparacion' },
    ];
    const pending = c.saveMount();
    const req = http.expectOne('/api/programacion');
    expect(req.request.body.asignaciones).toEqual(c.mountRows);
    expect(req.request.body.motivo).toBe('Cambio');
    req.flush({ id: 'saved' });
    await Promise.resolve();
    await Promise.resolve();
    http.expectOne('/api/programacion/necesidades').flush([]);
    http.expectOne('/api/programacion').flush([]);
    await pending;
    expect(c.mountModal()).toBeFalse();
  });
  it('cambiar vehículo elimina asignaciones anteriores', async () => {
    c.mountRows = [{ posicionId: 'p', llantaId: 'new', llantaActualId: 'old' }];
    const pending = c.pickMountVehicle('v');
    expect(c.mountRows).toEqual([]);
    http
      .expectOne('/api/operaciones/vehiculos/v')
      .flush({ id: 'v', centroId: 'c', ejes: [] } as unknown as VehicleDetail);
    await pending;
    expect(c.form.centroId).toBe('c');
  });

  it('rechaza nuevo juego de una fila sin enviar', async () => {
    c.form.tipo = 'Cambio de juego';
    c.mountRows = [{ posicionId: 'p', llantaId: 'new', llantaActualId: 'old' }];
    await c.saveMount();
    http.expectNone((r) => r.method === 'POST');
    expect(c.mountError()).toContain('dos posiciones');
  });
  it('F56: no programa sin destino de la llanta retirada', async () => {
    c.form.tipo = 'Montaje';
    c.mountStep.set(2);
    c.mountRows = [{ posicionId: 'p', llantaId: 'new', llantaActualId: 'old', destinoRetirada: '' }];
    c.mountNext();
    expect(c.mountStep()).toBe(2);
    expect(c.mountError()).toContain('destino');
    await c.saveMount();
    http.expectNone((r) => r.method === 'POST');
  });
  it('cambio individual avanza con una posición libre u ocupada', () => {
    c.form.tipo = 'Montaje';
    c.mountStep.set(2);
    c.mountRows = [{ posicionId: 'p', llantaId: 'new', llantaActualId: null }];
    c.mountNext();
    expect(c.mountStep()).toBe(3);
  });
});
