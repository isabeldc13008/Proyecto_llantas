import { HttpClient } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { jsPDF } from 'jspdf';

import { DispositionLots } from './disposition-lots';
import { TiresApi } from '../../core/services/tires-api';
import { SingleSelectFilter } from '../../shared/single-select-filter';

interface Order {
  id: string;
  tipo: string;
  estado: string;
  llantaId: string;
  llanta: string;
  centroId: string;
  centro: string;
  loteDisposicionFinalId?: string | null;
  proveedorId: string | null;
  proveedor: string | null;
  costo: number | null;
  motivo: string;
  observaciones: string | null;
  elegible: boolean;
  criterio: string | null;
  fechaEnvio: string | null;
  fechaRecepcion: string | null;
  evidencias: number;
  resultado?: string | null;
  montada?: boolean;
}

const STATE_LABELS: Record<string, string> = {
  NO_ELEGIBLE: 'No elegible',
  PENDIENTE_APROBACION: 'Por aprobar',
  APROBADA: 'Por enviar',
  ENVIADA: 'En reencauchadora',
  RECIBIDA: 'Por definir resultado',
  CERRADA: 'Reencauchada',
  RECHAZADA: 'Rechazada'
};

type ReceiveResult = '' | 'OK' | 'RECHAZADA';

interface ReceiveRow {
  order: Order;
  resultado: ReceiveResult;
  motivo: string;
}

interface Shipment {
  id: string;
  codigo: string;
  estado: string;
  centro: string;
  proveedor: string;
  fechaSalida: string;
  remision: string | null;
  transportador: string | null;
  observaciones?: string | null;
  total: number;
  items: { ordenId: string; llanta: string; serial?: string | null; estado: string; fechaRecepcion?: string | null }[];
}

interface Provider {
  id: string;
  codigo: string;
  nombre: string;
  tipo: string;
  bandas: string[];
}

@Component({
  selector: 'app-service-workflow',
  imports: [FormsModule, DispositionLots, SingleSelectFilter],
  template: `
<main class="service-page disposition-page">
  <header class="service-hero">
    <div class="hero-copy">
      <p>CICLO DE VIDA · {{ title().toUpperCase() }}</p>
      <h1>{{ title() }}</h1>
      <span>Envío, recepción, evidencias y cierre persistidos con trazabilidad.</span>
    </div>
    <button class="new-order" (click)="openModal()">
      <span aria-hidden="true">＋</span> Nueva orden
    </button>
  </header>

  @if (message()) {
    <p class="message">{{ message() }}</p>
  }

  <section class="summary" aria-label="Resumen del flujo">
    <article><i aria-hidden="true">⊘</i><div><b>{{ orders().length }}</b><span>Órdenes registradas</span></div></article>
    <article><i aria-hidden="true">↗</i><div><b>{{ activeCount() }}</b><span>En proceso</span></div></article>
    <article><i aria-hidden="true">✓</i><div><b>{{ closedCount() }}</b><span>Cerradas</span></div></article>
  </section>

  @if (type === 'DisposicionFinal') {
    <app-disposition-lots
      [orders]="orders()"
      [providers]="providers()"
      (changed)="refresh()"
    />
  }

  @if (batch && shipments().length) {
    <section class="workflow-panel shipments" aria-label="Envíos a reencauche">
      <div class="workflow-toolbar">
        <div>
          <p>ENVÍOS POR CENTRO</p>
          <h2>Envíos y recibidos</h2>
        </div>
        <span>{{ shipments().length }} envíos</span>
      </div>
      @for (e of shipments(); track e.id) {
        <article class="shipment">
          <header>
            <b>{{ e.codigo }}</b>
            <span class="tag" [class.done]="e.estado === 'CERRADO'">{{ shipmentLabel(e.estado) }}</span>
          </header>
          <p>{{ e.centro }} → {{ e.proveedor }} · {{ day(e.fechaSalida) }}</p>
          <p>Remisión: {{ e.remision || '—' }} · Transportador: {{ e.transportador || '—' }}</p>
          <ul>
            @for (i of e.items; track i.ordenId) {
              <li>{{ i.llanta }} <small>{{ stateLabel(i.estado) }}</small></li>
            }
          </ul>
          <button type="button" (click)="shipmentPdf(e)">Descargar PDF</button>
          @if (pendingOf(e).length) {
            <button type="button" (click)="openReceive(pendingOf(e))">Recibir ({{ pendingOf(e).length }} de {{ e.total }} pendientes)</button>
          }
        </article>
      }
    </section>
  }

  <section class="workflow-panel">
    <div class="workflow-toolbar">
      <div>
        <p>CONTROL OPERATIVO</p>
        <h2>Órdenes de {{ title().toLowerCase() }}</h2>
      </div>
      <span>{{ visibleOrders().length }} resultados</span>
    </div>

    @if (batch && shipCentres().length) {
      <button type="button" class="new-shipment" (click)="openShipment()">Nuevo envío por centro</button>
    }

    <div class="filters">
      <div class="chips" role="group" aria-label="Filtrar por estado">
        <button type="button" [class.on]="!stateFilter()" (click)="stateFilter.set('')">Todas <b>{{ orders().length }}</b></button>
        @for (s of stateChips(); track s.estado) {
          <button type="button" [class.on]="stateFilter() === s.estado" (click)="stateFilter.set(s.estado)">{{ s.label }} <b>{{ s.count }}</b></button>
        }
      </div>
      <input type="search" aria-label="Buscar llanta" placeholder="Buscar llanta, centro o proveedor" [value]="search()" (input)="search.set($any($event.target).value)">
    </div>

    @if (batch && visibleOrders().length) {
      <div class="bulk" role="group" aria-label="Acciones en lote">
        <label><input type="checkbox" [checked]="allSelected()" (change)="toggleAll()"> Seleccionar las {{ visibleOrders().length }} visibles</label>
        @if (selectedOrders().length) {
          <b>{{ selectedOrders().length }} seleccionadas</b>
          @if (bulkApprove().length) { <button type="button" [disabled]="saving()" (click)="approveSelected()">Aprobar ({{ bulkApprove().length }})</button> }
          @if (bulkApprove().length) { <button type="button" [disabled]="saving()" (click)="rejectSelected()">Rechazar ({{ bulkApprove().length }})</button> }
          @if (bulkProvider().length) { <button type="button" [disabled]="saving()" (click)="openProvider(bulkProvider())">Asignar proveedor ({{ bulkProvider().length }})</button> }
          @if (bulkSend().length) { <button type="button" class="main" [disabled]="saving()" (click)="openShipment(bulkSend())">Enviar ({{ bulkSend().length }})</button> }
          @if (bulkReceive().length) { <button type="button" class="main" [disabled]="saving()" (click)="openReceive(bulkReceive())">Recibir ({{ bulkReceive().length }})</button> }
        }
      </div>
    }

    <div class="table">
      <table>
        <thead>
          <tr>
            @if (batch) { <th>Elegir</th> }
            <th>Llanta</th>
            <th>Centro</th>
            <th>{{ type === 'DisposicionFinal' ? 'Empresa receptora' : 'Proveedor' }}</th>
            <th>Elegibilidad</th>
            <th>Estado</th>
            <th>Evidencias</th>
            <th>Acciones</th>
          </tr>
        </thead>

        <tbody>
          @for (x of visibleOrders(); track x.id) {
            <tr>
              @if (batch) {
                <td data-label="Elegir"><input type="checkbox" class="pick" [attr.aria-label]="'Elegir ' + x.llanta" [checked]="selected().has(x.id)" (change)="toggle(x.id)"></td>
              }
              <td data-label="Llanta">
                <b>{{ x.llanta }}</b>
                <small>{{ x.motivo }}</small>
              </td>

              <td data-label="Centro">{{ x.centro }}</td>

              <td data-label="Proveedor">
                {{ x.proveedor ?? 'Sin asignar' }}
                @if (canAssignProvider(x)) {
                  <button type="button" class="assign-provider" (click)="openProvider(x)">
                    {{ x.proveedor ? 'Cambiar' : 'Asignar' }}
                  </button>
                }
              </td>

              <td data-label="Elegibilidad">
                <span [class.bad]="!x.elegible">
                  {{ x.elegible ? 'Elegible' : x.criterio }}
                </span>
              </td>

              <td data-label="Estado">
                {{ stateLabel(x.estado) }}
                @if (x.resultado) {
                  <small>{{ x.resultado }}</small>
                }
                @if (x.observaciones) {
                  <small>{{ x.observaciones }}</small>
                }
              </td>

              <td data-label="Evidencias">
                <label class="file">
                  ＋ {{ x.evidencias }}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,application/pdf"
                    (change)="upload(x, $event)"
                  >
                </label>
              </td>

              <td data-label="Acciones" class="row-actions">
                @if (
                  x.tipo === 'DisposicionFinal' &&
                  x.estado === 'PENDIENTE_EVALUACION_TECNICA'
                ) {
                  <button (click)="evaluate(x, true)">Técnico: reutilizable</button>
                  <button (click)="evaluate(x, false)">Técnico: disposición</button>
                }

                @if (x.estado === 'PENDIENTE_APROBACION') {
                  <button (click)="approve(x)">Aprobar</button>
                }

                @if (
                  x.tipo !== 'DisposicionFinal' &&
                  x.estado === 'APROBADA'
                ) {
                  @if (x.montada) {
                    <small>Montada: falta desmontar (ver Programación)</small>
                  } @else {
                    <button (click)="batch ? openShipment([x]) : send(x)">Enviar</button>
                  }
                }

                @if (batch && canReceive(x)) {
                  <button (click)="openReceive([x])">Recibir</button>
                }

                @if (
                  !batch &&
                  x.tipo !== 'DisposicionFinal' &&
                  x.fechaEnvio &&
                  !x.fechaRecepcion &&
                  ['ENVIADA', 'EN_TRANSITO_R1', 'PENDIENTE_DISPOSICION'].includes(x.estado)
                ) {
                  <button (click)="receive(x)">Recibir</button>
                }

                @if (
                  !batch &&
                  x.tipo !== 'DisposicionFinal' &&
                  x.fechaRecepcion &&
                  ['RECIBIDA', 'PENDIENTE_DISPOSICION'].includes(x.estado)
                ) {
                  <button (click)="close(x, true)">Aceptar/cerrar</button>
                  <button (click)="close(x, false)">Rechazar</button>
                }

                @if (x.estado === 'DISPOSICION_FINAL') {
                  <button (click)="act(x)">Acta PDF</button>
                }
              </td>
            </tr>
          } @empty {
            <tr class="empty-row">
              <td [attr.colspan]="batch ? 8 : 7">
                <span aria-hidden="true">◇</span>
                <b>{{ orders().length ? 'Ninguna orden coincide con el filtro' : 'No hay órdenes reales en este flujo' }}</b>
                <small>Cuando registres una orden, aparecerá aquí con su trazabilidad.</small>
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  </section>

  @if (shipping()) {
    <div class="overlay new-order-overlay">
      <form (ngSubmit)="saveShipment()" (keydown.enter)="preventEnter($event)">
        <header>
          <div>
            <h2>Nuevo envío a reencauche</h2>
            <p>Cada envío sale de un solo centro.</p>
          </div>
          <button type="button" aria-label="Cerrar" (click)="shipping.set(false)">×</button>
        </header>

        <label>
          Centro
          <select name="centro" [value]="shipCentre()" (change)="selectCentre($any($event.target).value)">
            @for (c of shipCentres(); track c.id) {
              <option [value]="c.id" [selected]="c.id === shipCentre()">{{ c.name }} ({{ c.count }} por enviar)</option>
            }
          </select>
        </label>

        <app-single-select-filter
          label="Reencauchadora"
          placeholder="Elegir reencauchadora"
          [options]="providerOptions()"
          [value]="shipment.proveedorId"
          (valueChange)="shipment.proveedorId = $event"
          [searchOpen]="true"
          [clearable]="false"
        />

        <fieldset class="receive-row ship-tires">
          <legend>Llantas ({{ shipIds().size }} de {{ shipTires().length }})</legend>
          @for (x of shipTires(); track x.id) {
            <label><input type="checkbox" [checked]="shipIds().has(x.id)" (change)="toggleShipTire(x.id)"> {{ x.llanta }}</label>
          }
        </fieldset>

        <label>Fecha de salida <input type="date" name="fecha" required [(ngModel)]="shipment.fecha"></label>
        <label>Remisión <input type="text" name="remision" maxlength="80" [(ngModel)]="shipment.remision"></label>
        <label>Transportador <input type="text" name="transportador" maxlength="120" [(ngModel)]="shipment.transportador"></label>
        <label>Observaciones (opcional) <textarea name="obs" maxlength="500" [(ngModel)]="shipment.observaciones"></textarea></label>

        @if (formError()) {
          <p class="form-error" role="alert">{{ formError() }}</p>
        }

        <footer>
          <button type="button" class="cancel" (click)="shipping.set(false)">Cancelar</button>
          <button class="save" [disabled]="saving()">{{ saving() ? 'Enviando…' : 'Enviar ' + shipIds().size }}</button>
        </footer>
      </form>
    </div>
  }

  @if (receiving().length) {
    <div class="overlay new-order-overlay">
      <form (ngSubmit)="saveReceive()" (keydown.enter)="preventEnter($event)">
        <header>
          <div>
            <h2>Recibir de reencauche</h2>
            <p>Marca qué pasó con cada llanta. Las que dejes en «Aún no llega» siguen pendientes.</p>
          </div>
          <button type="button" aria-label="Cerrar" (click)="receiving.set([])">×</button>
        </header>

        <button type="button" class="all-ok" (click)="markAllOk()">Marcar todas como reencauchadas</button>

        @for (row of receiving(); track row.order.id) {
          <fieldset class="receive-row">
            <legend>{{ row.order.llanta }} · {{ row.order.proveedor ?? 'Sin proveedor' }}</legend>
            <select [attr.aria-label]="'Resultado de ' + row.order.llanta" [value]="row.resultado" (change)="setRow(row.order.id, { resultado: $any($event.target).value })">
              <option value="">Aún no llega</option>
              <option value="OK">Reencauchada</option>
              <option value="RECHAZADA">Rechazada</option>
            </select>
            @if (row.resultado === 'RECHAZADA') {
              <input type="text" maxlength="500" placeholder="Motivo del rechazo (obligatorio)" [attr.aria-label]="'Motivo del rechazo de ' + row.order.llanta" [value]="row.motivo" (input)="setRow(row.order.id, { motivo: $any($event.target).value })">
              <p class="hint">Vuelve a inventario y queda por evaluar en Disposición final.</p>
            }
          </fieldset>
        }

        @if (formError()) {
          <p class="form-error" role="alert">{{ formError() }}</p>
        }

        <footer>
          <button type="button" class="cancel" (click)="receiving.set([])">Cancelar</button>
          <button class="save" [disabled]="saving() || !answered().length">{{ saving() ? 'Guardando…' : 'Registrar ' + answered().length }}</button>
        </footer>
      </form>
    </div>
  }

  @if (assigning(); as targets) {
    <div class="overlay new-order-overlay">
      <form (ngSubmit)="saveProvider()" (keydown.enter)="preventEnter($event)">
        <header>
          <div>
            <h2>Asignar proveedor</h2>
            <p>{{ targets.length === 1 ? 'Llanta ' + targets[0].llanta + ' · ' + targets[0].centro : targets.length + ' llantas seleccionadas' }}</p>
          </div>
          <button type="button" aria-label="Cerrar" (click)="assigning.set(null)">×</button>
        </header>

        <app-single-select-filter
          label="Proveedor"
          placeholder="Elegir proveedor"
          [options]="providerOptions()"
          [value]="assignedProvider()"
          (valueChange)="assignedProvider.set($event)"
          [searchOpen]="true"
          [clearable]="false"
        />
        @if (!providers().length) {
          <p class="hint">No hay proveedores registrados para este servicio. Se crean en Catálogos.</p>
        }

        @if (formError()) {
          <p class="form-error" role="alert">{{ formError() }}</p>
        }

        <footer>
          <button type="button" class="cancel" (click)="assigning.set(null)">Cancelar</button>
          <button class="save" [disabled]="saving() || !assignedProvider()">{{ saving() ? 'Guardando…' : 'Guardar proveedor' }}</button>
        </footer>
      </form>
    </div>
  }

  @if (modal()) {
    <div class="overlay new-order-overlay">
      <form (ngSubmit)="create()" (keydown.enter)="preventEnter($event)">
        <header>
          <div>
            <h2>Nueva orden de {{ title() }}</h2>
            <p>Elige la llanta y, si ya lo sabes, el proveedor.</p>
          </div>
          <button type="button" aria-label="Cerrar" (click)="modal.set(false)">×</button>
        </header>

        <app-single-select-filter
          label="Llanta"
          placeholder="Buscar por marcación o código"
          [options]="tireOptions()"
          [value]="form.llantaId"
          (valueChange)="form.llantaId = $event"
          [searchOpen]="true"
          [clearable]="false"
          [maxOptions]="100"
        />

        <app-single-select-filter
          [label]="type === 'DisposicionFinal' ? 'Empresa receptora' : 'Proveedor'"
          placeholder="Elegir proveedor"
          [options]="providerOptions()"
          [value]="form.proveedorId"
          (valueChange)="selectProvider($event)"
          [searchOpen]="true"
        />
        @if (type === 'Reencauche' && !form.proveedorId) {
          <p class="hint">Puedes guardar sin proveedor, pero la orden no se podrá enviar.</p>
        }
        @if (!providers().length) {
          <p class="hint">No hay proveedores registrados para este servicio. Se crean en Catálogos.</p>
        }

        @if (type === 'Reencauche' && bandasProveedor().length > 0) {
          <label>
            Banda de reencauche
            <select name="banda" [(ngModel)]="form.banda">
              <option value="">Seleccione banda</option>
              @for (b of bandasProveedor(); track b) {
                <option [value]="b">{{ b }}</option>
              }
            </select>
          </label>
        }

        <label>
          Observaciones (opcional)
          <textarea name="notes" [(ngModel)]="form.observaciones"></textarea>
        </label>

        @if (formError()) {
          <p class="form-error" role="alert">{{ formError() }}</p>
        }

        <footer>
          <button type="button" class="cancel" (click)="modal.set(false)">Cancelar</button>
          <button class="save" [disabled]="saving() || !form.llantaId">{{ saving() ? 'Guardando…' : 'Guardar orden' }}</button>
        </footer>
      </form>
    </div>
  }
</main>
  `,
  styleUrls: ['./service-workflow-page.scss', './new-order-modal.scss', './reencauche-batch.scss']
})
export class ServiceWorkflowPage implements OnInit {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private tiresApi = inject(TiresApi);

  orders = signal<Order[]>([]);
  providers = signal<Provider[]>([]);
  tires = signal<any[]>([]);
  modal = signal(false);
  message = signal('');
  formError = signal('');
  saving = signal(false);

  type = this.route.snapshot.data['serviceType'] as string;

  title = signal(
    this.type === 'Reparacion'
      ? 'Reparaciones'
      : this.type === 'Reencauche'
        ? 'Reencauche'
        : 'Disposición final'
  );

  form = {
    llantaId: '',
    proveedorId: '',
    banda: '',
    observaciones: ''
  };
  bandasProveedor = signal<string[]>([]);

  onProveedorChange() {
    const p = this.providers().find(x => x.id === this.form.proveedorId);
    this.bandasProveedor.set(p?.bandas ?? []);
    this.form.banda = '';
  }

  tireOptions = computed(() =>
    this.tires().map(t => ({
      value: t.id as string,
      label: [t.serial, t.codigo, t.centro, t.montada ? 'Montada en ' + t.montada : t.estado].filter(Boolean).join(' · ')
    }))
  );

  providerOptions = computed(() => this.providers().map(p => ({ value: p.id, label: p.nombre })));

  selectProvider(id: string) {
    this.form.proveedorId = id;
    this.onProveedorChange();
  }

  batch = this.type === 'Reencauche';
  stateFilter = signal('');
  search = signal('');
  selected = signal<ReadonlySet<string>>(new Set());

  stateLabel(estado: string) {
    return STATE_LABELS[estado] ?? estado;
  }

  stateChips = computed(() => {
    const counts = new Map<string, number>();
    for (const x of this.orders()) counts.set(x.estado, (counts.get(x.estado) ?? 0) + 1);
    return [...counts].map(([estado, count]) => ({ estado, count, label: this.stateLabel(estado) }));
  });

  visibleOrders = computed(() => {
    const term = this.search().trim().toLowerCase();
    const state = this.stateFilter();
    return this.orders().filter(
      x =>
        (!state || x.estado === state) &&
        (!term || [x.llanta, x.centro, x.proveedor].some(v => v?.toLowerCase().includes(term)))
    );
  });

  // Solo se actúa sobre lo seleccionado que se ve: un filtro no debe esconder llantas en el lote.
  selectedOrders = computed(() => this.visibleOrders().filter(x => this.selected().has(x.id)));
  allSelected = computed(() => this.visibleOrders().length > 0 && this.selectedOrders().length === this.visibleOrders().length);
  bulkApprove = computed(() => this.selectedOrders().filter(x => x.estado === 'PENDIENTE_APROBACION'));
  bulkProvider = computed(() => this.selectedOrders().filter(x => this.canAssignProvider(x)));
  bulkSend = computed(() => this.selectedOrders().filter(x => x.estado === 'APROBADA' && !x.montada));
  bulkReceive = computed(() => this.selectedOrders().filter(x => this.canReceive(x)));

  toggle(id: string) {
    const next = new Set(this.selected());
    if (!next.delete(id)) next.add(id);
    this.selected.set(next);
  }

  toggleAll() {
    this.selected.set(new Set(this.allSelected() ? [] : this.visibleOrders().map(x => x.id)));
  }

  canReceive(x: Order) {
    return x.estado === 'ENVIADA' || x.estado === 'RECIBIDA';
  }

  private async runBatch(orders: Order[], done: string, action: (x: Order) => Promise<unknown>) {
    this.saving.set(true);
    const failures: string[] = [];
    for (const x of orders) {
      try {
        await action(x);
      } catch (e: any) {
        failures.push(`${x.llanta}: ${e?.userMessage ?? 'no fue posible'}`);
      }
    }
    this.selected.set(new Set());
    const ok = orders.length - failures.length;
    this.message.set(`${ok} de ${orders.length} ${done}.` + (failures.length ? ` No se pudo: ${failures.join(' | ')}` : ''));
    try {
      await this.refresh();
    } finally {
      this.saving.set(false);
    }
  }

  private post(x: Order, action: string, body: object = {}) {
    return firstValueFrom(this.http.post(`/api/servicios-llanta/${x.id}/${action}`, body));
  }

  approveSelected() {
    return this.runBatch(this.bulkApprove(), 'aprobadas', x => this.post(x, 'aprobar'));
  }

  async rejectSelected() {
    const motivo = prompt('Motivo del rechazo (aplica a todas las seleccionadas):')?.trim();
    if (!motivo) return;
    await this.runBatch(this.bulkApprove(), 'rechazadas', x => this.post(x, 'rechazar', { motivo }));
  }

  shipments = signal<Shipment[]>([]);
  shipping = signal(false);
  shipCentre = signal('');
  shipIds = signal<ReadonlySet<string>>(new Set());
  shipment = { proveedorId: '', fecha: '', remision: '', transportador: '', observaciones: '', key: '' };

  private readyToShip = computed(() => this.orders().filter(x => x.estado === 'APROBADA' && x.elegible && !x.montada));
  shipTires = computed(() => this.readyToShip().filter(x => x.centroId === this.shipCentre()));
  shipCentres = computed(() => {
    const centres = new Map<string, { id: string; name: string; count: number }>();
    for (const x of this.readyToShip()) {
      const c = centres.get(x.centroId) ?? { id: x.centroId, name: x.centro, count: 0 };
      c.count++;
      centres.set(x.centroId, c);
    }
    return [...centres.values()];
  });

  openShipment(preselected: Order[] = []) {
    const centre = preselected[0]?.centroId ?? this.shipCentres()[0]?.id ?? '';
    this.selectCentre(centre);
    const chosen = preselected.filter(x => x.centroId === centre);
    if (chosen.length) this.shipIds.set(new Set(chosen.map(x => x.id)));
    const providers = new Set((chosen.length ? chosen : this.shipTires()).map(x => x.proveedorId));
    const now = new Date();
    this.shipment = {
      proveedorId: providers.size === 1 ? [...providers][0] ?? '' : '',
      fecha: new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10),
      remision: '',
      transportador: '',
      observaciones: '',
      key: crypto.randomUUID()
    };
    this.formError.set('');
    this.shipping.set(true);
  }

  selectCentre(id: string) {
    this.shipCentre.set(id);
    this.shipIds.set(new Set(this.shipTires().map(x => x.id)));
  }

  toggleShipTire(id: string) {
    const next = new Set(this.shipIds());
    if (!next.delete(id)) next.add(id);
    this.shipIds.set(next);
  }

  async saveShipment() {
    if (this.saving()) return;
    const s = this.shipment;
    const ordenIds = [...this.shipIds()];
    if (!ordenIds.length || !s.proveedorId || !s.fecha) {
      this.formError.set('Elige la reencauchadora, la fecha y al menos una llanta.');
      return;
    }
    this.saving.set(true);
    this.formError.set('');
    try {
      const created = await firstValueFrom(
        this.http.post<Shipment>('/api/servicios-llanta/reencauche/envios', {
          ordenIds,
          centroOrigenId: this.shipCentre(),
          proveedorId: s.proveedorId,
          fechaSalida: new Date(`${s.fecha}T12:00:00`).toISOString(),
          remision: s.remision.trim() || null,
          transportador: s.transportador.trim() || null,
          observaciones: s.observaciones.trim() || null,
          idempotencyKey: s.key
        })
      );
      this.shipping.set(false);
      this.selected.set(new Set());
      this.message.set(`Envío ${created.codigo} creado con ${ordenIds.length} llanta(s).`);
      await this.refresh();
    } catch (e: any) {
      if (this.shipping()) this.formError.set(e?.userMessage ?? 'No fue posible crear el envío.');
      else this.message.set('El envío se creó, pero no fue posible actualizar la lista.');
    } finally {
      this.saving.set(false);
    }
  }

  shipmentLabel(estado: string) {
    return estado === 'CERRADO' ? 'Recibido completo' : estado === 'RECEPCION_PARCIAL' ? 'Recibido en parte' : 'Enviado';
  }

  day(iso: string) {
    return new Date(iso).toLocaleDateString('es-CO');
  }

  pendingOf(shipment: Shipment) {
    const ids = new Set(shipment.items.map(i => i.ordenId));
    return this.orders().filter(x => ids.has(x.id) && this.canReceive(x));
  }

  shipmentRows(e: Shipment) {
    return e.items.map((i, n) => [
      String(n + 1),
      i.llanta,
      i.serial || '—',
      this.stateLabel(i.estado),
      i.fechaRecepcion ? this.day(i.fechaRecepcion) : '—'
    ]);
  }

  shipmentPdf(e: Shipment) {
    const doc = new jsPDF();
    const columns = [14, 24, 68, 118, 164];
    let y = 18;
    const line = (text: string, gap = 6) => {
      for (const part of doc.splitTextToSize(text, 180) as string[]) {
        if (y > 280) {
          doc.addPage();
          y = 18;
        }
        doc.text(part, 14, y);
        y += gap;
      }
    };
    const row = (cells: string[]) => {
      if (y > 280) {
        doc.addPage();
        y = 18;
        row(['#', 'Llanta', 'Serial', 'Estado', 'Recibida']);
      }
      cells.forEach((cell, n) => doc.text(cell, columns[n], y));
      y += 7;
    };

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    line(`ENVÍO A REENCAUCHE ${e.codigo}`, 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    line(`Centro de origen: ${e.centro}`);
    line(`Reencauchadora: ${e.proveedor}`);
    line(`Fecha de salida: ${this.day(e.fechaSalida)}`);
    line(`Remisión: ${e.remision || '—'}`);
    line(`Transportador: ${e.transportador || '—'}`);
    line(`Estado del envío: ${this.shipmentLabel(e.estado)}`);
    if (e.observaciones) line(`Observaciones: ${e.observaciones}`);
    y += 4;

    doc.setFont('helvetica', 'bold');
    row(['#', 'Llanta', 'Serial', 'Estado', 'Recibida']);
    doc.setFont('helvetica', 'normal');
    this.shipmentRows(e).forEach(row);

    y += 18;
    line('Entrega: ______________________________', 14);
    line('Transporta: ___________________________', 14);
    line('Recibe: _______________________________', 14);
    line(`Generado el ${new Date().toLocaleString('es-CO')}`);
    doc.save(`${e.codigo}.pdf`);
  }

  private async loadShipments() {
    if (!this.batch) return;
    this.shipments.set(await firstValueFrom(this.http.get<Shipment[]>('/api/servicios-llanta/reencauche/envios')));
  }

  receiving = signal<ReceiveRow[]>([]);
  answered = computed(() => this.receiving().filter(r => r.resultado));

  openReceive(orders: Order[]) {
    this.formError.set('');
    this.receiving.set(orders.map(order => ({ order, resultado: '' as ReceiveResult, motivo: '' })));
  }

  setRow(id: string, change: Partial<ReceiveRow>) {
    this.receiving.update(rows => rows.map(r => (r.order.id === id ? { ...r, ...change } : r)));
  }

  markAllOk() {
    this.receiving.update(rows => rows.map(r => ({ ...r, resultado: 'OK' as ReceiveResult })));
  }

  async saveReceive() {
    const rows = this.answered();
    if (!rows.length || this.saving()) return;
    if (rows.some(r => r.resultado === 'RECHAZADA' && !r.motivo.trim())) {
      this.formError.set('Escribe el motivo de cada llanta rechazada.');
      return;
    }
    const byId = new Map(rows.map(r => [r.order.id, r]));
    this.receiving.set([]);
    await this.runBatch(rows.map(r => r.order), 'recibidas', async x => {
      const row = byId.get(x.id)!;
      if (x.estado === 'ENVIADA') await this.post(x, 'recibir');
      await this.post(x, 'cerrar', { aceptada: row.resultado === 'OK', observaciones: row.motivo.trim() || null });
    });
  }

  assigning = signal<Order[] | null>(null);
  assignedProvider = signal('');

  canAssignProvider(x: Order) {
    return x.tipo !== 'DisposicionFinal' && ['OPCIONADA', 'PENDIENTE_APROBACION', 'APROBADA'].includes(x.estado);
  }

  openProvider(target: Order | Order[]) {
    const orders = Array.isArray(target) ? target : [target];
    this.formError.set('');
    this.assignedProvider.set(orders.length === 1 ? orders[0].proveedorId ?? '' : '');
    this.assigning.set(orders);
  }

  async saveProvider() {
    const orders = this.assigning();
    const proveedorId = this.assignedProvider();
    if (!orders || !proveedorId || this.saving()) return;
    const put = (x: Order) => firstValueFrom(this.http.put(`/api/servicios-llanta/${x.id}/proveedor`, { proveedorId }));

    if (orders.length > 1) {
      this.assigning.set(null);
      await this.runBatch(orders, 'con proveedor asignado', put);
      return;
    }

    this.saving.set(true);
    this.formError.set('');
    try {
      await put(orders[0]);
      this.assigning.set(null);
      this.message.set(`Proveedor guardado para la llanta ${orders[0].llanta}.`);
      await this.refresh();
    } catch (e: any) {
      if (this.assigning()) this.formError.set(e?.userMessage ?? 'No fue posible guardar el proveedor.');
      else this.message.set('El proveedor se guardó, pero no fue posible actualizar la lista.');
    } finally {
      this.saving.set(false);
    }
  }

  preventEnter(event: Event) {
    // Enter al buscar no debe guardar la orden.
    if ((event.target as HTMLElement).tagName === 'INPUT') event.preventDefault();
  }

  openModal() {
    this.formError.set('');
    this.modal.set(true);
  }

  private async loadTires() {
    this.tires.set(
      this.type === 'Reencauche'
        ? await firstValueFrom(this.http.get<any[]>('/api/servicios-llanta/reencauche/llantas'))
        : (await firstValueFrom(this.tiresApi.list(1, '', 'codigo'))).items
    );
    this.form.llantaId = this.tires()[0]?.id ?? '';
  }

  activeCount() {
    return this.orders().filter(
      x =>
        ![
          'CERRADA',
          'RECHAZADA',
          'NO_REPARABLE',
          'DISPOSICION_FINAL',
          'RETORNADA_INVENTARIO'
        ].includes(x.estado)
    ).length;
  }

  closedCount() {
    return this.orders().length - this.activeCount();
  }

  async ngOnInit() {
    try {
      const [orders, providers] = await Promise.all([
        firstValueFrom(
          this.http.get<Order[]>('/api/servicios-llanta', {
            params: { tipo: this.type }
          })
        ),
        firstValueFrom(
          this.http.get<Provider[]>('/api/servicios-llanta/proveedores')
        ),
        this.loadTires(),
        this.loadShipments()
      ]);

      this.orders.set(orders);
      this.providers.set(
        providers.filter(x => !x.tipo || x.tipo === this.type)
      );
    } catch {
      this.message.set('No fue posible cargar el flujo desde SQL Server.');
    }
  }

  async refresh() {
    const [orders] = await Promise.all([
      firstValueFrom(
        this.http.get<Order[]>('/api/servicios-llanta', {
          params: { tipo: this.type }
        })
      ),
      this.loadShipments()
    ]);
    this.orders.set(orders);
  }

  async create() {
    if (this.saving()) return;
    this.saving.set(true);
    this.formError.set('');
    try {
      const order = await firstValueFrom(
        this.http.post<Order>('/api/servicios-llanta', {
          tipo: this.type,
          llantaId: this.form.llantaId,
          proveedorId: this.form.proveedorId || null,
          banda: this.form.banda || null,
          observaciones: this.form.observaciones || null
        })
      );

      this.modal.set(false);
      this.form.observaciones = '';
      this.message.set(
        order?.estado === 'NO_ELEGIBLE'
          ? `La orden se guardó, pero quedó NO ELEGIBLE. ${order.criterio ?? ''}`
          : `Orden guardada para la llanta ${order?.llanta ?? ''}.`
      );
      await this.refresh();
      await this.loadTires();
    } catch (e: any) {
      // El error se muestra dentro del recuadro: el aviso de la página queda oculto detrás.
      if (this.modal()) this.formError.set(e?.userMessage ?? 'No fue posible crear la orden.');
      else this.message.set('La orden se guardó, pero no fue posible actualizar la lista.');
    } finally {
      this.saving.set(false);
    }
  }

  async evaluate(x: Order, reutilizable: boolean) {
    const observaciones = prompt(
      reutilizable
        ? 'Concepto técnico obligatorio: ¿por qué la llanta todavía puede utilizarse?'
        : 'Concepto técnico obligatorio: ¿por qué debe continuar a disposición final?'
    );

    if (observaciones === null) return;

    const concepto = observaciones.trim();

    if (!concepto || concepto.length > 1000) {
      this.message.set(
        'El concepto técnico es obligatorio y admite máximo 1000 caracteres.'
      );
      return;
    }

    try {
      await firstValueFrom(
        this.http.post(
          `/api/servicios-llanta/${x.id}/evaluar-disposicion`,
          {
            reutilizable,
            observaciones: concepto
          }
        )
      );

      this.message.set(
        reutilizable
          ? 'Evaluación registrada. La llanta regresó a inventario.'
          : 'Evaluación registrada. La orden continúa a aprobación de disposición final.'
      );

      await this.refresh();
    } catch (e: any) {
      this.message.set(
        e?.userMessage ?? 'No fue posible registrar la evaluación técnica.'
      );
    }
  }

  async approve(x: Order) {
    try {
      await firstValueFrom(
        this.http.post(`/api/servicios-llanta/${x.id}/aprobar`, {})
      );
      await this.refresh();
    } catch (e: any) {
      this.message.set(e?.userMessage ?? 'No fue posible aprobar la orden.');
    }
  }

  async send(x: Order) {
    try {
      await firstValueFrom(
        this.http.post(`/api/servicios-llanta/${x.id}/enviar`, {})
      );
      await this.refresh();
    } catch (e: any) {
      this.message.set(e?.userMessage ?? 'No fue posible enviar la llanta.');
    }
  }

  async receive(x: Order) {
    try {
      await firstValueFrom(
        this.http.post(`/api/servicios-llanta/${x.id}/recibir`, {})
      );
      await this.refresh();
    } catch (e: any) {
      this.message.set(
        e?.userMessage ?? 'No fue posible registrar la recepción.'
      );
    }
  }

  async close(x: Order, accepted: boolean) {
    const observaciones =
      prompt(
        accepted ? 'Observación de cierre:' : 'Motivo del rechazo:'
      ) ?? '';

    try {
      await firstValueFrom(
        this.http.post(`/api/servicios-llanta/${x.id}/cerrar`, {
          aceptada: accepted,
          observaciones
        })
      );

      await this.refresh();
    } catch (e: any) {
      this.message.set(e?.userMessage ?? 'No fue posible cerrar la orden.');
    }
  }

  async upload(x: Order, event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];

    if (!file) return;

    const body = new FormData();
    body.append('archivo', file, file.name);

    try {
      await firstValueFrom(
        this.http.post(`/api/servicios-llanta/${x.id}/evidencias`, body)
      );
      await this.refresh();
    } catch (e: any) {
      this.message.set(
        e?.userMessage ?? 'No fue posible adjuntar la evidencia.'
      );
    }

    input.value = '';
  }

  act(x: Order) {
    const doc = new jsPDF();

    doc.setFont('helvetica', 'bold');
    doc.text('ACTA DE DISPOSICIÓN FINAL DE LLANTA', 20, 20);

    doc.setFont('helvetica', 'normal');
    doc.text(`Llanta: ${x.llanta}`, 20, 38);
    doc.text(`Centro de origen: ${x.centro}`, 20, 48);
    doc.text(`Empresa receptora: ${x.proveedor ?? '—'}`, 20, 58);
    doc.text(`Motivo: ${x.motivo}`, 20, 68);
    doc.text(`Fecha: ${new Date().toLocaleDateString('es-CO')}`, 20, 78);

    doc.text(
      'Responsable entrega: ______________________________',
      20,
      105
    );
    doc.text(
      'Responsable recibe: _______________________________',
      20,
      120
    );

    doc.save(`acta-disposicion-${x.llanta}.pdf`);
  }
}
