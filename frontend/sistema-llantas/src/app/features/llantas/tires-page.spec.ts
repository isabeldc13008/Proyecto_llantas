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
  vehiculoActual: null,
  posicionActual: null,
  activo: true,
  rowVersion: '',
};

describe('TiresPage: Ver ficha (F28)', () => {
  function setup() {
    // Otras pruebas pueden dejar columnas guardadas en el navegador.
    localStorage.removeItem('glld.columns.llantas');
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

  it('las tarjetas de resumen usan la misma búsqueda y filtros de la tabla', () => {
    const { fixture, http } = setup();
    const page = fixture.componentInstance;
    page.search.setValue('ABC');
    page.filterValues = { estados: ['Montada'] };
    page.load(1);
    http.expectOne((x) => x.url === '/api/llantas');
    const metrics = http.expectOne((x) => x.url === '/api/llantas/metricas');
    expect(metrics.request.params.get('search')).toBe('ABC');
    expect(metrics.request.params.get('estados')).toBe('Montada');
  });

  it('llanta nueva: Disponible por defecto, aplicación según la referencia y datos de montaje', () => {
    const { fixture, http } = setup();
    const page = fixture.componentInstance;
    const item = (id: string, extra = {}) => ({ id, codigo: id, nombre: id, activo: true, ...extra });
    page.catalogs.set({
      referencias: [item('r1', { tipoLlantaId: 'a1' }), item('r2')],
      'estados-llanta': [item('e1', { codigo: 'MONTADA' }), item('e2', { codigo: 'DIS' })],
    });
    page.open();
    expect(page.form.value.estadoLlantaId).toBe('e2');
    expect(page.montada()).toBeFalse();

    page.form.patchValue({ referenciaId: 'r1' });
    expect(page.form.value.tipoLlantaId).toBe('a1');
    page.form.patchValue({ referenciaId: 'r2' });
    expect(page.form.value.tipoLlantaId).toBe('');

    page.form.patchValue({ centroId: 'c1' });
    page.form.patchValue({ estadoLlantaId: 'e1' });
    expect(page.montada()).toBeTrue();
    expect(page.form.get('posicionVehiculoId')!.hasError('required')).toBeTrue();
    http.expectOne((x) => x.url === '/api/vehiculos').flush({ items: [] });
  });

  it('al editar conserva la fecha de compra, el costo y las observaciones', () => {
    const page = setup().fixture.componentInstance;
    page.open({ ...tire, fechaCompra: '2026-03-15', costo: 1250000, observaciones: 'Factura 45' });
    expect(page.form.getRawValue()).toEqual(
      jasmine.objectContaining({ fechaCompra: '2026-03-15', costo: 1250000, observaciones: 'Factura 45' }),
    );
  });

  it('al editar no permite cambiar el estado desde o hacia Montada', () => {
    const { fixture } = setup();
    const page = fixture.componentInstance;
    const item = (id: string, codigo: string, nombre: string) => ({
      id,
      codigo,
      nombre,
      activo: true,
    });
    page.catalogs.set({
      'estados-llanta': [item('e1', 'MONTADA', 'Montada'), item('e2', 'DIS', 'Disponible')],
    });
    page.open(tire);
    expect(page.estadoOptions().map((x) => x.id)).toEqual(['e2']);
    page.open({ ...tire, estado: 'Montada' });
    expect(page.form.get('estadoLlantaId')!.disabled).toBeTrue();
  });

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
