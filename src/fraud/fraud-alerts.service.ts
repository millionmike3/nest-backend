import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AlertTriggerService } from './alert-trigger.service';

@Injectable()
export class FraudAlertsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly trigger: AlertTriggerService,
  ) {}

  async generateAlerts(
    applicationId: string,
    actorUserId: number,
  ) {
    return this.trigger.generateAlertsForApplication(
      applicationId,
      actorUserId,
    );
  }

  async getSummary(applicationId: string, actorUserId: number) {
    const authorizedApplicationIds =
      await this.trigger.getAuthorizedApplicationIds(
        applicationId,
        actorUserId,
      );

    return this.prisma.fraudEvent.findMany({
      where: {
        applicationId: {
          equals: applicationId,
          in: authorizedApplicationIds,
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 25,
    });
  }

  async getTimeline(applicationId: string, actorUserId: number) {
    const authorizedApplicationIds =
      await this.trigger.getAuthorizedApplicationIds(
        applicationId,
        actorUserId,
      );

    return this.prisma.fraudEvent.findMany({
      where: {
        applicationId: {
          equals: applicationId,
          in: authorizedApplicationIds,
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async getClusters(applicationId: string, actorUserId: number) {
    const authorizedApplicationIds =
      await this.trigger.getAuthorizedApplicationIds(
        applicationId,
        actorUserId,
      );

    return this.prisma.fraudCluster.findMany({
      where: {
        applicationId: {
          equals: applicationId,
          in: authorizedApplicationIds,
        },
      },
    });
  }
}
