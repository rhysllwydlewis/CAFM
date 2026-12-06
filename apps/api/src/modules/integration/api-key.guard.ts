import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import { hashToken, withTenant } from '@fmstead/db';
import { API_KEY_PREFIX, resolveEntitlements, type ApiKeyScope } from '@fmstead/shared';
import { SlidingWindowLimiter } from '../../core/rate-limiter';
import { PrismaService } from '../../core/prisma.service';

/** What a request made with an API key is allowed to do. */
export interface ApiKeyContext {
  keyId: string;
  keyName: string;
  tenantId: string;
  tenantName: string;
  scopes: ApiKeyScope[];
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      apiKey?: ApiKeyContext;
    }
  }
}

/** Requests per key per minute. Per API instance, like the sign-in limiter. */
export const API_KEY_RATE_LIMIT = 600;
const limiter = new SlidingWindowLimiter(API_KEY_RATE_LIMIT, 60_000);
const SCOPE_KEY = 'fmstead:api-scope';
/** The key must carry this scope. */
export const RequireScope = (scope: ApiKeyScope) => SetMetadata(SCOPE_KEY, scope);

const KEY_SHAPE = /^fms_[A-Za-z0-9_-]{20,100}$/;
/** The same answer for every reason a key is refused, so nobody can tell a wrong key from a revoked one. */
const refused = () =>
  new UnauthorizedException({ code: 'invalid_api_key', message: 'The API key is missing, wrong, expired or revoked.' });

function keyFrom(req: Request): string | undefined {
  const bearer = /^Bearer (\S+)$/.exec(req.get('authorization') ?? '')?.[1];
  const header = req.get('x-api-key');
  return bearer ?? header ?? undefined;
}

/**
 * Authenticates the public API (`/api/v1`) with an API key (P2A-09). A key belongs to the organisation and has a
 * short list of scopes. It works only while the organisation is active and its plan includes the API.
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly db: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const key = keyFrom(req);
    if (!key || !key.startsWith(API_KEY_PREFIX) || !KEY_SHAPE.test(key)) throw refused();
    const [found] = await this.db.$queryRaw<
      { id: string; tenant_id: string }[]
    >`SELECT id, tenant_id FROM find_api_key(${hashToken(key.slice(API_KEY_PREFIX.length))})`;
    if (!found) throw refused();
    const keyId = found.id;
    if (limiter.isBlocked(keyId)) {
      throw new HttpException(
        { code: 'rate_limited', message: `Too many requests. The limit is ${API_KEY_RATE_LIMIT} a minute per key.` },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    limiter.record(keyId);
    const now = new Date();
    const result = await withTenant(this.db, found.tenant_id, async (tx) => {
      const row = await tx.apiKey.findUnique({
        where: { id: keyId },
        include: { tenant: { select: { name: true, status: true, plan: true, entitlements: true } } },
      });
      if (!row || row.revokedAt || (row.expiresAt && row.expiresAt <= now) || row.tenant.status !== 'active') {
        return null;
      }
      const features = resolveEntitlements(row.tenant.plan, row.tenant.entitlements).features;
      if (!features.includes('api')) return 'locked' as const;
      // The time of last use is for the key list. Once a minute is enough, so busy keys don't write on every call.
      if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > 60_000) {
        await tx.apiKey.update({ where: { id: keyId }, data: { lastUsedAt: now } });
      }
      return row;
    });
    if (!result) throw refused();
    if (result === 'locked') throw new ForbiddenException({ code: 'feature_locked', feature: 'api' });
    const scope = this.reflector.getAllAndOverride<ApiKeyScope | undefined>(SCOPE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const scopes = result.scopes as ApiKeyScope[];
    if (scope && !scopes.includes(scope)) {
      throw new ForbiddenException({ code: 'scope_missing', message: `This key does not have the ${scope} scope.` });
    }
    req.apiKey = {
      keyId,
      keyName: result.name,
      tenantId: result.tenantId,
      tenantName: result.tenant.name,
      scopes,
    };
    return true;
  }
}
