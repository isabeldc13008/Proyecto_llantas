-- Fix: agregar centros.ver_todos al rol SUPERVISOR_ADMINISTRADOR
-- Aplica a: DLLO y QA (entornos donde el rol ya existia sin este permiso)
-- Efecto: el Supervisor administrador puede ver solicitudes de autorizacion
--         de todos los centros, no solo los asignados explicitamente.

BEGIN TRANSACTION;

-- Agregar centros.ver_todos a SUPERVISOR_ADMINISTRADOR si no lo tiene
INSERT INTO RolesPermisos (RolId, PermisoId, UsuarioCreacion)
SELECT r.Id, p.Id, 'migration-fix-autorizaciones'
FROM RolesSistema r
CROSS JOIN PermisosSistema p
WHERE r.Codigo = 'SUPERVISOR_ADMINISTRADOR'
  AND p.Codigo = 'centros.ver_todos'
  AND NOT EXISTS (
    SELECT 1 FROM RolesPermisos rp
    WHERE rp.RolId = r.Id AND rp.PermisoId = p.Id
  );

-- Verificar (debe retornar 1 fila)
SELECT r.Codigo AS Rol, p.Codigo AS Permiso
FROM RolesSistema r
JOIN RolesPermisos rp ON rp.RolId = r.Id
JOIN PermisosSistema p ON p.Id = rp.PermisoId
WHERE r.Codigo = 'SUPERVISOR_ADMINISTRADOR'
  AND p.Codigo = 'centros.ver_todos';

-- Si la fila anterior retorna 1 registro, hacer COMMIT. Si retorna 0, ROLLBACK.
COMMIT;
