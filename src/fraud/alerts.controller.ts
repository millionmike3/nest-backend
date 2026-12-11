
import {
  Controller,
  Post,
  Get,
  Param,
  UseGuards,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { FraudAlertsService } from './fraud-alerts.service';
import { FraudAlertsRoleGuard } from './fraud-alerts-role.guard';

type AuthenticatedRequest = Request & {
  user?: {
    userId: number;
    role: string;
  };
};

@Controller('alerts')
@UseGuards(FraudAlertsRoleGuard)
export class AlertsController {
  constructor(
    private readonly fraudAlerts: FraudAlertsService,
  ) {}

  private getActorUserId(req: AuthenticatedRequest): number {
    const userId = req.user?.userId;

    if (!Number.isSafeInteger(userId) || !userId || userId <= 0) {
      throw new UnauthorizedException('Authenticated user is missing');
    }

    return userId;
  }

  @Post('application/:id')
  async triggerAlertsForApplication(
    @Param('id') applicationId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const actorUserId = this.getActorUserId(req);

    const triggered = await this.fraudAlerts.generateAlerts(
      applicationId,
      actorUserId,
    );

    return {
      applicationId,
      triggered,
      status: 'alerts_processed',
    };
  }

  @Get('summary/:id')
  async getFraudSummary(
    @Param('id') applicationId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.fraudAlerts.getSummary(
      applicationId,
      this.getActorUserId(req),
    );
  }

  @Get('timeline/:id')
  async getFraudTimeline(
    @Param('id') applicationId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.fraudAlerts.getTimeline(
      applicationId,
      this.getActorUserId(req),
    );
  }

  @Get('clusters/:id')
  async getFraudClusters(
    @Param('id') applicationId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.fraudAlerts.getClusters(
      applicationId,
      this.getActorUserId(req),
    );
  }
}
