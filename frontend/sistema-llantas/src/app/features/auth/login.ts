import { Component, inject, effect } from '@angular/core';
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
