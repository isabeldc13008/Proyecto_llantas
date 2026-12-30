import { Schedule } from '../scheduling/scheduling-api';
import { workTypeLabel } from './work-type-labels';

export type Row = Schedule & { pendienteAutorizacion?: boolean };

export interface Filters {
  centroId: string;
  tecnicoUsuarioId: string;
  estado: string;
  prioridad: string;
  tipo: string;
  fecha: string;
}
export const emptyFilters = (): Filters => ({
  centroId: '',
  tecnicoUsuarioId: '',
  estado: '',
  prioridad: '',
  tipo: '',
  fecha: '',
});

/** Secciones del listado; sin estado elegido solo se muestran las abiertas. */
const SECTIONS = [
  { estado: 'Vencida', titulo: 'Vencidas' },
  { estado: 'EnEjecucion', titulo: 'En ejecución' },
  { estado: 'Pendiente', titulo: 'Pendientes' },
  { estado: 'Cumplida', titulo: 'Cumplidas' },
  { estado: 'Cancelada', titulo: 'Canceladas' },
];
const OPEN = ['Vencida', 'EnEjecucion', 'Pendiente'];
const URGENCY = SECTIONS.map((s) => s.estado);
const PRIORITY = ['Crítica', 'Alta', 'Media', 'Baja'];

export const due = (x: Row) => x.fin ?? x.inicio;

export const isoDay = (v: string | Date) => {
  const d = new Date(v);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const daysLate = (limit: string, now = new Date()) => {
  const midnight = (v: string | Date) => new Date(v).setHours(0, 0, 0, 0);
  return Math.round((midnight(now) - midnight(limit)) / 86_400_000);
};

/** Todos los filtros menos el estado, para que los contadores no dependan del que se elija. */
export const matching = (rows: Row[], f: Filters) =>
  rows.filter(
    (x) =>
      (!f.centroId || x.centroId === f.centroId) &&
      (!f.tecnicoUsuarioId || x.tecnicoUsuarioId === f.tecnicoUsuarioId) &&
      (!f.prioridad || x.prioridad === f.prioridad) &&
      (!f.tipo || workTypeLabel(x.tipo) === f.tipo) &&
      (!f.fecha || isoDay(due(x)) === f.fecha),
  );

export const byState = (rows: Row[], estado: string) =>
  rows.filter((x) => (estado ? x.estado === estado : x.estado !== 'Cancelada'));

export const countByState = (rows: Row[]) =>
  Object.fromEntries(
    SECTIONS.map((s) => [s.estado, rows.filter((x) => x.estado === s.estado).length]),
  ) as Record<string, number>;

const time = (v: string) => new Date(v).getTime();
const rank = (priority: string) => PRIORITY.indexOf(priority) + 1 || PRIORITY.length + 1;
const byLimit = (a: Row, b: Row) =>
  time(due(a)) - time(due(b)) || rank(a.prioridad) - rank(b.prioridad);
const latestFirst = (a: Row, b: Row) =>
  time(b.fechaCumplimiento ?? due(b)) - time(a.fechaCumplimiento ?? due(a));

export const sections = (rows: Row[], estado: string) =>
  SECTIONS.filter((s) => (estado ? s.estado === estado : OPEN.includes(s.estado)))
    .map((s) => ({
      ...s,
      rows: rows
        .filter((x) => x.estado === s.estado)
        .sort(s.estado === 'Cumplida' ? latestFirst : byLimit),
    }))
    .filter((s) => s.rows.length);

/**
 * Los cambios de tendido antiguos llegan como una fila por posición; el técnico los ve como una.
 * Se conserva la fila más urgente, para no dar por cumplido un grupo con posiciones abiertas,
 * y la fecha de cumplimiento más reciente.
 */
export const collapseGroups = (rows: Row[]) => {
  const groups = new Map<string, Row>();
  for (const x of rows) {
    const key =
      x.tipo === 'Cambio de juego' && x.grupoProgramacionId ? x.grupoProgramacionId : x.id;
    const current = groups.get(key);
    if (!current) {
      groups.set(key, x);
      continue;
    }
    const winner = URGENCY.indexOf(current.estado) <= URGENCY.indexOf(x.estado) ? current : x;
    const done = [current.fechaCumplimiento, x.fechaCumplimiento]
      .filter((v): v is string => !!v)
      .sort((a, b) => time(b) - time(a));
    groups.set(key, { ...winner, fechaCumplimiento: done[0] ?? null });
  }
  return [...groups.values()];
};
