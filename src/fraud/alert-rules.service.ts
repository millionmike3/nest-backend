
import { Injectable } from '@nestjs/common';

interface FraudRuleContext {
  suspiciousActivityReportCount?: number;
}

@Injectable()
export class AlertRulesService {
  async evaluate(
    application: {
      fraudScore?: number | null;
      ScoringResult?: {
        fraudScore?: number | null;
        riskScore?: number | null;
      } | null;
      documents?: Array<{
        fraudScore?: number | null;
      }>;
    },
    context: FraudRuleContext = {},
  ) {
    const alerts: Array<{
      type: string;
      severity: string;
      message: string;
    }> = [];

    // Rule 1: Multiple suspicious activity reports.
    const sarCount =
      context.suspiciousActivityReportCount ?? 0;

    if (sarCount >= 2) {
      alerts.push({
        type: 'MULTIPLE_SAR',
        severity: 'CRITICAL',
        message:
          'Multiple suspicious activity reports exist within this tenant.',
      });
    }

    // Rule 2: Application fraud and risk score.
    const fraudScore =
      application.fraudScore ??
      application.ScoringResult?.fraudScore ??
      application.ScoringResult?.riskScore ??
      null;

    if (
      typeof fraudScore === 'number' &&
      Number.isFinite(fraudScore) &&
      fraudScore >= 80
    ) {
      alerts.push({
        type: 'HIGH_FRAUD_SCORE',
        severity: 'HIGH',
        message:
          'Application fraud or risk score meets the high-risk threshold.',
      });
    }

    // Rule 3: Document fraud score.
    const documentScores = (application.documents ?? [])
      .map((document) => document.fraudScore)
      .filter(
        (score): score is number =>
          typeof score === 'number' &&
          Number.isFinite(score),
      );

    const maxDocumentFraudScore = documentScores.length
      ? Math.max(...documentScores)
      : null;

    if (
      maxDocumentFraudScore !== null &&
      maxDocumentFraudScore >= 70
    ) {
      alerts.push({
        type: 'DOCUMENT_FRAUD',
        severity: 'HIGH',
        message:
          'A document fraud score meets the high-risk threshold.',
      });
    }

    return alerts;
  }
}
