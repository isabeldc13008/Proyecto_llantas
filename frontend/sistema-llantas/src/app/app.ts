import {toSignal} from '@angular/core/rxjs-interop';
import {filter,map} from 'rxjs';
import { Component, HostListener, inject } from '@angular/core';
import { Location } from '@angular/common';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from './core/auth/auth.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App {
  readonly icons = {
    resumen: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    actividades: 'M9 4h6v3H9zM9 5.5H5V21h14V5.5h-4M8.5 13.5l2.5 2.5 4.5-4.5',
    llantas: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M8.5 12a3.5 3.5 0 1 0 7.0 0a3.5 3.5 0 1 0 -7.0 0',
    inventario: 'M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8',
    inspecciones: 'M4.0 10.5a6.5 6.5 0 1 0 13.0 0a6.5 6.5 0 1 0 -13.0 0M15.5 15.5L21 21M8 10.5l2 2 3.5-3.5',
    alertas: 'M12 4l9 16H3zM12 10v4M12 17v.5',
    vehiculos: 'M2 6h11v10H2zM13 9h4l4 4v3h-8M4 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M15 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
    programacion: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5',
    autorizaciones: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM8.5 12l2.5 2.5 4.5-4.5',
    montajes: 'M8 20V5M4 9l4-4 4 4M16 4v15M12 15l4 4 4-4',
    movimientos: 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4',
    reparaciones: 'M14.5 6.5a4 4 0 0 0-5 5L4 17l3 3 5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-3-3z',
    reencauches: 'M20 12a8 8 0 0 1-14 5M4 12a8 8 0 0 1 14-5M18 3v4h-4M6 21v-4h4',
    disposicion: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
    historial: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M12 7v5l3.5 2',
    analitica: 'M4 4v16h16M8 16v-4M12 16V8M16 16v-7',
    carga: 'M12 16V4M7 9l5-5 5 5M4 17v3h16v-3',
    administracion: 'M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.8 2.8M16.2 16.2L19 19M5 19l2.8-2.8M16.2 7.8L19 5',
    auditoria: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7',
  };

  menuOpen = false;
  sidebarCollapsed = false;

  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  readonly currentUrl=toSignal(this.router.events.pipe(filter(e=>e instanceof NavigationEnd),map(e=>(e as NavigationEnd).urlAfterRedirects)),{initialValue:this.router.url});
  showShell(){return !!this.auth.user()&&!this.auth.requiereCambioClave()}
  hideProtected(){return !this.auth.user()&&this.currentUrl().split('?')[0]!=='/acceso'}

  showBack(){return this.currentUrl().split(/[?#]/)[0]!=='/'}
  goBack(){
    // Angular numera cada navegación; la 1 es la de entrada a la aplicación.
    const state=this.location.getState() as {navigationId?:number}|null;
    if((state?.navigationId??1)>1)this.location.back();
    else void this.router.navigateByUrl('/');
  }

  toggleSidebar() {
    if (window.matchMedia('(max-width: 900px)').matches) {
      this.menuOpen = !this.menuOpen;
      return;
    }

    this.sidebarCollapsed = !this.sidebarCollapsed;
  }

  closeMobileMenu() {
    if (window.matchMedia('(max-width: 900px)').matches) {
      this.menuOpen = false;
    }
  }

  @HostListener('window:resize') onResize(){if(!window.matchMedia('(max-width: 900px)').matches)this.menuOpen=false;}
  @HostListener('document:keydown.escape') escape(){this.menuOpen=false;}
  logout() {
    this.menuOpen = false;
    this.auth.logout();

  }
}

