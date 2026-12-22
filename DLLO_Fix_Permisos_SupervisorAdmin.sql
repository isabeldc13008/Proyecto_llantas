-- Fix: agregar centros.ver_todos al rol SUPERVISOR_ADMINISTRADOR
-- Aplica a: DLLO y QA (entornos donde el rol ya existia sin este permiso)
-- Efecto: el Supervisor administrador puede ver solicitudes de autorizacion
--         de todos los centros, no solo los asignados explicitamente.

BEGIN TRANSACTION;

INSERT INTO TBL_RolPermiso (GRolId, GPermisoId)
SELECT r.GId, p.GId
FROM TBL_Rol r
CROSS JOIN TBL_Permiso p
WHERE r.SCodigo = 'SUPERVISOR_ADMINISTRADOR'
  AND p.SCodigo = 'centros.ver_todos'
  AND NOT EXISTS (
    SELECT 1 FROM TBL_RolPermiso rp
    WHERE rp.GRolId = r.GId AND rp.GPermisoId = p.GId
  );

-- Verificar (debe retornar 1 fila antes de COMMIT)
SELECT r.SCodigo AS Rol, p.SCodigo AS Permiso
FROM TBL_Rol r
JOIN TBL_RolPermiso rp ON rp.GRolId = r.GId
JOIN TBL_Permiso p ON p.GId = rp.GPermisoId
WHERE r.SCodigo = 'SUPERVISOR_ADMINISTRADOR'
  AND p.SCodigo = 'centros.ver_todos';

-- Si la fila anterior retorna 1 registro, hacer COMMIT. Si retorna 0, ROLLBACK.
COMMIT;