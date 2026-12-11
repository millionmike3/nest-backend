import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { AlertRulesService } from './alert-rules.service';
import { AlertDispatcherService } from './alert-dispatcher.service';

@Injectable()
export class AlertTriggerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: AlertRulesService,
    private readonly dispatcher: AlertDispatcherService,
  ) {}

  /**
   * Resolve the target application's tenant and authorize the actor.
   *
   * ADMIN: all tenants.
   * UNDERWRITER: only the assigned ownerId tenant.
   * OWNER: only their own ownerId tenant.
   */
  async getAuthorizedTenantForApplication(
    applicationId: string,
    actorUserId: number,
  ): Promise<{
    ownerId: string;
    actorRole: string;
    borrowerIds: string[];
    applicationIds: string[];
  }> {
    const actor = await this.prisma.user.findUnique({
      where: { id: actorUserId },
      select: {
        role: true,
        ownerId: true,
      },
    });

    if (!actor) {
      throw new ForbiddenException('Authenticated user was not found');
    }

    if (
      actor.role !== 'ADMIN' &&
      actor.role !== 'OWNER' &&
      actor.role !== 'UNDERWRITER'
    ) {
      throw new ForbiddenException(
        'Your role is not permitted to access fraud alerts',
      );
    }

    const application = await this.prisma.application.findUnique({
      where: { id: applicationId },
      select: { borrowerId: true },
    });

    if (!application?.borrowerId) {
      throw new NotFoundException('Application not found');
    }

    const borrower = await this.prisma.borrower.findUnique({
      where: { id: application.borrowerId },
      select: { userId: true },
    });

    if (!borrower?.userId) {
      throw new NotFoundException('Application not found');
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { id: borrower.userId },
      select: { ownerId: true },
    });

    const targetOwnerId = targetUser?.ownerId;

    if (!targetOwnerId) {
      throw new NotFoundException(
        'Application tenant could not be resolved',
      );
    }

    // ADMIN may access any resolved tenant.
    // OWNER and UNDERWRITER must match their assigned ownerId.
    if (
      actor.role !== 'ADMIN' &&
      (!actor.ownerId || actor.ownerId !== targetOwnerId)
    ) {
      throw new NotFoundException('Application not found');
    }

    const tenantUsers = await this.prisma.user.findMany({
      where: { ownerId: targetOwnerId },
      select: { id: true },
    });

    const userIds = tenantUsers.map((user) => user.id);

    const borrowers = userIds.length
      ? await this.prisma.borrower.findMany({
          where: { userId: { in: userIds } },
          select: { id: true },
        })
      : [];

    const borrowerIds = borrowers.map((item) => item.id);

    const applications = borrowerIds.length
      ? await this.prisma.application.findMany({
          where: { borrowerId: { in: borrowerIds } },
          select: { id: true },
        })
      : [];

    const applicationIds = applications.map((item) => item.id);

    if (!applicationIds.includes(applicationId)) {
      throw new NotFoundException('Application not found');
    }

    return {
      ownerId: targetOwnerId,
      actorRole: actor.role,
      borrowerIds,
      applicationIds,
    };
  }

  async getAuthorizedApplicationIds(
    applicationId: string,
    actorUserId: number,
  ): Promise<string[]> {
    const tenant = await this.getAuthorizedTenantForApplication(
      applicationId,
      actorUserId,
    );

    return tenant.applicationIds;
  }

  async assertApplicationAccess(
    applicationId: string,
    actorUserId: number,
  ): Promise<string> {
    const tenant = await this.getAuthorizedTenantForApplication(
      applicationId,
      actorUserId,
    );

    return tenant.ownerId;
  }

  async generateAlertsForApplication(
    applicationId: string,
    actorUserId: number,
  ) {
    const tenant = await this.getAuthorizedTenantForApplication(
      applicationId,
      actorUserId,
    );

    const application = await this.prisma.application.findFirst({
      where: {
        id: applicationId,
        borrowerId: { in: tenant.borrowerIds },
      },
      select: {
        fraudScore: true,
        ScoringResult: {
          select: {
            fraudScore: true,
            riskScore: true,
          },
        },
        documents: {
          select: {
            fraudScore: true,
          },
        },
      },
    });

    if (!application) {
      throw new NotFoundException('Application not found');
    }

    const suspiciousActivityReportCount =
      await this.prisma.suspiciousActivityReport.count({
        where: {
          user: {
            is: {
              ownerId: tenant.ownerId,
            },
          },
        },
      });

    const alerts = await this.rules.evaluate(application, {
      suspiciousActivityReportCount,
    });

    const createdAlerts = [];

    for (const alert of alerts) {
      const created = await this.prisma.fraudEvent.create({
        data: {
          applicationId,
          userId: actorUserId,
          eventType: alert.type,
          signal: { severity: alert.severity },
          metadata: {
            ownerId: tenant.ownerId,
            actorUserId,
            actorRole: tenant.actorRole,
            message: alert.message,
          },
        },
      });

      createdAlerts.push(created);

      await this.dispatcher.dispatch(created.id, applicationId);
    }

    return createdAlerts;
  }
}