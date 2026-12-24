import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../core/auth/auth.service';
import { CatalogItem } from '../../core/models/api.models';
import { CatalogsApi } from '../../core/services/catalogs-api';
import { CatalogAdmin } from './catalog-admin';

const URL = '/api/servicios-llanta/proveedores';
const providers = [
  { id: '1', codigo: 'REN', nombre: 'Reencauchadora', tipo: 'Reencauche', bandas: ['A', 'B'] },
  { id: '2', codigo: 'REC', nombre: 'Receptora', tipo: 'DisposicionFinal', bandas: [] },
];

describe('CatalogAdmin proveedores', () => {
  let component: CatalogAdmin;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: {} },
        { provide: CatalogsApi, useValue: {} },
      ],
    });
    component = TestBed.runInInjectionContext(() => new CatalogAdmin());
    http = TestBed.inject(HttpTestingController);
  });

  async function show(key: string) {
    const done = component.choose(component.types.find((x) => x.key === key)!);
    http.expectOne(URL).flush(providers);
    await done;
  }

  it('lista los proveedores sin las empresas receptoras', async () => {
    await show('proveedores');

    expect(component.records().map((x) => x.codigo)).toEqual(['REN']);
    expect(component.providerBands(component.records()[0])).toBe('A, B');
  });

  it('crea un proveedor de reencauche con sus bandas sin duplicados ni vacíos', async () => {
    await show('proveedores');
    component.open();
    component.codigo = ' nuevo ';
    component.nombre = 'Nuevo';
    component.bandasTexto = 'X\n\n Y \nX';

    void component.save();

    expect(http.expectOne(URL).request.body).toEqual({
      codigo: 'nuevo',
      nombre: 'Nuevo',
      tipo: 'Reencauche',
      bandas: ['X', 'Y'],
    });
  });

  it('puede guardar un proveedor sin tipo', async () => {
    await show('proveedores');
    component.edit({ ...providers[0], tipo: '', activo: true } as CatalogItem);

    void component.save();

    expect(http.expectOne(`${URL}/1`).request.body.tipo).toBe('General');
  });

  it('no envía bandas al guardar una empresa receptora', async () => {
    await show('empresas-receptoras');
    component.edit(component.records()[0]);

    void component.save();

    expect(http.expectOne(`${URL}/2`).request.body).toEqual({
      codigo: 'REC',
      nombre: 'Receptora',
      tipo: 'DisposicionFinal',
    });
  });
});
