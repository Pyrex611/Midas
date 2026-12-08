import crypto from 'crypto';
import prisma from '../lib/prisma';
import { logger } from '../config/logger';

const CLEARING_WINDOW_DAYS = 14;

export class ReferralService {
  public async getOrCreateProfile(userId: string) {
    const existing = await prisma.referralProfile.findUnique({ where: { userId } });
    if (existing) return existing;

    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    const baseSlug = (user?.email?.split('@')[0] || 'partner')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 12);
    const code = `${baseSlug || 'midas'}${crypto.randomBytes(2).toString('hex')}`;

    return prisma.referralProfile.upsert({
      where: { userId },
      update: {},
      create: {
        userId,
        code,
        programType: 'CREATOR_PARTNER',
        commissionRatePct: 30,
      },
    });
  }

  public async getPartnerSummary(userId: string) {
    const profile = await this.getOrCreateProfile(userId);
    await prisma.partnerPayoutLedger.updateMany({
      where: {
        referrerUserId: userId,
        status: 'PENDING_CLEARANCE',
        availableAt: { lte: new Date() },
      },
      data: { status: 'AVAILABLE' },
    });

    const [conversions, ledgerRows] = await Promise.all([
      prisma.referralConversion.findMany({
        where: { referrerUserId: userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      prisma.partnerPayoutLedger.findMany({
        where: { referrerUserId: userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);

    const pendingCents = ledgerRows
      .filter((r) => r.status === 'PENDING_CLEARANCE')
      .reduce((acc, r) => acc + r.commissionCents, 0);
    const availableCents = ledgerRows
      .filter((r) => r.status === 'AVAILABLE')
      .reduce((acc, r) => acc + r.commissionCents, 0);
    const paidCents = ledgerRows
      .filter((r) => r.status === 'PAID')
      .reduce((acc, r) => acc + r.commissionCents, 0);

    return {
      profile,
      stats: {
        totalSignups: conversions.length,
        paidActive: conversions.filter((c) => c.status === 'PAID_ACTIVE').length,
        pendingUsd: Number((pendingCents / 100).toFixed(2)),
        availableUsd: Number((availableCents / 100).toFixed(2)),
        paidUsd: Number((paidCents / 100).toFixed(2)),
        bonusSendsEarned: profile.bonusCreditsEarned,
      },
      conversions,
      ledger: ledgerRows,
    };
  }

  public async updateProfileSettings(
    userId: string,
    data: {
      code?: string;
      programType?: 'CREATOR_PARTNER' | 'VIRAL_SCOUT';
      payoutMethod?: string;
      payoutDetails?: string;
    }
  ) {
    await this.getOrCreateProfile(userId);
    const cleanData: Record<string, any> = {};
    if (data.code) {
      const cleanCode = data.code.toLowerCase().trim().replace(/[^a-z0-9-_]/g, '');
      if (cleanCode.length < 3) throw new Error('Referral code must be at least 3 characters');
      cleanData.code = cleanCode;
    }
    if (data.programType && ['CREATOR_PARTNER', 'VIRAL_SCOUT'].includes(data.programType)) {
      cleanData.programType = data.programType;
    }
    if (data.payoutMethod !== undefined) cleanData.payoutMethod = data.payoutMethod?.trim() || null;
    if (data.payoutDetails !== undefined) cleanData.payoutDetails = data.payoutDetails?.trim() || null;

    return prisma.referralProfile.update({ where: { userId }, data: cleanData });
  }

  public async attributeSignup(referredUserId: string, rawCode: string) {
    const cleanCode = (rawCode || '').trim().toLowerCase();
    if (!cleanCode) return null;

    const profile = await prisma.referralProfile.findUnique({ where: { code: cleanCode } });
    if (!profile || profile.userId === referredUserId) return null;

    const existing = await prisma.referralConversion.findUnique({ where: { referredUserId } });
    if (existing) return existing;

    return prisma.referralConversion.create({
      data: {
        referrerUserId: profile.userId,
        referredUserId,
        referralCode: profile.code,
        status: 'SIGNED_UP',
      },
    });
  }

  public async recordPaidConversion(input: {
    referredUserId: string;
    dodoPaymentId?: string;
    grossAmountCents: number;
  }) {
    try {
      const conversion = await prisma.referralConversion.findUnique({
        where: { referredUserId: input.referredUserId },
      });
      if (!conversion) return;

      const profile = await prisma.referralProfile.findUnique({
        where: { userId: conversion.referrerUserId },
      });
      if (!profile) return;

      await prisma.referralConversion.update({
        where: { id: conversion.id },
        data: { status: 'PAID_ACTIVE' },
      });

      if (input.grossAmountCents > 0) {
        const rate = profile.commissionRatePct || 30;
        const commissionCents = Math.round((input.grossAmountCents * rate) / 100);
        const availableAt = new Date(Date.now() + CLEARING_WINDOW_DAYS * 24 * 60 * 60 * 1000);

        await prisma.partnerPayoutLedger.create({
          data: {
            referrerUserId: conversion.referrerUserId,
            conversionId: conversion.id,
            dodoPaymentId: input.dodoPaymentId || `pay_${conversion.id}_${Date.now()}`,
            grossAmountCents: input.grossAmountCents,
            commissionCents,
            status: 'PENDING_CLEARANCE',
            availableAt,
          },
        });
      }

      if (!conversion.bonusGranted) {
        await prisma.referralProfile.update({
          where: { id: profile.id },
          data: { bonusCreditsEarned: { increment: 500 } },
        });
        await prisma.referralConversion.update({
          where: { id: conversion.id },
          data: { bonusGranted: true },
        });
      }
    } catch (err: any) {
      logger.warn({ err: err?.message, referredUserId: input.referredUserId }, '[REFERRAL] Failed recording conversion');
    }
  }
}

export const referralService = new ReferralService();