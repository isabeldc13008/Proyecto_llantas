import {
  Row,
  collapseGroups,
  countByState,
  daysLate,
  emptyFilters,
  matching,
  sections,
} from './activity-queue';

const row = (id: string, estado: string, fin: string, extra: Partial<Row> = {}) =>
  ({
    id,
    estado,
    fin,
    inicio: fin,
    tipo: 'Montaje',
    prioridad: 'Media',
    centroId: 'c1',
    tecnicoUsuarioId: 't1',
    fechaCumplimiento: null,
    ...extra,
  }) as Row;
const ids = (rows: Row[]) => rows.map((x) => x.id);

describe('Cola de actividades del supervisor', () => {
  const rows = [
    row('hecha', 'Cumplida', '2026-11-13T12:00:00', { fechaCumplimiento: '2026-11-13T12:00:00' }),
    row('hecha-reciente', 'Cumplida', '2026-11-01T12:00:00', {
      fechaCumplimiento: '2026-12-20T12:00:00',
    }),
    row('vencida-reciente', 'Vencida', '2026-12-09T12:00:00'),
    row('vencida-antigua', 'Vencida', '2026-11-17T12:00:00'),
    row('proxima', 'Pendiente', '2027-01-05T12:00:00'),
    row('andando', 'EnEjecucion', '2026-12-04T12:00:00'),
    row('cancelada', 'Cancelada', '2026-12-01T12:00:00'),
  ];

  it('muestra primero las vencidas más atrasadas y oculta cumplidas y canceladas', () => {
    const result = sections(rows, '');
    expect(result.map((s) => s.estado)).toEqual(['Vencida', 'EnEjecucion', 'Pendiente']);
    expect(ids(result[0].rows)).toEqual(['vencida-antigua', 'vencida-reciente']);
  });

  it('al elegir un contador muestra solo ese estado; cumplidas de la más reciente a la más antigua', () => {
    const result = sections(rows, 'Cumplida');
    expect(result.length).toBe(1);
    expect(ids(result[0].rows)).toEqual(['hecha-reciente', 'hecha']);
  });

  it('con la misma fecha límite pone antes la prioridad más alta', () => {
    const same = '2026-12-01T12:00:00';
    const result = sections(
      [row('media', 'Vencida', same), row('critica', 'Vencida', same, { prioridad: 'Crítica' })],
      '',
    );
    expect(ids(result[0].rows)).toEqual(['critica', 'media']);
  });

  it('los contadores siguen a Centro y Técnico pero no al estado elegido', () => {
    const scoped = matching(
      [...rows, row('otro-centro', 'Vencida', '2026-12-01T12:00:00', { centroId: 'c2' })],
      { ...emptyFilters(), centroId: 'c1', estado: 'Cumplida' },
    );
    expect(countByState(scoped)).toEqual({
      Vencida: 2,
      EnEjecucion: 1,
      Pendiente: 1,
      Cumplida: 2,
      Cancelada: 1,
    });
  });

  it('filtra por tipo visible y por el día de la fecha límite', () => {
    const filtered = matching(rows, {
      ...emptyFilters(),
      tipo: 'Cambio individual',
      fecha: '2026-11-17',
    });
    expect(ids(filtered)).toEqual(['vencida-antigua']);
  });

  it('cuenta los días de atraso por calendario', () => {
    expect(daysLate('2026-11-17T23:00:00', new Date('2026-12-30T01:00:00'))).toBe(43);
    expect(daysLate('2026-12-30T01:00:00', new Date('2026-12-30T23:00:00'))).toBe(0);
  });

  it('une las posiciones de un cambio de tendido y conserva la que sigue abierta', () => {
    const group = { tipo: 'Cambio de juego', grupoProgramacionId: 'g' };
    const result = collapseGroups([
      row('p1', 'Cumplida', '2026-12-01T12:00:00', group),
      row('p2', 'Vencida', '2026-12-01T12:00:00', group),
      row('suelta', 'Pendiente', '2027-01-01T12:00:00'),
    ]);
    expect(ids(result)).toEqual(['p2', 'suelta']);
  });

  it('un grupo cumplido toma la fecha de cumplimiento más reciente', () => {
    const group = { tipo: 'Cambio de juego', grupoProgramacionId: 'g' };
    const [result] = collapseGroups([
      row('p1', 'Cumplida', '2026-12-01T12:00:00', {
        ...group,
        fechaCumplimiento: '2026-12-01T12:00:00',
      }),
      row('p2', 'Cumplida', '2026-12-01T12:00:00', {
        ...group,
        fechaCumplimiento: '2026-12-10T12:00:00',
      }),
    ]);
    expect(result.fechaCumplimiento).toBe('2026-12-10T12:00:00');
  });
});
