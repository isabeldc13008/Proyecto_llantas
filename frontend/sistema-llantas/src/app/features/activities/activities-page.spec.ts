import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { SchedulingApi } from '../scheduling/scheduling-api';
import { ActivitiesApi, Activity } from './activities-api';
import { ActivitiesPage } from './activities-page';

describe('Mis actividades', () => {
  const activity = {
    id: 'a',
    tipo: 'Cambio de juego',
    estado: 'EnEjecucion',
    fecha: '2026-12-01T10:00:00Z',
    fechaFin: '2026-12-05T10:00:00Z',
    rutaInicio: '/montajes?a',
  } as Activity;
  let page: ActivitiesPage;
  let api: jasmine.SpyObj<ActivitiesApi>;
  let navigate: jasmine.Spy;

  beforeEach(() => {
    api = jasmine.createSpyObj('ActivitiesApi', ['list', 'start', 'complete']);
    api.list.and.returnValue(of([activity]));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ActivitiesApi, useValue: api },
        { provide: SchedulingApi, useValue: {} },
        { provide: AuthService, useValue: { user: () => ({ role: 'TECNICO' }) } },
      ],
    });
    navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    page = TestBed.runInInjectionContext(() => new ActivitiesPage());
  });

  it('usa la fecha fin y la etiqueta del tipo', async () => {
    await page.load();
    expect(page.due(page.rows()[0])).toBe(activity.fechaFin!);
    expect(page.types()).toEqual(['Cambio de tendido']);
  });

  it('Marcar cumplida abre la ejecución para trabajo de llantas', async () => {
    await page.load();
    await page.complete(page.rows()[0]);
    expect(navigate).toHaveBeenCalledWith('/montajes?a');
    expect(api.complete).not.toHaveBeenCalled();
  });

  it('F58: Iniciar una rotación asignada abre su ejecución', async () => {
    const rutaInicio = '/montajes?actividadId=r&vehiculoId=v&tipo=Rotaci%C3%B3n%20de%20llantas';
    const rotation = { ...activity, id: 'r', tipo: 'Rotación de llantas', estado: 'Pendiente', rutaInicio };
    api.list.and.returnValue(of([rotation]));
    api.start.and.returnValue(of({ ...rotation, estado: 'EnEjecucion' }));
    await page.load();
    await page.act(page.rows()[0]);
    expect(api.start).toHaveBeenCalledWith('r');
    expect(navigate).toHaveBeenCalledWith(rutaInicio);
    expect(page.rows()[0].estado).toBe('EnEjecucion');
  });

  it('en seguimiento carga todo una vez, traduce estados y filtra sin volver al servidor', async () => {
    const list = jasmine.createSpy('list').and.returnValue(
      of([
        { id: '1', estado: 'Programada', inicio: '2027-01-02T10:00:00Z' },
        { id: '2', estado: 'Finalizada', inicio: '2026-11-13T10:00:00Z' },
      ]),
    );
    TestBed.resetTestingModule().configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ActivitiesApi, useValue: api },
        { provide: SchedulingApi, useValue: { list, technicians: () => of([]) } },
        { provide: AuthService, useValue: { user: () => ({ role: 'SUPERVISOR' }) } },
      ],
    });
    const supervisor = TestBed.runInInjectionContext(() => new ActivitiesPage());
    await supervisor.load();
    expect(supervisor.groups().map((g) => g.estado)).toEqual(['Pendiente']);
    supervisor.toggleState('Cumplida');
    expect(supervisor.visible().map((x) => x.estado)).toEqual(['Cumplida']);
    expect(supervisor.counts()['Pendiente']).toBe(1);
    expect(list).toHaveBeenCalledOnceWith({});
    supervisor.setFilter('prioridad', 'Alta');
    supervisor.setFilter('fecha', '2027-01-02');
    expect(supervisor.hiddenFilters()).toBe(2);
  });
});
