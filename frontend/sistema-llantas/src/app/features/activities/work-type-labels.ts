import { MOUNT_TYPES, scopeLabel, typeLabel as workTypeLabel } from '../scheduling/work-types';

export { MOUNT_TYPES, scopeLabel, workTypeLabel };
export const ROTATION_TYPES = ['Rotación de llantas', 'Rotación'];
export const REPAIR_TYPES = ['Reparación', 'Despinche', 'Reparación menor'];
/** Trabajos que solo se cierran registrando su ejecución. */
export const isTireWork = (tipo: string) =>
  [...MOUNT_TYPES, ...ROTATION_TYPES, ...REPAIR_TYPES].includes(tipo);
