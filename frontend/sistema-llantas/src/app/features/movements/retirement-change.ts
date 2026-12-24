import { Component, Input, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { CatalogsApi } from '../../core/services/catalogs-api';
import { VehicleDetail } from '../vehicles/vehicles-api';
import { retirementLabel } from './mount-assignment';

export interface RetirementDestination {
  tipo: string;
  posicionId: string | null;
  centroId: string | null;
}
/** Cambio que hace el técnico al ejecutar; sin `tipo` se respeta el destino aprobado. */
export interface RetirementChange {
  tipo: string;
  posicionId: string | null;
  centroId: string | null;
  motivo: string;
}
export const emptyRetirementChange = (): RetirementChange => ({
  tipo: '',
  posicionId: null,
  centroId: null,
  motivo: '',
});
function chosen(
  approved: RetirementDestination,
  c?: RetirementChange,
): RetirementDestination | null {
  if (!c?.tipo) return null;
  const next = {
    tipo: c.tipo,
    posicionId: c.tipo === 'Posicion' ? c.posicionId : null,
    centroId: c.tipo === 'Traslado' ? c.centroId : null,
  };
  return next.tipo === approved.tipo &&
    next.posicionId === approved.posicionId &&
    next.centroId === approved.centroId
    ? null
    : next;
}
export function retirementBlock(approved: RetirementDestination, c?: RetirementChange): string {
  const next = chosen(approved, c);
  if (!next) return '';
  if (next.tipo === 'Posicion' && !next.posicionId)
    return 'Selecciona la nueva posición de la llanta retirada.';
  if (next.tipo === 'Traslado' && !next.centroId)
    return 'Selecciona el nuevo centro de la llanta retirada.';
  return c!.motivo.trim() ? '' : 'Indica el motivo del cambio de destino de la llanta retirada.';
}
/** Campos adicionales de la posición ejecutada; vacío cuando el destino no cambia. */
export function retirementPayload(approved: RetirementDestination, c?: RetirementChange) {
  const next = chosen(approved, c);
  return next ? { destino: next, motivoDestino: c!.motivo.trim() } : {};
}
/** Texto del cambio de destino registrado en el historial de la solicitud. */
export function executionChange(
  historialJson?: string | null,
): { detalle: string; usuario: string; fecha: string } | null {
  try {
    const h = (JSON.parse(historialJson || '[]') as any[])
      .filter((x) => x.Accion === 'CAMBIO_DESTINO_EJECUCION')
      .pop();
    return h ? { detalle: h.Detalle, usuario: h.Usuario, fecha: h.Fecha } : null;
  } catch {
    return null;
  }
}

@Component({
  selector: 'app-retirement-change',
  imports: [FormsModule],
  template: `
    <label
      >Destino al ejecutar<select
        [disabled]="disabled"
        [ngModel]="change.tipo || approved.tipo"
        (ngModelChange)="select($event)"
      >
        @for (t of types; track t) {
          <option [value]="t">{{ label(t) }}{{ t === approved.tipo ? ' (aprobado)' : '' }}</option>
        }
      </select></label
    >
    @if (effective() === 'Posicion') {
      <label
        >Posición destino<select
          [disabled]="disabled"
          [ngModel]="change.tipo ? change.posicionId : approved.posicionId"
          (ngModelChange)="pick($event, null)"
        >
          <option [ngValue]="null">Seleccionar</option>
          @for (p of positions(); track p.id) {
            <option [value]="p.id">{{ p.codigo }}</option>
          }
        </select></label
      >
    }
    @if (effective() === 'Traslado') {
      <label
        >Centro destino<select
          [disabled]="disabled"
          [ngModel]="change.tipo ? change.centroId : approved.centroId"
          (ngModelChange)="pick(null, $event)"
        >
          <option [ngValue]="null">Seleccionar</option>
          @for (c of centers(); track c.id) {
            <option [value]="c.id">{{ c.nombre }}</option>
          }
        </select></label
      >
    }
    @if (changed()) {
      <label
        >Motivo del cambio de destino<textarea
          [disabled]="disabled"
          [(ngModel)]="change.motivo"
          maxlength="200"
          rows="2"
          required
        ></textarea>
      </label>
    }
    @if (error()) {
      <p role="alert">{{ error() }}</p>
    }
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      label {
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
        margin: 0.5rem 0;
      }
      select,
      textarea {
        min-width: 0;
        max-width: 100%;
        padding: 0.5rem;
      }
    `,
  ],
})
export class RetirementChangeEditor implements OnInit {
  @Input({ required: true }) approved!: RetirementDestination;
  @Input({ required: true }) change!: RetirementChange;
  @Input() vehicleId = '';
  @Input() disabled = false;
  private http = inject(HttpClient);
  private catalogs = inject(CatalogsApi);
  readonly types = [
    'Inventario',
    'Reparacion',
    'Reencauche',
    'Posicion',
    'Traslado',
    'Disposicion',
  ];
  readonly label = retirementLabel;
  positions = signal<{ id: string; codigo: string }[]>([]);
  centers = signal<{ id: string; nombre: string }[]>([]);
  error = signal('');
  ngOnInit() {
    void this.load(this.effective());
  }
  effective() {
    return this.change.tipo || this.approved.tipo;
  }
  /** Permite elegir otra posición u otro centro aunque el tipo de destino sea el aprobado. */
  pick(posicionId: string | null, centroId: string | null) {
    Object.assign(this.change, { tipo: this.effective(), posicionId, centroId });
  }
  changed() {
    return !!chosen(this.approved, this.change);
  }
  select(tipo: string) {
    Object.assign(this.change, {
      tipo: tipo === this.approved.tipo ? '' : tipo,
      posicionId: null,
      centroId: null,
    });
    if (!this.change.tipo) this.change.motivo = '';
    void this.load(tipo);
  }
  private async load(tipo: string) {
    this.error.set('');
    try {
      if (tipo === 'Posicion') {
        const v = await firstValueFrom(
          this.http.get<VehicleDetail>('/api/operaciones/vehiculos/' + this.vehicleId),
        );
        this.positions.set(v.ejes.flatMap((e) => e.posiciones).filter((p) => !p.llantaId));
      } else if (tipo === 'Traslado')
        this.centers.set(await firstValueFrom(this.catalogs.all('centros', true)));
    } catch (e: any) {
      this.error.set(e?.userMessage ?? 'No se pudieron cargar las opciones de destino.');
    }
  }
}
