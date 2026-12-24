import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { Login } from './login';

describe('Login', () => {
  const render = (entraEnabled: boolean) => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            isLoggedIn: () => false,
            loginError: signal(''),
            entra: { enabled: signal(entraEnabled), authenticated: signal(false), busy: signal(false), error: signal('') },
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(Login);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('con Entra activo solo ofrece Microsoft', () => {
    const page = render(true);
    expect(page.querySelector('input')).toBeNull();
    expect(page.textContent).toContain('Iniciar sesión con Microsoft');
  });

  it('en desarrollo sin Entra ofrece usuario y contraseña', () => {
    const page = render(false);
    expect(page.querySelectorAll('input').length).toBe(2);
    expect(page.textContent).not.toContain('Iniciar sesión con Microsoft');
  });
});
