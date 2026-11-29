-- Existing organisations keep their stored role permissions, so give the built-in roles the new compliance ones.
UPDATE "role"
SET permissions = array_append(permissions, 'compliance.manage'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager', 'compliance')
  AND NOT 'compliance.manage' = ANY(permissions);

UPDATE "role"
SET permissions = array_append(permissions, 'compliance.read'), updated_at = CURRENT_TIMESTAMP
WHERE builtin AND key IN ('super_user', 'administrator', 'fm_manager', 'helpdesk', 'planner', 'compliance', 'auditor')
  AND NOT 'compliance.read' = ANY(permissions);
