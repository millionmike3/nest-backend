
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { AlertRulesService } from './alert-rules.service';
import { AlertDispatcherService } from './alert-dispatcher.service';

interface AuthorizedTenant {
  ownerId: string;
  actorRole: string;
  borrowerIds: string[];
  applicationIds: string[];
}

@Injectable()
export class AlertTriggerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: AlertRulesService,
    private readonly dispatcher: AlertDispatcherService,
  ) {}

  /**
   * Resolve and authorize an application's tenant.
   *
   * ADMIN: Cross-tenant access.
   * OWNER: Own ownerId tenant.
   * UNDERWRITER: Assigned ownerId tenant.
   *
   * All other roles are denied.
   *
   * Tenant relationship:
   * Application -> Borrower -> User -> ownerId
   */
  async getAuthorizedTenantForApplication(
    applicationId: string,
    actorUserId: number,
  ): Promise<AuthorizedTenant> {
    const actor = await this.prisma.user.findUnique({
      where: { id: actorUserId },
      select: {
        id: true,
        role: true,
        ownerId: true,
      },
    });

    if (!actor) {
      throw new NotFoundException('Authenticated user not found');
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

    // Resolve the actual application and its borrower.
    const application = await this.prisma.application.findUnique({
      where: { id: applicationId },
      select: {
        borrowerId: true,
      },
    });

    if (!application?.borrowerId) {
      throw new NotFoundException('Application not found');
    }

    const borrower = await this.prisma.borrower.findUnique({
      where: { id: application.borrowerId },
      select: {
        userId: true,
      },
    });

    if (!borrower?.userId) {
      throw new NotFoundException('Application not found');
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { id: borrower.userId },
      select: {
        ownerId: true,
      },
    });

    const targetOwnerId = targetUser?.ownerId;

    if (!targetOwnerId) {
      throw new NotFoundException(
        'Application tenant could not be resolved',
      );
    }

    // ADMIN can access any resolved tenant.
    // OWNER and UNDERWRITER must match their assigned tenant.
    if (
      actor.role !== 'ADMIN' &&
      (!actor.ownerId || actor.ownerId !== targetOwnerId)
    ) {
      throw new NotFoundException('Application not found');
    }

    const tenantUsers = await this.prisma.user.findMany({
      where: {
        ownerId: targetOwnerId,
      },
      select: {
        id: true,
      },
    });

    const userIds = tenantUsers.map((user) => user.id);

    const borrowers = userIds.length
      ? await this.prisma.borrower.findMany({
          where: {
            userId: { in: userIds },
          },
          select: {
            id: true,
          },
        })
      : [];

    const borrowerIds = borrowers.map((item) => item.id);

    const applications = borrowerIds.length
      ? await this.prisma.application.findMany({
          where: {
            borrowerId: { in: borrowerIds },
          },
          select: {
            id: true,
          },
        })
      : [];

    const applicationIds = applications.map(
      (item) => item.id,
    );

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

  /**
   * Return application IDs for the authorized tenant.
   */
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

  /**
   * Return canonical ownerId after authorization.
   */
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

  /**
   * Generate tenant-authorized fraud alerts.
   */
  async generateAlertsForApplication(
    applicationId: string,
    actorUserId: number,
  ) {
    const tenant = await this.getAuthorizedTenantForApplication(
      applicationId,
      actorUserId,
    );

    // Recheck application ownership in the actual query.
    const application = await this.prisma.application.findFirst({
      where: {
        id: applicationId,
        borrowerId: {
          in: tenant.borrowerIds,
        },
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

    // Count SAR records belonging to this application's tenant.
    // Count tenant SARs through verified ownership paths.
// A SAR is counted once, even if it has both links.
// If userId is present, the user's ownerId is authoritative.
// If userId is null, fall back to the linked check's application.
const suspiciousActivityReportCount =
  await this.prisma.suspiciousActivityReport.count({
    where: {
      OR: [
        {
          userId: { not: null },
          user: {
            is: {
              ownerId: tenant.ownerId,
            },
          },
          OR: [
            { checkId: null },
            {
              check: {
                is: {
                  application: {
                    is: {
                      borrowerId: { in: tenant.borrowerIds },
                    },
                  },
                },
              },
            },
          ],
        },
        {
          userId: null,
          check: {
            is: {
              application: {
                is: {
                  borrowerId: { in: tenant.borrowerIds },
                },
              },
            },
          },
        },
      ],
    },
  });
    // Pass SAR context into the configured alert rules.
    const alerts = await this.rules.evaluate(application, {
      suspiciousActivityReportCount,
    });

    const createdAlerts: Array<any> = [];

    for (const alert of alerts) {
      const created = await this.prisma.fraudEvent.create({
        data: {
          applicationId,
          userId: actorUserId,
          eventType: alert.type,
          signal: {
            severity: alert.severity,
          },
          metadata: {
            ownerId: tenant.ownerId,
            actorUserId,
            actorRole: tenant.actorRole,
            message: alert.message,
          },
        },
      });

      createdAlerts.push(created);

      await this.dispatcher.dispatch(
        created.id,
        applicationId,
      );
    }

    return createdAlerts;
  }
}
