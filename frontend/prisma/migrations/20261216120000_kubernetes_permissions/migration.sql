-- MOAVI 쿠버네티스 권한. 전체 권한을 가진 관리자 역할에만 주고, 나머지 역할에는 관리자가 화면에서 줌
INSERT INTO "rbac_permissions" ("id", "name", "category", "description", "is_dangerous") VALUES
('k8s.view', 'k8s.view', 'kubernetes', 'View Kubernetes clusters and their resources', false),
('k8s.manage', 'k8s.manage', 'kubernetes', 'Add Kubernetes clusters and change their resources', true),
('k8s.exec', 'k8s.exec', 'kubernetes', 'Read pod logs, open pod terminals and files', true)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "rbac_role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "rbac_roles" r
CROSS JOIN "rbac_permissions" p
WHERE r."id" IN ('role_super_admin', 'role_provider_admin')
  AND p."id" IN ('k8s.view', 'k8s.manage', 'k8s.exec')
ON CONFLICT DO NOTHING;
