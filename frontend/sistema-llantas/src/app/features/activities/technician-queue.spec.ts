import { Row } from './activity-queue';
import { actions, deadline, technicianQueue } from './technician-queue';

const NOW = new Date('2026-12-30T10:00:00');
const row = (id: string, estado: string, inicio: string, fin: string, extra: Partial<Row> = {}) =>
  ({
    id,
    estado,
    inicio,
    fin,
    tipo: 'Montaje',
    prioridad: 'Media',
    vehiculoId: 'v',
    pendienteAutorizacion: false,
    fechaCumplimiento: null,
    ...extra,
  }) as Row;
const ids = (rows: Row[]) => rows.map((x) => x.id);

const overdueOld = row('vieja', 'Vencida', '2026-11-01T08:00:00', '2026-11-17T12:00:00');
const overdueCritical = row('critica', 'Vencida', '2026-12-01T08:00:00', '2026-12-28T12:00:00', {
  prioridad: 'Crítica',
});
const today = row('hoy', 'Pendiente', '2026-12-30T07:00:00', '2027-01-03T12:00:00');
const upcoming = row('luego', 'Pendiente', '2027-01-05T08:00:00', '2027-01-06T12:00:00');
const running = row('andando', 'EnEjecucion', '2026-12-29T08:00:00', '2026-12-30T16:00:00');

describe('Cola del técnico', () => {
  it('separa vencidas, hoy y próximas, con la más prioritaria primero', () => {
    const q = technicianQueue([upcoming, overdueOld, today, overdueCritical], NOW);
    expect(ids(q.overdue)).toEqual(['critica', 'vieja']);
    expect(ids(q.today)).toEqual(['hoy']);
    expect(ids(q.upcoming)).toEqual(['luego']);
  });

  it('la tarea actual es la que está en ejecución y, si no hay, la primera vencida', () => {
    expect(technicianQueue([overdueOld, running], NOW).current?.id).toBe('andando');
    expect(technicianQueue([today, overdueOld], NOW).current?.id).toBe('vieja');
    expect(technicianQueue([], NOW).current).toBeNull();
  });

  it('lo que espera autorización va aparte y nunca es la tarea actual', () => {
    const waiting = { ...running, id: 'espera', pendienteAutorizacion: true };
    const q = technicianQueue([waiting], NOW);
    expect(ids(q.waiting)).toEqual(['espera']);
    expect(q.current).toBeNull();
  });

  it('las cumplidas van de la más reciente a la más antigua y las canceladas no salen', () => {
    const q = technicianQueue(
      [
        { ...today, id: 'a', estado: 'Cumplida', fechaCumplimiento: '2026-12-01T10:00:00' },
        { ...today, id: 'b', estado: 'Cumplida', fechaCumplimiento: '2026-12-30T08:00:00' },
        { ...today, id: 'c', estado: 'Cancelada' },
      ],
      NOW,
    );
    expect(ids(q.done)).toEqual(['b', 'a']);
    expect(q.doneToday).toBe(1);
    expect(q.current).toBeNull();
  });

  it('dice la fecha límite en lenguaje corriente', () => {
    expect(deadline(overdueOld, NOW)).toEqual({ late: true, text: 'Venció hace 43 días' });
    expect(deadline(row('x', 'Vencida', '', '2026-12-29T16:00:00'), NOW).text).toBe(
      'Venció ayer 16:00',
    );
    expect(deadline(running, NOW)).toEqual({ late: false, text: 'Vence hoy 16:00' });
    expect(deadline(row('x', 'Pendiente', '', '2026-12-31T09:00:00'), NOW).text).toBe(
      'Vence mañana 09:00',
    );
  });

  it('cada tarjeta ofrece solo lo que el servidor permite', () => {
    expect(actions(today)).toEqual({ main: 'Iniciar', close: false });
    expect(actions(running)).toEqual({ main: 'Registrar trabajo', close: false });
    expect(actions({ ...running, tipo: 'Inspección' })).toEqual({
      main: 'Continuar inspección',
      close: true,
    });
    expect(actions({ ...running, tipo: 'Administrativa' })).toEqual({ main: null, close: true });
    expect(actions({ ...running, tipo: 'Reparación', vehiculoId: null })).toEqual({
      main: null,
      close: true,
    });
  });

  it('con autorización pendiente nunca ofrece iniciar', () => {
    expect(actions({ ...today, pendienteAutorizacion: true })).toEqual({
      main: null,
      close: false,
    });
    expect(actions({ ...running, pendienteAutorizacion: true })).toEqual({
      main: 'Abrir trabajo',
      close: false,
    });
  });
});
