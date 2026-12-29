import { GiroRinForm } from './giro-rin-form';
import { MountWorkList } from './mount-work-list';
import { MountAssignment, MountAssignmentEditor, retirementLabel } from './mount-assignment';
import {
  RetirementChange,
  RetirementChangeEditor,
  emptyRetirementChange,
  retirementBlock,
  retirementPayload,
} from './retirement-change';
import { HttpClient } from '@angular/common/http';
import { CommonModule } from '@angular/common';
import { Component, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom, timeout } from 'rxjs';
import {
  MOUNT_TYPES,
  REPAIR_TYPES,
  ROTATION_TYPES,
  scopeLabel,
  workTypeLabel,
} from '../activities/work-type-labels';
import { CatalogsApi } from '../../core/services/catalogs-api';
import { AuthService } from '../../core/auth/auth.service';
import {
  DiagramAxle,
  DiagramPosition,
  VehicleAxleDiagram,
} from '../../shared/vehicle-axle-diagram';
import { VehicleDetail, VehicleSummary } from '../vehicles/vehicles-api';
interface RequestRow {
  id: string;
  tipo: string;
  estado: string;
  centro: string;
  llanta: string;
  motivo: string;
  centroDestinoId: string | null;
  fechaRecepcionDestino: string | null;
}
const SEND_TIMEOUT_MS = 30000;
const NOT_ASSIGNED =
  'No tienes acceso a este trabajo: solo el técnico asignado puede abrirlo y ejecutarlo.';
@Component({
  host: { class: 'edinsa-workflow' },
  selector: 'app-movements-page',
  imports: [
    GiroRinForm,
    CommonModule,
    FormsModule,
    VehicleAxleDiagram,
    MountAssignmentEditor,
    RetirementChangeEditor,
    MountWorkList,
  ],
  templateUrl: './movements-page.html',
  styleUrls: ['../../shared/operational-workflow.scss', './movements-page.scss'],
})
export class MovementsPage implements OnInit {
  private http = inject(HttpClient);
  private catalogs = inject(CatalogsApi);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  @ViewChild(MountWorkList) workList?: MountWorkList;
  readonly label = workTypeLabel;
  readonly scopeLabel = scopeLabel;
  sending = signal(false);
  confirmation = signal('');
  activityPending = signal(false);
  tiresVersion = 0;
  readonly auth = inject(AuthService);
  vehicles = signal<VehicleSummary[]>([]);
  detail = signal<VehicleDetail | null>(null);
  available = signal<any[]>([]);
  centers = signal<any[]>([]);
  requests = signal<RequestRow[]>([]);
  busy = signal(false);
  messageKind = signal('info');
  message = signal('');
  refreshWarning = signal('');
  stage: 'vehicle' | 'positions' | 'confirm' = 'vehicle';
  removalDestination = '';
  vehicleLoading = signal(false);
  vehicleSearchError = signal('');
  private searchVersion = 0;
  vehicleSearch = '';
  tireSearch = '';
  vehicleId = '';
  type = 'Montaje';
  tireId = '';
  /** Posición de origen → posición destino de cada llanta que se mueve. */
  rotation: Record<string, string> = {};
  destinationCenterId = '';
  reason = '';
  notes = '';
  mileage: number | null = null;
  selectedPosition = signal<DiagramPosition | null>(null);
  activityId = '';
  setModeActive = true;
  editingPlan = false;
  planDraft: MountAssignment[] = [];
  planSelected: Record<string, boolean> = {};
  assignments: MountAssignment[] = [];
  planned = signal<{
    tecnico?: string;
    fechaProgramada?: string;
    tipo: string;
    vehiculoId: string;
    motivo: string;
    observaciones: string;
    alcance?: string[];
    asignaciones: MountAssignment[];
  } | null>(null);

  confirmMode = signal(false);
  confirmTipo = signal('');
  flow: 'planned' | 'unplanned' | 'rotation' | 'other' = 'unplanned';
  schedules = signal<
    {
      id: string;
      vehiculo: string;
      tipo: string;
      estado: string;
      fecha: string;
      tecnico?: string;
      ajeno: boolean;
    }[]
  >([]);
  scheduleLoading = signal(false);
  scheduleError = signal('');
  schedulesLoaded = false;
  async chooseFlow(flow: typeof this.flow) {
    if (this.busy()) return;
    this.stage = 'vehicle';
    this.flow = flow;
    this.activityId = '';
    this.planned.set(null);
    this.editingPlan = false;
    this.planSelected = {};
    this.confirmMode.set(false);
    this.activityPending.set(false);
    this.setMode(flow === 'unplanned');
    this.resetSelection();
    if (flow === 'rotation') this.type = 'Rotación';
    if (flow === 'other') this.type = 'Desmontaje';
    if (flow === 'planned') await this.loadSchedules();
  }
  async loadSchedules() {
    if (this.scheduleLoading()) return;
    this.scheduleLoading.set(true);
    this.scheduleError.set('');
    try {
      const manage =
        this.auth.has('programacion.consultar') || this.auth.has('programacion.administrar');
      const rows = await firstValueFrom(
        this.http.get<any[]>(manage ? '/api/programacion' : '/api/mis-actividades'),
      );
      const groups = new Set<string>();
      this.schedules.set(
        rows
          .filter(
            (x) =>
              MOUNT_TYPES.includes(x.tipo) &&
              !['Cumplida', 'Finalizada', 'Cancelada'].includes(x.estado),
          )
          .filter((x) => {
            const key = x.grupoProgramacionId ?? x.id;
            if (groups.has(key)) return false;
            groups.add(key);
            return true;
          })
          .map((x) => ({
            id: x.id,
            vehiculo: x.vehiculo,
            tipo: x.tipo,
            estado: x.estado,
            fecha: x.fin ?? x.fechaFin ?? x.inicio ?? x.fecha,
            tecnico: x.tecnicoNombre ?? x.tecnico,
            ajeno: this.assignedToOther(x.tecnico),
          })),
      );
      this.schedulesLoaded = true;
    } catch (e: any) {
      this.scheduleError.set(e?.userMessage ?? 'No fue posible consultar las programaciones.');
    } finally {
      this.scheduleLoading.set(false);
    }
  }
  async openSchedule(id: string) {
    if (this.busy()) return;
    this.stage = 'vehicle';
    this.flow = 'planned';
    this.activityId = id;
    this.planned.set(null);
    this.detail.set(null);
    this.editingPlan = false;
    this.planSelected = {};
    this.message.set('');
    this.confirmMode.set(false);
    this.busy.set(true);
    try {
      const plan = await firstValueFrom(
        this.http.get<NonNullable<ReturnType<typeof this.planned>>>(
          '/api/actividades/' + id + '/montaje',
        ),
      );
      this.vehicleId = plan.vehiculoId;
      const vehicle = await firstValueFrom(
        this.http.get<VehicleDetail>('/api/operaciones/vehiculos/' + plan.vehiculoId),
      );
      this.acceptDetail(vehicle);
      this.setPlan(plan);
    } catch (e: any) {
      this.notify('error', this.errorText(e, 'No se pudo cargar la programación.'));
    } finally {
      this.busy.set(false);
    }
  }
  async showWorkVehicle(id: string) {
    if (this.busy()) return;
    this.vehicleId = id;
    await this.loadVehicle();
  }
  selectPositionId(id: string) {
    const p = this.axles()
      .flatMap((a) => a.positions)
      .find((p) => p.id === id);
    if (p) this.select(p);
  }
  positionLabel(id: string) {
    return this.positions().find((p) => p.id === id)?.codigo ?? id;
  }
  incomingTire(p: MountAssignment) {
    return [p.serial || p.codigo || p.llantaId, p.marcaReferencia, p.dimension]
      .filter(Boolean)
      .join(' · ');
  }
  /** Vacío si no hay retirada o la posición ya no tiene la llanta que se iba a retirar. */
  outgoingTire(p: MountAssignment) {
    const current = this.positions().find((x) => x.id === p.posicionId);
    if (!p.llantaActualId || current?.llantaId !== p.llantaActualId) return '';
    return current.llantaSerial || current.llantaCodigo || '';
  }
  mileageReady() {
    return (
      this.detail() !== null &&
      this.mileage !== null &&
      Number.isFinite(this.mileage) &&
      this.mileage >= (this.detail()?.kilometraje ?? 0)
    );
  }
  canSubmitOperation() {
    if (this.type === 'Rotación')
      return (
        !this.busy() &&
        !this.activityPending() &&
        this.mileageReady() &&
        !!this.reason.trim() &&
        !this.rotationError()
      );
    return (
      !this.busy() &&
      !this.activityPending() &&
      this.mileageReady() &&
      !!this.reason.trim() &&
      !!this.selectedPosition() &&
      !!this.tireId &&
      (!['Desmontaje', 'Reemplazar llanta'].includes(this.type) || !!this.removalDestination) &&
      (!(this.type === 'Traslado' || this.removalDestination === 'Traslado') ||
        !!this.destinationCenterId)
    );
  }

  private mileageVehicleId = '';
  acceptDetail(detail: VehicleDetail) {
    const minimum = detail.kilometraje ?? 0;
    this.mileage =
      this.mileageVehicleId === detail.id && this.mileage !== null && Number.isFinite(this.mileage)
        ? Math.max(this.mileage, minimum)
        : minimum;
    this.mileageVehicleId = detail.id;
    this.detail.set(detail);
  }
  private mileageValid() {
    const minimum = this.detail()?.kilometraje ?? 0;
    if (this.mileage === null || !Number.isFinite(this.mileage) || this.mileage < minimum) {
      this.messageKind.set('error');
      this.message.set(
        'El kilometraje actual debe ser igual o superior a ' +
          minimum.toLocaleString('es-CO') +
          ' km.',
      );
      return false;
    }
    return true;
  }
  private refreshVersion = 0;
  private availableVersion = 0;
  positions = computed(() => this.detail()?.ejes.flatMap((e) => e.posiciones) ?? []);
  axles = computed<DiagramAxle[]>(
    () =>
      this.detail()?.ejes.map((e) => ({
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
      })) ?? [],
  );
  setRotation(from: string, to: string) {
    const next = { ...this.rotation, [from]: to };
    if (!to) delete next[from];
    this.rotation = next;
  }
  rotationMoves() {
    return this.positions()
      .filter((p) => p.llantaId && this.rotation[p.id])
      .map((p) => ({
        llantaId: p.llantaId!,
        posicionOrigenId: p.id,
        posicionDestinoId: this.rotation[p.id],
      }));
  }
  /** Llanta que llegaría a la posición con los movimientos elegidos. */
  rotationIncoming(positionId: string) {
    return this.positions()
      .filter((p) => this.rotation[p.id] === positionId)
      .map((p) => p.llantaSerial || p.llantaCodigo)
      .join(', ');
  }
  /** Vacío cuando la rotación está completa; nada se intercambia automáticamente. */
  rotationError(): string {
    const moves = this.rotationMoves();
    if (!moves.length) return 'Elige al menos una llanta y su nueva posición.';
    const targets = new Set<string>();
    for (const move of moves) {
      const target = this.positions().find((p) => p.id === move.posicionDestinoId);
      if (targets.has(move.posicionDestinoId))
        return `Dos llantas no pueden ir a la posición ${target?.codigo}.`;
      targets.add(move.posicionDestinoId);
      if (target?.llantaId && !this.rotation[target.id])
        return `La posición ${target.codigo} tiene la llanta ${target.llantaSerial || target.llantaCodigo}: indica a dónde va.`;
    }
    return '';
  }
  private async submitRotation() {
    if (!this.mileageValid()) return;
    if (!this.reason.trim()) return this.notify('error', 'El motivo es obligatorio.');
    if (this.rotationError()) return this.notify('error', this.rotationError());
    const moves = this.rotationMoves();
    const [first, second] = moves;
    const swap =
      moves.length === 2 &&
      first.posicionDestinoId === second.posicionOrigenId &&
      second.posicionDestinoId === first.posicionOrigenId;
    const common = {
      tipo: 'Rotación',
      motivo: this.reason,
      observaciones: this.notes || null,
      kilometrajeVehiculo: this.mileage,
      actividadProgramadaId: this.activityId || null,
    };
    // Un movimiento a una posición libre o un cruce entre dos usa la solicitud simple.
    await this.sendOperation(
      moves.length === 1 || swap
        ? {
            ...common,
            ...first,
            tipoDestino: 'Posicion',
            llantaDesplazadaId: swap ? second.llantaId : null,
            posicionDestinoDesplazadaId: swap ? first.posicionOrigenId : null,
            destinoDesplazada: swap ? 'Posicion' : null,
          }
        : { ...common, rotaciones: moves },
    );
  }
  async ngOnInit() {
    this.activityId = this.route.snapshot.queryParamMap.get('actividadId') ?? '';
    if (this.activityId) {
      const tipo = this.route.snapshot.queryParamMap.get('tipo') ?? '';
      const isRotation = ROTATION_TYPES.includes(tipo);
      if (isRotation) {
        this.flow = 'rotation';
        this.type = 'Rotación';
        this.setModeActive = false;
        this.vehicleId = this.route.snapshot.queryParamMap.get('vehiculoId') ?? '';
        if (this.vehicleId) await this.loadVehicle();
        await this.loadPendingState();
      } else if (MOUNT_TYPES.includes(tipo)) {
        this.flow = 'planned';
        try {
          const plan = await firstValueFrom(
            this.http.get<NonNullable<ReturnType<typeof this.planned>>>(
              '/api/actividades/' + this.activityId + '/montaje',
            ),
          );
          this.setPlan(plan);
          this.vehicleId = plan.vehiculoId;
          this.acceptDetail(
            await firstValueFrom(
              this.http.get<VehicleDetail>('/api/operaciones/vehiculos/' + this.vehicleId),
            ),
          );
        } catch (e: any) {
          this.notify(
            'error',
            this.errorText(
              e,
              'No se pudo cargar la asignación. Solicita revisar la programación.',
            ),
          );
        }
      } else {
        this.confirmMode.set(true);
        this.confirmTipo.set(tipo);
        this.flow = 'other';
        this.setModeActive = false;
        // Cualquier tipo distinto de 'Montaje' exige una posición ocupada en select().
        this.type = tipo;
        this.vehicleId = this.route.snapshot.queryParamMap.get('vehiculoId') ?? '';
        if (this.vehicleId) await this.loadVehicle();
        const posicionId = this.route.snapshot.queryParamMap.get('posicionId') ?? '';
        if (posicionId) this.selectPositionId(posicionId);
        if (this.detail()) this.stage = 'positions';
        else if (!this.vehicleId) this.stage = 'confirm';
      }
      return;
    }
    this.vehicleId = this.route.snapshot.queryParamMap.get('vehiculoId') ?? '';
    await this.refresh();
  }
  async searchVehicles() {
    const version = ++this.searchVersion;
    this.vehicleLoading.set(true);
    this.vehicleSearchError.set('');
    try {
      const page = await firstValueFrom(
        this.http.get<{ items: VehicleSummary[] }>('/api/operaciones/vehiculos', {
          params: { search: this.vehicleSearch.trim(), pageSize: 100 },
        }),
      );
      if (version === this.searchVersion) this.vehicles.set(page.items);
    } catch (e: any) {
      if (version === this.searchVersion) {
        this.vehicles.set([]);
        this.vehicleSearchError.set(e?.userMessage ?? 'No fue posible buscar vehículos.');
      }
    } finally {
      if (version === this.searchVersion) this.vehicleLoading.set(false);
    }
  }
  async loadVehicle() {
    this.stage = 'vehicle';
    this.assignments = [];
    this.resetSelection();
    this.detail.set(null);
    this.available.set([]);
    await this.refresh();
  }
  private async updateAvailable(vehicleId: string) {
    const version = ++this.availableVersion;
    const tires = await firstValueFrom(
      this.http.get<any[]>('/api/operaciones/llantas-disponibles', {
        params: { vehiculoId: vehicleId, buscar: this.tireSearch },
      }),
    );
    if (version === this.availableVersion && vehicleId === this.vehicleId)
      this.available.set(tires);
  }
  async loadAvailable() {
    if (!this.vehicleId) return;
    try {
      await this.updateAvailable(this.vehicleId);
    } catch (e: any) {
      this.refreshWarning.set(
        e?.userMessage ?? 'No se pudieron consultar las llantas disponibles.',
      );
    }
  }
  select(p: DiagramPosition) {
    const raw = this.positions().find((x) => x.id === p.id);
    if (this.type === 'Montaje' && raw?.llantaId) {
      this.notify('error', 'Para montar, selecciona una posición libre.');
      return;
    }
    if (this.type !== 'Montaje' && !raw?.llantaId) {
      this.notify('error', 'Selecciona una posición que tenga llanta.');
      return;
    }
    this.selectedPosition.set(p);
    if (this.type !== 'Reemplazar llanta') this.tireId = raw?.llantaId ?? this.tireId;
  }
  resetSelection() {
    this.selectedPosition.set(null);
    this.tireId = '';
    this.rotation = {};
    this.destinationCenterId = '';
    this.removalDestination = '';
  }
  private resetForm() {
    this.resetSelection();
    this.reason = '';
    this.notes = '';
    this.mileage = null;
  }
  async submit() {
    if (this.busy() || this.activityPending()) return;
    if (this.type === 'Rotación') return this.submitRotation();
    const source = this.selectedPosition();
    if (!this.tireId || (this.type !== 'Montaje' && !source))
      return this.notify('error', 'Selecciona la llanta o posición origen.');
    if (this.type === 'Montaje' && !source)
      return this.notify('error', 'Selecciona la posición destino libre.');
    if (!this.mileageValid()) return;
    if (!this.reason.trim()) return this.notify('error', 'El motivo es obligatorio.');
    if (['Desmontaje', 'Reemplazar llanta'].includes(this.type) && !this.removalDestination)
      return this.notify('error', 'Selecciona el destino de la llanta saliente.');
    if (
      (this.type === 'Traslado' || this.removalDestination === 'Traslado') &&
      !this.destinationCenterId
    )
      return this.notify('error', 'Selecciona el centro destino.');
    if (this.type === 'Reemplazar llanta') {
      const current = this.positions().find((p) => p.id === source?.id)?.llantaId;
      if (!source || !current || current === this.tireId)
        return this.notify(
          'error',
          'Selecciona una posición ocupada y una llanta nueva diferente.',
        );
      this.assignments = [
        {
          posicionId: String(source.id),
          llantaId: this.tireId,
          llantaActualId: current,
          destinoRetirada: this.removalDestination,
          centroRetiradaId: this.destinationCenterId || null,
        },
      ];
      return this.submitSet('Reemplazar llanta');
    }
    const destination = this.type === 'Montaje' ? source?.id : null;

    const body = {
      tipo: this.type,
      llantaId: this.tireId,
      posicionOrigenId: this.type === 'Montaje' ? null : source?.id,
      posicionDestinoId: destination,
      tipoDestino: this.destinationType(),
      centroDestinoId:
        this.type === 'Traslado' || this.removalDestination === 'Traslado'
          ? this.destinationCenterId
          : null,
      llantaDesplazadaId: null,
      posicionDestinoDesplazadaId: null,
      destinoDesplazada: null,
      motivo: this.reason,
      observaciones: this.notes || null,
      kilometrajeVehiculo: this.mileage,
      actividadProgramadaId: this.activityId || null,
    };
    await this.sendOperation(body);
  }
  private async sendOperation(body: object) {
    this.startSending();
    try {
      const result = await this.send<RequestRow>('/api/operaciones/solicitudes', body);
      const executed = result.estado === 'EJECUTADO';
      const scheduledRotation = !!this.activityId && this.type === 'Rotación' && !executed;
      if (scheduledRotation) this.activityPending.set(true);
      this.succeed(
        executed
          ? 'Operación ejecutada.'
          : scheduledRotation
            ? 'Solicitud enviada para autorización. La rotación programada queda pendiente de autorización.'
            : 'Solicitud enviada para autorización. No se ha modificado el inventario.',
      );
      this.resetForm();
    } catch (e: any) {
      this.sendFailed(e, 'No fue posible registrar la solicitud.');
      return;
    } finally {
      this.stopSending();
    }
    await this.reloadAfterSend();
  }
  destinationType() {
    if (this.type === 'Desmontaje') return this.removalDestination;
    return this.type === 'Montaje' || this.type === 'Rotación'
      ? 'Posicion'
      : this.type === 'Reparación'
        ? 'Reparacion'
        : this.type;
  }
  async refresh() {
    const version = ++this.refreshVersion;
    const vehicleId = this.vehicleId;
    const searchVersion = ++this.searchVersion;
    this.vehicleLoading.set(false);
    const current = () => version === this.refreshVersion && vehicleId === this.vehicleId;
    const tasks: { name: string; run: () => Promise<void> }[] = [
      {
        name: 'lista de vehículos',
        run: async () => {
          const page = await firstValueFrom(
            this.http.get<{ items: VehicleSummary[] }>('/api/operaciones/vehiculos', {
              params: { search: this.vehicleSearch.trim(), pageSize: 100 },
            }),
          );
          if (current() && searchVersion === this.searchVersion) this.vehicles.set(page.items);
        },
      },
      {
        name: 'solicitudes',
        run: async () => {
          const rows = await firstValueFrom(
            this.http.get<RequestRow[]>('/api/operaciones/solicitudes'),
          );
          if (current()) this.requests.set(rows);
        },
      },
    ];
    if (!this.centers().length)
      tasks.push({
        name: 'centros',
        run: async () => {
          const centers = await firstValueFrom(this.catalogs.all('centros', true));
          if (current()) this.centers.set(centers);
        },
      });
    if (vehicleId)
      tasks.push(
        {
          name: 'vehículo, diagrama y trazabilidad',
          run: async () => {
            const detail = await firstValueFrom(
              this.http.get<VehicleDetail>('/api/operaciones/vehiculos/' + vehicleId),
            );
            if (current()) this.acceptDetail(detail);
          },
        },
        { name: 'llantas disponibles', run: () => this.updateAvailable(vehicleId) },
      );
    const results = await Promise.allSettled(tasks.map((task) => task.run()));
    if (!current()) return;
    const failed = tasks
      .filter((_, index) => results[index].status === 'rejected')
      .map((task) => task.name);
    this.refreshWarning.set(
      failed.length
        ? 'No se pudo actualizar: ' +
            failed.join('; ') +
            '. Los datos de esas secciones pueden estar desactualizados. Puedes reintentar sin repetir la operación.'
        : '',
    );
  }
  setMode(active: boolean) {
    this.setModeActive = active;
    if (!active && ['Montaje', 'Reemplazar llanta'].includes(this.type)) this.type = 'Desmontaje';
    this.assignments = [];
    this.message.set('');
  }
  async submitSet(tipo = '') {
    if (this.busy()) return;
    tipo =
      tipo ||
      (this.assignments.length > 1
        ? 'Cambio de juego'
        : this.assignments[0]?.llantaActualId
          ? 'Reemplazar llanta'
          : 'Montaje');
    if (!this.assignments.length || !this.reason.trim())
      return this.notify('error', 'Asigna llantas e ingresa el motivo.');
    if (!this.mileageValid()) return;
    if (!this.canSubmitSet()) return this.notify('error', this.setBlockReason());
    const positions = this.assignments.map((a) => this.positionLabel(a.posicionId)).join(', ');
    this.startSending();
    try {
      await this.send('/api/operaciones/solicitudes', {
        tipo,
        vehiculoId: this.vehicleId,
        asignaciones: this.assignments,
        motivo: this.reason,
        observaciones: this.notes,
        kilometrajeVehiculo: this.mileage,
      });
      this.succeed(
        `${workTypeLabel(tipo)} enviado para autorización. Vehículo ${this.vehicleName()}, ` +
          `posiciones ${positions}. Queda pendiente de autorización; no se ha modificado el inventario. ` +
          'La llanta aún no está montada: cuando Autorizaciones apruebe, ejecútala en ' +
          '«Trabajos y correcciones»; el diagrama cambia al ejecutar.',
      );
      this.assignments = [];
      this.reason = '';
      this.notes = '';
      this.stage = 'vehicle';
    } catch (e: any) {
      this.sendFailed(e, 'No fue posible enviar el montaje.');
      return;
    } finally {
      this.stopSending();
    }
    void this.reloadAfterSend();
  }
  canExecutePlan(): boolean {
    if (this.editingPlan || !this.planned() || this.assignedToOther(this.planned()!.tecnico))
      return false;
    return this.selectedApproved().length > 0 && !this.retirementBlockReason();
  }
  planBlockReason(): string {
    const plan = this.planned();
    if (!plan || this.busy()) return '';
    if (this.assignedToOther(plan.tecnico))
      return `Solo el técnico asignado (${plan.tecnico}) puede ejecutar este trabajo.`;
    if (!plan.asignaciones.some((p) => p.estado === 'APROBADO'))
      return 'No hay posiciones aprobadas pendientes de ejecución.';
    if (!this.selectedApproved().length)
      return 'Selecciona al menos una posición aprobada para ejecutar.';
    const retirement = this.retirementBlockReason();
    if (retirement) return retirement;
    return this.mileageReady() ? '' : this.mileageHint();
  }
  retirementChanges: Record<string, RetirementChange> = {};
  retirementChange(p: MountAssignment) {
    return (this.retirementChanges[p.solicitudId!] ??= emptyRetirementChange());
  }
  approvedRetirement(p: MountAssignment) {
    return {
      tipo: p.destinoRetirada ?? 'Inventario',
      posicionId: p.posicionRetiradaId ?? null,
      centroId: p.centroRetiradaId ?? null,
    };
  }
  private retirementBlockReason(): string {
    return (
      this.selectedApproved()
        .map((p) =>
          retirementBlock(this.approvedRetirement(p), this.retirementChanges[p.solicitudId!]),
        )
        .find(Boolean) ?? ''
    );
  }
  canSubmitSet(): boolean {
    return !this.busy() && !this.setBlockReason();
  }
  setBlockReason(): string {
    if (!this.assignments.length) return 'Asigna al menos una llanta a una posición.';
    if (
      !this.assignments.every(
        (a) =>
          !!a.destinoRetirada &&
          (a.destinoRetirada !== 'Posicion' || !!a.posicionRetiradaId) &&
          (a.destinoRetirada !== 'Traslado' || !!a.centroRetiradaId),
      )
    )
      return 'Selecciona el destino de cada llanta saliente y su posición o centro cuando corresponda.';
    if (!this.reason.trim()) return 'Ingresa el motivo.';
    return this.mileageReady() ? '' : this.mileageHint();
  }
  confirmBlockReason(): string {
    if (this.isRepair() && !this.repairedPosition())
      return 'Selecciona la posición de la llanta reparada.';
    return !this.vehicleId || this.mileageReady() ? '' : this.mileageHint();
  }
  isRepair() {
    return REPAIR_TYPES.includes(this.confirmTipo());
  }
  operationTitle() {
    const plan = this.planned();
    if (plan) return workTypeLabel(plan.tipo);
    if (this.activityId && this.confirmMode()) return workTypeLabel(this.confirmTipo());
    if (this.activityId && this.flow === 'rotation') return 'Rotación';
    return 'Montaje / reemplazo de llantas';
  }
  private repairedPosition() {
    return this.positions().find((p) => p.id === this.selectedPosition()?.id && p.llantaId);
  }
  private selectedApproved() {
    return (
      this.planned()?.asignaciones.filter(
        (p) => p.estado === 'APROBADO' && this.planSelected[p.solicitudId!],
      ) ?? []
    );
  }
  mileageHint() {
    return `Ingresa un kilometraje igual o superior a ${(this.detail()?.kilometraje ?? 0).toLocaleString('es-CO')} km.`;
  }
  private setPlan(plan: NonNullable<ReturnType<typeof this.planned>>) {
    this.retirementChanges = {};
    this.planSelected = Object.fromEntries(
      (plan.asignaciones ?? [])
        .filter((p) => p.estado === 'APROBADO' && p.solicitudId)
        .map((p) => [p.solicitudId!, true]),
    );
    this.planned.set(plan);
  }
  private assignedToOther(tecnico?: string | null) {
    const normalize = (value?: string) => (value ?? '').toLowerCase().replace(/\.local$/, '');
    const me = normalize(this.auth.user?.()?.username);
    return !!tecnico && !!me && normalize(tecnico) !== me;
  }
  private async loadPendingState() {
    try {
      const rows = await firstValueFrom(
        this.http.get<{ id: string; pendienteAutorizacion?: boolean }[]>('/api/mis-actividades'),
      );
      this.activityPending.set(
        !!rows.find((x) => x.id === this.activityId)?.pendienteAutorizacion,
      );
    } catch {
      this.activityPending.set(false);
    }
  }
  private vehicleName() {
    const v = this.detail();
    return v?.placa || v?.numeroInterno || 'seleccionado';
  }
  private notify(kind: 'info' | 'error' | 'success', text: string) {
    this.messageKind.set(kind);
    this.message.set(text);
  }
  private succeed(text: string) {
    this.notify('success', text);
    this.confirmation.set(text);
  }
  private errorText(e: any, fallback: string) {
    return e?.status === 403 && this.activityId ? NOT_ASSIGNED : (e?.userMessage ?? fallback);
  }
  private send<T = unknown>(url: string, body: unknown) {
    return firstValueFrom(this.http.post<T>(url, body).pipe(timeout(SEND_TIMEOUT_MS)));
  }
  private startSending() {
    this.busy.set(true);
    this.sending.set(true);
    this.confirmation.set('');
    this.message.set('');
  }
  private stopSending() {
    this.busy.set(false);
    this.sending.set(false);
  }
  private sendFailed(e: any, fallback: string) {
    if (e?.name !== 'TimeoutError') return this.notify('error', this.errorText(e, fallback));
    this.notify(
      'error',
      'No recibimos respuesta a tiempo y la operación pudo haber quedado registrada. ' +
        'Actualiza y revisa «Trabajos y correcciones» antes de reintentar.',
    );
    void this.workList?.load();
  }
  private async reloadAfterSend() {
    this.tiresVersion++;
    void this.workList?.load();
    await this.refresh();
  }
  /** Tras ejecutar desde «Trabajos y correcciones» se muestra el diagrama del vehículo del trabajo. */
  async workExecuted(vehicleId?: string) {
    this.tiresVersion++;
    // Con una actividad abierta se conserva su vehículo.
    if (!vehicleId || this.activityId) {
      if (this.vehicleId) await this.refresh();
      return;
    }
    if (vehicleId !== this.vehicleId) {
      this.vehicleId = vehicleId;
      this.assignments = [];
      this.resetSelection();
      this.detail.set(null);
    }
    await this.refresh();
    if (this.detail()) this.stage = 'positions';
  }
  async editPlan() {
    this.planDraft = structuredClone(this.planned()?.asignaciones ?? []);
    this.editingPlan = true;
    try {
      this.centers.set(await firstValueFrom(this.catalogs.all('centros', true)));
    } catch {
      this.message.set('No se pudo cargar el catálogo de centros.');
    }
  }
  async savePlan() {
    if (this.busy() || !this.planned()) return;
    const old = this.planned()!.asignaciones;
    if (
      this.planDraft.length !== old.length ||
      this.planDraft.some((f) => !old.some((x) => x.posicionId === f.posicionId))
    ) {
      this.notify(
        'error',
        'Conserva las posiciones programadas; modifica las llantas o destinos necesarios.',
      );
      return;
    }
    const changes = this.planDraft.map((f) => ({
      ...f,
      rowVersion: old.find((x) => x.posicionId === f.posicionId)?.rowVersion,
    }));
    this.startSending();
    try {
      await this.send('/api/actividades/' + this.activityId + '/montaje/cambios', changes);
      this.editingPlan = false;
      this.setPlan(
        await firstValueFrom(
          this.http.get<NonNullable<ReturnType<typeof this.planned>>>(
            '/api/actividades/' + this.activityId + '/montaje',
          ),
        ),
      );
      this.succeed('Solo las posiciones modificadas requieren nueva revisión.');
    } catch (e: any) {
      this.sendFailed(e, 'No se pudieron enviar los cambios.');
    } finally {
      this.stopSending();
    }
  }
  async executePlanned() {
    if (this.busy() || !this.planned()) return;
    if (!this.mileageValid()) return;
    const retirement = this.retirementBlockReason();
    if (retirement) return this.notify('error', retirement);
    const id = this.activityId;
    const rows = this.selectedApproved();
    const done = rows
      .map(
        (p) =>
          `${p.serial || p.codigo || p.llantaId} en ${this.positionLabel(p.posicionId)}` +
          (p.llantaActualId
            ? ` (retirada a ${retirementLabel(this.retirementChanges[p.solicitudId!]?.tipo || (p.destinoRetirada ?? 'Inventario'))})`
            : ''),
      )
      .join(', ');
    const remaining = this.planned()!.asignaciones.filter(
      (p) => !rows.includes(p) && !['EJECUTADO', 'RECHAZADO'].includes(p.estado ?? ''),
    ).length;
    this.startSending();
    try {
      await this.send('/api/actividades/' + id + '/montaje', {
        kilometraje: this.mileage,
        posiciones: rows.map((p) => ({
          id: p.solicitudId,
          rowVersion: p.rowVersion,
          ...retirementPayload(this.approvedRetirement(p), this.retirementChanges[p.solicitudId!]),
        })),
      });
      this.planned.set(null);
      this.planSelected = {};
      this.succeed(
        `Montaje ejecutado en el vehículo ${this.vehicleName()}: ${done}.` +
          (remaining
            ? ` Quedan ${remaining} posiciones por ejecutar; la actividad sigue abierta.`
            : ''),
      );
    } catch (e: any) {
      this.sendFailed(e, 'No se ejecutó el trabajo. Actualiza la programación.');
      return;
    } finally {
      this.stopSending();
    }
    if (!remaining) this.activityId = '';
    await Promise.all([this.reloadAfterSend(), this.loadSchedules()]);
    if (remaining && this.activityId === id) {
      await this.openSchedule(id);
      this.stage = 'positions';
    }
  }
  async confirmService() {
    if (this.busy()) return;
    if (this.vehicleId && !this.mileageValid()) return;
    const position = this.repairedPosition();
    if (this.isRepair() && !position) return this.notify('error', this.confirmBlockReason());
    const url = '/api/actividades/' + this.activityId;
    this.startSending();
    try {
      if (this.isRepair())
        await this.send(url + '/ejecutar', {
          posicionId: position!.id,
          llantaId: position!.llantaId,
          kilometraje: this.mileage,
          observaciones: this.notes.trim() || null,
        });
      else await this.send(url + '/completar', {});
      this.succeed('Actividad confirmada como ejecutada.');
      // La pantalla se conserva en modo confirmación: nunca debe ofrecer otra operación.
      await this.router.navigateByUrl('/mis-actividades');
    } catch (e: any) {
      this.sendFailed(e, 'No fue posible confirmar la actividad.');
    } finally {
      this.stopSending();
    }
  }
  async resolve(r: RequestRow, approve: boolean) {
    const motivo = approve ? null : prompt('Motivo obligatorio del rechazo:');
    if (!approve && !motivo) return;
    await this.perform(
      '/api/operaciones/solicitudes/' + r.id + '/resolver',
      { aprobar: approve, motivo },
      'Solicitud procesada.',
    );
  }
  async receive(r: RequestRow) {
    await this.perform(
      '/api/operaciones/solicitudes/' + r.id + '/recibir',
      {},
      'Traslado recibido.',
    );
  }
  private async perform(url: string, body: unknown, success: string) {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await firstValueFrom(this.http.post(url, body));
      this.messageKind.set('success');
      this.message.set(success);
      this.resetForm();
      await this.refresh();
    } catch (e: any) {
      this.messageKind.set('error');
      this.message.set(e?.userMessage ?? 'No fue posible procesar la operación.');
    } finally {
      this.busy.set(false);
    }
  }
}

