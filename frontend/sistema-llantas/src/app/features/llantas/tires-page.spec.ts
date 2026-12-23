import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { TiresPage } from './tires-page';

const tire = {
  id: 't1',
  codigo: 'LL-1',
  serial: 'S-1',
  marca: 'M',
  referencia: 'R',
  dimension: 'D',
  tipo: 'T',
  estado: 'Disponible',
  centro: 'C',
  ubicacionActual: 'Inventario',
  profundidadInicial: 10,
  kilometrajeAcumulado: 0,
  numeroReencauches: 0,
  numeroReparaciones: 0,
  numeroMontajes: 0,
  ultimaInspeccion: null,
  ultimaProfundidadMinima: null,
  atencion: 'Normal',
  activo: true,
  rowVersion: '',
};

describe('TiresPage: Ver ficha (F28)', () => {
  function setup() {
    TestBed.configureTestingModule({
      imports: [TiresPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthService, useValue: { has: () => false, isAdmin: () => false } },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap({}) } },
        },
      ],
    });
    const fixture = TestBed.createComponent(TiresPage);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    for (const r of http.match((x) => x.url.startsWith('/api/catalogos')))
      r.flush({ items: [], pageNumber: 1, pageSize: 100, totalItems: 0, totalPages: 1 });
    http
      .expectOne((x) => x.url === '/api/llantas')
      .flush({ items: [tire], totalItems: 1, pageNumber: 1 });
    http.expectOne('/api/llantas/metricas?search=').flush({
      total: 1,
      montadas: 0,
      disponibles: 1,
      reparacion: 0,
      reencauche: 0,
      requierenAtencion: 0,
    });
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const button = (text: string) =>
      [...root.querySelectorAll('button')].find((x) => x.textContent?.trim() === text)!;
    return { fixture, http, root, button };
  }

  it('consulta la ficha, muestra la carga y abre el detalle', () => {
    const { fixture, http, root, button } = setup();
    button('Ver ficha').click();
    fixture.detectChanges();
    expect(root.textContent).toContain('Cargando ficha de la llanta');
    expect(button('Ver ficha').disabled).toBeTrue();

    http.expectOne('/api/llantas/t1/historial').flush({
      llanta: tire,
      resumen: {
        fechaIngreso: '2026-01-01',
        montajes: 0,
        reparaciones: 0,
        reencauches: 0,
        ultimaReparacion: null,
        ultimoReencauche: null,
      },
      montajes: [],
      inspecciones: [],
      servicios: [],
      movimientos: [],
      historial: [],
      requiereConciliacion: false,
    });
    fixture.detectChanges();

    expect(root.querySelector('app-tire-lifecycle-drawer')).not.toBeNull();
    expect(root.textContent).not.toContain('Cargando ficha de la llanta');
    http.verify();
  });

  it('muestra el error junto a la pantalla y permite reintentar', () => {
    const { fixture, http, root, button } = setup();
    button('Ver ficha').click();
    http.expectOne('/api/llantas/t1/historial').flush({}, { status: 500, statusText: 'Error' });
    fixture.detectChanges();

    expect(root.querySelector('.ficha-status[role="alert"]')?.textContent).toContain(
      'No se pudo cargar la ficha',
    );
    button('Reintentar').click();
    http.expectOne('/api/llantas/t1/historial');
  });
});
