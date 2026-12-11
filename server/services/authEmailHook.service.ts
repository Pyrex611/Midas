import crypto from 'crypto';
import prisma from '../lib/prisma';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { emailTemplateService } from './emailTemplate.service';
import { espRouter } from './esp';

interface HookHeaders {
  'webhook-id'?: string;
  'webhook-timestamp'?: string;
  'webhook-signature'?: string;
}

export class AuthEmailHookService {
  private getSupabaseUrl(): string | undefined {
    return process.env.SUPABASE_URL || env.SUPABASE_URL;
  }

  private getServiceRoleKey(): string | undefined {
    return process.env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  }

  isAdminServiceConfigured(): boolean {
    return Boolean(this.getSupabaseUrl() && this.getServiceRoleKey());
  }

  verifySignature(rawBody: Buffer | string, headers: HookHeaders): boolean {
    const rawSecret = process.env.SUPABASE_SEND_EMAIL_HOOK_SECRET || env.SUPABASE_SEND_EMAIL_HOOK_SECRET;
    if (!rawSecret) return false;

    const webhookId = headers['webhook-id'];
    const webhookTimestamp = headers['webhook-timestamp'];
    const webhookSignature = headers['webhook-signature'];
    if (!webhookId || !webhookTimestamp || !webhookSignature) return false;

    const tsNum = Number(webhookTimestamp);
    if (!Number.isFinite(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
      return false;
    }

    const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
    const signedContent = `${webhookId}.${webhookTimestamp}.${bodyStr}`;
    const candidateSecrets = rawSecret.split('|').map((s) => s.trim()).filter(Boolean);
    const signatures = webhookSignature.split(' ');

    for (const secretEntry of candidateSecrets) {
      const cleaned = secretEntry.replace(/^v1,/, '').replace(/^whsec_/, '');
      const keyBytes = Buffer.from(cleaned, 'base64');
      const expectedB64 = crypto
        .createHmac('sha256', keyBytes)
        .update(signedContent)
        .digest('base64');

      for (const sigEntry of signatures) {
        const [version, sigB64] = sigEntry.split(',');
        if (version !== 'v1' || !sigB64) continue;
        const a = Buffer.from(sigB64, 'utf8');
        const b = Buffer.from(expectedB64, 'utf8');
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
          return true;
        }
      }
    }

    return false;
  }

  private async resolveAuthSender(): Promise<{
    domain: any;
    fromEmail: string;
    rawApiKey?: string;
  }> {
    const resolvedAuthMailgunKey =
      (process.env.AUTH_EMAIL_MAILGUN_KEY || env.AUTH_EMAIL_MAILGUN_KEY)?.trim() ||
      (process.env.MAILGUN_API_KEY || env.MAILGUN_API_KEY)?.trim() ||
      (process.env.SANDBOX_MAILGUN_KEY || env.SANDBOX_MAILGUN_KEY)?.trim();

    const authEmailDomain = process.env.AUTH_EMAIL_DOMAIN || env.AUTH_EMAIL_DOMAIN;
    const authFromAddress = process.env.AUTH_EMAIL_FROM_ADDRESS || env.AUTH_EMAIL_FROM_ADDRESS;
    const authRegion = (process.env.AUTH_EMAIL_REGION as 'us' | 'eu') || env.AUTH_EMAIL_REGION;
    const mailgunRegion = (process.env.MAILGUN_REGION as 'us' | 'eu') || env.MAILGUN_REGION;

    if (authEmailDomain && resolvedAuthMailgunKey) {
      const cleanDomain = authEmailDomain.trim();
      const fromEmail = authFromAddress?.trim() || `auth@${cleanDomain}`;
      return {
        domain: {
          domainName: cleanDomain,
          espProvider: 'mailgun',
          mailgunRegion: authRegion || mailgunRegion || 'us',
        },
        fromEmail,
        rawApiKey: resolvedAuthMailgunKey,
      };
    }

    const sandboxDomain = process.env.SANDBOX_DOMAIN || env.SANDBOX_DOMAIN;
    const resolvedSandboxKey =
      (process.env.SANDBOX_MAILGUN_KEY || env.SANDBOX_MAILGUN_KEY)?.trim() ||
      (process.env.MAILGUN_API_KEY || env.MAILGUN_API_KEY)?.trim();

    if (sandboxDomain && resolvedSandboxKey) {
      const cleanDomain = sandboxDomain.trim();
      const fromEmail = authFromAddress?.trim() || `auth@${cleanDomain}`;
      return {
        domain: {
          domainName: cleanDomain,
          espProvider: 'mailgun',
          mailgunRegion: (process.env.SANDBOX_REGION as 'us' | 'eu') || env.SANDBOX_REGION,
        },
        fromEmail,
        rawApiKey: resolvedSandboxKey,
      };
    }

    const mgKey = process.env.MAILGUN_API_KEY || env.MAILGUN_API_KEY;
    const emailFrom = process.env.EMAIL_FROM || env.EMAIL_FROM;
    if (mgKey && emailFrom && emailFrom.includes('.') && !emailFrom.includes('vercel.app')) {
      const cleanDomain = emailFrom.trim();
      const fromEmail = authFromAddress?.trim() || `auth@${cleanDomain}`;
      return {
        domain: { domainName: cleanDomain, espProvider: 'mailgun', mailgunRegion },
        fromEmail,
        rawApiKey: mgKey.trim(),
      };
    }

    const activeDomain =
      (await prisma.domain.findFirst({
        where: { status: 'active', sendTestPassedAt: { not: null }, user: { isAdmin: true } },
        include: { senders: { where: { status: 'active' }, take: 1 } },
      })) ||
      (await prisma.domain.findFirst({
        where: { status: 'active', sendTestPassedAt: { not: null } },
        include: { senders: { where: { status: 'active' }, take: 1 } },
      }));

    if (activeDomain) {
      const localPart = activeDomain.senders?.[0]?.localPart || 'auth';
      return {
        domain: activeDomain,
        fromEmail: authFromAddress?.trim() || `${localPart}@${activeDomain.domainName}`,
      };
    }

    throw new Error('No transactional domain configured for MIDAS Auth OTP delivery.');
  }

  private buildConfirmUrl(supabaseUrl: string, tokenHash: string, type: string, redirectTo?: string): string {
    const base = supabaseUrl.replace(/\/$/, '');
    const qs = new URLSearchParams({ token_hash: tokenHash, type });
    if (redirectTo) qs.set('redirect_to', redirectTo);
    return `${base}/auth/v1/verify?${qs.toString()}`;
  }

  private getDashboardUrl(path: string): string {
    const publicBase = (
      process.env.PUBLIC_APP_URL ||
      env.PUBLIC_APP_URL ||
      process.env.APP_URL ||
      env.APP_URL ||
      'https://midas-aem.vercel.app'
    ).replace(/\/$/, '');
    const prefix = (process.env.DASHBOARD_BASE_PATH ?? env.DASHBOARD_BASE_PATH ?? '/dashboard').replace(/\/$/, '');
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    return `${publicBase}${prefix}${cleanPath}`;
  }

  private buildDirectAppMagicLink(
    tokenHash: string,
    type: string = 'email',
    intent?: 'signin' | 'signup' | 'reset'
  ): string {
    const qs = new URLSearchParams({ token_hash: tokenHash, type });
    if (intent === 'reset') {
      qs.set('intent', 'reset');
    }
    return this.getDashboardUrl(`/login?${qs.toString()}`);
  }

  private renderOtpEmail(options: {
    heading: string;
    subtitle: string;
    token?: string;
    actionUrl?: string;
    actionLabel?: string;
  }) {
    const tokenBlock = options.token
      ? `<div style="margin: 22px 0; padding: 18px; background: #F7F1F7; border: 1px solid rgba(212,175,55,0.55); border-radius: 14px; text-align: center;">
           <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.12em; color: #7A4E7A; margin-bottom: 6px;">One-Time Verification Code</div>
           <div style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 32px; font-weight: 900; letter-spacing: 0.25em; color: #1F1124;">${options.token}</div>
         </div>`
      : '';

    const linkBlock = options.actionUrl
      ? `<p style="margin: 18px 0; text-align: center;">
           <a href="${options.actionUrl}" style="display: inline-block; padding: 12px 26px; background: #4A2559; color: #FFFFFF; text-decoration: none; border-radius: 10px; font-weight: 700; font-size: 13px; border: 1px solid rgba(212,175,55,0.5);">
             ${options.actionLabel || 'Sign In to MIDAS'}
           </a>
         </p>`
      : '';

    const bodyHtml = `
      <h2 style="margin: 0 0 8px 0; font-size: 20px; font-weight: 800; color: #1F1124;">${options.heading}</h2>
      <p style="margin: 0 0 14px 0; font-size: 14px; color: #33183E; line-height: 1.6;">${options.subtitle}</p>
      ${tokenBlock}
      ${linkBlock}
      <p style="margin: 18px 0 0 0; font-size: 12px; color: #7A4E7A;">If you did not request this email, you can safely ignore it.</p>
    `;

    const wrappedHtml = emailTemplateService.wrapInBrandTemplate(bodyHtml, {
      brandName: 'MIDAS Auth',
      brandInitials: 'M',
      brandColorHex: '#4A2559',
      brandingEnabled: true,
      templateStyle: 'card',
    });

    const plainText = [
      options.heading,
      '',
      options.subtitle,
      options.token ? `\nVerification Code: ${options.token}` : '',
      options.actionUrl ? `\n${options.actionLabel || 'Sign In Link'}: ${options.actionUrl}` : '',
      '\nIf you did not request this email, you can safely ignore it.',
    ]
      .filter(Boolean)
      .join('\n');

    return { html: wrappedHtml, text: plainText };
  }

  /** Sends a plain platform notification email (no tracking) from the MIDAS system sender. */
  async sendPlatformEmail(to: string, subject: string, text: string): Promise<void> {
    const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#1b1030">${text.split('\n').map((l) => `<p>${l.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))}</p>`).join('')}</div>`;
    await this.dispatchAuthMessages([{ to, subject, html, text }], 'PLATFORM_NOTIFICATION');
  }

  private async dispatchAuthMessages(
    dispatches: Array<{ to: string; subject: string; html: string; text: string }>,
    actionType: string
  ) {
    const { domain, fromEmail, rawApiKey } = await this.resolveAuthSender();
    const fromHeader = `"MIDAS" <${fromEmail}>`;

    for (const msg of dispatches) {
      if (!msg.to) continue;
      const result = await espRouter.send({
        domain,
        fromEmail,
        fromHeader,
        to: msg.to,
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
        outboundEmailId: `auth_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        isColdOutreach: false,
        disableTracking: true,
        rawApiKey,
      });

      if (!result.success) {
        throw new Error(result.error || 'Failed to dispatch auth email via MIDAS ESP');
      }
      logger.info({ actionType, to: msg.to, messageId: result.messageId }, '[AUTH-EMAIL] Dispatched auth email');
    }
  }

  async generateAndDispatchChallenge(options: {
    email: string;
    deliveryType?: 'code' | 'link' | 'both';
    name?: string;
    intent?: 'signin' | 'signup' | 'reset';
  }): Promise<void> {
    const supaUrl = this.getSupabaseUrl();
    const rawServiceKey = this.getServiceRoleKey();
    if (!supaUrl || !rawServiceKey) {
      throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
    }

    const baseUrl = supaUrl.replace(/\/$/, '');
    const serviceKey = rawServiceKey.trim();
    const cleanEmail = options.email.trim().toLowerCase();
    const deliveryType = options.deliveryType || 'both';
    const intent = options.intent || 'signin';

    const genRes = await fetch(`${baseUrl}/auth/v1/admin/generate_link`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'magiclink',
        email: cleanEmail,
        data: options.name ? { full_name: options.name, name: options.name } : undefined,
      }),
      signal: AbortSignal.timeout(8_000),
    });

    const data: any = await genRes.json().catch(() => ({}));
    if (!genRes.ok) {
      throw new Error(data.msg || data.message || data.error_description || `Supabase admin generate_link failed (${genRes.status})`);
    }

    const emailOtp: string | undefined = data.email_otp || data.properties?.email_otp;
    const hashedToken: string | undefined = data.hashed_token || data.properties?.hashed_token;
    const verificationType: string = data.verification_type || data.properties?.verification_type || 'magiclink';

    if ((deliveryType === 'code' || deliveryType === 'both') && !emailOtp) {
      throw new Error('Supabase did not return an email_otp for this request');
    }
    if ((deliveryType === 'link' || deliveryType === 'both') && !hashedToken) {
      throw new Error('Supabase did not return a hashed_token for sign-in link');
    }

    const directLink = hashedToken
      ? this.buildDirectAppMagicLink(hashedToken, verificationType, intent === 'reset' ? 'reset' : undefined)
      : undefined;

    let heading = 'Sign in to MIDAS';
    let subtitle = 'Enter this 6-digit verification code on MIDAS, or click the Magic Sign-In button below to enter your workspace directly.';
    let subject = emailOtp ? `Your MIDAS Sign-In Code: ${emailOtp}` : 'Sign In to MIDAS';
    let actionLabel = 'Magic Sign-In →';

    if (intent === 'reset') {
      heading = 'Reset your MIDAS password';
      subtitle = 'Enter this 6-digit verification code on MIDAS to set a new password, or click the button below to verify your email and choose a new password.';
      subject = emailOtp ? `Reset your MIDAS password (Code: ${emailOtp})` : 'Reset Your MIDAS Password';
      actionLabel = 'Reset Password & Sign In →';
    } else if (intent === 'signup') {
      heading = 'Verify your MIDAS workspace';
      subtitle = 'Enter this 6-digit confirmation code on MIDAS, or click the Magic Sign-In button below to activate your account immediately.';
      subject = emailOtp ? `Verify your MIDAS account (Code: ${emailOtp})` : 'Verify your MIDAS account';
      actionLabel = 'Magic Sign-In →';
    }

    const rendered = this.renderOtpEmail({
      heading,
      subtitle,
      token: deliveryType === 'link' ? undefined : emailOtp,
      actionUrl: deliveryType === 'code' ? undefined : directLink,
      actionLabel,
    });

    await this.dispatchAuthMessages(
      [{ to: cleanEmail, subject, ...rendered }],
      `admin_${intent}_${deliveryType}`
    );
  }

  async registerPasswordAndSendCode(options: {
    email: string;
    password: string;
    name?: string;
  }): Promise<void> {
    const supaUrl = this.getSupabaseUrl();
    const rawServiceKey = this.getServiceRoleKey();
    if (!supaUrl || !rawServiceKey) {
      throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
    }

    const baseUrl = supaUrl.replace(/\/$/, '');
    const serviceKey = rawServiceKey.trim();
    const cleanEmail = options.email.trim().toLowerCase();

    const genRes = await fetch(`${baseUrl}/auth/v1/admin/generate_link`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'signup',
        email: cleanEmail,
        password: options.password,
        data: options.name ? { full_name: options.name, name: options.name } : undefined,
      }),
      signal: AbortSignal.timeout(8_000),
    });

    const data: any = await genRes.json().catch(() => ({}));
    if (!genRes.ok) {
      const msg = String(data.msg || data.message || data.error_description || '');
      if (genRes.status === 422 || msg.toLowerCase().includes('already')) {
        const conflictErr: any = new Error(
          'An account with this email already exists. Switch to Sign In and use your password, Request Sign-In Mail, or Reset Password.'
        );
        conflictErr.statusCode = 409;
        throw conflictErr;
      }
      throw new Error(msg || `Could not register user (${genRes.status})`);
    }

    const emailOtp: string | undefined = data.email_otp || data.properties?.email_otp;
    const hashedToken: string | undefined = data.hashed_token || data.properties?.hashed_token;
    const verificationType: string = data.verification_type || data.properties?.verification_type || 'signup';

    if (!emailOtp || !hashedToken) {
      throw new Error('Supabase did not return both email_otp and hashed_token for signup confirmation');
    }

    const directLink = this.buildDirectAppMagicLink(hashedToken, verificationType);
    const rendered = this.renderOtpEmail({
      heading: 'Confirm your MIDAS workspace',
      subtitle: 'Your password has been set. Enter this 6-digit confirmation code on MIDAS, or click the Magic Sign-In button below to verify your email and enter your workspace.',
      token: emailOtp,
      actionUrl: directLink,
      actionLabel: 'Magic Sign-In →',
    });

    await this.dispatchAuthMessages(
      [{ to: cleanEmail, subject: `Verify your MIDAS account (Code: ${emailOtp})`, ...rendered }],
      'admin_signup_both'
    );
  }

  async processSendEmailHook(payload: any): Promise<void> {
    const user = payload?.user || {};
    const emailData = payload?.email_data || {};
    const actionType: string = emailData.email_action_type || 'magiclink';
    const supabaseUrl = this.getSupabaseUrl() || emailData.site_url || '';
    const redirectTo = emailData.redirect_to || this.getDashboardUrl('/');

    const dispatches: Array<{ to: string; subject: string; html: string; text: string }> = [];

    if (actionType === 'email_change') {
      if (emailData.token_hash_new && user.email && user.new_email) {
        const currentRender = this.renderOtpEmail({
          heading: 'Approve your email change',
          subtitle: `Enter the code below to authorize changing your MIDAS email to ${user.new_email}.`,
          token: emailData.token,
          actionUrl: supabaseUrl ? this.buildConfirmUrl(supabaseUrl, emailData.token_hash_new, 'email_change', redirectTo) : undefined,
          actionLabel: 'Confirm Current Email',
        });
        dispatches.push({ to: user.email, subject: 'MIDAS: Approve Email Change', ...currentRender });

        const newRender = this.renderOtpEmail({
          heading: 'Verify your new email address',
          subtitle: 'Enter this verification code to confirm your new MIDAS email.',
          token: emailData.token_new,
          actionUrl: supabaseUrl ? this.buildConfirmUrl(supabaseUrl, emailData.token_hash, 'email_change', redirectTo) : undefined,
          actionLabel: 'Confirm New Email',
        });
        dispatches.push({ to: user.new_email, subject: 'MIDAS: Confirm New Email', ...newRender });
      } else {
        const targetEmail = user.new_email || user.email;
        const singleRender = this.renderOtpEmail({
          heading: 'Confirm your new email address',
          subtitle: 'Enter the code below to finish updating your MIDAS email.',
          token: emailData.token || emailData.token_new,
          actionUrl: supabaseUrl && emailData.token_hash
            ? this.buildConfirmUrl(supabaseUrl, emailData.token_hash, 'email_change', redirectTo)
            : undefined,
          actionLabel: 'Confirm New Email',
        });
        dispatches.push({ to: targetEmail, subject: 'MIDAS: Confirm New Email', ...singleRender });
      }
    } else {
      const subjectMap: Record<string, string> = {
        signup: 'Your MIDAS Verification Code',
        magiclink: 'Your MIDAS Sign-In / Setup Code',
        recovery: 'Reset Your MIDAS Password',
        invite: 'You Have Been Invited to MIDAS',
        reauthentication: 'MIDAS Security Verification Code',
        password_changed_notification: 'Your MIDAS Password Was Updated',
      };

      const headingMap: Record<string, string> = {
        signup: 'Confirm your MIDAS workspace',
        magiclink: 'Your MIDAS verification code',
        recovery: 'Reset your password',
        invite: 'Accept your MIDAS invitation',
        reauthentication: 'Confirm security action',
        password_changed_notification: 'Password updated',
      };

      const subtitleMap: Record<string, string> = {
        signup: 'Enter this verification code on MIDAS or click the Magic Sign-In button below to activate your workspace.',
        magiclink: 'Enter this one-time code on MIDAS or click the Magic Sign-In button below.',
        recovery: 'Enter this code on MIDAS to verify your identity and set a new password.',
        invite: 'You have been invited to join MIDAS Golden Email Infrastructure.',
        reauthentication: 'Use this one-time verification code to authorize your security change.',
        password_changed_notification: 'The password on your MIDAS account was updated. If you did not perform this change, contact support immediately.',
      };

      const actionUrl =
        emailData.token_hash
          ? this.buildDirectAppMagicLink(
              emailData.token_hash,
              actionType === 'recovery' ? 'recovery' : 'email',
              actionType === 'recovery' ? 'reset' : undefined
            )
          : undefined;

      const rendered = this.renderOtpEmail({
        heading: headingMap[actionType] || 'MIDAS Account Verification',
        subtitle: subtitleMap[actionType] || `Security event: ${actionType}`,
        token: emailData.token,
        actionUrl,
        actionLabel: actionType === 'recovery' ? 'Reset Password & Sign In →' : 'Magic Sign-In →',
      });

      dispatches.push({
        to: user.email,
        subject: subjectMap[actionType] || 'MIDAS Verification Code',
        ...rendered,
      });
    }

    await this.dispatchAuthMessages(dispatches, actionType);
  }
}

export const authEmailHookService = new AuthEmailHookService();