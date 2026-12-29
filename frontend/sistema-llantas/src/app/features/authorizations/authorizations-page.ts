import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { CatalogsApi } from '../../core/services/catalogs-api';
import { workTypeLabel } from '../activities/work-type-labels';
import { executionChange } from '../movements/retirement-change';
interface Request {
  rowVersion: string;
  destinoDesplazada?: string;
  posicionDestinoDesplazadaId?: string;
  centroDestinoId?: string;
  destinoSolicitadoJson?: string;
  historialRevisionJson?: string;
  vehiculoId?: string;
  llantaDesplazadaId?: string;
  cantidadPosiciones?: number;
  aprobadas?: number;
  pendientes?: number;
  devueltas?: number;
  grupoOperacionId?: string | null;
  llantaActual?: string | null;
  id: string;
  fecha: string;
  tipo: string;
  solicitante: string;
  centro: string;
  vehiculo: string | null;
  llanta: string;
  serial: string;
  posicionOrigen: string | null;
  posicionDestino: string | null;
  kilometrajeVehiculo: number | null;
  motivo: string;
  observaciones: string | null;
  actividadProgramadaId: string | null;
  estado: string;
  aprobador: string | null;
  fechaDecision: string | null;
  motivoRechazo: string | null;
  ejecutor?: string | null;
  fechaEjecucion?: string | null;
}
@Component({
  host: { class: 'edinsa-workflow' },
  styleUrls: ['../../shared/operational-workflow.scss', './authorizations-page.scss'],
  selector: 'app-authorizations-page',
  imports: [CommonModule, FormsModule],
  template: ` <main>
    <header class="workflow-header">
      <div>
        <small>CONTROL DE OPERACIONES</small>
        <h1>Autorizaciones</h1>
        <p>Revisa las solicitudes antes de ejecutar movimientos.</p>
      </div>
    </header>
    <section class="filters">
      <label
        >Centro<select [(ngModel)]="filters.centroId">
          <option value="">Todos mis centros</option>
          @for (c of centers(); track c.id) {
            <option [value]="c.id">{{ c.nombre }}</option>
          }
        </select></label
      >
      <label
        >Operación<select [(ngModel)]="filters.tipo">
          <option value="">Todas</option>
          @for (t of types; track t) {
            <option [value]="t">{{ label(t) }}</option>
          }
        </select></label
      >
      <label>Solicitante<input [(ngModel)]="filters.solicitante" /></label
      ><label>Vehículo / placa<input [(ngModel)]="filters.vehiculo" /></label>
      <label>Desde<input type="date" [(ngModel)]="filters.desde" /></label
      ><label>Hasta<input type="date" [(ngModel)]="filters.hasta" /></label>
      <label
        >Estado<select [(ngModel)]="filters.estado">
          <option>PENDIENTE_APROBACION</option>
          <option>APROBADO</option>
          <option>DEVUELTO</option>
          <option>EJECUTADO</option>
          <option>RECHAZADO</option>
          <option value="TODOS">Todos</option>
        </select></label
      ><button [disabled]="loading()" (click)="page = 1; load()">Consultar</button>
    </section>
    @if (message()) {
      <p class="message" [class.error]="messageKind() === 'error'" role="status">{{ message() }}</p>
    }
    <p>{{ total() }} solicitudes</p>
    <div class="table" tabindex="0" aria-label="Solicitudes de autorización">
      <table>
        <thead>
          <tr>
            <th>Fecha</th>
            <th>Operación</th>
            <th>Solicitante / centro</th>
            <th>Vehículo</th>
            <th>Llanta / serial</th>
            <th>Destino</th>
            <th>Estado</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          @for (r of rows(); track r.id) {
            <tr>
              <td data-label="Fecha">{{ r.fecha | date: 'short' }}</td>
              <td data-label="Operación">
                {{ label(r.tipo)
                }}<small
                  >{{ r.cantidadPosiciones ?? 1 }} posiciones · {{ r.aprobadas ?? 0 }} aprobadas ·
                  {{ r.pendientes ?? 0 }} pendientes · {{ r.devueltas ?? 0 }} devueltas</small
                >
              </td>
              <td data-label="Solicitante / centro">
                {{ r.solicitante }}<small>{{ r.centro }}</small>
              </td>
              <td data-label="Vehículo">{{ r.vehiculo || '—' }}</td>
              <td data-label="Llanta / serial">
                {{ r.llanta }}<small>{{ r.serial }}</small>
              </td>
              <td data-label="Destino">{{ r.posicionDestino || '—' }}</td>
              <td data-label="Estado">
                <span
                  class="state"
                  [class.executed]="r.estado === 'EJECUTADO'"
                  [class.rejected]="r.estado === 'RECHAZADO'"
                  >{{ r.estado }}</span
                >
              </td>
              <td data-label="Acciones"><button (click)="review(r)">Revisar</button></td>
            </tr>
          } @empty {
            <tr>
              <td colspan="8">Sin solicitudes para estos filtros.</td>
            </tr>
          }
        </tbody>
      </table>
    </div>
    <nav>
      <button [disabled]="page === 1 || loading()" (click)="page = page - 1; load()">
        Anterior</button
      ><span>Página {{ page }}</span
      ><button [disabled]="page * 30 >= total() || loading()" (click)="page = page + 1; load()">
        Siguiente
      </button>
    </nav>
    @if (selected(); as r) {
      <div class="overlay">
        <section class="detail" role="dialog" aria-modal="true" aria-label="Detalle de solicitud">
          <header>
            <h2>{{ label(r.tipo) }} · {{ r.estado }}</h2>
            <button [disabled]="saving()" (click)="selected.set(null)">Cerrar</button>
          </header>
          @if (!isMount(r) && r.grupoOperacionId) {
            <section aria-label="Movimientos de la rotación">
              <h3>Movimientos de la rotación</h3>
              <p>Se aprueban o rechazan todos juntos.</p>
              @for (row of groupRows(); track row.id) {
                <p>{{ row.llanta }}: {{ row.posicionOrigen }} → {{ row.posicionDestino }}</p>
              }
            </section>
          }
          @if (isMount(r)) {
            <section aria-label="Posiciones del trabajo">
              <h3>Revisión por posición</h3>
              <p>
                En los montajes no programados, aprobar aplica el cambio. En los programados, la
                ejecución la realiza después el responsable.
              </p>
              @for (row of groupRows(); track row.id) {
                <details class="position-change">
                  <summary>{{ row.posicionDestino }} · {{ row.estado }}</summary>
                  <p>Actual: {{ row.llantaActual ?? 'Libre' }} → Entrante: {{ row.llanta }}</p>
                  <p>
                    Destino solicitado: {{ requestedDestination(row) }} ·
                    {{ change(row) ? 'Destino final' : 'Destino aprobado' }}:
                    {{ row.destinoDesplazada ?? 'Inventario' }}
                  </p>
                  <p>{{ row.observaciones }}</p>
                  @if (change(row); as c) {
                    <p>
                      <b>Destino cambiado al ejecutar:</b> {{ c.detalle }} · {{ c.usuario }} ·
                      {{ c.fecha | date: 'short' }}
                    </p>
                  }
                  <p>
                    {{ row.aprobador }} · {{ row.fechaDecision | date: 'short' }} ·
                    {{ row.motivoRechazo }}
                  </p>
                  @if (row.ejecutor) {
                    <p>Ejecutado por: {{ row.ejecutor }} · {{ row.fechaEjecucion | date: 'short' }}</p>
                  }
                  @if (
                    row.estado === 'PENDIENTE_APROBACION' &&
                    (row.solicitante !== auth.user()?.username ||
                      auth.has('operaciones.aprobar_propia'))
                  ) {
                    <label
                      >Justificación<textarea
                        [(ngModel)]="decision(row).motivo"
                        maxlength="500"
                      ></textarea>
                    </label>
                    @if (row.llantaDesplazadaId) {
                      <label
                        >Destino aprobado<select
                          [(ngModel)]="decision(row).tipo"
                          (ngModelChange)="
                            decision(row).posicionId = null; decision(row).centroId = null
                          "
                        >
                          <option value="Inventario">Inventario</option>
                          <option value="Reparacion">Reparación</option>
                          <option value="Reencauche">Reencauche</option>
                          <option value="Disposicion">Disposición final (opcionar)</option>
                          <option value="Posicion">Otra posición</option>
                          <option value="Traslado">Traslado</option>
                        </select></label
                      >
                      @if (decision(row).tipo === 'Posicion') {
                        <label
                          >Posición libre<select [(ngModel)]="decision(row).posicionId">
                            <option [ngValue]="null">Seleccionar</option>
                            @for (p of destinationPositions(); track p.id) {
                              @if (!p.llantaId) {
                                <option [value]="p.id">{{ p.codigo }}</option>
                              }
                            }
                          </select></label
                        >
                      }
                      @if (decision(row).tipo === 'Traslado') {
                        <label
                          >Centro destino<select [(ngModel)]="decision(row).centroId">
                            <option [ngValue]="null">Seleccionar</option>
                            @for (c of centers(); track c.id) {
                              <option [value]="c.id">{{ c.nombre }}</option>
                            }
                          </select></label
                        >
                      }
                    }
                    <footer>
                      <button
                        [disabled]="saving() || !decision(row).motivo.trim()"
                        (click)="decide(row, 'DEVOLVER')"
                      >
                        Devolver para corrección</button
                      ><button [disabled]="saving()" (click)="decide(row, 'APROBAR')">
                        Aprobar posición
                      </button>
                      @if (row.llantaDesplazadaId) {
                        <button
                          [disabled]="saving() || !decision(row).motivo.trim()"
                          (click)="decide(row, 'MODIFICAR_DESTINO')"
                        >
                          Modificar destino y aprobar
                        </button>
                      }
                    </footer>
                  }
                  @if (row.historialRevisionJson) {
                    <details>
                      <summary>Historial de decisiones</summary>
                      @for (h of history(row); track $index) {
                        <p>
                          {{ h.fecha | date: 'short' }} · {{ h.usuario }} · {{ h.accion }} ·
                          {{ h.motivo }}
                        </p>
                        <pre>{{ h.anterior }}</pre>
                        <pre>{{ h.nuevo }}</pre>
                      }
                    </details>
                  }
                </details>
              }
              @if (groupLoading()) {
                <p>Cargando posiciones…</p>
              }
            </section>
          }

          <dl>
            <dt>Fecha / solicitante</dt>
            <dd>{{ r.fecha | date: 'short' }} · {{ r.solicitante }}</dd>
            <dt>Centro / vehículo</dt>
            <dd>{{ r.centro }} · {{ r.vehiculo || '—' }}</dd>
            <dt>Llanta / serial</dt>
            <dd>{{ r.llanta }} · {{ r.serial }}</dd>
            <dt>Posición origen → destino</dt>
            <dd>
              {{ r.posicionOrigen || 'Inventario' }} →
              {{ r.posicionDestino || 'Inventario / otro destino' }}
            </dd>
            <dt>Kilometraje</dt>
            <dd>{{ r.kilometrajeVehiculo ?? '—' }}</dd>
            <dt>Programación</dt>
            <dd>{{ r.actividadProgramadaId || 'Sin programación' }}</dd>
            <dt>Motivo</dt>
            <dd>{{ r.motivo }}</dd>
            <dt>Observaciones</dt>
            <dd>{{ r.observaciones || '—' }}</dd>
            @if (r.aprobador) {
              <dt>Decisión</dt>
              <dd>
                {{ r.aprobador }} · {{ r.fechaDecision | date: 'short' }} · {{ r.motivoRechazo }}
              </dd>
            }
            @if (r.ejecutor) {
              <dt>Ejecutado por</dt>
              <dd>{{ r.ejecutor }} · {{ r.fechaEjecucion | date: 'short' }}</dd>
            }
          </dl>
          @if (
            r.tipo === 'Rotación' && r.actividadProgramadaId && r.estado === 'PENDIENTE_APROBACION'
          ) {
            <p>Rotación programada: al aprobarla se ejecuta y se cierra la actividad.</p>
          }
          @if (!isMount(r) && r.estado === 'PENDIENTE_APROBACION') {
            @if (
              r.solicitante === auth.user()?.username && !auth.has('operaciones.aprobar_propia')
            ) {
              <p>No puedes resolver tu propia solicitud.</p>
            } @else {
              <label
                >Motivo de rechazo (obligatorio al rechazar)<textarea
                  [(ngModel)]="rejection"
                  maxlength="500"
                ></textarea>
              </label>
              <footer>
                <button
                  [disabled]="
                    saving() ||
                    groupLoading() ||
                    !rejection.trim() ||
                    (!!r.grupoOperacionId && !groupRows().length)
                  "
                  (click)="resolve(false)"
                >
                  Rechazar</button
                ><button
                  class="primary"
                  [disabled]="
                    saving() || groupLoading() || (!!r.grupoOperacionId && !groupRows().length)
                  "
                  (click)="resolve(true)"
                >
                  {{
                    r.grupoOperacionId ? 'Aprobar y ejecutar grupo completo' : 'Aprobar y ejecutar'
                  }}
                </button>
              </footer>
            }
          }
          <p role="alert">{{ message() }}</p>
        </section>
      </div>
    }
  </main>`,
})
export class AuthorizationsPage implements OnInit {
  label(tipo: string) {
    return tipo === 'Cambio de juego' ? workTypeLabel(tipo) : tipo;
  }
  private http = inject(HttpClient);
  private catalogs = inject(CatalogsApi);
  readonly auth = inject(AuthService);
  groupRows = signal<Request[]>([]);
  groupLoading = signal(false);
  rows = signal<Request[]>([]);
  centers = signal<{ id: string; nombre: string }[]>([]);
  selected = signal<Request | null>(null);
  total = signal(0);
  loading = signal(false);
  saving = signal(false);
  messageKind = signal('info');
  message = signal('');
  page = 1;
  rejection = '';
  types = [
    'Cambio de juego',
    'Reemplazar llanta',
    'Montaje',
    'Desmontaje',
    'Rotación',
    'Traslado',
    'Inventario',
    'Reparación',
    'Reencauche',
    'Disposición final',
  ];
  filters = {
    centroId: '',
    tipo: '',
    solicitante: '',
    vehiculo: '',
    desde: '',
    hasta: '',
    estado: 'PENDIENTE_APROBACION',
  };
  async ngOnInit() {
    try {
      this.centers.set(await firstValueFrom(this.catalogs.all('centros', true)));
    } catch {}
    await this.load();
  }
  async load() {
    this.loading.set(true);
    try {
      const params: Record<string, string> = Object.fromEntries(
        Object.entries(this.filters).filter(([, v]) => !!v),
      );
      params['pagina'] = String(this.page);
      const response = await firstValueFrom(
        this.http.get<{ items: Request[]; total: number }>('/api/operaciones/autorizaciones', {
          params,
        }),
      );
      this.rows.set(response.items);
      this.total.set(response.total);
    } catch (e: any) {
      this.messageKind.set('error');
      this.message.set(e?.userMessage ?? 'No fue posible consultar las autorizaciones.');
    } finally {
      this.loading.set(false);
    }
  }
  async review(r: Request) {
    this.selected.set(r);
    this.rejection = '';
    this.message.set('');
    this.groupRows.set([]);
    this.groupLoading.set(false);
    if (!this.isMount(r) && !r.grupoOperacionId) return;
    this.groupLoading.set(true);
    try {
      const result = await firstValueFrom(
        this.http.get<{ items: Request[] }>('/api/operaciones/autorizaciones', {
          params: { grupoId: r.grupoOperacionId ?? r.id, estado: 'TODOS' },
        }),
      );
      if (this.selected()?.id === r.id) {
        this.groupRows.set(result.items);
        await this.loadPositions(r);
      }
    } catch (e: any) {
      this.message.set(e?.userMessage ?? 'No se pudo cargar el grupo.');
    } finally {
      if (this.selected()?.id === r.id) this.groupLoading.set(false);
    }
  }
  isMount(r: Request) {
    return ['Montaje', 'Reemplazar llanta', 'Cambio de juego'].includes(r.tipo);
  }
  destinationPositions = signal<{ id: string; codigo: string; llantaId: string | null }[]>([]);
  private decisions: Record<
    string,
    { motivo: string; tipo: string; posicionId: string | null; centroId: string | null }
  > = {};
  decision(r: Request) {
    return (this.decisions[r.id] ??= {
      motivo: '',
      tipo: r.destinoDesplazada ?? 'Inventario',
      posicionId: r.posicionDestinoDesplazadaId ?? null,
      centroId: r.centroDestinoId ?? null,
    });
  }
  readonly change = (r: Request) => executionChange(r.historialRevisionJson);
  requestedDestination(r: Request) {
    try {
      return r.destinoSolicitadoJson
        ? JSON.parse(r.destinoSolicitadoJson).Tipo
        : (r.destinoDesplazada ?? 'Inventario');
    } catch {
      return 'Consultar historial';
    }
  }
  history(r: Request): any[] {
    try {
      return (JSON.parse(r.historialRevisionJson ?? '[]') as any[]).map((h) => ({
        accion: h.Accion,
        usuario: h.Usuario,
        fecha: h.Fecha,
        motivo: h.Motivo,
        anterior: h.Anterior,
        nuevo: h.Nuevo,
      }));
    } catch {
      return [];
    }
  }
  async loadPositions(r: Request) {
    this.destinationPositions.set([]);
    if (!this.isMount(r) || !r.vehiculoId) return;
    const vehicle: any = await firstValueFrom(
      this.http.get('/api/operaciones/vehiculos/' + r.vehiculoId),
    );
    this.destinationPositions.set(vehicle.ejes.flatMap((e: any) => e.posiciones));
  }
  async decide(r: Request, accion: string) {
    if (this.saving()) return;
    const d = this.decision(r);
    if (accion !== 'APROBAR' && !d.motivo.trim()) return;
    this.saving.set(true);
    try {
      await firstValueFrom(
        this.http.post('/api/operaciones/solicitudes/' + r.id + '/decision-posicion', {
          accion,
          rowVersion: r.rowVersion,
          motivo: d.motivo || null,
          destino:
            accion === 'MODIFICAR_DESTINO'
              ? { tipo: d.tipo, posicionId: d.posicionId, centroId: d.centroId }
              : null,
        }),
      );
      const parent = this.selected();
      this.decisions = {};
      await this.load();
      if (parent) await this.review(parent);
      this.message.set('Decisión guardada. No se ejecutaron movimientos.');
    } catch (e: any) {
      this.message.set(e?.userMessage ?? 'No se pudo revisar la posición. Actualiza el trabajo.');
    } finally {
      this.saving.set(false);
    }
  }
  async resolve(approve: boolean) {
    const r = this.selected();
    if (
      !r ||
      this.saving() ||
      this.groupLoading() ||
      (r.grupoOperacionId && !this.groupRows().length) ||
      (!approve && !this.rejection.trim())
    )
      return;
    this.saving.set(true);
    try {
      await firstValueFrom(
        this.http.post(`/api/operaciones/solicitudes/${r.id}/resolver`, {
          aprobar: approve,
          motivo: approve ? null : this.rejection.trim(),
        }),
      );
      this.selected.set(null);
      this.messageKind.set('success');
      this.message.set(
        approve
          ? 'Operación aprobada y ejecutada. Inventario actualizado.'
          : 'Solicitud rechazada. Inventario sin cambios.',
      );
      await this.load();
    } catch (e: any) {
      this.messageKind.set('error');
      this.message.set(
        e?.userMessage ??
          'No fue posible resolver: comprueba que llanta y posición sigan disponibles.',
      );
    } finally {
      this.saving.set(false);
    }
  }
}
