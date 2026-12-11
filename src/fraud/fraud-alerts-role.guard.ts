
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

const FRAUD_ALERT_ROLES = [
  'ADMIN',
  'OWNER',
  'UNDERWRITER',
] as const;

@Injectable()
export class FraudAlertsRoleGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      user?: { userId?: number; role?: string };
    }>();

    const user = request.user;

    if (!user?.userId || !user.role) {
      throw new UnauthorizedException('Authentication required');
    }

    if (
      !FRAUD_ALERT_ROLES.includes(
        user.role as (typeof FRAUD_ALERT_ROLES)[number],
      )
    ) {
      throw new ForbiddenException(
        'Your role is not permitted to access fraud alerts',
      );
    }

    return true;
  }
}
