/** Valores almacenados y etiquetas de Programación. Los valores heredados se conservan. */
export const MOUNT_TYPES = ['Montaje', 'Reemplazar llanta', 'Cambio de juego'];
/** Los cuatro tipos ofrecidos al crear. "Montaje" representa el cambio individual. */
export const NEW_TYPE_OPTIONS = [
  { value: 'Montaje', label: 'Cambio individual' },
  { value: 'Cambio de juego', label: 'Cambio de tendido' },
  { value: 'Reparación', label: 'Reparación' },
  { value: 'Rotación de llantas', label: 'Rotación' },
];
const TYPE_LABELS: Record<string, string> = {
  Montaje: 'Cambio individual',
  'Reemplazar llanta': 'Cambio individual',
  'Cambio de juego': 'Cambio de tendido',
  'Rotación de llantas': 'Rotación',
};
export const typeLabel = (value: string) => TYPE_LABELS[value] ?? value;

const options = (entries: [string, string][]) =>
  entries.map(([value, label]) => ({ value, label }));
export const MANUAL_ORIGIN_OPTIONS = options([
  ['PREVENTIVO', 'Preventivo'],
  ['CORRECTIVO', 'Correctivo'],
  ['AUDITORIA', 'Auditoría'],
  ['NOVEDAD_VIA', 'Novedad en vía'],
]);
/** Los asigna el sistema a partir de una necesidad. */
export const SYSTEM_ORIGINS = ['ALERTA', 'INCONSISTENCIA', 'SOLICITUD'];
export const ORIGIN_OPTIONS = [
  ...MANUAL_ORIGIN_OPTIONS,
  ...options([
    ['ALERTA', 'Alerta'],
    ['INCONSISTENCIA', 'Inconsistencia'],
    ['INSPECCION', 'Inspección'],
    ['SOLICITUD', 'Solicitud'],
    ['MANUAL', 'Manual'],
  ]),
];
export const originLabel = (value?: string | null) =>
  ORIGIN_OPTIONS.find((x) => x.value === value)?.label ?? value ?? '';

export const SCOPE_OPTIONS = options([
  ['DESMONTAJE', 'Desmontaje'],
  ['MONTAJE', 'Montaje'],
  ['ROTACION', 'Rotación'],
  ['REPARACION', 'Reparación'],
  ['OTRO', 'Otro'],
]);
export const scopeLabel = (codes?: string[] | null) =>
  (codes ?? []).map((c) => SCOPE_OPTIONS.find((x) => x.value === c)?.label ?? c).join(', ');

export const stateLabel = (state: string) => (state === 'EnEjecucion' ? 'En ejecución' : state);
