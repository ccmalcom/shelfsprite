/**
 * withApi: the route-handler wrapper every /api route uses.
 * Auth (Supabase JWT or local mode) -> handler -> FastAPI-shaped errors,
 * one structured log line per request, Server-Timing headers in debug mode.
 */
import { verifyRequestUser, AuthConfigError, AuthError, type AuthUser } from './auth';
import { getDb } from './db';
import { isDebugMode } from './config';
import { logRequest, makeTimer, newRequestId, serverTimingHeader } from './log';
import { ApiError, errorResponse } from './errors';
import { recordActivity } from './activity';

export { ApiError, errorResponse };

export interface ApiCtx {
  user: AuthUser;
  requestId: string;
  timer: ReturnType<typeof makeTimer>;
  debug: boolean;
  params: Record<string, string>;
}

export interface WithApiOpts {
  requireAuth?: boolean;
  requireAdmin?: boolean;
}

async function resolveDebug(): Promise<boolean> {
  try {
    return await isDebugMode(getDb());
  } catch {
    return false; // no DATABASE_URL (e.g. healthz in local dev) — never fail a request over debug
  }
}

export function withApi(
  route: string,
  handler: (req: Request, ctx: ApiCtx) => Promise<Response>,
  opts: WithApiOpts = {}
): (
  req: Request,
  routeCtx?: { params?: Promise<Record<string, string>> | Record<string, string> }
) => Promise<Response> {
  const requireAuth = opts.requireAuth ?? true;

  return async (
    req: Request,
    routeCtx?: { params?: Promise<Record<string, string>> | Record<string, string> }
  ): Promise<Response> => {
    const requestId = newRequestId();
    const timer = makeTimer();
    let user: AuthUser | undefined;
    let response: Response;
    let errorForLog: string | undefined;

    const debug = await resolveDebug();

    try {
      if (requireAuth || opts.requireAdmin) {
        user = await verifyRequestUser(req.headers.get('authorization'));
        timer.mark('auth');
        if (opts.requireAdmin && !user.isAdmin) {
          throw new ApiError(403, 'Admin access required');
        }
      }
      const params = (await routeCtx?.params) ?? {};
      response = await handler(req, {
        user: user ?? { userId: 'anonymous', email: null, isAdmin: false },
        requestId,
        timer,
        debug,
        params,
      });
    } catch (err) {
      if (err instanceof AuthConfigError) {
        // Fail closed: the deployment meant to have auth and cannot prove who is calling.
        // The detail goes to the log, not the client.
        errorForLog = err.message;
        response = errorResponse(503, 'Server authentication is not configured');
      } else if (err instanceof AuthError) {
        response = errorResponse(401, err.message);
      } else if (err instanceof ApiError) {
        response = errorResponse(err.status, err.detail);
      } else {
        errorForLog = describeErrorForLog(err);
        response = errorResponse(500, 'Internal Server Error');
      }
    }

    const durationMs = timer.totalMs();
    if (debug) {
      const spans = [...timer.spans(), { name: 'total', durationMs }];
      response.headers.set('Server-Timing', serverTimingHeader(spans));
      response.headers.set('X-Request-Id', requestId);
    }
    logRequest({
      requestId,
      route,
      method: req.method,
      status: response.status,
      durationMs,
      userId: user?.userId,
      error: errorForLog,
    });
    // Admin Readers view (activity.ts): scheduled after the response, best-effort, content-free.
    recordActivity({ route, method: req.method, status: response.status, userId: user?.userId });
    return response;
  };
}

/**
 * Formats an unexpected error for the request log, putting the `cause` chain
 * first. Drizzle wraps driver failures as "Failed query: <sql>" and keeps the
 * Postgres error (code and message) only on `cause`, so without this the log
 * shows the SQL but never why it failed.
 */
export function describeErrorForLog(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const causes: string[] = [];
  let cause: unknown = err.cause;
  for (let depth = 0; cause != null && depth < 3; depth++) {
    if (cause instanceof Error) {
      const code = (cause as { code?: unknown }).code;
      causes.push(
        `cause: ${cause.name}${code != null ? ` [${String(code)}]` : ''}: ${cause.message}`
      );
      cause = cause.cause;
    } else {
      causes.push(`cause: ${String(cause)}`);
      break;
    }
  }
  const head = err.message.split('\n', 1)[0];
  const body = err.stack ?? err.message;
  return causes.length ? `${head}\n${causes.join('\n')}\n${body}` : body;
}
