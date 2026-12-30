import { Row, daysLate, due, isoDay } from './activity-queue';
import { MOUNT_TYPES, isTireWork } from './work-type-labels';

const PRIORITY = ['Crítica', 'Alta', 'Media', 'Baja'];
const rank = (x: Row) => PRIORITY.indexOf(x.prioridad) + 1 || PRIORITY.length + 1;
const time = (v: string) => new Date(v).getTime();
const byLimit = (a: Row, b: Row) => time(due(a)) - time(due(b));
const byPriority = (a: Row, b: Row) => rank(a) - rank(b) || byLimit(a, b);

export const isOpen = (x: Row) => ['Pendiente', 'Vencida', 'EnEjecucion'].includes(x.estado);
const isLate = (x: Row, now: Date) => x.estado === 'Vencida' || time(due(x)) < now.getTime();

export const technicianQueue = (rows: Row[], now = new Date()) => {
  const open = rows.filter(isOpen);
  const free = open.filter((x) => !x.pendienteAutorizacion);
  const notStarted = free.filter((x) => x.estado !== 'EnEjecucion');
  const onTime = notStarted.filter((x) => !isLate(x, now));
  const running = free.filter((x) => x.estado === 'EnEjecucion').sort(byLimit);
  const overdue = notStarted.filter((x) => isLate(x, now)).sort(byPriority);
  const today = onTime.filter((x) => isoDay(x.inicio) <= isoDay(now)).sort(byPriority);
  const upcoming = onTime.filter((x) => isoDay(x.inicio) > isoDay(now)).sort(byLimit);
  const done = rows
    .filter((x) => x.estado === 'Cumplida')
    .sort((a, b) => time(b.fechaCumplimiento ?? due(b)) - time(a.fechaCumplimiento ?? due(a)));
  return {
    current: running[0] ?? overdue[0] ?? today[0] ?? upcoming[0] ?? null,
    running,
    overdue,
    today,
    upcoming,
    waiting: open.filter((x) => x.pendienteAutorizacion).sort(byLimit),
    done,
    doneToday: done.filter(
      (x) => x.fechaCumplimiento && isoDay(x.fechaCumplimiento) === isoDay(now),
    ).length,
  };
};

const hour = new Intl.DateTimeFormat('es-CO', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const shortDate = new Intl.DateTimeFormat('es-CO', {
  weekday: 'short',
  day: '2-digit',
  month: 'short',
});

export const deadline = (x: Row, now = new Date()) => {
  const limit = new Date(due(x));
  const late = isLate(x, now);
  const days = daysLate(due(x), now);
  if (late) {
    if (days <= 0) return { late, text: `Venció hoy ${hour.format(limit)}` };
    if (days === 1) return { late, text: `Venció ayer ${hour.format(limit)}` };
    return { late, text: `Venció hace ${days} días` };
  }
  if (days === 0) return { late, text: `Vence hoy ${hour.format(limit)}` };
  if (days === -1) return { late, text: `Vence mañana ${hour.format(limit)}` };
  return { late, text: `Vence ${shortDate.format(limit)}` };
};

/**
 * El servidor no deja cerrar a mano un montaje, ni una rotación o reparación con vehículo:
 * esas se cierran al registrar el trabajo.
 */
export const closesByHand = (x: Row) =>
  !isTireWork(x.tipo) || (!x.vehiculoId && !MOUNT_TYPES.includes(x.tipo));

/** `main` es el botón principal de la tarjeta; `close` indica si ofrece "Marcar cumplida". */
export const actions = (x: Row): { main: string | null; close: boolean } => {
  const running = x.estado === 'EnEjecucion';
  // Con autorización pendiente, el botón nunca inicia: solo abre un trabajo ya iniciado.
  if (x.pendienteAutorizacion) return { main: running ? 'Abrir trabajo' : null, close: false };
  if (!isOpen(x)) return { main: null, close: false };
  if (!running) return { main: 'Iniciar', close: false };
  if (x.tipo === 'Inspección') return { main: 'Continuar inspección', close: true };
  if (closesByHand(x)) return { main: null, close: true };
  return { main: 'Registrar trabajo', close: false };
};
