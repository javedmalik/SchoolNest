import type { Request, RequestHandler } from "express";
import { AppError } from "../errors/app-error.ts";

// Match the canonical database context reader. Selectors are not credentials.
export const isCanonicalTenantId = (value: unknown): value is string =>
  typeof value === "string" && value.length === 36 && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);

export type AuthenticatedPrincipal = Readonly<{ actorId: string }>;
export type MembershipDecision = Readonly<{
  actorId: string;
  schoolId: string;
  membershipActive: boolean;
  schoolActive: boolean;
}>;
export type TenantScope = Readonly<{ actorId: string; schoolId: string }>;
export type TenantAuthority = Readonly<{
  // Trusted server-side integrations ONLY. No implementation accepting raw
  // headers, request body or client-declared membership is provided.
  authenticate: (request: Request) => Promise<AuthenticatedPrincipal | null>;
  resolveMembership: (actorId: string, schoolId: string) => Promise<MembershipDecision | null>;
}>;

function requestedSchool(request: Request): string {
  // IncomingMessage rawHeaders retains duplicate header occurrences even when
  // Node has joined their values. Reject duplicates and comma-joined selectors.
  const occurrences: string[] = [];
  for (let i = 0; i < request.rawHeaders.length; i += 2) {
    if (request.rawHeaders[i]?.toLowerCase() === "x-school-id")
      occurrences.push(request.rawHeaders[i + 1] ?? "");
  }
  if (occurrences.length !== 1 || !isCanonicalTenantId(occurrences[0]))
    throw new AppError("INVALID_TENANT_SELECTOR");
  return occurrences[0];
}

export function createTenantBoundary(authority: TenantAuthority) {
  // Request-bound, private state. No public setter, no process-global tenant,
  // no reliance on req.tenant / res.locals or client-supplied identity.
  const scopes = new WeakMap<Request, TenantScope>();
  const started = new WeakSet<Request>();
  const invalidated = new WeakSet<Request>();
  const middleware: RequestHandler = async (req, res, next) => {
    if (started.has(req)) {
      invalidated.add(req);
      scopes.delete(req);
      return next(new AppError("TENANT_ACCESS_DENIED"));
    }
    started.add(req);
    let ended = false;
    const cleanup = () => { ended = true; scopes.delete(req); };
    res.once("finish", cleanup);
    res.once("close", cleanup);
    try {
      let principal: AuthenticatedPrincipal | null;
      try { principal = await authority.authenticate(req); }
      catch { throw new AppError("TENANT_AUTHORITY_UNAVAILABLE"); }
      if (!principal || !isCanonicalTenantId(principal.actorId))
        throw new AppError("AUTHENTICATION_REQUIRED");
      // Snapshot authenticated identity before awaiting membership resolution.
      const actorId = principal.actorId;
      const schoolId = requestedSchool(req);
      let decision: MembershipDecision | null;
      try { decision = await authority.resolveMembership(actorId, schoolId); }
      catch { throw new AppError("TENANT_AUTHORITY_UNAVAILABLE"); }
      if (!decision || decision.actorId !== actorId || decision.schoolId !== schoolId ||
          decision.membershipActive !== true || decision.schoolActive !== true || ended || invalidated.has(req) || req.aborted ||
          res.writableEnded || res.destroyed)
        throw new AppError("TENANT_ACCESS_DENIED");
      scopes.set(req, Object.freeze({ actorId, schoolId }));
    } catch (error) {
      scopes.delete(req);
      // Only our safe typed errors escape the authority adapter. Its raw
      // failures (including provider/DB errors) must never leak to HTTP clients.
      return next(error instanceof AppError ? error : new AppError("TENANT_AUTHORITY_UNAVAILABLE"));
    }
    next();
  };
  function requireScope(request: Request): TenantScope {
    const scope = scopes.get(request);
    if (!scope || request.aborted) throw new AppError("TENANT_ACCESS_DENIED");
    return scope;
  }
  return Object.freeze({ middleware, requireScope });
}
export type TenantBoundary = ReturnType<typeof createTenantBoundary>;
