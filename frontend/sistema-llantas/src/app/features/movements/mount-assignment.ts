import { RouterLink } from '@angular/router';

import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, Input, Output, EventEmitter, OnChanges, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { VehicleDetail, VehiclePosition } from '../vehicles/vehicles-api';
import { DiagramAxle, VehicleAxleDiagram } from '../../shared/vehicle-axle-diagram';
export interface MountAssignment {
  posicionId: string;
  llantaId: string;
  llantaActualId: string | null;
  codigo?: string | null;
  serial?: string | null;
  marcaReferencia?: string | null;
  dimension?: string | null;
  destinoRetirada?: string | null;
  posicionRetiradaId?: string | null;
  centroRetiradaId?: string | null;
  solicitudId?: string;
  rowVersion?: string;
  estado?: string;
  cambioDestino?: string | null;
}
const RETIREMENT_LABELS: Record<string, string> = {
  Inventario: 'Inventario',
  Reparacion: 'Reparación',
  Reencauche: 'Reencauche',
  Posicion: 'Otra posición',
  Traslado: 'Traslado',
  Disposicion: 'Disposición final (opcionada)',
};
export function retirementLabel(tipo?: string | null) {
  return tipo ? (RETIREMENT_LABELS[tipo] ?? tipo) : 'Sin definir';
}
export interface AvailableTire {
  id: string;
  codigo: string;
  serial: string;
  marca: string;
  referencia: string;
  dimension: string;
  estado: string;
  centro: string;
}
@Component({
  selector: 'app-mount-assignment',
  imports: [RouterLink, CommonModule, FormsModule, VehicleAxleDiagram],
  template: `
    <section
      [class.table-layout]="tableLayout"
      class="assignment-layout"
      aria-label="Asignación de llantas por posición"
    >
      <div>
        <app-vehicle-axle-diagram
          [axles]="axles()"
          [vehicleType]="vehicle?.tipo ?? 'Vehículo'"
          [selectedId]="selectedId"
          (positionSelected)="selectForReview('' + $event.id)"
        />
        <p>Selecciona una posición para ver la llanta actual y su reemplazo.</p>
        @if (!tableLayout) {
          <div class="position-list">
            @for (p of positions(); track p.id) {
              <button
                type="button"
                [class.selected]="selectedId === p.id"
                (click)="selectedId = p.id"
              >
                <b>{{ p.codigo }}</b> {{ p.llantaSerial || p.llantaCodigo || 'Libre' }} →
                {{
                  assigned(p.id)
                    ? assigned(p.id)!.serial || assigned(p.id)!.codigo || assigned(p.id)!.llantaId
                    : 'Mantener'
                }}
              </button>
            }
          </div>
        }
      </div>
      <div class="assignment-side">
        @if (tableLayout) {
          <div class="positions-table">
            <table>
              <thead>
                <tr>
                  <th>Posición</th>
                  <th>Llanta saliente / actual</th>
                  <th>Llanta entrante</th>
                  @if (destinations) {
                    <th>Destino de la retirada</th>
                  }
                  <th>Estado</th>
                  <th>Acción</th>
                </tr>
              </thead>
              <tbody>
                @for (p of positions(); track p.id) {
                  <tr [class.selected]="selectedId === p.id" [class.intervened]="!!assigned(p.id)">
                    <td>{{ p.codigo }}</td>
                    <td>
                      {{ p.llantaSerial || p.llantaCodigo || 'Sin llanta'
                      }}<span class="tire-detail">{{
                        tireDetail(p.llantaSerial, p.llantaCodigo, p.marcaReferencia, p.dimension)
                      }}</span>
                      @if (assigned(p.id)) {
                        <small>Posición intervenida</small>
                      }
                    </td>
                    <td>
                      {{
                        assigned(p.id)?.serial ||
                          assigned(p.id)?.codigo ||
                          assigned(p.id)?.llantaId ||
                          'Sin cambio'
                      }}
                      @if (assigned(p.id); as a) {
                        <span class="tire-detail">{{
                          tireDetail(a.serial, a.codigo, a.marcaReferencia, a.dimension)
                        }}</span>
                      }
                    </td>
                    @if (destinations) {
                      <td>{{ retirement(p.id) }}</td>
                    }
                    <td>
                      {{
                        assigned(p.id)?.estado ??
                          p.estadoLlanta ??
                          (p.llantaId ? 'Instalada' : 'Libre')
                      }}
                    </td>
                    <td>
                      <button
                        type="button"
                        [attr.aria-pressed]="selectedId === p.id"
                        (click)="selectForReview(p.id)"
                      >
                        {{ readonly ? 'Consultar' : assigned(p.id) ? 'Revisar' : 'Asignar' }}
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        @if (!tableLayout || detailsOpen) {
          <div class="assignment-panel">
            @if (tableLayout) {
              <button class="close-review" type="button" (click)="detailsOpen = false">
                Cerrar detalle de posición
              </button>
            }
            @if (position(); as p) {
              <h3>{{ p.codigo }} · {{ p.lado }} {{ p.ubicacion }}</h3>
              @if (allowProposal && !readonly && p.llantaId) {
                <a
                  class="secondary"
                  routerLink="/disposicion-final"
                  [queryParams]="{
                    proponerLlanta: p.llantaId,
                    posicionId: p.id,
                    codigo: p.llantaCodigo,
                  }"
                  >Proponer disposición de la llanta actual</a
                >
              }
              <article class="current">
                <small>ACTUALMENTE INSTALADA</small
                ><b>{{ p.llantaSerial || p.llantaCodigo || 'Posición libre' }}</b
                ><span>{{ p.llantaSerial ? '' : 'Sin serial' }}</span
                ><span>{{ p.marcaReferencia ?? '—' }}</span
                ><span
                  >{{ p.estadoLlanta ?? 'Sin llanta' }} ·
                  {{
                    p.kilometrajeLlanta === null
                      ? 'Sin kilometraje'
                      : (p.kilometrajeLlanta | number) + ' km'
                  }}</span
                >
              </article>
              <div class="arrow" aria-hidden="true">↓</div>
              @if (assigned(p.id); as a) {
                <article class="assigned">
                  <small>LLANTA ASIGNADA</small><b>{{ a.serial || a.codigo || a.llantaId }}</b><span>{{ a.marcaReferencia }} · {{ a.dimension }}</span>
                  @if (!readonly) {
                    <button type="button" (click)="keep(p.id)">Mantener posición sin cambio</button>
                  }
                </article>
                @if (destinations && a.llantaActualId) {
                  <section class="retirement-box" aria-label="Llanta retirada">
                    <small>LLANTA RETIRADA</small><b>{{ p.llantaSerial || p.llantaCodigo }}</b
                    ><label
                      >Destino de la retirada<select
                        [disabled]="readonly"
                        [ngModel]="a.destinoRetirada ?? ''"
                        (ngModelChange)="destination(p.id, $event)"
                      >
                        <option value="">Seleccionar destino</option>
                        <option value="Inventario">Inventario</option>
                        <option value="Reparacion">Reparación (propuesta)</option>
                        <option value="Reencauche">
                          {{
                            initialDestination === 'Reencauche' && a.posicionId === initialPosition
                              ? 'Reencauche (ya aprobado)'
                              : 'Reencauche (evaluación y aprobación)'
                          }}
                        </option>
                        <option value="Disposicion">
                          {{
                            initialDestination === 'Disposicion' && a.posicionId === initialPosition
                              ? 'Disposición final (ya aprobada)'
                              : 'Disposición final (opcionar para evaluación)'
                          }}
                        </option>
                        <option value="Posicion">Otra posición libre</option>
                        @if (allowTransfer || a.destinoRetirada === 'Traslado') {
                          <option value="Traslado">Traslado (autorización y recepción)</option>
                        }
                      </select></label
                    >
                    @if (a.destinoRetirada === 'Posicion') {
                      <label
                        >Posición destino<select
                          [disabled]="readonly"
                          [(ngModel)]="a.posicionRetiradaId"
                        >
                          <option [ngValue]="null">Seleccionar</option>
                          @for (target of positions(); track target.id) {
                            @if (!target.llantaId && !assigned(target.id)) {
                              <option [value]="target.id">{{ target.codigo }}</option>
                            }
                          }
                        </select></label
                      >
                    }
                    @if (a.destinoRetirada === 'Traslado') {
                      <label
                        >Centro destino<select
                          [disabled]="readonly"
                          [(ngModel)]="a.centroRetiradaId"
                        >
                          <option [ngValue]="null">Seleccionar</option>
                          @for (c of centers; track c.id) {
                            <option [value]="c.id">{{ c.nombre }}</option>
                          }
                        </select></label
                      >
                    }
                  </section>
                }
              } @else {
                <p class="unchanged">
                  Mantener {{ p.llantaSerial || p.llantaCodigo || 'posición libre' }}
                </p>
              }
              @if (!readonly) {
                <label
                  >Buscar llanta disponible<input
                    [(ngModel)]="search"
                    [ngModelOptions]="{ standalone: true }"
                    placeholder="Código, serial, marca, referencia o dimensión"
                    (keyup.enter)="find()" /></label
                ><button type="button" (click)="find()" [disabled]="loading()">
                  Buscar disponibles</button
                ><small
                  >Hasta 50 resultados del centro. Las llantas comprometidas no se ofrecen.</small
                >
                <div class="tire-results">
                  @for (t of options(); track t.id) {
                    <button type="button" (click)="choose(p, t)">
                      <b>{{ t.serial || t.codigo }}</b
                      ><span>{{ t.serial ? '' : 'Sin serial' }}</span
                      ><span>{{ t.marca }} · {{ t.referencia }} · {{ t.dimension }}</span
                      ><small>Disponible · {{ t.centro }}</small>
                    </button>
                  } @empty {
                    <p>
                      {{ loading() ? 'Consultando…' : 'No hay disponibles para esta búsqueda.' }}
                    </p>
                  }
                </div>
              }
            } @else {
              <p>Selecciona una posición del vehículo.</p>
            }
            @if (error()) {
              <p role="alert" class="warning">{{ error() }}</p>
            }
          </div>
        }
      </div>
    </section>
    @if (showSummary) {
      <p class="assignment-summary" role="status">
        {{ removed() }} llantas serán desmontadas · {{ value.length }} serán montadas ·
        {{ positions().length - value.length }} posiciones permanecerán iguales.
        {{
          destinations
            ? 'Cada retirada conserva su destino y los controles del proceso especializado.'
            : 'Las retiradas regresan a inventario.'
        }}
      </p>
    }
  `,
  styleUrl: './mount-assignment.scss',
})
export class MountAssignmentEditor implements OnChanges {
  @Input() showSummary = true;
  @Input() allowTransfer = true;
  @Input() tableLayout = false;
  @Input() destinations = false;
  @Input() centers: { id: string; nombre: string }[] = [];
  @Input() allowProposal = false;
  private http = inject(HttpClient);
  @Input() vehicle: VehicleDetail | null = null;
  @Input() value: MountAssignment[] = [];
  @Input() readonly = false;
  @Input() individual = false;
  /** Posición que se muestra primero al cargar el vehículo. */
  @Input() initialPosition = '';
  /** Destino ya decidido para la llanta que sale de esa posición (reencauche aprobado). */
  @Input() initialDestination = '';
  @Output() valueChange = new EventEmitter<MountAssignment[]>();
  @Input() reloadKey = 0;
  private lastReload = 0;
  detailsOpen = false;
  selectForReview(id: string) {
    this.selectedId = id;
    this.detailsOpen = true;
  }
  selectedId = '';
  search = '';
  available = signal<AvailableTire[]>([]);
  error = signal('');
  loading = signal(false);
  private version = 0;
  private lastVehicle = '';
  ngOnChanges() {
    const id = this.vehicle?.id ?? '';
    if (id !== this.lastVehicle) {
      this.lastVehicle = id;
      this.detailsOpen = false;
      this.selectedId = this.initialPosition || (this.positions()[0]?.id ?? '');
      this.available.set([]);
      this.search = '';
      ++this.version;
      this.lastReload = this.reloadKey;
      if (id && !this.readonly) void this.find();
    } else if (this.reloadKey !== this.lastReload && !this.readonly) {
      this.lastReload = this.reloadKey;
      void this.find();
    }
  }
  positions() {
    return this.vehicle?.ejes.flatMap((e) => e.posiciones) ?? [];
  }
  position() {
    return this.positions().find((p) => p.id === this.selectedId);
  }
  assigned(id: string) {
    return this.value.find((v) => v.posicionId === id);
  }
  retirement(id: string) {
    const a = this.assigned(id);
    if (!a?.llantaActualId) return '—';
    const extra =
      a.destinoRetirada === 'Posicion'
        ? this.positions().find((p) => p.id === a.posicionRetiradaId)?.codigo
        : a.destinoRetirada === 'Traslado'
          ? this.centers.find((c) => c.id === a.centroRetiradaId)?.nombre
          : '';
    return retirementLabel(a.destinoRetirada) + (extra ? ' · ' + extra : '');
  }
  tireDetail(
    serial?: string | null,
    codigo?: string | null,
    marca?: string | null,
    dimension?: string | null,
  ) {
    return [marca, dimension]
      .filter(Boolean)
      .join(' · ');
  }
  removed() {
    return this.value.filter((v) => v.llantaActualId).length;
  }
  axles(): DiagramAxle[] {
    return (
      this.vehicle?.ejes.map((e) => ({
        id: e.id,
        name: e.nombre,
        type: e.tipoEje,
        positions: e.posiciones.map((p) => ({
          id: p.id,
          code: p.codigo,
          side: p.lado + ' ' + p.ubicacion,
          tire: p.llantaSerial || p.llantaCodigo || 'LIBRE',
          state: p.llantaId ? 'normal' : 'empty',
        })),
      })) ?? []
    );
  }
  options() {
    return this.available().filter((t) => !this.value.some((v) => v.llantaId === t.id));
  }
  async find() {
    if (!this.vehicle || this.readonly) return;
    const version = ++this.version;
    this.loading.set(true);
    this.error.set('');
    try {
      const rows = await firstValueFrom(
        this.http.get<AvailableTire[]>('/api/operaciones/llantas-disponibles', {
          params: { vehiculoId: this.vehicle.id, buscar: this.search },
        }),
      );
      if (version === this.version) this.available.set(rows);
    } catch (e: any) {
      if (version === this.version) {
        this.available.set([]);
        this.error.set(e?.userMessage ?? 'No se pudieron consultar las llantas.');
      }
    } finally {
      if (version === this.version) this.loading.set(false);
    }
  }
  choose(p: VehiclePosition, t: AvailableTire) {
    if (this.readonly || this.value.some((v) => v.llantaId === t.id)) return;
    const row: MountAssignment = {
      posicionId: p.id,
      llantaId: t.id,
      llantaActualId: p.llantaId,
      codigo: t.codigo,
      serial: t.serial,
      marcaReferencia: t.marca + ' · ' + t.referencia,
      dimension: t.dimension,
      ...(this.destinations
        ? {
            destinoRetirada: !p.llantaId
              ? 'Inventario'
              : p.id === this.initialPosition
                ? this.initialDestination
                : '',
          }
        : {}),
    };
    this.value = this.individual
      ? [row]
      : [...this.value.filter((v) => v.posicionId !== p.id), row];
    this.valueChange.emit(this.value);
  }
  destination(id: string, tipo: string) {
    this.value = this.value.map((x) =>
      x.posicionId === id
        ? { ...x, destinoRetirada: tipo, posicionRetiradaId: null, centroRetiradaId: null }
        : x,
    );
    this.valueChange.emit(this.value);
  }
  keep(id: string) {
    if (this.readonly) return;
    this.value = this.value.filter((v) => v.posicionId !== id);
    this.valueChange.emit(this.value);
  }
}
