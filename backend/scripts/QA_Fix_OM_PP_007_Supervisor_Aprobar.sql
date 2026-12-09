-- OM-PP-007: Dar permiso operaciones.aprobar al rol SUPERVISOR
-- El rol SUPERVISOR no tenia este permiso, impidiendo ver el modulo Autorizaciones.
-- Aplica en QA y PROD. Idempotente (no falla si ya existe).

BEGIN TRANSACTION;

INSERT INTO RolesPermisos (RolId, PermisoId)
SELECT r.Id, p.Id
FROM RolesSistema r
CROSS JOIN PermisosSistema p
WHERE r.Codigo = 'SUPERVISOR'
  AND p.Codigo = 'operaciones.aprobar'
  AND NOT EXISTS (
    SELECT 1 FROM RolesPermisos rp
    WHERE rp.RolId = r.Id AND rp.PermisoId = p.Id
  );

-- Verificar
SELECT r.Codigo AS Rol, p.Codigo AS Permiso
FROM RolesPermisos rp
JOIN RolesSistema r ON r.Id = rp.RolId
JOIN PermisosSistema p ON p.Id = rp.PermisoId
WHERE r.Codigo = 'SUPERVISOR' AND p.Codigo = 'operaciones.aprobar';

COMMIT;
