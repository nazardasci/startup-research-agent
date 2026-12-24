-- 20261224000002'nin 4 yeni tablosuna service_role izni (orada unutuldu; canlıda
-- "permission denied for table organizations / organization_members").
-- docs/database.md "20261224000003". service_role RLS'i atlar ama tablo GRANT'i yine gerekir.

grant select, insert, update, delete on public.organizations, public.organization_members, public.invitations to service_role;
grant select, update on public.app_settings to service_role;
