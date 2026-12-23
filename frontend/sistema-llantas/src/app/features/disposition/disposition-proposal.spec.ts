import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from '../../core/auth/auth.service';
import { CatalogAdmin } from '../admin/catalog-admin';
import { DispositionProposal } from './disposition-proposal';

const url = '/api/servicios-llanta/proveedores';
const companies = [
  { id: 'p1', codigo: 'REC-1', nombre: 'Receptora ficticia', tipo: 'DisposicionFinal' },
  { id: 'p2', codigo: 'TAL-1', nombre: 'Taller ficticio', tipo: 'Reparacion' },
];

describe('Empresa receptora (F14)', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { has: () => true, isAdmin: () => true } },
      ],
    }),
  );

  async function proposal() {
    const fixture = TestBed.createComponent(DispositionProposal);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http
      .expectOne((x) => x.url.endsWith('/llantas'))
      .flush({ items: [], pageNumber: 1, totalPages: 1 });
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { fixture, http, settle, root: fixture.nativeElement as HTMLElement };
  }

  it('ofrece las empresas de disposición final del catálogo', async () => {
    const { http, settle, root } = await proposal();
    http.expectOne(url).flush(companies);
    await settle();
    expect(root.textContent).toContain('Receptora ficticia');
    expect(root.textContent).not.toContain('Taller ficticio');
    expect(root.textContent).not.toContain('No hay empresas receptoras registradas');
  });

  it('avisa cuando el catálogo está vacío', async () => {
    const { http, settle, root } = await proposal();
    http.expectOne(url).flush([]);
    await settle();
    expect(root.textContent).toContain('No hay empresas receptoras registradas');
  });

  it('muestra el fallo de carga y permite reintentar', async () => {
    const { http, settle, root } = await proposal();
    http.expectOne(url).flush({}, { status: 500, statusText: 'Error' });
    await settle();
    expect(root.textContent).toContain('No se pudo cargar la lista de empresas receptoras');
    [...root.querySelectorAll('button')]
      .find((x) => x.textContent?.trim() === 'Reintentar')!
      .click();
    http.expectOne(url).flush(companies);
    await settle();
    expect(root.textContent).toContain('Receptora ficticia');
  });

  it('Administración registra la empresa con tipo DisposicionFinal', async () => {
    const admin = TestBed.createComponent(CatalogAdmin).componentInstance;
    const http = TestBed.inject(HttpTestingController);
    const tick = () => new Promise((resolve) => setTimeout(resolve));

    void admin.choose(admin.disposicion[0]);
    http.expectOne(url).flush(companies);
    await tick();
    expect(admin.records().map((x) => x.nombre)).toEqual(['Receptora ficticia']);

    admin.open();
    admin.codigo = 'REC-2';
    admin.nombre = 'Otra receptora ficticia';
    void admin.save();
    const post = http.expectOne(url);
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({
      codigo: 'REC-2',
      nombre: 'Otra receptora ficticia',
      tipo: 'DisposicionFinal',
    });
    post.flush({});
    await tick();
    http.expectOne(url).flush(companies);
    expect(admin.showForm).toBeFalse();
  });
});
