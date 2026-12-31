import type { Request } from "express";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.ts";
import type { TenantBoundary, TenantScope } from "../../common/tenancy/tenant-context.ts";
import { AppError } from "../../common/errors/app-error.ts";

// Only synthetic RLS canary delegates are exposed at this milestone. Extend
// through explicit reviewed repositories after actual identity/RBAC exists.
// Trusted backend service code only; this is not a JS sandbox.
export type TenantProbeAccess = Readonly<Pick<Prisma.TransactionClient,
  "tenantRlsProbe" | "tenantRlsProbeItem">>;
type ConnectionIdentity = {
  db: string; role: string; session_role: string; major: number;
  superuser: boolean; bypassrls: boolean; parent_rls: boolean; child_rls: boolean;
  prior_scope: string | null;
};

export function createTenantTransactionRunner(boundary: TenantBoundary, database: Pick<PrismaClient, "$transaction">) {
  const busy = new WeakSet<Request>();
  return async function withTenantTransaction<T>(
    request: Request,
    operation: (data: TenantProbeAccess, scope: TenantScope) => Promise<T>,
  ): Promise<T> {
    const scope = boundary.requireScope(request);
    // Reject nested or simultaneous transactions on the same request. Different
    // requests use independent transactions and may safely execute concurrently.
    if (busy.has(request)) throw new AppError("TENANT_TRANSACTION_REJECTED");
    busy.add(request);
    try {
      return await database.$transaction(async tx => {
        const [identity] = await tx.$queryRaw<ConnectionIdentity[]>`
          SELECT current_database()::text AS db, current_user::text AS role,
            session_user::text AS session_role,
            current_setting('server_version_num')::int / 10000 AS major,
            rolsuper AS superuser, rolbypassrls AS bypassrls,
            row_security_active('schoolnest.tenant_rls_probes'::regclass) AS parent_rls,
            row_security_active('schoolnest.tenant_rls_probe_items'::regclass) AS child_rls,
            current_setting('schoolnest.school_id', true) AS prior_scope
          FROM pg_roles WHERE rolname=current_user
        `;
        // The dev app remains denied; the foundation is intentionally test-only.
        if (!identity || identity.db !== "schoolnest_test" || identity.role !== "schoolnest_test_app" ||
            identity.session_role !== identity.role || identity.major !== 19 ||
            identity.superuser !== false || identity.bypassrls !== false ||
            identity.parent_rls !== true || identity.child_rls !== true ||
            (identity.prior_scope !== null && identity.prior_scope !== ""))
          throw new AppError("TENANT_TRANSACTION_REJECTED");
        if (boundary.requireScope(request) !== scope) throw new AppError("TENANT_ACCESS_DENIED");
        const [set] = await tx.$queryRaw<{ value: string }[]>`
          SELECT set_config('schoolnest.school_id', ${scope.schoolId}, true) AS value
        `;
        if (set?.value !== scope.schoolId) throw new AppError("TENANT_TRANSACTION_REJECTED");
        async function assertScope() {
          const [value] = await tx.$queryRaw<{ school_id: string | null }[]>`
            SELECT schoolnest.current_school_id() AS school_id
          `;
          if (value?.school_id !== scope.schoolId)
            throw new AppError("TENANT_TRANSACTION_REJECTED");
          if (boundary.requireScope(request) !== scope)
            throw new AppError("TENANT_ACCESS_DENIED");
        }
        await assertScope();
        const data: TenantProbeAccess = Object.freeze({
          tenantRlsProbe: tx.tenantRlsProbe,
          tenantRlsProbeItem: tx.tenantRlsProbeItem,
        });
        const result = await operation(data, scope);
        // Recheck before commit. An operation must await every query; never
        // return a transaction client, lazy query or stream to the controller.
        await assertScope();
        return result;
      }, { maxWait: 2_000, timeout: 5_000 });
    } finally {
      busy.delete(request);
    }
  };
}
