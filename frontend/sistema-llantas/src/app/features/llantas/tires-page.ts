import { Component, OnInit, computed, inject, signal, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { ActivatedRoute, Router } from '@angular/router';
import { CatalogItem, Tire, TireDetail, TireMetrics } from '../../core/models/api.models';
import { TiresApi } from '../../core/services/tires-api';
import { DataTableToolbar, TableColumn, TableFilter } from '../../shared/data-table-toolbar';
import { AuthService } from '../../core/auth/auth.service';
import { TireLifecycleDrawer } from './tire-lifecycle-drawer';
import { VehiclePosition, VehicleSummary } from '../vehicles/vehicles-api';

type TireRow = Tire & { compromiso?: string | null };

@Component({
  selector: 'app-tires-page',
  imports: [CommonModule, FormsModule, ReactiveFormsModule, DataTableToolbar, TireLifecycleDrawer],
  templateUrl: './tires-page.html',
  styleUrl: './tires-page.scss',
})
export class TiresPage implements OnInit {
  private readonly api = inject(TiresApi);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  tires = signal<TireRow[]>([]);
  total = signal(0);
  page = signal(1);
  loading = signal(true);
  error = signal('');
  formError = signal('');
  editing = signal<Tire | null>(null);
  showForm = signal(false);
  selectedMarcaId = signal('');
  montada = signal(false);
  vehicles = signal<VehicleSummary[]>([]);
  freePositions = signal<VehiclePosition[]>([]);
  private autoAplicacion = '';
  // Fecha de hoy en Colombia (UTC-5).
  readonly today = new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
  metrics = signal<TireMetrics>({
    total: 0,
    montadas: 0,
    disponibles: 0,
    reparacion: 0,
    reencauche: 0,
    requierenAtencion: 0,
  });
  catalogs = signal<Record<string, CatalogItem[]>>({});
  search = this.fb.control('', { nonNullable: true });
  detail = signal<TireDetail | null>(null);
  detailLoading = signal(false);
  detailError = signal('');
  private failedTireId = '';
  transferCenter = '';
  transferReason = '';
  transferNotes = '';
  sortBy = 'codigo';
  readonly sortOptions = [
    { value: 'codigo', label: 'Código' },
    { value: 'serial', label: 'Serial' },
    { value: 'centro', label: 'Centro' },
    { value: 'estado', label: 'Estado' },
  ];
  filterValues: Record<string, unknown> = {};
  visibleColumns = [
    'llanta',
    'estado',
    'centro',
    'montaje',
    'profundidad',
    'kilometraje',
    'inspeccion',
    'reencauches',
    'atencion',
    'acciones',
  ];
  readonly columns: TableColumn[] = [
    { key: 'llanta', label: 'Llanta', required: true },
    { key: 'estado', label: 'Estado' },
    { key: 'centro', label: 'Centro y ubicación' },
    { key: 'montaje', label: 'Montaje actual' },
    { key: 'kilometraje', label: 'Km acumulados' },
    { key: 'inspeccion', label: 'Última inspección' },
    { key: 'profundidad', label: 'Profundidad' },
    { key: 'reencauches', label: 'Reencauches' },
    { key: 'atencion', label: 'Atención' },
    { key: 'acciones', label: 'Acciones', required: true },
  ];
  readonly tableFilters = computed<TableFilter[]>(() => [
    {
      key: 'centroIds',
      label: 'Centro',
      type: 'multi',
      options: this.options('centros').map((x) => ({ value: x.id, label: x.nombre })),
    },
    {
      key: 'estados',
      label: 'Estado',
      type: 'multi',
      options: this.options('estados-llanta').map((x) => ({ value: x.nombre, label: x.nombre })),
    },
    {
      key: 'marcaIds',
      label: 'Marca',
      type: 'multi',
      options: this.options('marcas').map((x) => ({ value: x.id, label: x.nombre })),
    },
    {
      key: 'referenciaIds',
      label: 'Referencia',
      type: 'multi',
      options: this.options('referencias').map((x) => ({ value: x.id, label: x.nombre })),
    },
    {
      key: 'dimensionIds',
      label: 'Dimensión',
      type: 'multi',
      options: this.options('dimensiones').map((x) => ({ value: x.id, label: x.nombre })),
    },
    {
      key: 'tipoLlantaIds',
      label: 'Aplicación',
      type: 'multi',
      options: this.options('tipos-llanta').map((x) => ({ value: x.id, label: x.nombre })),
    },
    {
      key: 'tieneReencauches',
      label: 'Tiene reencauches',
      type: 'multi',
      options: [
        { value: 'true', label: 'Sí' },
        { value: 'false', label: 'No' },
      ],
    },
    {
      key: 'reencauches',
      label: 'Cantidad de reencauches',
      type: 'multi',
      options: [0, 1, 2, 3].map((x) => ({
        value: String(x),
        label: x === 3 ? '3 o más' : String(x),
      })),
    },
    {
      key: 'tieneReparaciones',
      label: 'Tiene reparaciones',
      type: 'multi',
      options: [
        { value: 'true', label: 'Sí' },
        { value: 'false', label: 'No' },
      ],
    },
    {
      key: 'requiereAtencion',
      label: 'Atención',
      type: 'multi',
      options: [
        { value: 'true', label: 'Requiere atención' },
        { value: 'false', label: 'Normal' },
      ],
    },
    {
      key: 'activo',
      label: 'Estado del registro',
      type: 'multi',
      options: [
        { value: 'true', label: 'Activa' },
        { value: 'false', label: 'Inactiva' },
      ],
    },
    { key: 'kilometraje', label: 'Kilometraje', type: 'range' },
    { key: 'profundidad', label: 'Profundidad (mm)', type: 'range' },
  ]);
  readonly visibleCenters = computed(() => new Set(this.tires().map((x) => x.centro)).size);
  readonly visibleStates = computed(() => new Set(this.tires().map((x) => x.estado)).size);
  form = this.fb.group({
    serial: ['', [Validators.maxLength(100)]],
    marcaId: ['', Validators.required],
    referenciaId: ['', Validators.required],
    dimensionId: ['', Validators.required],
    tipoLlantaId: ['', Validators.required],
    estadoLlantaId: ['', Validators.required],
    centroId: ['', Validators.required],
    ubicacionActual: [''],
    fechaCompra: [''],
    costo: [null as number | null, [Validators.min(0)]],
    profundidadInicial: [null as number | null, [Validators.min(0), Validators.max(100)]],
    fechaIngreso: [''],
    observaciones: [''],
    vehiculoId: [''],
    posicionVehiculoId: [''],
    kilometrajeMontaje: [null as number | null, [Validators.min(0)]],
    fechaMontaje: [''],
  });
  readonly types = [
    'marcas',
    'referencias',
    'dimensiones',
    'tipos-llanta',
    'estados-llanta',
    'centros',
  ];
  readonly filteredReferencias = computed(() => {
    const marcaId = this.selectedMarcaId();
    const refs = this.options('referencias');
    if (!marcaId) return refs;
    const filtered = refs.filter((r) => r.padreId === marcaId);
    return filtered.length ? filtered : refs;
  });
  ngOnInit() {
    this.loadCatalogs();
    this.load();
    const tireId = this.route.snapshot.queryParamMap.get('llantaId');
    if (tireId) this.openHistory(tireId, true);
    this.form
      .get('marcaId')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((v) => {
        this.selectedMarcaId.set(v ?? '');
        this.form.get('referenciaId')!.setValue('', { emitEvent: false });
        this.applyAplicacion('');
      });
    this.onChange('referenciaId', (id) => this.applyAplicacion(id));
    this.onChange('estadoLlantaId', () => this.updateMontaje());
    this.onChange('centroId', () => this.updateMontaje());
    this.onChange('vehiculoId', (id) => this.loadPositions(id));
  }
  private onChange(name: string, run: (value: string) => void) {
    this.form
      .get(name)!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((v) => run((v as string | null) ?? ''));
  }
  // La referencia trae su aplicación configurada; si no la tiene, se elige a mano.
  private applyAplicacion(referenciaId: string) {
    const control = this.form.get('tipoLlantaId')!;
    const aplicacion = this.options('referencias').find((x) => x.id === referenciaId)?.tipoLlantaId;
    if (aplicacion) control.setValue(aplicacion);
    else if (this.autoAplicacion && control.value === this.autoAplicacion) control.setValue('');
    this.autoAplicacion = aplicacion ?? '';
  }
  private isMontada(estadoId?: string | null) {
    const codigo = this.options('estados-llanta').find((x) => x.id === estadoId)?.codigo;
    return codigo === 'MONTADA' || codigo === 'MON';
  }
  // Al editar no se puede pasar a Montada: eso se hace en Montajes.
  estadoOptions() {
    const all = this.options('estados-llanta');
    const current = this.editing();
    if (!current || this.isMontada(this.catalogId('estados-llanta', current.estado))) return all;
    return all.filter((x) => !this.isMontada(x.id));
  }
  private updateMontaje() {
    const montada = !this.editing() && this.isMontada(this.form.get('estadoLlantaId')!.value);
    this.montada.set(montada);
    for (const name of ['vehiculoId', 'posicionVehiculoId', 'kilometrajeMontaje', 'fechaMontaje']) {
      const control = this.form.get(name)!;
      control.setValidators(
        montada
          ? name === 'kilometrajeMontaje'
            ? [Validators.required, Validators.min(0)]
            : [Validators.required]
          : [],
      );
      control.updateValueAndValidity({ emitEvent: false });
    }
    this.form.get('vehiculoId')!.setValue('', { emitEvent: false });
    this.form.get('posicionVehiculoId')!.setValue('', { emitEvent: false });
    this.vehicles.set([]);
    this.freePositions.set([]);
    const centroId = this.form.get('centroId')!.value;
    if (!montada || !centroId) return;
    this.api.vehicles(centroId).subscribe({
      next: (r) => {
        if (this.form.get('centroId')!.value === centroId)
          this.vehicles.set(r.items.filter((x) => x.estado.toLowerCase() === 'activo'));
      },
      error: (e) => this.formError.set(e.userMessage),
    });
  }
  private loadPositions(vehiculoId: string) {
    this.form.get('posicionVehiculoId')!.setValue('', { emitEvent: false });
    this.freePositions.set([]);
    if (!vehiculoId) return;
    this.api.vehicle(vehiculoId).subscribe({
      next: (v) => {
        if (this.form.get('vehiculoId')!.value === vehiculoId)
          this.freePositions.set(v.ejes.flatMap((e) => e.posiciones).filter((p) => !p.llantaId));
      },
      error: (e) => this.formError.set(e.userMessage),
    });
  }
  load(page = 1) {
    this.loading.set(true);
    this.error.set('');
    forkJoin({
      list: this.api.list(page, this.search.value, this.sortBy, this.filterValues),
      metrics: this.api.metrics(this.search.value, this.filterValues),
    }).subscribe({
      next: (r) => {
        this.tires.set(r.list.items);
        this.total.set(r.list.totalItems);
        this.page.set(r.list.pageNumber);
        this.metrics.set(r.metrics);
        this.loading.set(false);
      },
      error: (e) => {
        this.error.set(e.userMessage);
        this.loading.set(false);
      },
    });
  }
  export(format: 'csv' | 'xlsx') {
    this.api.export(this.search.value, this.sortBy, format, this.filterValues).subscribe({
      next: (r) => {
        const url = URL.createObjectURL(r.body!);
        const a = document.createElement('a');
        a.href = url;
        a.download = `llantas.${format}`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: (e) => this.error.set(e.userMessage),
    });
  }
  clearFilters() {
    this.search.setValue('');
    this.filterValues = {};
    this.sortBy = 'codigo';
    this.load(1);
  }
  showColumn(key: string) {
    return this.visibleColumns.includes(key);
  }
  loadCatalogs() {
    forkJoin(Object.fromEntries(this.types.map((t) => [t, this.api.catalog(t)]))).subscribe({
      next: (r) =>
        this.catalogs.set(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.items]))),
      error: (e) => this.error.set(e.userMessage),
    });
  }
  open(tire: Tire | null = null) {
    this.editing.set(tire);
    this.showForm.set(true);
    this.formError.set('');
    const marcaId = this.catalogId('marcas', tire?.marca);
    this.selectedMarcaId.set(marcaId);
    this.form.reset(
      {
        profundidadInicial: tire?.profundidadInicial ?? null,
        serial: tire?.serial ?? '',
        ubicacionActual: tire?.ubicacionActual ?? '',
        marcaId,
        referenciaId: this.catalogId('referencias', tire?.referencia),
        dimensionId: this.catalogId('dimensiones', tire?.dimension),
        tipoLlantaId: this.catalogId('tipos-llanta', tire?.tipo),
        estadoLlantaId: tire
          ? this.catalogId('estados-llanta', tire.estado)
          : this.defaultEstadoId(),
        centroId: this.catalogId('centros', tire?.centro),
        fechaCompra: tire?.fechaCompra ?? '',
        costo: tire?.costo ?? null,
        observaciones: tire?.observaciones ?? '',
      },
      { emitEvent: false },
    );
    this.autoAplicacion = '';
    const ubicacion = this.form.get('ubicacionActual')!;
    ubicacion.setValidators(tire ? [Validators.required] : []);
    ubicacion.updateValueAndValidity({ emitEvent: false });
    const estado = this.form.get('estadoLlantaId')!;
    if (tire && this.isMontada(estado.value)) estado.disable({ emitEvent: false });
    else estado.enable({ emitEvent: false });
    this.updateMontaje();
  }
  private defaultEstadoId() {
    const states = this.options('estados-llanta');
    return (
      (states.find((x) => x.codigo === 'DISPONIBLE') ?? states.find((x) => x.codigo === 'DIS'))?.id ??
      ''
    );
  }
  close() {
    this.showForm.set(false);
    this.editing.set(null);
    this.form.reset();
    this.formError.set('');
    this.selectedMarcaId.set('');
  }
  save() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.formError.set('Completa todos los campos obligatorios.');
      return;
    }
    this.formError.set('');
    this.loading.set(true);
    const { vehiculoId, posicionVehiculoId, kilometrajeMontaje, fechaMontaje, ...raw } =
      this.form.getRawValue();
    const dto = {
      ...raw,
      // El código, la ubicación y la fecha de ingreso de una llanta nueva los asigna el sistema.
      codigo: '',
      ...(this.montada()
        ? {
            posicionVehiculoId,
            kilometrajeMontaje,
            fechaMontaje: `${fechaMontaje}T00:00:00-05:00`,
          }
        : {}),
      fechaCompra: raw.fechaCompra || null,
      fechaIngreso: raw.fechaIngreso || null,
      observaciones: raw.observaciones || null,
      rowVersion: this.editing()?.rowVersion,
    };
    const request = this.editing()
      ? this.api.update(this.editing()!.id, dto as never)
      : this.api.create(dto as never);
    request.subscribe({
      next: () => {
        this.close();
        this.load(this.page());
      },
      error: (e) => {
        this.formError.set(e.userMessage);
        this.loading.set(false);
      },
    });
  }
  toggle(t: Tire) {
    if (confirm(`¿Desea ${t.activo ? 'inactivar' : 'activar'} la llanta ${t.serial || t.codigo}?`))
      this.api.setActive(t.id, !t.activo).subscribe({
        next: () => this.load(this.page()),
        error: (e) => this.error.set(e.userMessage),
      });
  }
  showHistory(t: Tire) {
    this.openHistory(t.id, false);
  }
  closeHistory() {
    this.detail.set(null);
    this.transferCenter = '';
    this.transferReason = '';
    this.transferNotes = '';
    this.clearDeepLink();
  }
  transfer() {
    const current = this.detail();
    if (!current || !this.transferCenter || !this.transferReason) return;
    this.api
      .transfer(current.llanta.id, this.transferCenter, this.transferReason, this.transferNotes)
      .subscribe({
        next: () => {
          this.closeHistory();
          this.load(this.page());
        },
        error: (e) => this.error.set(e.userMessage),
      });
  }
  transferFromDrawer(event: { centerId: string; reason: string; notes: string }) {
    this.transferCenter = event.centerId;
    this.transferReason = event.reason;
    this.transferNotes = event.notes;
    this.transfer();
  }
  options(type: string) {
    return this.catalogs()[type] ?? [];
  }
  retryHistory() {
    this.openHistory(this.failedTireId, false);
  }
  private openHistory(id: string, fromDeepLink: boolean) {
    this.detailLoading.set(true);
    this.detailError.set('');
    this.api.history(id).subscribe({
      next: (x) => {
        this.detail.set(x);
        this.detailLoading.set(false);
      },
      error: (e) => {
        this.failedTireId = id;
        this.detailError.set(
          fromDeepLink
            ? 'No se encontró la llanta solicitada.'
            : (e.userMessage ?? 'No se pudo cargar la ficha de la llanta.'),
        );
        this.detailLoading.set(false);
        if (fromDeepLink) this.clearDeepLink();
      },
    });
  }
  private clearDeepLink() {
    if (this.route.snapshot.queryParamMap.has('llantaId'))
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { llantaId: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
  }
  private catalogId(type: string, name?: string | null) {
    return this.options(type).find((x) => x.nombre === name)?.id ?? '';
  }
  statusTone(status: string) {
    const value = status.toLocaleLowerCase('es');
    if (value.includes('disponible') || value.includes('montada')) return 'positive';
    if (value.includes('repar') || value.includes('traslado') || value.includes('pendiente'))
      return 'warning';
    if (value.includes('bloque') || value.includes('disposición') || value.includes('inactiva'))
      return 'danger';
    return 'neutral';
  }
}
