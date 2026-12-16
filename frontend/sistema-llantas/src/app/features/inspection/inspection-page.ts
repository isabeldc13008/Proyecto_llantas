import {
  PositionStatus,
  validInspectionReading,
  inspectionVisualStatus,
  inspectionStatusText,
} from './inspection-status';
import { MaintenanceReturn, mountMatches } from '../analytics/maintenance-context';
import { HttpClient } from '@angular/common/http';
import {
  Component,
  OnInit,
  OnDestroy,
  computed,
  inject,
  signal,
  ViewChild,
  ElementRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { SingleSelectFilter } from '../../shared/single-select-filter';
import {
  DiagramAxle,
  DiagramPosition,
  VehicleAxleDiagram,
} from '../../shared/vehicle-axle-diagram';

interface InspectionVehicle {
  id: string;
  internal: string;
  plate: string;
  type: string;
  centerId: string;
  centerCode: string;
  centerName: string;
  regional: string;
}
interface ApiVehicle {
  id: string;
  numeroInterno: string;
  placa: string;
  tipo: string;
  centroId: string;
  centroCodigo: string;
  centroNombre: string;
  regional?: string | null;
}
interface RetreadInfo {
  esReencauchada?: boolean;
  marcaReencaucheId?: string | null;
  marcaReencauche?: string | null;
  referenciaReencaucheId?: string | null;
  referenciaReencauche?: string | null;
  numeroReencauches?: number;
  vida?: number;
}
interface TireInspection extends RetreadInfo {
  id: string | number;
  code: string;
  side: string;
  tire: string;
  brand: string;
  reference: string;
  dimension: string;
  state: 'normal' | 'alert' | 'critical' | 'empty' | 'inconsistency';
  outer: number | null;
  center: number | null;
  inner: number | null;
  condition: string;
  cause: string;
  recommendation: string;
  notes: string;
  saved: boolean;
  identification: 'confirmed' | 'existing' | 'unknown' | 'vacant';
  foundTire?: FoundTire;
  foundLabel?: string;
  inconsistencyId?: string;
}
interface ApiContext {
  inspeccion?: InspectionDetail;
  vehiculoId: string;
  numeroInterno: string;
  placa: string;
  tipo: string;
  centroId: string;
  centroNombre: string;
  relevancia?: string;
  regional?: string | null;
  kilometraje?: number | null;
  ultimaInspeccion?: string | null;
  ejes: Array<{
    id: string;
    numero: number;
    nombre: string;
    tipo?: string;
    posiciones: Array<{
      id: string;
      codigo: string;
      lado: string;
      orden: number;
      llanta:
        | ({
            id: string;
            codigo: string;
            serial?: string | null;
            estado: string;
            marca: string;
            referencia: string;
            dimension: string;
          } & RetreadInfo)
        | null;
    }>;
  }>;
}
interface ApiOption {
  id: string;
  codigo: string;
  nombre: string;
}
interface ApiRelation {
  origenId: string;
  destinoId: string;
}
interface ApiOptions {
  condiciones: ApiOption[];
  causas: ApiOption[];
  recomendaciones: ApiOption[];
  condicionCausas?: ApiRelation[];
  causaRecomendaciones?: ApiRelation[];
}
interface ApiInspection {
  id: string;
}
interface ApiEvidence {
  id: string;
  nombreArchivo: string;
  mimeType: string;
  tamanoBytes: number;
  hash: string;
  fecha: string;
  activo: boolean;
}
interface Summary {
  pendientesHoy: number;
  realizadasHoy: number;
  conNovedad: number;
  conAlerta: number;
}
interface History {
  id: string;
  fecha: string;
  placa: string;
  numeroInterno: string;
  centro: string;
  tecnico: string;
  kilometraje: number | null;
  inspeccionadas: number;
  novedades: number;
  alertas: number;
  estado: string;
}
interface InspectionDetail {
  centroId: string;
  centro: string;
  id: string;
  vehiculoId: string;
  kilometraje: number;
  estado: string;
  alertasPosiciones?: Array<{
    id: string;
    posicionId: string;
    llantaId: string | null;
    tipo: string;
    descripcion: string;
    estado: string;
  }>;
  detalles: Array<{
    llantaId?: string | null;
    posicionId: string;
    exterior: number | null;
    centro: number | null;
    interior: number | null;
    condicionId: string | null;
    causaId: string | null;
    recomendacionId: string | null;
    observaciones: string | null;
  }>;
  inconsistencias: Array<{
    id: string;
    posicionId: string;
    llantaEncontradaId: string | null;
    identificadorEncontrado: string;
    estado: string;
    observacion: string | null;
  }>;
}
interface FoundCatalogs {
  marcas: ApiOption[];
  referencias: (ApiOption & { marcaId: string })[];
  dimensiones: ApiOption[];
  tipos: ApiOption[];
}
interface FoundTire extends RetreadInfo {
  disponible?: boolean;
  id: string;
  codigo: string;
  serial: string;
  marca: string;
  referencia: string;
  dimension: string;
  estado: string;
}

@Component({
  host: { class: 'edinsa-workflow' },
  selector: 'app-inspection-page',
  imports: [CommonModule, FormsModule, VehicleAxleDiagram, SingleSelectFilter, MaintenanceReturn],
  template: `<app-maintenance-return [message]="maintenanceMessage" />
    <main class="inspection-page">
      <header class="title workflow-header">
        <div>
          <p>CONTROL TÉCNICO</p>
          <h1>Inspecciones</h1>
          <span>Operación de llantas por vehículo, con trazabilidad desde SQL Server.</span>
        </div>
      </header>
      @if (message()) {
        <div
          class="toast"
          [class.error]="messageKind() === 'error'"
          [attr.role]="messageKind() === 'error' ? 'alert' : 'status'"
        >
          <span>{{ message() }}</span><button
            type="button"
            aria-label="Cerrar mensaje"
            (click)="clearMessage()"
          >
            ×
          </button>
        </div>
      }
      <section class="metrics" aria-label="Resumen de inspecciones">
        <article>
          <span>Pendientes hoy</span><b>{{ summary().pendientesHoy }}</b>
        </article>
        <article>
          <span>Realizadas hoy</span><b>{{ summary().realizadasHoy }}</b>
        </article>
        <article>
          <span>Con novedad</span><b>{{ summary().conNovedad }}</b>
        </article>
        <article>
          <span>Con alerta</span><b>{{ summary().conAlerta }}</b>
        </article>
      </section>
      <nav class="tabs">
        <button [class.active]="tab() === 'pending'" (click)="setTab('pending')">
          Por inspeccionar</button
        ><button [class.active]="tab() === 'history'" (click)="setTab('history')">Historial</button>
      </nav>
      @if (tab() === 'history') {
        <section class="history card">
          <div class="history-filters">
            <app-single-select-filter
              label="Estado"
              [options]="inspectionStatusOptions"
              [value]="historyStatus()"
              (valueChange)="historyStatus.set($event)"
            /><app-single-select-filter
              label="Regional"
              [options]="regionalOptions()"
              [value]="historyRegional()"
              (valueChange)="historyRegional.set($event)"
            /><app-single-select-filter
              label="Centro"
              [options]="historyCenterOptions()"
              [value]="historyCenter()"
              (valueChange)="historyCenter.set($event)"
            /><app-single-select-filter
              label="Vehículo"
              [options]="vehicleOptions()"
              [value]="historyVehicle()"
              (valueChange)="historyVehicle.set($event)"
            /><app-single-select-filter
              label="Técnico"
              [options]="technicianOptions()"
              [value]="technicianFilter()"
              (valueChange)="technicianFilter.set($event)"
            /><label
              >Desde<input
                type="date"
                [ngModel]="dateFrom()"
                (ngModelChange)="dateFrom.set($event)" /></label
            ><label
              >Hasta<input type="date" [ngModel]="dateTo()" (ngModelChange)="dateTo.set($event)"
            /></label>
          </div>
          <div class="history-list">
            @for (item of filteredHistory(); track item.id) {
              <article>
                <div>
                  <b>{{ item.placa }}</b><span
                    >Interno {{ item.numeroInterno }} · {{ item.centro }}</span
                  >
                </div>
                <dl>
                  <div>
                    <dt>Fecha</dt>
                    <dd>{{ item.fecha | date: 'short' }}</dd>
                  </div>
                  <div>
                    <dt>Técnico</dt>
                    <dd>{{ item.tecnico }}</dd>
                  </div>
                  <div>
                    <dt>Km</dt>
                    <dd>{{ item.kilometraje ?? 'Sin información' }}</dd>
                  </div>
                  <div>
                    <dt>Inspeccionadas</dt>
                    <dd>{{ item.inspeccionadas }}</dd>
                  </div>
                  <div>
                    <dt>Novedades</dt>
                    <dd>{{ item.novedades }}</dd>
                  </div>
                  <div>
                    <dt>Alertas</dt>
                    <dd>{{ item.alertas }}</dd>
                  </div>
                  <div>
                    <dt>Estado</dt>
                    <dd>{{ item.estado }}</dd>
                  </div>
                </dl>
                <button class="open-inspection" (click)="openInspection(item)">
                  {{ item.estado === 'Borrador' ? 'Continuar borrador' : 'Ver inspección' }}
                </button>
              </article>
            } @empty {
              <div class="empty">No hay registros para mostrar</div>
            }
          </div>
        </section>
      } @else if (stage() === 'landing') {
        <section class="landing card">
          <label class="main-search"
            ><span>Buscar vehículo</span>
            <div>
              ⌕
              <input
                type="search"
                [ngModel]="vehicleSearch()"
                (ngModelChange)="vehicleSearch.set($event)"
                placeholder="Placa o número interno"
              /></div></label
          ><app-single-select-filter
            label="Número interno / placa"
            [options]="inspectionVehicleOptions()"
            [value]="selectedVehicleId()"
            (valueChange)="$event && chooseVehicle($event)"
          />
          <div class="filters">
            <app-single-select-filter
              label="Regional"
              [options]="regionalOptions()"
              [value]="regionalFilter()"
              (valueChange)="regionalFilter.set($event)"
            /><app-single-select-filter
              label="Centro"
              [options]="centerOptions()"
              [value]="centerFilter()"
              (valueChange)="centerFilter.set($event)"
            /><app-single-select-filter
              label="Estado"
              [options]="inspectionStatusOptions"
              [value]="statusFilter()"
              (valueChange)="statusFilter.set($event)"
            /><app-single-select-filter
              label="Técnico"
              [options]="technicianOptions()"
              [value]="technicianFilter()"
              (valueChange)="technicianFilter.set($event)"
            />
          </div>
          <p class="scope-note">
            Los inspectores autorizados pueden inspeccionar vehículos de cualquier centro. El centro
            de adscripción del vehículo se conserva. Dentro de una inspección puedes buscar llantas
            disponibles de cualquier centro.
          </p>
          <div class="vehicle-results">
            @for (item of filteredVehicles(); track item.id) {
              <button type="button" (click)="chooseVehicle(item.id)">
                <span
                  ><b>{{ item.plate }}</b
                  ><small>Interno {{ item.internal }} · {{ item.type }}</small></span
                ><span
                  >{{ item.centerName
                  }}<small>{{ item.regional || 'Sin información' }}</small></span
                ><i>›</i>
              </button>
            } @empty {
              <div class="empty">No hay vehículos para mostrar</div>
            }
          </div>
        </section>
      } @else if (stage() === 'summary') {
        <section class="vehicle-summary card">
          <button class="back" (click)="changeStage('landing')">← Cambiar vehículo</button>
          <header>
            <div>
              <span>{{ vehicle().type }}</span>
              <h2>{{ vehicle().plate }}</h2>
              <b>Interno {{ vehicle().internal }}</b>
            </div>
            <div>
              <span>{{ vehicle().regional || 'Sin información' }}</span><b>{{
                vehicle().centerName
              }}</b>
            </div>
          </header>
          <dl>
            <div>
              <dt>Último kilometraje</dt>
              <dd>
                {{
                  context()?.kilometraje !== null && context()?.kilometraje !== undefined
                    ? (context()!.kilometraje | number: '1.0-0') + ' km'
                    : 'Sin información'
                }}
              </dd>
            </div>
            <div>
              <dt>Última inspección</dt>
              <dd>
                {{
                  context()?.ultimaInspeccion
                    ? (context()!.ultimaInspeccion | date: 'short')
                    : 'Sin información'
                }}
              </dd>
            </div>
            <div>
              <dt>Posiciones</dt>
              <dd>{{ positions().length }}</dd>
            </div>
            <div>
              <dt>Montadas</dt>
              <dd>{{ mountedCount() }}</dd>
            </div>
            <div>
              <dt>Vacantes</dt>
              <dd>{{ vacantCount() }}</dd>
            </div>
            <div>
              <dt>Alertas</dt>
              <dd>{{ alertCount() }}</dd>
            </div>
          </dl>
          <app-single-select-filter
            label="Centro físico de la inspección"
            [options]="catalogOptions(physicalCenters())"
            [value]="physicalCenterId"
            (valueChange)="physicalCenterId = $event"
          />
          <p>
            Adscripción del vehículo: {{ vehicle().centerName }}. Selecciona el centro donde
            realizas la inspección.
          </p>
          <label class="mileage"
            >Kilometraje actual<input
              type="number"
              [min]="context()?.kilometraje ?? 0"
              inputmode="numeric"
              [(ngModel)]="mileage"
              placeholder="Ingrese lectura"
          /></label>
          @if (mileage === null) {
            <p class="mileage-error">Ingresa el kilometraje actual para continuar.</p>
          } @else if (
            context()?.kilometraje !== null &&
            context()?.kilometraje !== undefined &&
            mileage < context()!.kilometraje!
          ) {
            <p class="pending-warning">
              El kilometraje ingresado es inferior al último registrado. Corrígelo antes de
              continuar.
            </p>
          }
          <button
            class="primary start"
            [disabled]="!mileageValid() || !physicalCenterId || starting()"
            (click)="startInspection()"
          >
            Iniciar inspección
          </button>
        </section>
      } @else {
        <ol class="steps">
          <li class="done">Vehículo</li>
          <li
            [class.active]="stage() === 'tires'"
            [class.done]="stage() === 'novelties' || stage() === 'confirm'"
          >
            Llantas
          </li>
          <li [class.active]="stage() === 'novelties'" [class.done]="stage() === 'confirm'">
            Novedades
          </li>
          <li [class.active]="stage() === 'confirm'">Confirmar</li>
        </ol>
        @if (stage() === 'tires') {
          <section class="workspace" [class.position-editing]="editingPosition()">
            <aside #vehicleScheme tabindex="-1" class="card vehicle">
              <div class="section-title">
                <div>
                  <small>CONFIGURACIÓN</small>
                  <h2>{{ vehicle().plate }}</h2>
                </div>
                <span>{{ completed() }} de {{ mountedCount() }} inspeccionadas</span>
              </div>
              <p>Centro físico: {{ physicalCenterName() }}</p>
              <p role="status">
                {{
                  pendingCount()
                    ? 'Siguiente pendiente: ' + selected().code
                    : 'Revisa las posiciones y continúa a novedades.'
                }}
              </p>
              <button class="mobile-edit" (click)="editSelected()">
                Abrir posición {{ selected().code }}</button
              ><app-vehicle-axle-diagram
                [inspectionMode]="true"
                [axles]="diagramAxles()"
                [selectedId]="selected().id"
                [vehicleType]="vehicle().type"
                (positionSelected)="select($event)"
              />
              <ul class="position-status-list" aria-label="Estados de las posiciones">
                @for (p of positions(); track p.id) {
                  <li>
                    <button type="button" (click)="selectedId.set(p.id); editSelected()">
                      <b>{{ p.code }}</b> {{ positionStatusText(p) }}
                    </button>
                  </li>
                }
              </ul>
              <p>
                Las posiciones sin llanta no cuentan como inspeccionadas. Una lectura con novedades
                sin alerta activa conserva su detalle.
              </p>
            </aside>
            <section
              #positionEditor
              tabindex="-1"
              class="card editor"
              [class.vacant]="selected().state === 'empty'"
            >
              <nav class="position-navigation" aria-label="Navegación de posiciones">
                <button type="button" [disabled]="savingPosition()" (click)="backToScheme()">
                  ← Volver al esquema</button
                ><button
                  type="button"
                  [disabled]="savingPosition() || selectedId() === positions()[0]?.id"
                  (click)="previous()"
                >
                  ← Anterior
                </button>
              </nav>
              <p role="status">{{ positionStatusText(selected()) }}</p>
              <fieldset [disabled]="readOnly() || savingPosition()">
                <div class="tire-head">
                  <div class="position">
                    <small>POSICIÓN</small><b>{{ selected().code }}</b>
                  </div>
                  <div>
                    <small>LLANTA</small>
                    <h2>{{ selected().state === 'empty' ? 'Sin llanta' : selected().tire }}</h2>
                    <span
                      >{{ selected().brand }} {{ selected().reference }}
                      {{ selected().dimension }}</span
                    >
                    @if (selected().state !== 'empty') {
                      <p class="retread-info">{{ retreadDescription(selected()) }}</p>
                    }
                  </div>
                </div>
                @if (selected().state === 'empty') {
                  <div class="vacant-message">
                    <b>Posición vacante</b
                    ><span
                      >No requiere profundidades. Reporta una inconsistencia si físicamente
                      encuentras una llanta.</span
                    >
                  </div>
                } @else {
                  <div class="measure-title">
                    <div>
                      <small>PROFUNDIDAD DE LABRADO</small>
                      <h3>Lecturas en milímetros</h3>
                    </div>
                    <b>Mínima: {{ minimumDepth() ?? '—' }} mm</b>
                  </div>
                  <div class="measures">
                    <label
                      >Exterior<select
                        [(ngModel)]="selected().outer"
                        (ngModelChange)="markPositionPending()"
                      >
                        <option [ngValue]="null">—</option>
                        @for (value of depthOptions; track value) {
                          <option [ngValue]="value">{{ value.toFixed(1) }}</option>
                        }
                      </select></label
                    ><label
                      >Centro<select
                        [(ngModel)]="selected().center"
                        (ngModelChange)="markPositionPending()"
                      >
                        <option [ngValue]="null">—</option>
                        @for (value of depthOptions; track value) {
                          <option [ngValue]="value">{{ value.toFixed(1) }}</option>
                        }
                      </select></label
                    ><label
                      >Interior<select
                        [(ngModel)]="selected().inner"
                        (ngModelChange)="markPositionPending()"
                      >
                        <option [ngValue]="null">—</option>
                        @for (value of depthOptions; track value) {
                          <option [ngValue]="value">{{ value.toFixed(1) }}</option>
                        }
                      </select></label
                    >
                  </div>
                  <p class="rule-note">
                    Las diferencias y profundidades bajas se validan con los parámetros configurados
                    en el backend.
                  </p>
                  <button class="quick" (click)="noNovelty()">Sin novedad</button>
                  <div class="fields">
                    <label
                      ><span>Condición / novedad</span
                      ><select
                        [ngModel]="selected().condition"
                        (ngModelChange)="conditionChanged($event)"
                      >
                        <option value="">Seleccionar...</option>
                        @for (item of options().condiciones; track item.id) {
                          <option [value]="item.id">{{ item.nombre }}</option>
                        }
                      </select></label
                    ><label
                      ><span>Causa</span
                      ><select
                        [disabled]="!selected().condition"
                        [ngModel]="selected().cause"
                        (ngModelChange)="causeChanged($event)"
                      >
                        <option value="">Cuando aplique...</option>
                        @for (item of filteredCauses(); track item.id) {
                          <option [value]="item.id">{{ item.nombre }}</option>
                        }
                      </select></label
                    ><label
                      ><span>Recomendación</span
                      ><select
                        [disabled]="!selected().cause"
                        [ngModel]="selected().recommendation"
                        (ngModelChange)="recommendationChanged($event)"
                      >
                        <option value="">Seleccionar...</option>
                        @for (item of filteredRecommendations(); track item.id) {
                          <option [value]="item.id">{{ item.nombre }}</option>
                        }
                      </select></label
                    ><label
                      ><span>Observación</span
                      ><textarea
                        rows="3"
                        [(ngModel)]="selected().notes"
                        (ngModelChange)="markPositionPending()"
                      ></textarea>
                    </label>
                  </div>
                }
                @if (
                  selected().identification === 'existing' ||
                  selected().identification === 'unknown'
                ) {
                  <p class="validation-note">
                    <b>{{ selected().foundLabel }}</b><span
                      >Pendiente de validación por supervisor. El montaje oficial no cambiará hasta
                      su autorización.</span
                    >
                  </p>
                }
                <div class="actions">
                  <button
                    class="mismatch"
                    (click)="openCorrection()"
                    [disabled]="
                      !auth.has('inspecciones.crear') &&
                      !auth.has('inspecciones.reportar_inconsistencia')
                    "
                  >
                    La llanta instalada no coincide</button
                  ><input
                    #evidenceInput
                    class="sr-only"
                    type="file"
                    accept="image/jpeg,image/png,application/pdf"
                    (change)="uploadEvidence($event)"
                  /><button
                    class="photo"
                    [disabled]="uploadingEvidence()"
                    (click)="evidenceInput.click()"
                  >
                    {{ uploadingEvidence() ? 'Adjuntando…' : '＋ Fotografía / evidencia' }}
                  </button>
                </div>
                @if (evidences().length) {
                  <div class="evidence-list">
                    @for (e of evidences(); track e.id) {
                      <article>
                        @if (e.mimeType.startsWith('image/')) {
                          <img [src]="evidenceUrls()[e.id]" alt="Miniatura de evidencia" />
                        } @else {
                          <span class="pdf">PDF</span>
                        }
                        <div>
                          <b>{{ e.nombreArchivo }}</b><small>{{
                            formatBytes(e.tamanoBytes)
                          }}</small>
                        </div>
                        <button (click)="downloadEvidence(e)">Descargar</button>
                      </article>
                    }
                  </div>
                }
                @if (message() && messageKind() === 'error') {
                  <p class="position-error" role="alert">{{ message() }}</p>
                }
                <footer>
                  <button (click)="previous()">← Anterior</button>
                  @if (selected().state !== 'empty') {
                    <button class="primary" [disabled]="savingPosition()" (click)="savePosition()">
                      {{ savingPosition() ? 'Guardando…' : 'Guardar y siguiente →' }}
                    </button>
                  } @else {
                    <button class="primary" (click)="nextPosition()">Siguiente →</button>
                  }
                </footer>
              </fieldset>
            </section>
          </section>
          <button
            class="continue"
            [disabled]="completed() === 0"
            (click)="changeStage('novelties')"
          >
            Revisar novedades
          </button>
        } @else if (stage() === 'novelties') {
          <section class="review card">
            <header>
              <span>NOVEDADES</span>
              <h2>Hallazgos relevantes</h2>
            </header>
            @for (item of relevantNovelties(); track item.id) {
              <article>
                <b>{{ item.code }} · {{ item.tire }}</b>
                @if (item.identification === 'existing' || item.identification === 'unknown') {
                  <span>⚠ {{ item.foundLabel }} · Pendiente de validación por supervisor</span>
                } @else {
                  <span
                    >⚠ {{ optionName(options().condiciones, item.condition) }} · Mínima:
                    {{ positionMinimum(item) ?? '—' }} mm ·
                    {{ item.notes || 'Sin observación' }}</span
                  >
                }
                <button (click)="selectedId.set(item.id); changeStage('tires'); editSelected()">
                  Revisar
                </button>
              </article>
            } @empty {
              <div class="empty">Sin novedades relevantes</div>
            }
            <footer>
              <button (click)="changeStage('tires')">Volver a llantas</button
              ><button class="primary" (click)="changeStage('confirm')">Continuar</button>
            </footer>
          </section>
        } @else {
          <section class="review confirm card">
            <header>
              <span>INSPECCIÓN {{ vehicle().plate }}</span>
              <h2>{{ readOnly() ? 'Inspección finalizada' : 'Resumen final' }}</h2>
              <p>Kilometraje: {{ mileage | number: '1.0-0' }} km</p>
            </header>
            @if (pendingCount()) {
              <p class="pending-warning">Falta completar: {{ pendingPositions() }}</p>
            }
            <dl>
              <div>
                <dt>Inspeccionadas</dt>
                <dd>{{ completed() }}</dd>
              </div>
              <div>
                <dt>Vacantes</dt>
                <dd>{{ vacantCount() }}</dd>
              </div>
              <div>
                <dt>Sin novedad</dt>
                <dd>{{ noNoveltyCount() }}</dd>
              </div>
              <div>
                <dt>Atención</dt>
                <dd>{{ attentionCount() }}</dd>
              </div>
              <div>
                <dt>Inconsistencias</dt>
                <dd>{{ criticalCount() }}</dd>
              </div>
              <div>
                <dt>Alertas</dt>
                <dd>{{ alertCount() }}</dd>
              </div>
            </dl>
            @for (item of relevantNovelties(); track item.id) {
              <article>
                <b>{{ item.code }} · {{ item.tire }}</b
                ><span>{{
                  item.foundLabel || optionName(options().condiciones, item.condition)
                }}</span>
              </article>
            }
            <footer>
              @if (finished() || readOnly()) {
                <button (click)="inspectAnother()">Inspeccionar otro vehículo</button
                ><button (click)="router.navigateByUrl('/alertas')">Ver alertas generadas</button>
              } @else {
                <button (click)="changeStage('tires')">Corregir pendientes</button
                ><button
                  class="primary"
                  [disabled]="pendingCount() > 0 || finishing()"
                  (click)="finish()"
                >
                  {{ finishing() ? 'Finalizando…' : 'Finalizar inspección' }}
                </button>
              }
            </footer>
          </section>
        }
      }
      @if (assignmentOpen()) {
        <div class="overlay">
          <section
            class="modal physical-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Corregir llanta física"
          >
            <header>
              <h2>Llanta física · {{ selected().code }}</h2>
              <button
                aria-label="Cerrar corrección"
                [disabled]="assigning()"
                (click)="assignmentOpen.set(false)"
              >
                ×
              </button>
            </header>
            <p>
              Busca primero el código o serial de la llanta instalada. Esta corrección no requiere
              las tres profundidades de inspección.
            </p>
            <button
              type="button"
              [disabled]="assigning() || verifyingVacancy()"
              (click)="verifyVacancy()"
            >
              La posición está físicamente vacía: verificar asignación
            </button>
            @if (vacancyMessage()) {
              <p role="status">{{ vacancyMessage() }}</p>
            }
            @if (assignmentMode() === 'choose') {
              <h3>¿Qué encontraste físicamente?</h3>
              <div class="physical-choices">
                <button (click)="assignmentMode.set('existing')">Buscar llanta existente</button
                ><button (click)="startNewTire()">Registrar nueva llanta encontrada</button>
              </div>
            } @else {
              <button
                [disabled]="assigning()"
                (click)="assignmentMode.set('existing'); assignmentMessage.set('')"
              >
                ← Volver a buscar
              </button>
              @if (assignmentMode() === 'existing') {
                <label
                  >Código o serial
                  <div class="lookup">
                    <input
                      [(ngModel)]="assignmentTerm"
                      (ngModelChange)="assignmentSearched.set(false)"
                      [disabled]="assignmentSearching() || assigning()"
                      (keyup.enter)="searchAvailable()"
                    /><button
                      [disabled]="assigning() || assignmentSearching()"
                      (click)="searchAvailable()"
                    >
                      {{ assignmentSearching() ? 'Buscando…' : 'Buscar' }}
                    </button>
                  </div></label
                >
                <div class="lookup-results">
                  @for (t of assignmentTires(); track t.id) {
                    <label
                      ><input
                        type="radio"
                        name="assignment"
                        [disabled]="t.disponible === false"
                        [checked]="assignmentTireId === t.id"
                        (change)="selectPhysicalTire(t)"
                      /><span
                        ><b>{{ t.codigo }} · {{ t.serial }}</b
                        ><small>{{ t.centro }} · {{ t.dimension }} · {{ t.estado }}</small
                        ><small>{{ retreadDescription(t) }}</small>
                        @if (t.disponible === false) {
                          <small
                            >Ya registrada, no disponible para corrección. Requiere revisión del
                            responsable.</small
                          >
                        }
                      </span></label
                    >
                  } @empty {
                    <p>
                      {{
                        assignmentSearched()
                          ? 'No se encontraron llantas con ese código o serial.'
                          : 'Busca con al menos dos caracteres. Hasta 30 resultados. Precisa la búsqueda si no ves la llanta.'
                      }}
                    </p>
                  }
                </div>
                @if (assignmentSearched() && !assignmentTires().length && !assignmentSearching()) {
                  <button (click)="startNewTire()">Registrar nueva llanta encontrada</button>
                }
                @if (
                  auth.has('inspecciones.reportar_inconsistencia') || auth.has('inspecciones.crear')
                ) {
                  <button type="button" (click)="assignmentOpen.set(false); openMismatch()">
                    Solicitar revisión por inconsistencia
                  </button>
                }
                @if (assignmentTireId) {
                  <label
                    >Código o serial leído físicamente<input
                      [(ngModel)]="physicalIdentifier"
                      maxlength="100"
                  /></label>
                }
              } @else {
                <p>
                  Centro físico: <b>{{ physicalCenterName() }}</b>. La llanta quedará vinculada a
                  esta inspección.
                </p>
                @if (catalogLoading()) {
                  <p role="status">Cargando catálogos…</p>
                } @else if (foundCatalogs(); as catalogs) {
                  <div class="new-tire-fields">
                    <label
                      >Código<input
                        [(ngModel)]="newTire.codigo"
                        readonly
                        placeholder="Se generará al guardar" /></label
                    ><label>Serial<input [(ngModel)]="newTire.serial" maxlength="100" /></label>
                    <app-single-select-filter
                      label="Marca"
                      [options]="catalogOptions(catalogs.marcas)"
                      [value]="newTire.marcaId"
                      (valueChange)="newTire.marcaId = $event; newTire.referenciaId = ''"
                    />
                    <app-single-select-filter
                      label="Referencia"
                      [options]="catalogOptions(newReferences())"
                      [value]="newTire.referenciaId"
                      (valueChange)="newTire.referenciaId = $event"
                      [disabled]="!newTire.marcaId"
                    />
                    <app-single-select-filter
                      label="Dimensión"
                      [options]="catalogOptions(catalogs.dimensiones)"
                      [value]="newTire.dimensionId"
                      (valueChange)="newTire.dimensionId = $event"
                    />
                    <label
                      >¿Es reencauchada?<select
                        [(ngModel)]="newTire.esReencauchada"
                        (ngModelChange)="retreadChanged()"
                      >
                        <option [ngValue]="false">No</option>
                        <option [ngValue]="true">Sí</option>
                      </select></label
                    >
                    @if (newTire.esReencauchada) {
                      <app-single-select-filter
                        label="Marca de reencauche"
                        [options]="catalogOptions(catalogs.marcas)"
                        [value]="newTire.marcaReencaucheId"
                        (valueChange)="newTire.marcaReencaucheId = $event"
                      />
                      <label
                        >Vida de reencauche<input
                          type="number"
                          min="2"
                          max="2147483647"
                          step="1"
                          [(ngModel)]="newTire.vida"
                          required
                        /><small
                          >Vida 2: primer reencauche. Vida 1 corresponde a una llanta nueva.</small
                        ></label
                      >
                    }
                    <label
                      >Profundidad inicial (mm)<input
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        [(ngModel)]="newTire.profundidadInicial"
                    /></label>
                  </div>
                } @else {
                  <button (click)="startNewTire()">Reintentar catálogos</button>
                }
              }
              <label class="physical-confirm"
                ><input type="checkbox" [(ngModel)]="physicalDiscrepancy" />Confirmo que esta es la
                llanta físicamente instalada y que difiere del sistema.</label
              >
              <label
                >Motivo<textarea [(ngModel)]="assignmentReason" maxlength="400"></textarea>
              </label>
            }
            @if (assignmentMessage()) {
              <p role="alert">{{ assignmentMessage() }}</p>
            }
            <footer>
              <button [disabled]="assigning()" (click)="assignmentOpen.set(false)">Cancelar</button>
              @if (assignmentMode() !== 'choose') {
                <button
                  class="primary"
                  [disabled]="
                    assigning() ||
                    catalogLoading() ||
                    (assignmentMode() === 'existing' && !assignmentReady())
                  "
                  (click)="assignTire()"
                >
                  {{ assigning() ? 'Registrando…' : 'Registrar corrección' }}
                </button>
              }
            </footer>
          </section>
        </div>
      }
      @if (mismatchOpen()) {
        <div class="overlay">
          <section class="modal">
            <header>
              <div>
                <small>ALERTA DE TRAZABILIDAD</small>
                <h2>La llanta instalada no coincide</h2>
              </div>
              <button (click)="mismatchOpen.set(false)">×</button>
            </header>
            <div class="expected">
              <span>Posición {{ selected().code }}</span
              ><b>Registrada: {{ selected().tire }}</b>
            </div>
            <div class="mismatch-tabs">
              <button
                [class.active]="mismatchMode() === 'existing'"
                (click)="mismatchMode.set('existing')"
              >
                Buscar llanta</button
              ><button
                [class.active]="mismatchMode() === 'unknown'"
                (click)="mismatchMode.set('unknown')"
              >
                Llanta no encontrada
              </button>
            </div>
            @if (mismatchMode() === 'existing') {
              <label
                >Buscar por código, serial o ID
                <div class="lookup">
                  <input [(ngModel)]="tireLookup" /><button (click)="searchTire()">Buscar</button>
                </div></label
              >
              <div class="lookup-results">
                @for (item of tireResults(); track item.id) {
                  <label
                    ><input
                      type="radio"
                      name="found-tire"
                      [checked]="foundTireId() === item.id"
                      (change)="foundTireId.set(item.id)"
                    /><span
                      ><b>{{ item.codigo }} · {{ item.serial }}</b
                      ><small
                        >{{ item.marca }} · {{ item.referencia }} · {{ item.dimension }} ·
                        {{ item.estado }}</small
                      ></span
                    ></label
                  >
                } @empty {
                  <p>Escribe una identificación exacta para buscar.</p>
                }
              </div>
            } @else {
              <label class="unknown-check"
                ><input
                  type="checkbox"
                  [checked]="tireNotFound()"
                  (change)="toggleTireNotFound($any($event.target).checked)"
                />
                Llanta no encontrada en el sistema</label
              >
              @if (tireNotFound()) {
                <label
                  >Identificación visible en la llanta<input
                    [(ngModel)]="foundTire"
                    placeholder="Código o identificación visible"
                /></label>
                @if (mismatchCatalogLoading()) {
                  <p role="status">Cargando catálogos…</p>
                } @else if (foundCatalogs(); as catalogs) {
                  <div class="mismatch-life-form">
                    <label>Serial<input [(ngModel)]="mismatchLife.serial" /></label
                    ><label
                      >Marca<select [(ngModel)]="mismatchLife.marcaId">
                        <option value="">Seleccionar...</option>
                        @for (item of catalogs.marcas; track item.id) {
                          <option [value]="item.id">{{ item.nombre }}</option>
                        }
                      </select></label
                    ><label
                      >Referencia<select [(ngModel)]="mismatchLife.referenciaId">
                        <option value="">Seleccionar...</option>
                        @for (item of catalogs.referencias; track item.id) {
                          @if (item.marcaId === mismatchLife.marcaId) {
                            <option [value]="item.id">{{ item.nombre }}</option>
                          }
                        }
                      </select></label
                    ><label
                      >Dimensión<select [(ngModel)]="mismatchLife.dimensionId">
                        <option value="">Seleccionar...</option>
                        @for (item of catalogs.dimensiones; track item.id) {
                          <option [value]="item.id">{{ item.nombre }}</option>
                        }
                      </select></label
                    ><label
                      >Profundidad inicial<input
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        [(ngModel)]="mismatchLife.profundidadInicial" /></label
                    ><label
                      >¿Es reencauchada?<select
                        [(ngModel)]="mismatchLife.esReencauchada"
                        (ngModelChange)="mismatchRetreadChanged()"
                      >
                        <option [ngValue]="false">No</option>
                        <option [ngValue]="true">Sí</option>
                      </select></label
                    >
                    @if (mismatchLife.esReencauchada) {
                      <label
                        >Marca de reencauche<select [(ngModel)]="mismatchLife.marcaReencaucheId">
                          <option value="">Seleccionar...</option>
                          @for (item of catalogs.marcas; track item.id) {
                            <option [value]="item.id">{{ item.nombre }}</option>
                          }
                        </select></label
                      ><label
                        >Vida<input type="number" min="2" step="1" [(ngModel)]="mismatchLife.vida"
                      /></label>
                    }
                  </div>
                }
              }
            }
            <label
              >Observación opcional<textarea [(ngModel)]="mismatchNotes" rows="3"></textarea>
            </label>
            <p class="trace-note">
              La ficha quedará pendiente y el montaje no cambiará hasta que un supervisor la valide.
            </p>
            <footer>
              <button (click)="mismatchOpen.set(false)">Cancelar</button
              ><button class="alert" [disabled]="!mismatchReady()" (click)="reportMismatch()">
                Reportar inconsistencia
              </button>
            </footer>
          </section>
        </div>
      }
    </main>`,
  styleUrls: [
    './inspection-page.scss',
    './inspection-controls.scss',
    '../../shared/operational-workflow.scss',
    './inspection-mobile.scss',
  ],
})
export class InspectionPage implements OnInit, OnDestroy {
  persistedStates = signal<Record<string, PositionStatus>>({});
  positionStatusText(p: TireInspection) {
    return inspectionStatusText(this.persistedStates()[String(p.id)], p.saved);
  }
  applyPersisted(detail: InspectionDetail, savedPosition?: string | number, restore = false) {
    const states: Record<string, PositionStatus> = {};
    for (const d of detail.detalles ?? []) {
      const condition = this.options().condiciones.find((x) => x.id === d.condicionId);
      const sinNovedad =
        condition?.codigo === 'SIN' ||
        condition?.codigo === 'SIN_NOVEDAD' ||
        this.normalize(condition?.nombre ?? '').includes('sin novedad');
      states[d.posicionId] = {
        valid: validInspectionReading(d, sinNovedad),
        novelty: !!d.causaId || !!d.observaciones?.trim(),
        alerts: [],
        inconsistencies: [],
      };
      const actual = this.context()
        ?.ejes.flatMap((e) => e.posiciones)
        .find((x) => x.id === d.posicionId);
      if (actual && d.llantaId !== undefined && (actual.llanta?.id ?? null) !== d.llantaId) {
        states[d.posicionId].valid = false;
        states[d.posicionId].inconsistencies.push(
          'Asignación distinta: la lectura guardada corresponde a otra llanta',
        );
      }
      const p = this.positions().find((x) => x.id === d.posicionId);
      if (p && (restore || p.id === savedPosition)) p.saved = states[d.posicionId].valid;
    }
    for (const a of detail.alertasPosiciones ?? []) {
      if (!['ABIERTA', 'EN_PROCESO'].includes(a.estado)) continue;
      const state = (states[a.posicionId] ??= {
        valid: false,
        novelty: false,
        alerts: [],
        inconsistencies: [],
      });
      state.alerts.push(`${a.tipo}: ${a.descripcion}`);
    }
    for (const i of detail.inconsistencias ?? []) {
      const state = (states[i.posicionId] ??= {
        valid: false,
        novelty: false,
        alerts: [],
        inconsistencies: [],
      });
      state.inconsistencies.push(
        `${i.estado}: ${i.identificadorEncontrado}${i.observacion ? ' · ' + i.observacion : ''}`,
      );
    }
    this.persistedStates.set(states);
    this.positions.set([...this.positions()]);
  }
  private rememberInspection(id: string) {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { inspeccionId: id },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
  async resumeInspection(id: string) {
    try {
      const detail = await firstValueFrom(
        this.http.get<InspectionDetail>(`/api/inspecciones/${id}`),
      );
      const context = await firstValueFrom(
        this.http.get<ApiContext>(`/api/inspecciones/contexto/${detail.vehiculoId}`),
      );
      this.restoreInspection(detail, context);
    } catch (e: any) {
      this.notify(e?.userMessage ?? 'No se pudo recuperar la inspección guardada.');
    }
  }
  private restoreInspection(detail: InspectionDetail, context: ApiContext) {
    this.mapContext(context);
    this.inspectionId = detail.id;
    this.physicalCenterId = detail.centroId;
    this.mileage = detail.kilometraje;
    for (const d of detail.detalles ?? []) {
      const p = this.positions().find((x) => x.id === d.posicionId);
      if (!p) continue;
      Object.assign(p, {
        outer: d.exterior,
        center: d.centro,
        inner: d.interior,
        condition: d.condicionId ?? '',
        cause: d.causaId ?? '',
        recommendation: d.recomendacionId ?? '',
        notes: d.observaciones ?? '',
      });
    }
    for (const i of (detail.inconsistencias ?? []).filter(
      (x) => x.estado === 'PendienteAutorizacion' || x.estado === 'Autorizada',
    )) {
      const p = this.positions().find((x) => x.id === i.posicionId);
      if (p) {
        p.identification = i.llantaEncontradaId ? 'existing' : 'unknown';
        p.inconsistencyId = i.id;
        p.foundLabel = `Reportada físicamente: ${i.identificadorEncontrado}`;
      }
    }
    this.applyPersisted(detail, undefined, true);
    this.readOnly.set(detail.estado !== 'Borrador');
    this.finished.set(detail.estado === 'Finalizada');
    this.editingPosition.set(false);
    this.setTab('pending');
    this.changeStage('tires');
    this.selectedId.set(
      this.positions().find((x) => x.state !== 'empty' && !x.saved)?.id ??
        this.positions()[0]?.id ??
        1,
    );
    this.rememberInspection(detail.id);
  }

  @ViewChild('vehicleScheme') vehicleScheme?: ElementRef<HTMLElement>;
  @ViewChild('positionEditor') positionEditor?: ElementRef<HTMLElement>;
  editingPosition = signal(false);
  savingPosition = signal(false);
  starting = signal(false);
  physicalCenters = signal<ApiOption[]>([]);
  physicalCenterId = '';
  private creatingInspection: Promise<string> | null = null;
  verifyingVacancy = signal(false);
  vacancyMessage = signal('');
  retreadDescription(t: RetreadInfo & { reference?: string }) {
    if (t.numeroReencauches === undefined || t.numeroReencauches === null)
      return 'Reencauche: sin información';
    const vida = t.numeroReencauches + 1;
    if (t.numeroReencauches > 0) {
      const marca = t.marcaReencauche ?? 'Sin información';
      const diseño = t.referenciaReencauche ? ' · Diseño: ' + t.referenciaReencauche : '';
      return `Reencauchada · Marca: ${marca}${diseño} · Vida ${vida}`;
    }
    return `No reencauchada · Vida ${vida}`;
  }
  catalogOptions(items: ApiOption[]) {
    return items.map((x) => ({ value: x.id, label: x.nombre }));
  }
  inspectionVehicleOptions = computed(() =>
    this.filteredVehicles().map((x) => ({ value: x.id, label: `${x.internal} · ${x.plate}` })),
  );
  physicalCenterName() {
    return (
      this.physicalCenters().find((x) => x.id === this.physicalCenterId)?.nombre ??
      'Centro registrado'
    );
  }
  private focusPosition(scheme: boolean) {
    setTimeout(() => {
      const e = (scheme ? this.vehicleScheme : this.positionEditor)?.nativeElement;
      e?.focus({ preventScroll: true });
      e?.scrollIntoView({ block: 'start', behavior: 'auto' });
    });
  }
  backToScheme() {
    if (this.savingPosition()) return;
    this.editingPosition.set(false);
    this.focusPosition(true);
  }
  editSelected() {
    if (this.savingPosition()) return;
    this.editingPosition.set(true);
    this.focusPosition(false);
  }
  markPositionPending() {
    if (this.readOnly()) return;
    this.selected().saved = false;
    this.positions.set([...this.positions()]);
  }
  async verifyVacancy() {
    if (this.verifyingVacancy() || this.readOnly()) return;
    this.physicalDiscrepancy = false;
    this.assignmentTireId = '';
    this.verifyingVacancy.set(true);
    this.vacancyMessage.set('');
    this.assignmentMessage.set('');
    try {
      const id = await this.ensureInspection();
      const check = await firstValueFrom(
        this.http.get<{ vacanteVerificada: boolean; asignaciones: { codigo: string }[] }>(
          `/api/inspecciones/${id}/posiciones/${this.selected().id}/asignacion`,
        ),
      );
      this.vacancyMessage.set(
        check.vacanteVerificada
          ? 'Posición verificada sin asignación. No se creará una llanta ni un montaje.'
          : 'Existe una asignación o discrepancia registrada' +
              (check.asignaciones.length
                ? ': ' + check.asignaciones.map((x) => x.codigo).join(', ')
                : '.') +
              ' Solicita su revisión al responsable antes de continuar; no se modificó la asignación.',
      );
    } catch (e: any) {
      this.assignmentMessage.set(
        e?.userMessage ??
          'No se pudo verificar la asignación. Intenta nuevamente antes de continuar.',
      );
    } finally {
      this.verifyingVacancy.set(false);
    }
  }

  assignmentOpen = signal(false);
  assigning = signal(false);
  assignmentMessage = signal('');
  assignmentTires = signal<(FoundTire & { centro: string })[]>([]);
  assignmentTerm = '';
  assignmentTireId = '';
  assignmentReason = '';
  physicalDiscrepancy = false;
  physicalIdentifier = '';
  assignmentMode = signal<'choose' | 'existing' | 'new'>('choose');
  assignmentSearching = signal(false);
  assignmentSearched = signal(false);
  foundCatalogs = signal<FoundCatalogs | null>(null);
  catalogLoading = signal(false);
  newTire = {
    codigo: '',
    serial: '',
    marcaId: '',
    referenciaId: '',
    dimensionId: '',
    esReencauchada: false,
    marcaReencaucheId: '',
    vida: null as number | null,
    profundidadInicial: null as number | null,
  };
  openCorrection() {
    if (this.auth.has('inspecciones.crear')) this.openAssignment();
    else this.openMismatch();
  }
  openAssignment() {
    if (this.readOnly()) return;
    this.clearMessage();
    this.assignmentMode.set('existing');
    this.vacancyMessage.set('');
    this.assignmentTireId = '';
    this.assignmentTerm = '';
    this.assignmentReason = '';
    this.physicalDiscrepancy = false;
    this.physicalIdentifier = '';
    this.assignmentTires.set([]);
    this.assignmentMessage.set('');
    this.assignmentSearched.set(false);
    this.foundCatalogs.set(null);
    this.newTire = {
      codigo: '',
      serial: '',
      marcaId: '',
      referenciaId: '',
      dimensionId: '',
      esReencauchada: false,
      marcaReencaucheId: '',
      vida: null,
      profundidadInicial: null,
    };
    this.assignmentOpen.set(true);
  }
  selectPhysicalTire(t: FoundTire) {
    if (t.disponible === false) return;
    this.assignmentTireId = t.id;
    this.physicalIdentifier = t.serial || t.codigo;
    this.assignmentMessage.set('');
  }
  async searchAvailable() {
    if (this.assigning() || this.assignmentSearching()) return;
    if (this.assignmentTerm.trim().length < 2) {
      this.assignmentSearched.set(false);
      this.assignmentMessage.set('Ingresa al menos dos caracteres del código o serial.');
      return;
    }
    this.assignmentSearched.set(false);
    this.assignmentSearching.set(true);
    this.assignmentMessage.set('');
    this.assignmentTireId = '';
    try {
      const id = await this.ensureInspection();
      this.assignmentTires.set(
        await firstValueFrom(
          this.http.get<(FoundTire & { centro: string })[]>('/api/inspecciones/llantas/buscar', {
            params: { termino: this.assignmentTerm, inspeccionId: id },
          }),
        ),
      );
      this.assignmentSearched.set(true);
    } catch (e: any) {
      this.assignmentTires.set([]);
      this.assignmentMessage.set(e?.userMessage ?? 'No se pudo buscar llantas.');
    } finally {
      this.assignmentSearching.set(false);
    }
  }
  async startNewTire() {
    if (!this.assignmentSearched() || this.assignmentTires().length || this.assignmentSearching())
      return;
    this.assignmentMode.set('new');
    this.assignmentMessage.set('');
    this.catalogLoading.set(true);
    try {
      const id = await this.ensureInspection();
      this.foundCatalogs.set(
        await firstValueFrom(
          this.http.get<FoundCatalogs>(`/api/inspecciones/${id}/llantas-encontradas/opciones`),
        ),
      );
    } catch (e: any) {
      this.assignmentMessage.set(e?.userMessage ?? 'No se pudieron cargar los catálogos.');
    } finally {
      this.catalogLoading.set(false);
    }
  }
  newReferences() {
    return (
      this.foundCatalogs()?.referencias.filter((x) => x.marcaId === this.newTire.marcaId) ?? []
    );
  }
  retreadChanged() {
    if (!this.newTire.esReencauchada) {
      this.newTire.marcaReencaucheId = '';
      this.newTire.vida = null;
    }
    this.assignmentMessage.set('');
  }
  newTireValidation() {
    const n = this.newTire;
    if (!this.foundCatalogs()) return 'Carga los catálogos antes de guardar.';
    if (!n.serial.trim()) return 'Ingresa el serial leído físicamente.';
    if (!n.marcaId) return 'Selecciona la marca de la llanta.';
    if (!n.referenciaId) return 'Selecciona la referencia de la llanta.';
    if (!n.dimensionId) return 'Selecciona la dimensión de la llanta.';
    if (n.esReencauchada && !n.marcaReencaucheId) return 'Selecciona la marca de reencauche.';
    if (
      n.esReencauchada &&
      (n.vida === null || !Number.isInteger(n.vida) || n.vida < 2 || n.vida > 2147483647)
    )
      return 'La vida de reencauche debe ser un entero mayor o igual a 2.';
    if (
      n.profundidadInicial === null ||
      !Number.isFinite(n.profundidadInicial) ||
      n.profundidadInicial < 0 ||
      n.profundidadInicial > 100
    )
      return 'Ingresa la profundidad inicial entre 0 y 100 mm.';
    if (!this.assignmentReason.trim()) return 'Ingresa el motivo de la corrección.';
    return '';
  }
  assignmentReady() {
    if (!this.physicalDiscrepancy || !this.assignmentReason.trim()) return false;
    if (this.assignmentMode() === 'new') return !this.newTireValidation();
    return !!this.assignmentTireId && !!this.physicalIdentifier.trim();
  }
  async assignTire() {
    if (this.assigning() || this.readOnly()) return;
    if (!this.physicalDiscrepancy)
      return this.assignmentMessage.set(
        'Para instalar una llanta nueva usa Programación o Montajes. Aquí solo se corrige una discrepancia física observada.',
      );
    if (!this.assignmentReady())
      return this.assignmentMessage.set(
        this.assignmentMode() === 'new'
          ? this.newTireValidation()
          : 'Completa la identidad de la llanta y el motivo.',
      );
    this.clearMessage();
    this.assignmentMessage.set('');
    this.assigning.set(true);
    try {
      const id = await this.ensureInspection();
      const positionId = this.selected().id;
      const previous = this.positions();
      const anterior =
        this.context()
          ?.ejes.flatMap((e) => e.posiciones)
          .find((p) => p.id === positionId)?.llanta?.id ?? null;
      const isNew = this.assignmentMode() === 'new';
      const url = isNew
        ? `/api/inspecciones/${id}/llantas-encontradas`
        : `/api/inspecciones/${id}/posiciones/${positionId}/asignar`;
      const { marcaReencaucheId, vida, ...identity } = this.newTire;
      const body = isNew
        ? {
            ...identity,
            ...(identity.esReencauchada ? { marcaReencaucheId, vida } : {}),
            posicionId: positionId,
            centroId: this.physicalCenterId,
            motivo: this.assignmentReason,
            discrepanciaFisica: true,
            llantaAnteriorId: anterior,
          }
        : {
            llantaId: this.assignmentTireId,
            motivo: this.assignmentReason,
            discrepanciaFisica: true,
            identificadorFisico: this.physicalIdentifier,
            llantaAnteriorId: anterior,
          };
      const context = await firstValueFrom(this.http.post<ApiContext>(url, body));
      this.mapContext(context);
      for (const p of this.positions()) {
        const old = previous.find((x) => x.id === p.id);
        if (old && p.id !== positionId) Object.assign(p, old);
      }
      this.positions.set([...this.positions()]);
      if (context.inspeccion) this.applyPersisted(context.inspeccion, positionId);
      this.selectedId.set(positionId);
      this.assignmentOpen.set(false);
      this.notify(
        'Discrepancia física corregida. Continúa con las lecturas de esta posición.',
        'success',
      );
    } catch (e: any) {
      this.assignmentMessage.set(
        e?.userMessage ?? 'No fue posible corregir. Actualiza la búsqueda y revisa la posición.',
      );
    } finally {
      this.assigning.set(false);
    }
  }
  messageKind = signal<'success' | 'error'>('error');
  private messageTimer?: ReturnType<typeof setTimeout>;
  notify(text: string, kind: 'success' | 'error' = 'error') {
    this.clearMessage();
    this.messageKind.set(kind);
    this.message.set(text);
    if (kind === 'success') this.messageTimer = setTimeout(() => this.clearMessage(), 4500);
  }
  clearMessage() {
    if (this.messageTimer) clearTimeout(this.messageTimer);
    this.messageTimer = undefined;
    this.message.set('');
  }
  changeStage(value: 'landing' | 'summary' | 'tires' | 'novelties' | 'confirm') {
    this.clearMessage();
    this.stage.set(value);
  }
  setTab(value: 'pending' | 'history') {
    this.clearMessage();
    this.tab.set(value);
  }
  ngOnDestroy() {
    this.clearMessage();
    Object.values(this.evidenceUrls()).forEach((url) => URL.revokeObjectURL(url));
  }
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  readonly router = inject(Router);
  readonly auth = inject(AuthService);
  private inspectionId: string | null = null;
  maintenanceMessage = '';
  private maintenanceExpected: { vehicle: string; position: string; tire: string } | null = null;
  vehicles = signal<InspectionVehicle[]>([]);
  options = signal<ApiOptions>({
    condiciones: [],
    causas: [],
    recomendaciones: [],
    condicionCausas: [],
    causaRecomendaciones: [],
  });
  summary = signal<Summary>({ pendientesHoy: 0, realizadasHoy: 0, conNovedad: 0, conAlerta: 0 });
  history = signal<History[]>([]);
  context = signal<ApiContext | null>(null);
  tab = signal<'pending' | 'history'>('pending');
  stage = signal<'landing' | 'summary' | 'tires' | 'novelties' | 'confirm'>('landing');
  mileage: number | null = null;
  mismatchOpen = signal(false);
  mismatchMode = signal<'existing' | 'unknown'>('existing');
  tireResults = signal<FoundTire[]>([]);
  foundTireId = signal('');
  tireNotFound = signal(false);
  tireLookup = '';
  uploadingEvidence = signal(false);
  finishing = signal(false);
  finished = signal(false);
  readOnly = signal(false);
  foundTire = '';
  mismatchNotes = '';
  mismatchCatalogLoading = signal(false);
  mismatchLife = {
    serial: '',
    marcaId: '',
    referenciaId: '',
    dimensionId: '',
    esReencauchada: false,
    marcaReencaucheId: '',
    vida: null as number | null,
    profundidadInicial: null as number | null,
  };
  vehicleSearch = signal('');
  message = signal('');
  selectedVehicleId = signal('');
  selectedId = signal<number | string>(1);
  positions = signal<TireInspection[]>([]);
  axles = signal<DiagramAxle[]>([]);
  evidences = signal<ApiEvidence[]>([]);
  evidenceUrls = signal<Record<string, string>>({});
  regionalFilter = signal('');
  centerFilter = signal('');
  statusFilter = signal('');
  technicianFilter = signal('');
  historyStatus = signal('');
  historyRegional = signal('');
  historyCenter = signal('');
  historyVehicle = signal('');
  dateFrom = signal('');
  dateTo = signal('');
  readonly depthOptions = Array.from({ length: 51 }, (_, index) => index * 0.5);
  readonly inspectionStatusOptions = [
    { value: 'Borrador', label: 'Borrador' },
    { value: 'Finalizada', label: 'Finalizadas' },
  ];
  vehicle = computed(
    () =>
      this.vehicles().find((x) => x.id === this.selectedVehicleId()) ?? {
        id: '',
        internal: '—',
        plate: '—',
        type: 'Vehículo',
        centerId: '',
        centerCode: '—',
        centerName: 'Sin información',
        regional: '',
      },
  );
  selected = computed(
    () => this.positions().find((x) => x.id === this.selectedId()) ?? this.emptyPosition(),
  );
  regionalOptions = computed(() =>
    this.uniqueOptions(
      this.vehicles()
        .map((x) => x.regional)
        .filter(Boolean),
    ),
  );
  centerOptions = computed(() =>
    this.uniqueOptions(
      this.vehicles()
        .filter((x) => !this.regionalFilter() || x.regional === this.regionalFilter())
        .map((x) => x.centerName),
    ),
  );
  technicianOptions = computed(() =>
    this.uniqueOptions(
      this.history()
        .map((x) => x.tecnico)
        .filter(Boolean),
    ),
  );
  historyCenterOptions = computed(() => this.uniqueOptions(this.history().map((x) => x.centro)));
  vehicleOptions = computed(() =>
    this.history().map((x) => ({ value: x.id, label: `${x.placa} · ${x.numeroInterno}` })),
  );
  filteredVehicles = computed(() => {
    const term = this.normalize(this.vehicleSearch());
    return this.vehicles().filter(
      (x) =>
        (!this.regionalFilter() || x.regional === this.regionalFilter()) &&
        (!this.centerFilter() || x.centerName === this.centerFilter()) &&
        (!this.statusFilter() ||
          this.history().some((h) => h.placa === x.plate && h.estado === this.statusFilter())) &&
        (!this.technicianFilter() ||
          this.history().some(
            (h) => h.tecnico === this.technicianFilter() && h.placa === x.plate,
          )) &&
        (!term ||
          this.normalize(
            `${x.plate} ${x.internal} ${x.type} ${x.centerName} ${x.regional}`,
          ).includes(term)),
    );
  });
  filteredHistory = computed(() =>
    this.history().filter(
      (x) =>
        (!this.historyStatus() || x.estado === this.historyStatus()) &&
        (!this.historyCenter() || x.centro === this.historyCenter()) &&
        (!this.historyVehicle() || x.id === this.historyVehicle()) &&
        (!this.technicianFilter() || x.tecnico === this.technicianFilter()) &&
        (!this.historyRegional() ||
          this.vehicles().some(
            (v) => v.plate === x.placa && v.regional === this.historyRegional(),
          )) &&
        (!this.dateFrom() || x.fecha.slice(0, 10) >= this.dateFrom()) &&
        (!this.dateTo() || x.fecha.slice(0, 10) <= this.dateTo()),
    ),
  );
  completed = computed(() => this.positions().filter((x) => x.saved && x.state !== 'empty').length);
  mountedCount = computed(() => this.positions().filter((x) => x.state !== 'empty').length);
  vacantCount = computed(() => this.positions().filter((x) => x.state === 'empty').length);
  pendingCount = computed(() => this.mountedCount() - this.completed());
  alertCount = computed(
    () => Object.values(this.persistedStates()).filter((x) => x.alerts.length > 0).length,
  );
  attentionCount = computed(() => this.positions().filter((x) => x.state === 'alert').length);
  criticalCount = computed(
    () =>
      this.positions().filter((x) => x.state === 'critical' || x.state === 'inconsistency').length,
  );
  noNoveltyCount = computed(
    () =>
      this.positions().filter(
        (x) => x.saved && !x.cause && !x.notes && x.identification === 'confirmed',
      ).length,
  );
  relevantNovelties = computed(() =>
    this.positions().filter(
      (x) =>
        x.cause ||
        x.notes ||
        x.state === 'alert' ||
        x.state === 'critical' ||
        x.state === 'inconsistency' ||
        x.identification === 'existing' ||
        x.identification === 'unknown',
    ),
  );
  minimumDepth = computed(() => this.positionMinimum(this.selected()));
  diagramAxles = computed<DiagramAxle[]>(() =>
    this.axles().map((a) => ({
      ...a,
      positions: a.positions.map((p) => {
        const item = this.positions().find((x) => x.id === p.id);
        const status = this.persistedStates()[String(p.id)];
        return {
          ...p,
          tire: item?.tire ?? p.tire,
          inspectionStatus: inspectionVisualStatus(status, item?.saved ?? false),
          statusText: inspectionStatusText(status, item?.saved ?? false),
        };
      }),
    })),
  );

  async ngOnInit() {
    try {
      const [vehicles, options, summary, history, centers] = await Promise.all([
        firstValueFrom(this.http.get<ApiVehicle[]>('/api/inspecciones/vehiculos')),
        firstValueFrom(this.http.get<ApiOptions>('/api/inspecciones/opciones')),
        firstValueFrom(this.http.get<Summary>('/api/inspecciones/resumen')),
        firstValueFrom(this.http.get<History[]>('/api/inspecciones/historial')),
        firstValueFrom(this.http.get<ApiOption[]>('/api/inspecciones/centros-fisicos')),
      ]);
      this.physicalCenters.set(centers);
      this.vehicles.set(
        vehicles.map((v) => ({
          id: v.id,
          internal: v.numeroInterno,
          plate: v.placa,
          type: v.tipo,
          centerId: v.centroId,
          centerCode: v.centroCodigo,
          centerName: v.centroNombre,
          regional: v.regional ?? '',
        })),
      );
      this.options.set(options);
      this.summary.set(summary);
      this.history.set(history);
      const resume = this.route.snapshot.queryParamMap.get('inspeccionId');
      if (resume) {
        await this.resumeInspection(resume);
        return;
      }
      const requested = this.route.snapshot.queryParamMap.get('vehiculoId');
      if (requested) {
        const p = this.route.snapshot.queryParamMap;
        const position = p.get('posicionId'),
          tire = p.get('llantaId');
        if (position && tire) this.maintenanceExpected = { vehicle: requested, position, tire };
        if (vehicles.some((v) => v.id === requested)) await this.chooseVehicle(requested);
        else this.maintenanceMessage = 'Vehículo no disponible en el alcance autorizado.';
      }
    } catch {
      this.notify('No fue posible cargar Inspecciones desde el servidor.');
    }
  }
  async chooseVehicle(id: string) {
    this.clearMessage();
    try {
      const context = await firstValueFrom(
        this.http.get<ApiContext>(`/api/inspecciones/contexto/${id}`),
      );
      this.persistedStates.set({});
      this.mapContext(context);
      this.physicalCenterId =
        this.physicalCenters().length === 1 ? this.physicalCenters()[0].id : '';
      this.editingPosition.set(false);
      this.mileage = context.kilometraje ?? null;
      if (this.maintenanceExpected) {
        const e = this.maintenanceExpected;
        if (!mountMatches(context, e.vehicle, e.position, e.tire)) {
          this.maintenanceMessage =
            'El montaje cambió. Regresa a Analítica y revisa la ubicación; no se inició una inspección.';
          this.readOnly.set(true);
          return;
        }
        this.selectedId.set(e.position);
        this.maintenanceMessage =
          'Llanta y posición verificadas. Inicia la inspección para registrar nuevas mediciones.';
      }
      this.inspectionId = null;
      this.readOnly.set(false);
      this.finished.set(false);
      this.evidences.set([]);
      this.changeStage('summary');
    } catch {
      this.notify('No se pudo cargar el vehículo seleccionado.');
    }
  }
  async startInspection() {
    if (this.starting()) return;
    this.clearMessage();
    if (!this.physicalCenterId) {
      this.notify('Selecciona el centro físico de la inspección.');
      return;
    }
    if (this.maintenanceExpected) {
      const e = this.maintenanceExpected;
      try {
        const current = await firstValueFrom(
          this.http.get<ApiContext>('/api/inspecciones/contexto/' + e.vehicle),
        );
        if (!mountMatches(current, e.vehicle, e.position, e.tire)) {
          this.maintenanceMessage = 'El montaje cambió. Regresa a Analítica antes de iniciar.';
          return;
        }
      } catch {
        this.maintenanceMessage = 'No se pudo revalidar el montaje. No se inició una inspección.';
        return;
      }
    }
    if (!this.mileageValid()) {
      this.notify('Ingresa el kilometraje actual para continuar.');
      return;
    }
    this.starting.set(true);
    try {
      await this.ensureInspection();
      this.changeStage('tires');
      this.backToScheme();
      if (this.maintenanceExpected) this.selectedId.set(this.maintenanceExpected.position);
      else this.selectFirstMounted();
    } catch (error: any) {
      this.notify(error?.userMessage ?? 'No fue posible iniciar la inspección.');
    } finally {
      this.starting.set(false);
    }
  }
  select(item: DiagramPosition) {
    if (this.savingPosition()) return;
    this.clearMessage();
    this.selectedId.set(item.id);
    this.editSelected();
  }
  previous() {
    if (this.savingPosition()) return;
    this.clearMessage();
    const index = this.positions().findIndex((x) => x.id === this.selectedId());
    if (index > 0) this.selectedId.set(this.positions()[index - 1].id);
    this.editSelected();
  }
  nextPosition() {
    this.clearMessage();
    const index = this.positions().findIndex((x) => x.id === this.selectedId());
    if (index < this.positions().length - 1) this.selectedId.set(this.positions()[index + 1].id);
    this.backToScheme();
  }
  noNovelty() {
    const condition = this.options().condiciones.find(
      (x) =>
        x.codigo === 'SIN' ||
        x.codigo === 'SIN_NOVEDAD' ||
        this.normalize(x.nombre).includes('sin novedad'),
    );
    if (condition) this.selected().condition = condition.id;
    this.selected().cause = '';
    this.selected().recommendation = '';
    this.selected().notes = '';
    this.markPositionPending();
  }
  isNoNovelty() {
    const condition = this.options().condiciones.find((x) => x.id === this.selected().condition);
    return (
      condition?.codigo === 'SIN' ||
      condition?.codigo === 'SIN_NOVEDAD' ||
      this.normalize(condition?.nombre ?? '').includes('sin novedad')
    );
  }
  filteredCauses() {
    const id = this.selected().condition;
    if (!id) return [];
    const relations = this.options().condicionCausas ?? [];
    const ids = new Set(relations.filter((x) => x.origenId === id).map((x) => x.destinoId));
    const result = this.options().causas.filter((x) => ids.has(x.id));
    const selected = this.options().causas.find((x) => x.id === this.selected().cause);
    return selected && !result.some((x) => x.id === selected.id) ? [selected, ...result] : result;
  }
  filteredRecommendations() {
    const id = this.selected().cause;
    if (!id) return [];
    const relations = this.options().causaRecomendaciones ?? [];
    const ids = new Set(relations.filter((x) => x.origenId === id).map((x) => x.destinoId));
    const result = this.options().recomendaciones.filter((x) => ids.has(x.id));
    const selected = this.options().recomendaciones.find(
      (x) => x.id === this.selected().recommendation,
    );
    return selected && !result.some((x) => x.id === selected.id) ? [selected, ...result] : result;
  }
  conditionChanged(id: string) {
    this.selected().condition = id;
    this.selected().cause = '';
    this.selected().recommendation = '';
    this.markPositionPending();
  }
  causeChanged(id: string) {
    this.selected().cause = id;
    this.selected().recommendation = '';
    this.markPositionPending();
  }
  recommendationChanged(id: string) {
    this.selected().recommendation = id;
    this.markPositionPending();
  }
  async savePosition() {
    if (this.savingPosition() || this.readOnly()) return;
    this.clearMessage();
    const tire = this.selected();
    if (tire.outer === null || tire.center === null || tire.inner === null) {
      this.notify(`Falta completar profundidades en ${tire.code}.`);
      return;
    }
    if (!tire.condition || (!this.isNoNovelty() && !tire.recommendation)) {
      this.notify(
        `Falta condición${this.isNoNovelty() ? '' : ' o recomendación'} en ${tire.code}.`,
      );
      return;
    }
    this.savingPosition.set(true);
    try {
      const id = await this.ensureInspection();
      const persisted = await firstValueFrom(
        this.http.put<InspectionDetail>(`/api/inspecciones/${id}/posiciones/${tire.id}`, {
          profundidadExterior: tire.outer,
          profundidadCentro: tire.center,
          profundidadInterior: tire.inner,
          condicionId: tire.condition,
          causaId: tire.cause || null,
          recomendacionId: tire.recommendation || null,
          observaciones: tire.notes || null,
        }),
      );
      this.applyPersisted(persisted, tire.id);
      if (!tire.saved) {
        this.notify(
          'La respuesta no contiene una lectura completa persistida. Reabre la inspección para verificarla.',
        );
        return;
      }
      const index = this.positions().findIndex((x) => x.id === tire.id);
      const ordered = [...this.positions().slice(index + 1), ...this.positions().slice(0, index)];
      const next = ordered.find((x) => x.state !== 'empty' && !x.saved);
      if (next) {
        this.selectedId.set(next.id);
        this.notify('Posición guardada correctamente.', 'success');
      } else {
        this.notify('Todas las posiciones obligatorias están completas.', 'success');
      }
    } catch (error: any) {
      this.notify(error?.userMessage ?? 'No fue posible guardar la posición.');
    } finally {
      this.savingPosition.set(false);
    }
    if (tire.saved) this.backToScheme();
  }
  openMismatch() {
    this.mismatchMode.set('existing');
    this.tireResults.set([]);
    this.foundTireId.set('');
    this.tireNotFound.set(false);
    this.tireLookup = '';
    this.foundTire = '';
    this.mismatchNotes = '';
    this.mismatchLife = {
      serial: '',
      marcaId: '',
      referenciaId: '',
      dimensionId: '',
      esReencauchada: false,
      marcaReencaucheId: '',
      vida: null,
      profundidadInicial: null,
    };
    this.mismatchOpen.set(true);
  }
  async toggleTireNotFound(value: boolean) {
    this.tireNotFound.set(value);
    if (!value) return;
    this.mismatchCatalogLoading.set(true);
    try {
      const id = await this.ensureInspection();
      this.foundCatalogs.set(
        await firstValueFrom(
          this.http.get<FoundCatalogs>(`/api/inspecciones/${id}/llantas-encontradas/opciones`),
        ),
      );
    } catch (error: any) {
      this.notify(error?.userMessage ?? 'No se pudieron cargar los catálogos.');
    } finally {
      this.mismatchCatalogLoading.set(false);
    }
  }
  mismatchRetreadChanged() {
    if (!this.mismatchLife.esReencauchada) {
      this.mismatchLife.marcaReencaucheId = '';
      this.mismatchLife.vida = null;
    }
  }
  async searchTire() {
    try {
      const id = await this.ensureInspection();
      this.tireResults.set(
        await firstValueFrom(
          this.http.get<FoundTire[]>('/api/inspecciones/llantas/buscar', {
            params: { termino: this.tireLookup, modo: 'identificacion', inspeccionId: id },
          }),
        ),
      );
    } catch {
      this.notify('No fue posible buscar la llanta.');
    }
  }
  mismatchReady() {
    if (this.mismatchMode() === 'existing') return !!this.foundTireId();
    const n = this.mismatchLife;
    return (
      this.tireNotFound() &&
      !!this.foundTire.trim() &&
      !!n.serial.trim() &&
      !!n.marcaId &&
      !!n.referenciaId &&
      !!n.dimensionId &&
      n.profundidadInicial !== null &&
      n.profundidadInicial >= 0 &&
      n.profundidadInicial <= 100 &&
      (!n.esReencauchada || (!!n.marcaReencaucheId && !!n.vida && n.vida >= 2))
    );
  }
  async reportMismatch() {
    this.clearMessage();
    try {
      const id = await this.ensureInspection();
      const tire = this.selected();
      const found = this.tireResults().find((x) => x.id === this.foundTireId());
      const result = await firstValueFrom(
        this.http.post<{ id: string }>(`/api/inspecciones/${id}/inconsistencias`, {
          posicionId: tire.id,
          llantaEncontradaId: this.mismatchMode() === 'existing' ? found?.id : null,
          llantaNoEncontrada: this.mismatchMode() === 'unknown',
          identificadorEncontrado: found?.codigo ?? this.foundTire,
          observacion: this.mismatchNotes || null,
          ...(this.mismatchMode() === 'unknown'
            ? {
                fichaSerial: this.mismatchLife.serial,
                fichaMarcaId: this.mismatchLife.marcaId,
                fichaReferenciaId: this.mismatchLife.referenciaId,
                fichaDimensionId: this.mismatchLife.dimensionId,
                fichaEsReencauchada: this.mismatchLife.esReencauchada,
                fichaMarcaReencaucheId: this.mismatchLife.marcaReencaucheId || null,
                fichaVida: this.mismatchLife.vida,
                fichaProfundidadInicial: this.mismatchLife.profundidadInicial,
              }
            : {}),
        }),
      );
      tire.state = 'inconsistency';
      tire.identification = this.mismatchMode() === 'existing' ? 'existing' : 'unknown';
      tire.foundTire = found;
      tire.foundLabel = found
        ? `Reportada físicamente: ${found.codigo} · ${found.serial}`
        : `Llanta no encontrada: ${this.foundTire}`;
      tire.inconsistencyId = result.id;
      this.persistedStates.update((states) => ({
        ...states,
        [String(tire.id)]: {
          ...(states[String(tire.id)] ?? {
            valid: false,
            novelty: false,
            alerts: [],
            inconsistencies: [],
          }),
          inconsistencies: [
            ...(states[String(tire.id)]?.inconsistencies ?? []),
            `PendienteAutorizacion: ${tire.foundLabel}`,
          ],
        },
      }));
      this.positions.set([...this.positions()]);
      this.mismatchOpen.set(false);
      this.notify('Pendiente de validación por supervisor. El montaje oficial no fue modificado.');
    } catch (error: any) {
      this.notify(error?.userMessage ?? 'No fue posible registrar la inconsistencia.');
    }
  }
  async uploadEvidence(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (
      !['image/jpeg', 'image/png', 'application/pdf'].includes(file.type) ||
      file.size > 10_000_000
    ) {
      this.notify('Adjunta JPG, PNG o PDF de máximo 10 MB.');
      input.value = '';
      return;
    }
    this.uploadingEvidence.set(true);
    try {
      const id = await this.ensureInspection();
      const body = new FormData();
      body.append('archivo', file, file.name);
      const inconsistency = this.selected().inconsistencyId;
      await firstValueFrom(
        this.http.post(
          `/api/inspecciones/${id}/evidencias${inconsistency ? `?inconsistenciaId=${inconsistency}` : ''}`,
          body,
        ),
      );
      await this.loadEvidences();
    } catch {
      this.notify('No fue posible adjuntar la evidencia.');
    } finally {
      this.uploadingEvidence.set(false);
      input.value = '';
    }
  }
  async loadEvidences() {
    if (!this.inspectionId) return;
    const items = await firstValueFrom(
      this.http.get<ApiEvidence[]>(`/api/inspecciones/${this.inspectionId}/evidencias`),
    );
    this.evidences.set(items);
    for (const item of items.filter(
      (x) => x.mimeType.startsWith('image/') && !this.evidenceUrls()[x.id],
    )) {
      const blob = await firstValueFrom(
        this.http.get(`/api/inspecciones/evidencias/${item.id}/archivo`, { responseType: 'blob' }),
      );
      this.evidenceUrls.update((x) => ({ ...x, [item.id]: URL.createObjectURL(blob) }));
    }
  }
  async downloadEvidence(e: ApiEvidence) {
    const blob = await firstValueFrom(
      this.http.get(`/api/inspecciones/evidencias/${e.id}/archivo`, { responseType: 'blob' }),
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = e.nombreArchivo;
    a.click();
    URL.revokeObjectURL(url);
  }
  async finish() {
    this.clearMessage();
    if (!this.inspectionId || this.pendingCount()) return;
    this.finishing.set(true);
    try {
      await firstValueFrom(this.http.post(`/api/inspecciones/${this.inspectionId}/finalizar`, {}));
      this.notify('Inspección finalizada.', 'success');
      this.finished.set(true);
      this.readOnly.set(true);
      await this.reloadSummary();
    } catch (error: any) {
      this.notify(error?.userMessage ?? 'No fue posible finalizar la inspección.');
    } finally {
      this.finishing.set(false);
    }
  }
  async openInspection(item: History) {
    this.clearMessage();
    try {
      const vehicle = this.vehicles().find(
        (x) => x.plate === item.placa && x.internal === item.numeroInterno,
      );
      if (!vehicle) {
        await this.resumeInspection(item.id);
        return;
      }
      const [context, detail] = await Promise.all([
        firstValueFrom(this.http.get<ApiContext>(`/api/inspecciones/contexto/${vehicle.id}`)),
        firstValueFrom(this.http.get<InspectionDetail>(`/api/inspecciones/${item.id}`)),
      ]);
      this.restoreInspection(detail, context);
    } catch {
      this.notify('No fue posible abrir la inspección.');
    }
  }

  inspectAnother() {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { inspeccionId: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    this.changeStage('landing');
    this.setTab('pending');
    this.inspectionId = null;
    this.readOnly.set(false);
    this.finished.set(false);
  }
  mileageValid() {
    return (
      this.mileage !== null &&
      this.mileage >= 0 &&
      (this.context()?.kilometraje === null ||
        this.context()?.kilometraje === undefined ||
        this.mileage >= this.context()!.kilometraje!)
    );
  }
  pendingPositions() {
    return this.positions()
      .filter((x) => x.state !== 'empty' && !x.saved)
      .map((x) => x.code)
      .join(', ');
  }
  positionMinimum(item: TireInspection) {
    const values = [item.outer, item.center, item.inner].filter((x): x is number => x !== null);
    return values.length ? Math.min(...values) : null;
  }
  optionName(items: ApiOption[], id: string) {
    return items.find((x) => x.id === id)?.nombre ?? 'Sin información';
  }
  formatBytes(bytes: number) {
    return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
  }
  private mapContext(context: ApiContext) {
    this.context.set(context);
    this.selectedVehicleId.set(context.vehiculoId);
    const mapped: TireInspection[] = [];
    const axles = context.ejes.map((e) => ({
      id: e.id,
      name: e.nombre,
      type: e.tipo ?? '',
      positions: e.posiciones.map((p) => {
        const item: TireInspection = {
          id: p.id,
          code: p.codigo,
          side: p.lado,
          tire: p.llanta ? (p.llanta.serial ?? p.llanta.codigo) : 'Sin llanta',
          brand: p.llanta?.marca ?? '',
          reference: p.llanta?.referencia ?? '',
          dimension: p.llanta?.dimension ?? '',
          esReencauchada: p.llanta?.esReencauchada,
          marcaReencaucheId: p.llanta?.marcaReencaucheId,
          marcaReencauche: p.llanta?.marcaReencauche,
          referenciaReencaucheId: p.llanta?.referenciaReencaucheId,
          referenciaReencauche: p.llanta?.referenciaReencauche,
          numeroReencauches: p.llanta?.numeroReencauches,
          vida: p.llanta?.vida,
          state: p.llanta ? 'normal' : 'empty',
          outer: null,
          center: null,
          inner: null,
          condition: '',
          cause: '',
          recommendation: '',
          notes: '',
          saved: false,
          identification: p.llanta ? 'confirmed' : 'vacant',
        };
        mapped.push(item);
        return item;
      }),
    }));
    this.positions.set(mapped);
    this.axles.set(axles);
    this.selectedId.set(mapped.find((x) => x.state !== 'empty')?.id ?? mapped[0]?.id ?? 1);
  }
  private async reloadSummary() {
    this.summary.set(await firstValueFrom(this.http.get<Summary>('/api/inspecciones/resumen')));
    this.history.set(await firstValueFrom(this.http.get<History[]>('/api/inspecciones/historial')));
  }
  private async ensureInspection(): Promise<string> {
    if (this.inspectionId) return this.inspectionId;
    if (this.creatingInspection) return this.creatingInspection;
    if (this.mileage === null || !this.physicalCenterId)
      throw { userMessage: 'Completa kilometraje y centro físico de inspección.' };
    this.creatingInspection = firstValueFrom(
      this.http.post<ApiInspection>('/api/inspecciones', {
        vehiculoId: this.selectedVehicleId(),
        centroId: this.physicalCenterId,
        kilometraje: this.mileage,
        observaciones: null,
      }),
    ).then((created) => {
      this.inspectionId = created.id;
      this.rememberInspection(created.id);
      return created.id;
    });
    try {
      return await this.creatingInspection;
    } finally {
      this.creatingInspection = null;
    }
  }
  private selectFirstMounted() {
    const item = this.positions().find((x) => x.state !== 'empty');
    if (item) this.selectedId.set(item.id);
  }
  private uniqueOptions(values: string[]) {
    return [...new Set(values)].sort().map((value) => ({ value, label: value }));
  }
  private normalize(value: string) {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLocaleLowerCase('es');
  }
  private emptyPosition(): TireInspection {
    return {
      id: 1,
      code: '—',
      side: '',
      tire: 'Sin información',
      brand: '',
      reference: '',
      dimension: '',
      state: 'empty',
      outer: null,
      center: null,
      inner: null,
      condition: '',
      cause: '',
      recommendation: '',
      notes: '',
      saved: false,
      identification: 'vacant',
    };
  }
}
