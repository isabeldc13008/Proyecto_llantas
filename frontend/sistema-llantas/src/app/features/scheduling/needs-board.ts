import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ScheduleNeed } from './scheduling-api';
import { originLabel } from './work-types';

export interface PositionGroup {
  key: string;
  posicion: string;
  llanta: string;
  needs: ScheduleNeed[];
}
export interface VehicleGroup {
  key: string;
  vehiculo: string;
  centro: string;
  alta: number;
  puedeProgramar: boolean;
  positions: PositionGroup[];
}

/** Junta las necesidades por vehículo y, dentro, una sola fila por posición. */
export function groupNeeds(needs: ScheduleNeed[]): VehicleGroup[] {
  const vehicles = new Map<string, VehicleGroup>();
  for (const n of needs) {
    const key = n.vehiculoId ?? n.id;
    let v = vehicles.get(key);
    if (!v) {
      v = {
        key,
        vehiculo: n.vehiculo,
        centro: n.centro,
        alta: 0,
        puedeProgramar: n.puedeProgramar !== false,
        positions: [],
      };
      vehicles.set(key, v);
    }
    const positionKey = key + '|' + (n.posicionId ?? n.id);
    let p = v.positions.find((x) => x.key === positionKey);
    if (!p) {
      p = { key: positionKey, posicion: n.posicion ?? '—', llanta: n.llanta ?? '—', needs: [] };
      v.positions.push(p);
    }
    p.needs.push(n);
  }
  for (const v of vehicles.values()) {
    v.positions.sort((a, b) => a.posicion.localeCompare(b.posicion, 'es', { numeric: true }));
    v.alta = v.positions.filter((p) => p.needs.some((n) => n.prioridad === 'Alta')).length;
  }
  return [...vehicles.values()].sort((a, b) => b.positions.length - a.positions.length);
}

@Component({
  selector: 'app-needs-board',
  imports: [CommonModule, FormsModule],
  template: `
    <p class="hint">{{ groups.length }} vehículos con trabajo sin programar</p>
    @for (v of groups; track v.key) {
      <article class="vehicle">
        <button type="button" class="head" [attr.aria-expanded]="open === v.key" (click)="toggle(v)">
          <b>{{ v.vehiculo }}</b>
          <span>{{ v.centro }}</span>
          <span>{{ v.positions.length }} {{ v.positions.length === 1 ? 'posición' : 'posiciones' }}</span>
          @if (v.alta) {
            <em>{{ v.alta }} en prioridad alta</em>
          }
          <i>{{ open === v.key ? '▲' : '▼' }}</i>
        </button>
        @if (open === v.key) {
          <table>
            <thead>
              <tr>
                <th>
                  <input type="checkbox" aria-label="Marcar todas" [checked]="allSelected(v)" (change)="selectAll(v)" />
                </th>
                <th>Posición</th>
                <th>Llanta</th>
                <th>Qué pasa</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (p of v.positions; track p.key) {
                <tr>
                  <td>
                    <input type="checkbox" [attr.aria-label]="'Marcar ' + p.posicion" [checked]="selected.has(p.key)" (change)="select(p)" />
                  </td>
                  <td data-label="Posición">{{ p.posicion }}</td>
                  <td data-label="Llanta">{{ p.llanta }}</td>
                  <td data-label="Qué pasa">
                    @for (n of p.needs; track n.id) {
                      <div>{{ originLabel(n.origen) }}: {{ n.motivo }}</div>
                    }
                  </td>
                  <td>
                    @if (canManage && v.puedeProgramar) {
                      <button type="button" class="link" (click)="other.emit(p.needs[0])">Otro trabajo</button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
          @if (!v.puedeProgramar) {
            <p class="hint">Lo programa {{ v.centro }}.</p>
          } @else if (canManage) {
            <div class="actions">
              <button type="button" class="primary" [disabled]="!chosen(v).length" (click)="program.emit(chosenNeeds(v))">
                Programar cambio ({{ chosen(v).length }})
              </button>
              <button type="button" [disabled]="!discardable(v).length" (click)="discarding = true">
                Descartar ({{ discardable(v).length }})
              </button>
            </div>
            @if (discarding) {
              <div class="discard">
                <label>Motivo para descartar
                  <textarea [(ngModel)]="reason" rows="2" maxlength="500"></textarea>
                </label>
                <p class="hint">Solo se descartan las alertas. Inconsistencias y desmontajes de reencauche se quedan.</p>
                <button type="button" class="primary" [disabled]="!reason.trim() || busy" (click)="confirm(v)">Confirmar descarte</button>
                <button type="button" [disabled]="busy" (click)="discarding = false">Cancelar</button>
              </div>
            }
          }
        }
      </article>
    } @empty {
      <p class="empty">No hay necesidades sin programar.</p>
    }
  `,
  styles: `
    .vehicle { background: #fff; border: 1px solid #dce6ea; border-radius: 10px; margin-bottom: 0.5rem; overflow: hidden; }
    .head { display: flex; flex-wrap: wrap; gap: 0.9rem; align-items: center; width: 100%; padding: 0.7rem 0.9rem; background: none; border: 0; text-align: left; font-size: 0.8rem; cursor: pointer; }
    .head em { color: #b42318; font-style: normal; font-weight: 700; }
    .head i { margin-left: auto; font-style: normal; color: #5d7078; }
    table { width: 100%; border-collapse: collapse; font-size: 0.75rem; }
    th, td { text-align: left; padding: 0.45rem 0.9rem; border-top: 1px solid #edf1f3; vertical-align: top; }
    .actions, .discard { display: flex; flex-wrap: wrap; gap: 0.5rem; padding: 0.7rem 0.9rem; border-top: 1px solid #edf1f3; }
    .discard label { flex: 1 1 100%; }
    .discard textarea { display: block; width: 100%; }
    .hint { color: #5d7078; font-size: 0.75rem; margin: 0.4rem 0.9rem; }
    .link { background: none; border: 0; color: var(--edinsa-blue); cursor: pointer; white-space: nowrap; }
    @media (max-width: 760px) {
      thead { display: none; }
      tr, td { display: block; }
      td { border-top: 0; padding: 0.2rem 0.9rem; }
      td[data-label]::before { content: attr(data-label) ': '; font-weight: 700; color: #5d7078; }
    }
  `,
})
export class NeedsBoard {
  groups: VehicleGroup[] = [];
  @Input() set needs(value: ScheduleNeed[]) {
    this.groups = groupNeeds(value);
  }
  @Input() canManage = false;
  @Input() busy = false;
  @Output() program = new EventEmitter<ScheduleNeed[]>();
  @Output() other = new EventEmitter<ScheduleNeed>();
  @Output() discard = new EventEmitter<{ ids: string[]; motivo: string }>();
  readonly originLabel = originLabel;
  open = '';
  selected = new Set<string>();
  discarding = false;
  reason = '';

  toggle(v: VehicleGroup) {
    this.open = this.open === v.key ? '' : v.key;
    this.selected.clear();
    this.discarding = false;
    this.reason = '';
  }
  select(p: PositionGroup) {
    if (!this.selected.delete(p.key)) this.selected.add(p.key);
  }
  allSelected(v: VehicleGroup) {
    return v.positions.every((p) => this.selected.has(p.key));
  }
  selectAll(v: VehicleGroup) {
    const all = this.allSelected(v);
    for (const p of v.positions) all ? this.selected.delete(p.key) : this.selected.add(p.key);
  }
  chosen(v: VehicleGroup) {
    return v.positions.filter((p) => this.selected.has(p.key));
  }
  chosenNeeds(v: VehicleGroup) {
    return this.chosen(v).flatMap((p) => p.needs);
  }
  discardable(v: VehicleGroup) {
    return this.chosenNeeds(v).filter((n) => n.origen === 'ALERTA');
  }
  confirm(v: VehicleGroup) {
    this.discard.emit({ ids: this.discardable(v).map((n) => n.id), motivo: this.reason.trim() });
    this.selected.clear();
    this.discarding = false;
    this.reason = '';
  }
}
