import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { ActivitiesApi, Activity } from '../activities/activities-api';
import { DashboardApi } from './dashboard-api';
import { Dashboard } from './dashboard';

describe('Dashboard del técnico', () => {
  const activity = (id: string, estado: string) =>
    ({ id, estado, fecha: '2026-12-01T10:00:00Z', rutaInicio: '/montajes?' + id }) as Activity;
  let page: Dashboard;
  let api: jasmine.SpyObj<ActivitiesApi>;
  let navigate: jasmine.Spy;

  beforeEach(() => {
    api = jasmine.createSpyObj('ActivitiesApi', ['list', 'start']);
    api.start.and.returnValue(of(activity('a', 'EnEjecucion')));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ActivitiesApi, useValue: api },
        { provide: DashboardApi, useValue: {} },
        { provide: AuthService, useValue: {} },
      ],
    });
    navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    page = TestBed.runInInjectionContext(() => new Dashboard());
  });

  it('inicia la actividad antes de navegar solo si no está en ejecución', async () => {
    await page.start(activity('a', 'Pendiente'));
    expect(api.start).toHaveBeenCalledOnceWith('a');
    expect(navigate).toHaveBeenCalledWith('/montajes?a');
    await page.start(activity('b', 'EnEjecucion'));
    expect(api.start).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/montajes?b');
  });

  it('con autorización pendiente no inicia la actividad', async () => {
    for (const estado of ['Pendiente', 'Vencida']) {
      await page.start({ ...activity('a', estado), pendienteAutorizacion: true });
    }
    expect(api.start).not.toHaveBeenCalled();
    expect(navigate.calls.allArgs().map(([url]) => url)).toEqual([
      '/mis-actividades',
      '/mis-actividades',
    ]);
    await page.start({ ...activity('b', 'EnEjecucion'), pendienteAutorizacion: true });
    expect(navigate).toHaveBeenCalledWith('/montajes?b');
  });

  it('oculta las cumplidas antes de limitar la agenda', () => {
    page.activities.set([
      ...Array.from({ length: 7 }, (_, i) => activity('c' + i, 'Cumplida')),
      activity('p', 'Pendiente'),
    ]);
    expect(page.agenda().map((a) => a.id)).toEqual(['p']);
  });
});
