import crypto from 'crypto';
import Papa from 'papaparse';
import prisma from '../lib/prisma';
import { planGuardService } from './billing/planGuard.service';
import { isEmailBlocked } from '../lib/blocklist';

export type CompetitorSource = 'mailchimp' | 'beehiiv' | 'kit' | 'instantly';

export class RefugeeMigratorService {
  private mapRowStatus(rawStatus: string): 'SUBSCRIBED' | 'UNSUBSCRIBED' | 'BOUNCED' {
    const s = rawStatus.toLowerCase().trim();
    if (s.includes('clean') || s.includes('bounce') || s.includes('hard_bounce')) return 'BOUNCED';
    if (
      s.includes('unsub') ||
      s.includes('opt_out') ||
      s.includes('cancel') ||
      s.includes('inactive') ||
      s.includes('complained') ||
      s.includes('do_not_contact')
    ) {
      return 'UNSUBSCRIBED';
    }
    return 'SUBSCRIBED';
  }

  public async importFromCsv(options: {
    userId: string;
    source: CompetitorSource;
    csvText: string;
    targetMode: 'TOWN_CRIER' | 'CAMPAIGN_LEADS';
    gongId?: string;
    campaignId?: string;
  }) {
    const parsed = Papa.parse(options.csvText, { header: true, skipEmptyLines: true });
    const rows = (parsed.data || []) as Record<string, any>[];
    if (rows.length === 0) throw new Error('CSV contains no rows');

    const blocklist = await prisma.blocklist.findMany({ where: { userId: options.userId } });

    let suppressedCount = 0;
    let activeCount = 0;
    let skippedInvalid = 0;

    if (options.targetMode === 'CAMPAIGN_LEADS') {
      const mappedLeads: Array<{
        userId: string;
        email: string;
        name: string;
        company: string | null;
        position: string | null;
        status: string;
        outreachStatus: string | null;
        campaignId: string | null;
      }> = [];

      for (const row of rows) {
        const keys = Object.keys(row);
        const emailKey = keys.find((k) => /email/i.test(k));
        const firstKey = keys.find((k) => /^(first_?name|fname)$/i.test(k));
        const lastKey = keys.find((k) => /^(last_?name|lname)$/i.test(k));
        const nameKey = keys.find((k) => /^(full_?name|name)$/i.test(k));
        const companyKey = keys.find((k) => /company|organization/i.test(k));
        const titleKey = keys.find((k) => /title|position|role/i.test(k));
        const statusKey = keys.find((k) => /status|state|unsub/i.test(k));

        const email = emailKey ? String(row[emailKey] || '').trim().toLowerCase() : '';
        if (!email || !email.includes('@')) {
          skippedInvalid++;
          continue;
        }
        if (isEmailBlocked(email, blocklist, 'cold_outreach')) {
          suppressedCount++;
          continue;
        }

        const resolvedStatus = this.mapRowStatus(statusKey ? String(row[statusKey] || '') : '');
        const fullName =
          (nameKey && String(row[nameKey] || '').trim()) ||
          `${firstKey ? String(row[firstKey] || '').trim() : ''} ${lastKey ? String(row[lastKey] || '').trim() : ''}`.trim() ||
          email.split('@')[0];

        if (resolvedStatus === 'SUBSCRIBED') activeCount++;
        else suppressedCount++;

        mappedLeads.push({
          userId: options.userId,
          email,
          name: fullName,
          company: companyKey && row[companyKey] ? String(row[companyKey]).trim() : null,
          position: titleKey && row[titleKey] ? String(row[titleKey]).trim() : null,
          status: resolvedStatus === 'BOUNCED' ? 'BOUNCED' : resolvedStatus === 'UNSUBSCRIBED' ? 'UNSUBSCRIBED' : 'NEW',
          outreachStatus:
            resolvedStatus === 'SUBSCRIBED'
              ? options.campaignId
                ? 'PENDING'
                : null
              : resolvedStatus,
          campaignId: resolvedStatus === 'SUBSCRIBED' ? options.campaignId || null : null,
        });
      }

      await planGuardService.assertLeadCapacity(options.userId, mappedLeads.length);
      let inserted = 0;
      for (let i = 0; i < mappedLeads.length; i += 500) {
        const res = await prisma.lead.createMany({ data: mappedLeads.slice(i, i + 500), skipDuplicates: true });
        inserted += res.count;
      }

      return {
        success: true,
        source: options.source,
        totalRows: rows.length,
        importedCount: inserted,
        activeCount,
        suppressedPreserved: suppressedCount,
        skippedInvalid,
      };
    }

    // TOWN_CRIER subscriber migration
    const gong = options.gongId
      ? await prisma.gong.findFirst({ where: { id: options.gongId, userId: options.userId } })
      : null;

    const mappedSubs: Array<{
      userId: string;
      gongId: string | null;
      email: string;
      name: string | null;
      status: string;
      source: string;
      tags: string[];
      unsubscribeToken: string;
    }> = [];

    for (const row of rows) {
      const keys = Object.keys(row);
      const emailKey = keys.find((k) => /email/i.test(k));
      const firstKey = keys.find((k) => /^(first_?name|fname)$/i.test(k));
      const lastKey = keys.find((k) => /^(last_?name|lname)$/i.test(k));
      const nameKey = keys.find((k) => /^(full_?name|name)$/i.test(k));
      const statusKey = keys.find((k) => /status|state|confirm|unsub/i.test(k));
      const tagsKey = keys.find((k) => /tags?|segments?/i.test(k));

      const email = emailKey ? String(row[emailKey] || '').trim().toLowerCase() : '';
      if (!email || !email.includes('@')) {
        skippedInvalid++;
        continue;
      }
      if (isEmailBlocked(email, blocklist, 'newsletter')) {
        suppressedCount++;
        continue;
      }

      const resolvedStatus = this.mapRowStatus(statusKey ? String(row[statusKey] || '') : '');
      if (resolvedStatus === 'SUBSCRIBED') activeCount++;
      else suppressedCount++;

      const fullName =
        (nameKey && String(row[nameKey] || '').trim()) ||
        `${firstKey ? String(row[firstKey] || '').trim() : ''} ${lastKey ? String(row[lastKey] || '').trim() : ''}`.trim() ||
        null;

      const rawTags = tagsKey && row[tagsKey]
        ? String(row[tagsKey]).split(/[,;]/).map((t) => t.trim().replace(/^"|"$/g, '')).filter(Boolean)
        : [];
      const mergedTags = Array.from(new Set([...rawTags, `migrated:${options.source}`, ...(gong ? [`gong:${gong.slug}`] : [])]));

      mappedSubs.push({
        userId: options.userId,
        gongId: gong?.id || null,
        email,
        name: fullName,
        status: resolvedStatus,
        source: `migrated_${options.source}`,
        tags: mergedTags,
        unsubscribeToken: crypto.randomBytes(16).toString('hex'),
      });
    }

    await planGuardService.assertSubscriberCapacity(options.userId, activeCount);
    let inserted = 0;
    for (let i = 0; i < mappedSubs.length; i += 500) {
      const res = await prisma.newsletterRecipient.createMany({ data: mappedSubs.slice(i, i + 500), skipDuplicates: true });
      inserted += res.count;
    }

    return {
      success: true,
      source: options.source,
      totalRows: rows.length,
      importedCount: inserted,
      activeCount,
      suppressedPreserved: suppressedCount,
      skippedInvalid,
    };
  }

  public async importViaBeehiivApi(options: {
    userId: string;
    apiKey: string;
    publicationId: string;
    gongId?: string;
  }) {
    const res = await fetch(
      `https://api.beehiiv.com/v2/publications/${encodeURIComponent(options.publicationId.trim())}/subscriptions?limit=100`,
      {
        headers: { Authorization: `Bearer ${options.apiKey.trim()}` },
        signal: AbortSignal.timeout(12_000),
      }
    );
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || `Beehiiv API rejected request (${res.status})`);

    const rows = (data.data || []) as any[];
    const csvLines = ['email,status,tags'];
    for (const r of rows) {
      const email = String(r.email || '').trim().toLowerCase();
      if (!email) continue;
      const status = r.status === 'active' ? 'SUBSCRIBED' : 'UNSUBSCRIBED';
      csvLines.push(`${email},${status},beehiiv_api`);
    }

    return this.importFromCsv({
      userId: options.userId,
      source: 'beehiiv',
      csvText: csvLines.join('\n'),
      targetMode: 'TOWN_CRIER',
      gongId: options.gongId,
    });
  }
}

export const refugeeMigratorService = new RefugeeMigratorService();