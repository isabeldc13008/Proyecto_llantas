import { Component, inject, effect, isDevMode } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';

@Component({
  selector: 'app-login',
  imports: [],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class Login {
  readonly auth = inject(AuthService);
  private router = inject(Router);
  busy = false;
  // Solo en desarrollo y con Entra apagado en el backend: una compilación publicada nunca lo muestra.
  localAccess() {
    return isDevMode() && !this.auth.entra.enabled();
  }
  async loginLocal(event: Event, username: string, password: string) {
    event.preventDefault();
    if (!username.trim() || !password || this.busy) return;
    this.busy = true;
    if (await this.auth.login(username.trim(), password)) await this.router.navigateByUrl('/');
    this.busy = false;
  }
  constructor() {
    effect(() => {
      if (this.auth.entra.authenticated() && !this.auth.isLoggedIn() && !this.busy)
        void this.autoLogin();
    });
  }
  ngOnInit() {
    if (this.auth.isLoggedIn()) void this.router.navigateByUrl('/');
  }
  async autoLogin() {
    this.busy = true;
    if (await this.auth.loginWithEntra()) await this.router.navigateByUrl('/');
    this.busy = false;
  }
}
