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

  <section class="workflow-panel">
    <div class="workflow-toolbar">
      <div>
        <p>CONTROL OPERATIVO</p>
        <h2>Órdenes de {{ title().toLowerCase() }}</h2>
      </div>
      <span>{{ orders().length }} resultados</span>
    </div>

    <div class="table">
      <table>
        <thead>
          <tr>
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
          @for (x of orders(); track x.id) {
            <tr>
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
                {{ x.estado }}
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
                  <button (click)="send(x)">Enviar</button>
                }

                @if (
                  x.tipo !== 'DisposicionFinal' &&
                  x.fechaEnvio &&
                  !x.fechaRecepcion &&
                  ['ENVIADA', 'EN_TRANSITO_R1', 'PENDIENTE_DISPOSICION'].includes(x.estado)
                ) {
                  <button (click)="receive(x)">Recibir</button>
                }

                @if (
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
              <td colspan="7">
                <span aria-hidden="true">◇</span>
                <b>No hay órdenes reales en este flujo</b>
                <small>Cuando registres una orden, aparecerá aquí con su trazabilidad.</small>
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  </section>

  @if (assigning(); as order) {
    <div class="overlay new-order-overlay">
      <form (ngSubmit)="saveProvider()" (keydown.enter)="preventEnter($event)">
        <header>
          <div>
            <h2>Proveedor de la orden</h2>
            <p>Llanta {{ order.llanta }} · {{ order.centro }}</p>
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
  styleUrls: ['./service-workflow-page.scss', './new-order-modal.scss']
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
      label: [t.serial, t.codigo, t.centro, t.estado].filter(Boolean).join(' · ')
    }))
  );

  providerOptions = computed(() => this.providers().map(p => ({ value: p.id, label: p.nombre })));

  selectProvider(id: string) {
    this.form.proveedorId = id;
    this.onProveedorChange();
  }

  assigning = signal<Order | null>(null);
  assignedProvider = signal('');

  canAssignProvider(x: Order) {
    return x.tipo !== 'DisposicionFinal' && ['OPCIONADA', 'PENDIENTE_APROBACION', 'APROBADA'].includes(x.estado);
  }

  openProvider(x: Order) {
    this.formError.set('');
    this.assignedProvider.set(x.proveedorId ?? '');
    this.assigning.set(x);
  }

  async saveProvider() {
    const order = this.assigning();
    if (!order || !this.assignedProvider() || this.saving()) return;
    this.saving.set(true);
    this.formError.set('');
    try {
      await firstValueFrom(
        this.http.put(`/api/servicios-llanta/${order.id}/proveedor`, { proveedorId: this.assignedProvider() })
      );
      this.assigning.set(null);
      this.message.set(`Proveedor guardado para la llanta ${order.llanta}.`);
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
        this.loadTires()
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
    this.orders.set(
      await firstValueFrom(
        this.http.get<Order[]>('/api/servicios-llanta', {
          params: { tipo: this.type }
        })
      )
    );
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
