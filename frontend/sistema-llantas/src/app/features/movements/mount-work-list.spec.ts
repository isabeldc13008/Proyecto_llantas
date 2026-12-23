import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MountWorkList } from './mount-work-list';

describe('Trabajos y correcciones: destino de la retirada (F56)', () => {
  const row = {
    vehiculoId: 'v1',
    estado: 'APROBADO',
    actividadProgramadaId: null,
    motivoRechazo: null,
  };

  it('muestra el destino solo en las posiciones con llanta retirada', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(MountWorkList);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/operaciones/trabajos-montaje')
      .flush([
        {
          id: 'trabajo-1',
          posiciones: [
            { ...row, id: 's1', llantaDesplazadaId: 't1', destinoDesplazada: 'Reparacion' },
            { ...row, id: 's2', llantaDesplazadaId: null, destinoDesplazada: 'Inventario' },
          ],
        },
      ]);
    await fixture.whenStable();
    fixture.detectChanges();

    const rows = [...fixture.nativeElement.querySelectorAll('article')] as HTMLElement[];
    expect(rows[0].textContent).toContain('Destino de la retirada: Reparación');
    expect(rows[1].textContent).not.toContain('Destino');
  });
});
