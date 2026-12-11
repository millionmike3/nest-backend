import {
  Injectable,
  NestMiddleware,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request, Response, NextFunction } from 'express';

const ALLOWED_ROLES = [
  'ADMIN',
  'OWNER',
  'UNDERWRITER',
  'INVESTOR',
  'LOAN_OFFICER',
  'PROCESSOR',
  'SERVICING',
  'STAFF',
  'BORROWER',
] as const;

@Injectable()
export class AuthMiddleware implements NestMiddleware {
  constructor(private readonly jwt: JwtService) {}

  async use(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  if (req.method === 'OPTIONS') {
    next();
    return;
  }

  // Login must be reachable before the user has an access token.
  if (req.method === 'POST' && req.path === '/auth/login') {
    next();
    return;
  }



    const authorization = req.headers.authorization;
    const match = authorization?.match(/^Bearer ([^\s]+)$/i);

    if (!match) {
      throw new UnauthorizedException('Missing or malformed Bearer token');
    }

    try {
      const payload = await this.jwt.verifyAsync(match[1]);

      const userId = Number(payload.sub);

      if (
        payload.typ !== 'access' ||
        !Number.isSafeInteger(userId) ||
        userId <= 0 ||
        typeof payload.role !== 'string' ||
        !ALLOWED_ROLES.includes(
          payload.role as (typeof ALLOWED_ROLES)[number],
        )
      ) {
        throw new UnauthorizedException('Invalid access token claims');
      }

      (
        req as Request & {
          user?: { userId: number; role: string };
        }
      ).user = {
        userId,
        role: payload.role,
      };

      next();
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }

      throw new UnauthorizedException('Invalid or expired access token');
    }
  }
}
