import { ActivatedRoute } from '@angular/router';
import { MaintenanceReturn, validatedScheduleContext } from '../analytics/maintenance-context';
import { AnalyticsApi } from '../analytics/analytics-api';
import { catchError, of } from 'rxjs';
import { HttpClient } from '@angular/common/http';
import { MountAssignment, MountAssignmentEditor } from '../movements/mount-assignment';
import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { CatalogsApi } from '../../core/services/catalogs-api';
import { DataTableToolbar, TableFilter } from '../../shared/data-table-toolbar';
import { SingleSelectFilter } from '../../shared/single-select-filter';
import { VehicleSummary, VehicleDetail } from '../vehicles/vehicles-api';
import { Schedule, ScheduleInput, ScheduleNeed, SchedulingApi, Technician } from './scheduling-api';
import {
  MANUAL_ORIGIN_OPTIONS,
  MOUNT_TYPES,
  NEW_TYPE_OPTIONS,
  ORIGIN_OPTIONS,
  SCOPE_OPTIONS,
  SYSTEM_ORIGINS,
  originLabel,
  scopeLabel,
  stateLabel,
  typeLabel,
} from './work-types';
import { NeedsBoard } from './needs-board';
interface Option {
  id: string;
  nombre: string;
}
@Component({
  selector: 'app-scheduling-page',
  imports: [
    CommonModule,
    FormsModule,
    DataTableToolbar,
    SingleSelectFilter,
    MountAssignmentEditor,
    MaintenanceReturn,
    NeedsBoard,
  ],
  templateUrl: './scheduling-page.html',
  styleUrl: './scheduling-page.scss',
})
export class SchedulingPage implements OnInit {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private analytics = inject(AnalyticsApi);
  maintenanceMessage = '';
  readonly needsHelp =
    'Alertas de inspección abiertas o en proceso e inconsistencias pendientes de autorización, de sus centros, que no tienen una actividad programada vigente.';
  private api = inject(SchedulingApi);
  private catalogs = inject(CatalogsApi);
  readonly auth = inject(AuthService);
  formError = signal('');
  mountError = signal('');
  private createKey = '';
  rows = signal<Schedule[]>([]);
  centers = signal<Option[]>([]);
  vehicles = signal<VehicleSummary[]>([]);
  vehicleLoading = signal(false);
  private vehicleSearchTimer: ReturnType<typeof setTimeout> | null = null;
  private vehicleVersion = 0;
  private vehiclesCenter = '';
  vehicleTotal = signal(0);
  selectedVehicle = signal<VehicleSummary | null>(null);
  technicians = signal<Technician[]>([]);
  needs = signal<ScheduleNeed[]>([]);
  message = signal('');
  loading = signal(true);
  view = signal<'list' | 'calendar'>('list');
  tab = signal('Programada');
  modal = signal(false);
  saving = signal(false);
  search = '';
  filterValues: Record<string, unknown> = { estados: ['Programada'] };
  form = this.emptyForm();
  private editingType = '';
  /** Necesidad desde la que se abrió el formulario. */
  private need: ScheduleNeed | null = null;
  vehicleError = signal('');
  reassigning = signal<Schedule | null>(null);
  reassignError = signal('');
  reassignTechnician = '';
  reassignReason = '';
  period = signal<'month' | 'week'>('month');
  anchor = signal(new Date());
  mountModal = signal(false);
  mountStep = signal(1);
  modalStep = signal(1);
  readonly selectedVehicleInfo = computed(() => this.selectedVehicle());
  modalNext() {
    this.formError.set('');
    if (!this.isValidType(this.form.tipo)) {
      this.formError.set('Selecciona un tipo de actividad válido.');
      return;
    }
    this.modalStep.set(2);
  }
  modalBack() {
    this.formError.set('');
    this.modalStep.set(1);
  }
  mountVehicle = signal<VehicleDetail | null>(null);
  mountRows: MountAssignment[] = [];
  mountReason = '';
  mountPosition = '';
  mountDestination = '';
  mountPositions = '';
  mountLoading = signal(false);
  private mountVersion = 0;
  readonly priorities = ['Baja', 'Media', 'Alta', 'Crítica'];
  readonly tabs = [
    ['Pendiente', 'Por programar'],
    ['Programada', 'Programadas'],
    ['Vencida', 'Vencidas'],
    ['EnEjecucion', 'En ejecución'],
    ['Finalizada', 'Finalizadas'],
    ['Cancelada', 'Canceladas'],
  ];
  readonly priorityOptions = this.priorities.map((x) => ({ value: x, label: x }));
  readonly scopeOptions = SCOPE_OPTIONS;
  readonly typeLabel = typeLabel;
  readonly originLabel = originLabel;
  readonly scopeLabel = scopeLabel;
  readonly stateLabel = stateLabel;
  typeOptions() {
    if (!this.form.id) return NEW_TYPE_OPTIONS;
    // Al editar no se puede convertir en montaje; el valor heredado se conserva.
    const allowed = NEW_TYPE_OPTIONS.filter((x) => !MOUNT_TYPES.includes(x.value));
    const original = this.editingType;
    return !original || allowed.some((x) => x.value === original)
      ? allowed
      : [{ value: original, label: typeLabel(original) }, ...allowed];
  }
  originOptions() {
    const current = this.form.origen;
    return !current || MANUAL_ORIGIN_OPTIONS.some((x) => x.value === current)
      ? MANUAL_ORIGIN_OPTIONS
      : [{ value: current, label: originLabel(current) }, ...MANUAL_ORIGIN_OPTIONS];
  }
  isSystemOrigin() {
    return SYSTEM_ORIGINS.includes(this.form.origen);
  }
  private isValidType(tipo: string) {
    return (
      NEW_TYPE_OPTIONS.some((x) => x.value === tipo) ||
      tipo === 'Reemplazar llanta' ||
      (!!this.form.id && !!tipo && tipo === this.editingType)
    );
  }
  readonly vehicleOptions = computed(() => {
    const list = this.vehicles(),
      selected = this.selectedVehicle();
    return (selected && !list.some((v) => v.id === selected.id) ? [selected, ...list] : list).map(
      (v) => ({ value: v.id, label: `${v.placa} · ${v.numeroInterno} · ${v.centro}` }),
    );
  });
  readonly centerOptions = computed(() => {
    const user = this.auth.user?.();
    return this.centers()
      .filter((c) => !user || user.canViewAllCenters || (user.centerIds ?? []).includes(c.id))
      .map((c) => ({ value: c.id, label: c.nombre }));
  });
  technicianOptions = () =>
    this.techs(this.form.centroId).map((t) => ({ value: t.id, label: t.nombre }));
  readonly filters = computed<TableFilter[]>(() => [
    {
      key: 'centros',
      label: 'Centro',
      type: 'multi',
      options: this.centers().map((x) => ({ value: x.id, label: x.nombre })),
    },
    {
      key: 'estados',
      label: 'Estado',
      type: 'multi',
      options: this.tabs.slice(1).map((x) => ({ value: x[0], label: x[1] })),
    },
    {
      key: 'tipos',
      label: 'Tipo',
      type: 'multi',
      options: [
        ...new Set([
          ...NEW_TYPE_OPTIONS.map((x) => x.label),
          ...this.rows().map((x) => typeLabel(x.tipo)),
        ]),
      ].map((x) => ({ value: x, label: x })),
    },
    {
      key: 'prioridades',
      label: 'Prioridad',
      type: 'multi',
      options: this.priorities.map((x) => ({ value: x, label: x })),
    },
    {
      key: 'tecnicos',
      label: 'Técnico',
      type: 'multi',
      options: this.technicians().map((x) => ({ value: x.id, label: x.nombre })),
    },
    { key: 'origenes', label: 'Origen', type: 'multi', options: ORIGIN_OPTIONS },
    { key: 'fecha', label: 'Fecha', type: 'date-range' },
  ]);
  // Métodos y no computed: filterValues y search son campos planos.
  private filtered(states: string[]) {
    const v = this.filterValues,
      text = this.search.trim().toLowerCase(),
      from = (v['fechaMin'] as string) || '',
      to = (v['fechaMax'] as string) || '';
    const match = (key: string, value: string) =>
      !(v[key] as string[] | undefined)?.length || (v[key] as string[]).includes(value);
    return this.rows()
      .filter((x) => {
        const day = this.isoDay(this.due(x));
        return (
          (!text || x.vehiculo.toLowerCase().includes(text)) &&
          (!states.length || states.includes(x.estado)) &&
          (!from || day >= from) &&
          (!to || day <= to) &&
          match('centros', x.centroId) &&
          match('tipos', typeLabel(x.tipo)) &&
          match('prioridades', x.prioridad) &&
          match('tecnicos', x.tecnicoUsuarioId ?? '') &&
          match('origenes', x.origen ?? '')
        );
      })
      .sort((a, b) => new Date(this.due(a)).getTime() - new Date(this.due(b)).getTime());
  }
  private stateFilter() {
    return (this.filterValues['estados'] as string[] | undefined) ?? [];
  }
  visibleRows() {
    return this.filtered(this.stateFilter());
  }
  calendarRows() {
    const states = this.stateFilter();
    // El estado fijado por la pestaña no limita el calendario; uno elegido en filtros sí.
    if (states.length && !(states.length === 1 && states[0] === this.tab()))
      return this.filtered(states);
    return this.filtered([]).filter((x) => x.estado !== 'Cancelada');
  }
  visibleNeeds() {
    const v = this.filterValues,
      text = this.search.trim().toLowerCase();
    const match = (key: string, value: string) =>
      !(v[key] as string[] | undefined)?.length || (v[key] as string[]).includes(value);
    return this.needs().filter(
      (x) =>
        (!text || x.vehiculo.toLowerCase().includes(text)) &&
        match('centros', x.centroId) &&
        match('prioridades', x.prioridad) &&
        match('origenes', x.origen),
    );
  }
  needWork(tipo: string) {
    if (!tipo.includes('_') && tipo !== tipo.toUpperCase()) return tipo;
    const text = tipo.replace(/_/g, ' ').toLowerCase();
    return text.charAt(0).toUpperCase() + text.slice(1);
  }
  days() {
    const anchor = this.anchor(),
      start = new Date(anchor),
      week = this.period() === 'week';
    if (!week) start.setDate(1);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    const rows = this.calendarRows();
    return Array.from({ length: week ? 7 : 42 }, (_, i) => {
      const date = new Date(start);
      date.setDate(start.getDate() + i);
      const key = this.isoDay(date);
      return {
        date,
        key,
        current: week || date.getMonth() === anchor.getMonth(),
        items: rows.filter((x) => this.isoDay(this.due(x)) === key),
      };
    });
  }
  move(delta: number) {
    const d = new Date(this.anchor());
    if (this.period() === 'month') d.setMonth(d.getMonth() + delta, 1);
    else d.setDate(d.getDate() + delta * 7);
    this.anchor.set(d);
  }
  today() {
    this.anchor.set(new Date());
  }
  month() {
    return new Intl.DateTimeFormat('es-CO', { month: 'long', year: 'numeric' }).format(
      this.anchor(),
    );
  }
  due(x: Schedule) {
    return x.fin ?? x.inicio;
  }
  isoDay(v: string | Date) {
    const d = new Date(v);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  isOpen(x: Schedule) {
    return !['Finalizada', 'Cancelada'].includes(x.estado);
  }
  isMount(tipo: string) {
    return MOUNT_TYPES.includes(tipo);
  }
  readonly metrics = computed(() => {
    const today = this.isoDay(new Date()),
      r = this.rows(),
      open = r.filter((x) => this.isOpen(x));
    return {
      pending: this.needs().length,
      today: open.filter((x) => this.isoDay(this.due(x)) === today).length,
      overdue: r.filter((x) => x.estado === 'Vencida').length,
      high: open.filter((x) => ['Alta', 'Crítica'].includes(x.prioridad)).length,
      unassigned: open.filter((x) => !x.tecnicoUsuarioId).length,
    };
  });
  readonly workload = computed(() =>
    this.technicians()
      .map((t) => ({
        name: t.nombre,
        count: this.rows().filter((x) => x.tecnicoUsuarioId === t.id && this.isOpen(x)).length,
        overdue: this.rows().filter((x) => x.tecnicoUsuarioId === t.id && x.estado === 'Vencida')
          .length,
      }))
      .sort((a, b) => b.count - a.count),
  );
  async ngOnInit() {
    // Quien programa entra directo a lo que falta por programar.
    if (this.canManage()) this.setTab('Pendiente');
    try {
      const [c, v, t, n] = await Promise.all([
        firstValueFrom(this.catalogs.all('centros', true)),
        firstValueFrom(
          this.http.get<{ items: VehicleSummary[]; totalItems?: number }>(
            '/api/operaciones/vehiculos',
            { params: { search: '', pageSize: 100, activo: true } },
          ),
        ),
        firstValueFrom(this.api.technicians()),
        firstValueFrom(
          this.canManage()
            ? this.api.needs().pipe(
                catchError((e) => {
                  this.message.set(
                    this.errorText(e, 'No fue posible cargar las necesidades sin programar.'),
                  );
                  return of([] as ScheduleNeed[]);
                }),
              )
            : of([] as ScheduleNeed[]),
        ),
      ]);
      this.centers.set(c.map((x) => ({ id: x.id, nombre: `${x.codigo} · ${x.nombre}` })));
      this.vehicles.set(v.items);
      this.vehicleTotal.set(v.totalItems ?? v.items.length);
      this.technicians.set(t);
      this.needs.set(n);
      await this.load();
      await this.applyMaintenanceContext();
    } catch (e: any) {
      this.message.set(e?.userMessage ?? 'No fue posible cargar Programación.');
    } finally {
      this.loading.set(false);
    }
  }
  private async loadNeeds() {
    if (!this.canManage()) return;
    try {
      this.needs.set(await firstValueFrom(this.api.needs()));
    } catch {
      // Se conserva el último conteo conocido.
    }
  }
  async applyMaintenanceContext() {
    const p = this.route.snapshot.queryParamMap,
      tire = p.get('llantaId');
    if (!p.get('volver') || !tire) return;
    if (!this.canManage()) {
      this.maintenanceMessage = 'Sin permiso para programar. No se creó ninguna actividad.';
      return;
    }
    try {
      const detail = await firstValueFrom(this.analytics.maintenanceDetail(tire));
      const row = validatedScheduleContext(
        detail.llanta,
        tire,
        p.get('vehiculoId') ?? '',
        p.get('posicionId') ?? '',
      );
      const alertId = p.get('origenEntidadId');
      if (alertId) {
        const existing = this.rows().find(
          (x) => x.origen === 'ALERTA' && x.origenEntidadId === alertId && x.estado !== 'Cancelada',
        );
        if (existing) {
          this.filterValues = { estados: [] };
          this.search = existing.vehiculo;
          this.maintenanceMessage =
            'Ya existe una actividad vinculada: ' +
            existing.estado +
            '. Su estado no prueba resolución del motivo.';
          return;
        }
        const need = this.needs().find(
          (x) =>
            x.id === alertId &&
            x.origen === 'ALERTA' &&
            x.llantaId === tire &&
            x.vehiculoId === row.ubicacion.vehiculo?.id &&
            x.posicionId === row.ubicacion.posicion?.id,
        );
        if (!need)
          throw new Error(
            'La alerta no está disponible para esta llanta y ubicación. Actualiza Analítica.',
          );
      }
      this.openNew();
      this.form.centroId = row.centro.id;
      this.form.vehicleId = row.ubicacion.vehiculo!.id;
      void this.loadSelectedVehicle(this.form.vehicleId);
      void this.loadVehicles(this.form.centroId);
      this.form.llantaId = row.id;
      this.form.posicionVehiculoId = row.ubicacion.posicion!.id;
      this.form.origen = alertId ? 'ALERTA' : 'PREVENTIVO';
      this.form.origenEntidadId = alertId ?? '';
      this.form.observaciones =
        'Llanta ' +
        (row.serial || row.codigo) +
        ' · Posición ' +
        row.ubicacion.posicion!.nombre +
        '. ' +
        (row.motivoPrincipal?.descripcion ?? 'Evaluación solicitada');
      this.maintenanceMessage =
        'Contexto verificado. Selecciona tipo de trabajo, técnico, fecha fin y prioridad operativa antes de guardar. No es severidad analítica.';
    } catch (e: any) {
      this.modal.set(false);
      this.maintenanceMessage =
        e?.message ?? 'No fue posible validar el contexto de mantenimiento.';
    }
  }
  async load() {
    const rows = await firstValueFrom(this.api.list({}));
    const groups = new Set<string>();
    this.rows.set(
      rows.filter((x) => {
        if (x.tipo !== 'Cambio de juego' || !x.grupoProgramacionId) return true;
        if (groups.has(x.grupoProgramacionId)) return false;
        groups.add(x.grupoProgramacionId);
        return true;
      }),
    );
  }
  setTab(v: string) {
    this.tab.set(v);
    this.filterValues = { ...this.filterValues, estados: [v] };
  }
  clear() {
    this.search = '';
    this.filterValues = { estados: [this.tab()] };
  }
  canManage() {
    return this.auth.has('programacion.administrar');
  }
  applyFilters() {
    this.filterValues = { ...this.filterValues };
  }
  openNew() {
    this.resetForm();
    this.message.set('');
    this.modalStep.set(1);
    this.modal.set(true);
  }
  private resetForm(reload = true) {
    this.form = this.emptyForm();
    this.editingType = '';
    this.need = null;
    this.vehicleError.set('');
    this.selectedVehicle.set(null);
    this.createKey = crypto.randomUUID();
    this.formError.set('');
    const centers = this.centerOptions();
    if (centers.length === 1) this.form.centroId = centers[0].value;
    if (reload && this.form.centroId !== this.vehiclesCenter)
      void this.loadVehicles(this.form.centroId);
  }
  openFromNeed(n: ScheduleNeed) {
    if (!this.canManage()) return;
    if (n.origen === 'SOLICITUD') return this.openWork([n]);
    this.openNew();
    this.need = n;
    Object.assign(this.form, {
      centroId: n.centroId,
      vehicleId: n.vehiculoId ?? '',
      prioridad: n.prioridad,
      origen: n.origen,
      origenEntidadId: n.id,
      observaciones: n.motivo.slice(0, 1000),
      // Las inconsistencias no envían llanta: el servidor exigiría un montaje vigente.
      llantaId: n.origen === 'ALERTA' && n.posicionId ? (n.llantaId ?? '') : '',
      posicionVehiculoId: n.origen === 'ALERTA' && n.llantaId ? (n.posicionId ?? '') : '',
    });
    void this.loadVehicles(n.centroId);
    if (n.vehiculoId) void this.loadSelectedVehicle(n.vehiculoId);
  }
  /** Cambio de las posiciones marcadas de un vehículo: una es cambio individual; varias, cambio de tendido. */
  openWork(list: ScheduleNeed[]) {
    if (!this.canManage() || !list.length) return;
    // La necesidad que queda vinculada: primero el desmontaje aprobado, luego una alerta.
    const rank = (n: ScheduleNeed) => ['SOLICITUD', 'ALERTA'].indexOf(n.origen) + 1 || 3;
    const n = [...list].sort((a, b) => rank(a) - rank(b))[0];
    const positions = new Map(list.map((x) => [x.posicionId ?? x.id, x.posicion ?? '—']));
    this.openMount();
    this.need = n;
    Object.assign(this.form, {
      tipo: positions.size > 1 ? 'Cambio de juego' : 'Montaje',
      centroId: n.centroId,
      prioridad: list.some((x) => x.prioridad === 'Alta') ? 'Alta' : n.prioridad,
      origen: n.origen,
      origenEntidadId: n.id,
    });
    this.mountReason = (
      list.length === 1
        ? n.motivo
        : 'Posiciones ' + [...positions.values()].join(', ') + ': ' + n.motivo
    ).slice(0, 500);
    this.mountPositions = [...positions.values()].join(', ');
    this.mountPosition = n.posicionId ?? '';
    this.mountDestination = n.origen !== 'SOLICITUD' ? '' : n.tipo.includes('reencauche') ? 'Reencauche' : 'Disposicion';
    void this.loadVehicles(n.centroId);
    if (n.vehiculoId) void this.pickMountVehicle(n.vehiculoId);
  }
  /** Trabajo distinto a un cambio (reparación, rotación) sobre una necesidad. */
  openOtherWork(n: ScheduleNeed) {
    if (n.origen === 'SOLICITUD') return this.openWork([n]);
    this.openFromNeed(n);
  }
  async discardAlerts(event: { ids: string[]; motivo: string }) {
    if (this.saving()) return;
    this.saving.set(true);
    let done = 0;
    let failure = '';
    try {
      for (const id of event.ids) {
        await firstValueFrom(this.api.discardAlert(id, event.motivo));
        done++;
      }
    } catch (e: unknown) {
      failure = this.errorText(e, 'No fue posible descartar.');
    } finally {
      this.saving.set(false);
    }
    await this.saved(
      failure
        ? `Se descartaron ${done} de ${event.ids.length} alertas. ${failure}`
        : `Se descartaron ${done} alertas.`,
    );
  }
  edit(x: Schedule) {
    this.formError.set('');
    this.message.set('');
    if (this.isMount(x.tipo)) {
      this.message.set(
        'Para modificar asignaciones, cancela el trabajo completo y vuelve a programarlo.',
      );
      return;
    }
    this.editingType = x.tipo;
    this.need = null;
    this.vehicleError.set('');
    this.form = {
      id: x.id,
      tipo: x.tipo,
      fin: this.local(this.due(x)),
      alcance: [...(x.alcance ?? [])],
      centroId: x.centroId,
      vehicleId: x.vehiculoId ?? '',
      tecnicoUsuarioId: x.tecnicoUsuarioId ?? '',
      prioridad: x.prioridad,
      observaciones: x.observaciones ?? '',
      origen: x.origen ?? 'MANUAL',
      origenEntidadId: x.origenEntidadId ?? '',
      llantaId: x.llantaId ?? '',
      posicionVehiculoId: x.posicionVehiculoId ?? '',
      rowVersion: x.rowVersion,
    };
    this.selectedVehicle.set(this.vehicles().find((v) => v.id === x.vehiculoId) ?? null);
    if (x.vehiculoId && !this.selectedVehicle()) void this.loadSelectedVehicle(x.vehiculoId);
    if (x.centroId !== this.vehiclesCenter) void this.loadVehicles(x.centroId);
    this.modalStep.set(1);
    this.modal.set(true);
  }
  async save() {
    if (this.saving()) return;
    const error = this.validateForm();
    this.formError.set(error);
    if (error) return;
    this.saving.set(true);
    try {
      const input = this.input(this.form);
      if (this.form.id) await firstValueFrom(this.api.update(this.form.id, input));
      else
        await firstValueFrom(
          this.api.create({
            ...input,
            idempotencyKey: this.createKey || (this.createKey = crypto.randomUUID()),
          }),
        );
    } catch (e: unknown) {
      let text = this.errorText(e, 'No fue posible guardar.');
      if (this.need && this.form.llantaId && /montaje cambió/i.test(text)) {
        this.form.llantaId = '';
        this.form.posicionVehiculoId = '';
        text +=
          '\nVuelve a guardar para programar sin el contexto de la llanta; la necesidad quedará vinculada.';
      }
      this.formError.set(text);
      return;
    } finally {
      this.saving.set(false);
    }
    this.modal.set(false);
    await this.saved('Programación guardada.');
  }
  pickVehicle(id: string) {
    this.form.vehicleId = id;
    const vehicle = this.vehicles().find((v) => v.id === id) ?? null;
    this.selectedVehicle.set(vehicle);
    // T1 puede programarse en cualquier centro; T2 fija el centro del vehículo
    if (vehicle && (vehicle.sGrupoOperativo !== 'T1' || !this.form.centroId)) {
      if (vehicle.centroId !== this.form.centroId) this.form.tecnicoUsuarioId = '';
      this.form.centroId = vehicle.centroId;
    }
    this.form.llantaId = '';
    this.form.posicionVehiculoId = '';
    this.syncNeedLink(id);
    const need = this.need;
    if (need && id === need.vehiculoId && need.origen === 'ALERTA' && need.llantaId) {
      this.form.llantaId = need.posicionId ? need.llantaId : '';
      this.form.posicionVehiculoId = need.posicionId ?? '';
    }
  }
  /** La necesidad solo queda vinculada si se programa sobre su propio vehículo. */
  private syncNeedLink(vehicleId: string) {
    const need = this.need;
    if (!need?.vehiculoId || !vehicleId) return;
    if (vehicleId !== need.vehiculoId) {
      if (this.form.origenEntidadId !== need.id) return;
      this.form.origen = '';
      this.form.origenEntidadId = '';
    } else {
      this.form.origen = need.origen;
      this.form.origenEntidadId = need.id;
    }
  }
  needUnlinked() {
    const own = this.need?.vehiculoId;
    return !!own && !!this.form.vehicleId && this.form.vehicleId !== own;
  }
  changeCenter(id: string) {
    this.form.centroId = id;
    this.form.tecnicoUsuarioId = '';
    const vehicle = this.selectedVehicle();
    if (vehicle && vehicle.sGrupoOperativo !== 'T1' && vehicle.centroId !== id) {
      this.form.vehicleId = '';
      this.form.llantaId = '';
      this.form.posicionVehiculoId = '';
      this.selectedVehicle.set(null);
    }
    void this.loadVehicles(id);
  }
  toggleScope(code: string) {
    const current = this.form.alcance;
    this.form.alcance = current.includes(code)
      ? current.filter((x) => x !== code)
      : [...current, code];
  }
  private vehicleById(id: string) {
    const selected = this.selectedVehicle();
    return selected?.id === id ? selected : this.vehicles().find((v) => v.id === id);
  }
  private async loadSelectedVehicle(id: string) {
    try {
      const vehicle = await firstValueFrom(
        this.http.get<VehicleSummary>('/api/operaciones/vehiculos/' + id),
      );
      if (this.form.vehicleId === id) this.selectedVehicle.set(vehicle);
    } catch (e: unknown) {
      if (this.form.vehicleId === id)
        this.formError.set(this.errorText(e, 'No se pudo cargar el vehículo.'));
    }
  }
  private validateForm(): string {
    const f = this.form,
      errors: string[] = [];
    if (!this.canManage()) errors.push('No tienes permiso para administrar Programación.');
    if (!this.isValidType(f.tipo)) errors.push('Selecciona un tipo de actividad válido.');
    if (!f.vehicleId && f.tipo !== 'Administrativa') errors.push('Selecciona un vehículo.');
    if (!f.centroId) errors.push('Selecciona un centro.');
    const vehicle = this.vehicleById(f.vehicleId);
    if (vehicle && vehicle.sGrupoOperativo !== 'T1' && vehicle.centroId !== f.centroId)
      errors.push('El vehículo T2 solo puede programarse para su propio centro.');
    if (!f.tecnicoUsuarioId) errors.push('Selecciona un técnico.');
    else if (!this.techs(f.centroId).some((t) => t.id === f.tecnicoUsuarioId))
      errors.push('El técnico no está activo o no pertenece al centro.');
    const fin = new Date(f.fin).getTime();
    if (!Number.isFinite(fin)) errors.push('Indica una fecha fin válida.');
    else if (!f.id && fin <= Date.now()) errors.push('La fecha fin debe ser posterior a la actual.');
    if (!f.origen) errors.push('Selecciona un origen.');
    if (!this.priorities.includes(f.prioridad)) errors.push('Selecciona una prioridad válida.');
    if (f.observaciones.length > 1000) errors.push('La observación admite hasta 1000 caracteres.');
    return errors.join('\n');
  }
  private errorText(error: unknown, fallback: string): string {
    const e = error as {
      error?: {
        message?: string;
        detail?: string;
        title?: string;
        errors?: Record<string, unknown>;
        traceId?: string;
      };
      userMessage?: string;
      status?: number;
    };
    const body = e?.error;
    const details = Object.values(body?.errors ?? {})
      .flat()
      .filter((v) => typeof v === 'string') as string[];
    const main =
      body?.message ||
      body?.detail ||
      e?.userMessage ||
      body?.title ||
      (e?.status === 403
        ? 'No tienes permiso para realizar esta operación.'
        : e?.status === 401
          ? 'Tu sesión expiró. Inicia sesión nuevamente.'
          : fallback);
    return [
      ...new Set([main, ...details, ...(body?.traceId ? ['Referencia: ' + body.traceId] : [])]),
    ].join('\n');
  }
  private async saved(text: string) {
    this.message.set(text);
    const needs = this.loadNeeds();
    try {
      await this.load();
    } catch (e: unknown) {
      this.message.set(
        text + '\nNo fue posible actualizar la lista. ' + this.errorText(e, 'Actualiza la página.'),
      );
    }
    await needs;
  }

  async cancel(x: Schedule) {
    const motivo = prompt('Motivo obligatorio de cancelación:')?.trim();
    if (!motivo) return;
    this.message.set('');
    try {
      await firstValueFrom(this.api.cancel(x.id, motivo));
    } catch (e: unknown) {
      this.message.set(this.errorText(e, 'No fue posible cancelar la programación.'));
      return;
    }
    await this.saved('Programación cancelada.');
  }
  openReassign(x: Schedule) {
    this.message.set('');
    this.reassignError.set('');
    this.reassignTechnician = '';
    this.reassignReason = '';
    this.reassigning.set(x);
  }
  reassignOptions(x: Schedule) {
    return this.techs(x.centroId)
      .filter((t) => t.id !== x.tecnicoUsuarioId)
      .map((t) => ({ value: t.id, label: t.nombre }));
  }
  async saveReassign() {
    const x = this.reassigning();
    if (!x || this.saving()) return;
    const motivo = this.reassignReason.trim();
    const error = [
      !this.reassignTechnician ? 'Selecciona el nuevo técnico.' : '',
      !motivo ? 'Indica el motivo de la reasignación.' : '',
    ]
      .filter(Boolean)
      .join('\n');
    this.reassignError.set(error);
    if (error) return;
    this.saving.set(true);
    try {
      await firstValueFrom(
        this.api.reassign(x.id, {
          tecnicoUsuarioId: this.reassignTechnician,
          motivo,
          rowVersion: x.rowVersion,
        }),
      );
    } catch (e: unknown) {
      this.reassignError.set(this.errorText(e, 'No fue posible reasignar.'));
      return;
    } finally {
      this.saving.set(false);
    }
    this.reassigning.set(null);
    await this.saved('Actividad reasignada.');
  }
  techs(center: string) {
    return this.technicians().filter((x) => x.centroIds.includes(center));
  }
  input(f: any): ScheduleInput {
    return {
      tipo: f.tipo,
      fin: new Date(f.fin).toISOString(),
      alcance: f.alcance,
      centroId: f.centroId,
      vehiculoId: f.vehicleId || null,
      tecnicoUsuarioId: f.tecnicoUsuarioId,
      prioridad: f.prioridad,
      observaciones: f.observaciones || null,
      origen: f.origen,
      origenEntidadId: f.origenEntidadId || null,
      rowVersion: f.rowVersion,
      llantaId: f.llantaId || null,
      posicionVehiculoId: f.posicionVehiculoId || null,
    };
  }
  emptyForm() {
    return {
      id: '',
      tipo: '',
      fin: '',
      alcance: [] as string[],
      centroId: '',
      vehicleId: '',
      tecnicoUsuarioId: '',
      prioridad: 'Media',
      observaciones: '',
      origen: '',
      origenEntidadId: '',
      llantaId: '',
      posicionVehiculoId: '',
      rowVersion: undefined as string | undefined,
    };
  }
  local(v: string) {
    const d = new Date(v);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
  searchVehicles(term: string) {
    if (this.vehicleSearchTimer) clearTimeout(this.vehicleSearchTimer);
    this.vehicleSearchTimer = setTimeout(
      () => void this.loadVehicles(this.form.centroId, term),
      300,
    );
  }
  async loadVehicles(centroId: string, term = '') {
    if (this.vehicleSearchTimer) clearTimeout(this.vehicleSearchTimer);
    const version = ++this.vehicleVersion;
    this.vehiclesCenter = centroId;
    this.vehicleLoading.set(true);
    this.vehicleError.set('');
    try {
      const r = await firstValueFrom(
        this.http.get<{ items: VehicleSummary[]; totalItems?: number }>(
          '/api/operaciones/vehiculos',
          {
            params: {
              search: term.trim(),
              pageSize: 100,
              activo: true,
              ...(centroId ? { centroId } : {}),
            },
          },
        ),
      );
      if (version !== this.vehicleVersion) return;
      this.vehicles.set(r.items);
      this.vehicleTotal.set(r.totalItems ?? r.items.length);
    } catch (e: unknown) {
      if (version !== this.vehicleVersion) return;
      this.vehicles.set([]);
      this.vehicleTotal.set(0);
      this.vehicleError.set(this.errorText(e, 'No fue posible consultar los vehículos.'));
    } finally {
      if (version === this.vehicleVersion) this.vehicleLoading.set(false);
    }
  }
  calColor(estado: string): string {
    const m: Record<string, string> = {
      EnEjecucion: '#16a34a',
      Vencida: '#dc2626',
      Cancelada: '#94a3b8',
      Finalizada: '#0ea5e9',
    };
    return m[estado] ?? '#3b82f6';
  }
  estadoBadge(estado: string): string {
    const map: Record<string, string> = {
      Programada: 'badge-blue',
      EnEjecucion: 'badge-green',
      Finalizada: 'badge-purple',
      Cancelada: 'badge-gray',
      Vencida: 'badge-red',
    };
    return map[estado] ?? 'badge-gray';
  }
  date(v: string) {
    return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: 'short' }).format(new Date(v));
  }
  time(v: string) {
    return new Intl.DateTimeFormat('es-CO', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(v));
  }
  openMount(reload = true) {
    ++this.mountVersion;
    this.mountLoading.set(false);
    this.mountError.set('');
    this.resetForm(reload);
    this.form.tipo = 'Montaje';
    this.mountStep.set(1);
    this.mountRows = [];
    this.mountPosition = '';
    this.mountDestination = '';
    this.mountPositions = '';
    this.mountReason = '';
    this.mountVehicle.set(null);
    this.mountModal.set(true);
    this.message.set('');
  }
  changeType(value: string) {
    this.form.tipo = value;
    if (!MOUNT_TYPES.includes(value) || this.form.id) return;
    // El asistente de montaje conserva el contexto capturado, incluida la necesidad de origen.
    const previous = this.form,
      vehicle = this.selectedVehicle(),
      need = this.need;
    this.modal.set(false);
    this.openMount(false);
    this.need = need;
    Object.assign(this.form, {
      tipo: value,
      centroId: previous.centroId,
      prioridad: previous.prioridad,
      origen: previous.origen,
      origenEntidadId: previous.origenEntidadId,
      observaciones: previous.observaciones,
      fin: previous.fin,
      alcance: previous.alcance,
    });
    if (previous.centroId !== this.vehiclesCenter) void this.loadVehicles(previous.centroId);
    if (previous.vehicleId) {
      this.selectedVehicle.set(vehicle);
      void this.pickMountVehicle(previous.vehicleId);
    }
  }
  async pickMountVehicle(id: string) {
    const version = ++this.mountVersion;
    this.form.vehicleId = id;
    this.syncNeedLink(id);
    this.mountVehicle.set(null);
    this.mountRows = [];
    this.selectedVehicle.set(
      this.vehicles().find((v) => v.id === id) ??
        (this.selectedVehicle()?.id === id ? this.selectedVehicle() : null),
    );
    this.mountError.set('');
    this.mountLoading.set(false);
    if (!id) return;
    this.mountLoading.set(true);
    try {
      const vehicle = await firstValueFrom(
        this.http.get<VehicleDetail>('/api/operaciones/vehiculos/' + id),
      );
      if (version !== this.mountVersion) return;
      this.mountVehicle.set(vehicle);
      if (this.form.centroId !== vehicle.centroId) this.form.tecnicoUsuarioId = '';
      this.form.centroId = vehicle.centroId;
      this.selectedVehicle.set(vehicle as unknown as VehicleSummary);
    } catch (e: any) {
      if (version === this.mountVersion)
        this.mountError.set(this.errorText(e, 'No se pudo cargar el vehículo.'));
    } finally {
      if (version === this.mountVersion) this.mountLoading.set(false);
    }
  }
  changeMountCenter(id: string) {
    this.form.centroId = id;
    this.form.tecnicoUsuarioId = '';
    const vehicle = this.selectedVehicle();
    if (vehicle && vehicle.centroId !== id) void this.pickMountVehicle('');
    void this.loadVehicles(id);
  }
  setMountKind(tipo: string) {
    this.form.tipo = tipo;
    this.mountRows = [];
  }
  private mountAssignmentsError() {
    const rows = this.mountRows;
    if (!rows.length) return 'Asigna las llantas a montar.';
    if (this.form.tipo === 'Cambio de juego' && rows.length < 2)
      return 'Cambio de tendido requiere al menos dos posiciones.';
    if (this.form.tipo !== 'Cambio de juego' && rows.length !== 1)
      return 'El montaje individual requiere exactamente una posición.';
    if (rows.some((x) => !x.posicionId || !x.llantaId || x.llantaId === x.llantaActualId))
      return 'Cada posición requiere una llanta nueva diferente a la actual.';
    if (
      new Set(rows.map((x) => x.posicionId)).size !== rows.length ||
      new Set(rows.map((x) => x.llantaId)).size !== rows.length
    )
      return 'No repitas posiciones ni llantas en el trabajo.';
    if (
      rows.some(
        (x) =>
          x.llantaActualId &&
          (!x.destinoRetirada || (x.destinoRetirada === 'Posicion' && !x.posicionRetiradaId)),
      )
    )
      return 'Selecciona el destino de cada llanta retirada y su posición cuando corresponda.';
    return '';
  }
  private mountScheduleError() {
    return [
      this.validateForm(),
      !this.mountReason.trim() ? 'Indica el motivo del montaje.' : '',
      this.mountReason.length > 500 ? 'El motivo admite hasta 500 caracteres.' : '',
    ]
      .filter(Boolean)
      .join('\n');
  }
  mountNext() {
    if (this.saving()) return;
    const step = this.mountStep();
    let error = '';
    if (step === 1 && !this.mountVehicle()) error = 'Selecciona un vehículo.';
    if (step === 2) error = this.mountAssignmentsError();
    this.mountError.set(error);
    if (!error) this.mountStep.update((x) => Math.min(3, x + 1));
  }
  async saveMount() {
    if (this.saving()) return;
    const error = this.mountAssignmentsError() || this.mountScheduleError();
    this.mountError.set(error);
    if (error) return;
    this.saving.set(true);
    try {
      await firstValueFrom(
        this.api.create({
          ...this.input(this.form),
          tipo: this.mountType(),
          asignaciones: this.mountRows,
          motivo: this.mountReason.trim(),
          idempotencyKey: this.mountKey(),
        }),
      );
    } catch (e: unknown) {
      this.mountError.set(this.errorText(e, 'No fue posible programar.'));
      return;
    } finally {
      this.saving.set(false);
    }
    this.mountModal.set(false);
    await this.saved('Montaje programado con llantas asignadas y comprometidas.');
  }

  /** El cambio individual es montaje o reemplazo según la ocupación de la posición. */
  private mountType() {
    if (this.form.tipo === 'Cambio de juego') return this.form.tipo;
    return this.mountRows[0]?.llantaActualId ? 'Reemplazar llanta' : 'Montaje';
  }

  private mountKey() {
    return this.createKey || (this.createKey = crypto.randomUUID());
  }
}
