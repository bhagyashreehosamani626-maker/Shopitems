import nodemailer, { type Transporter } from 'nodemailer';
import type {
  EmailDispatchLog,
  EmailSystemStatus,
  FoodItem,
  NotificationRecord,
  SmsDispatchLog,
  SmsSystemStatus
} from '../src/types.ts';
import { calculateDaysRemaining, formatDate } from '../src/utils/expiryCalculator.ts';
import { ServerDB, type ServerUserRecord, type SmsDedupRecord } from './db.ts';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_E164_REGEX = /^\+[1-9]\d{7,14}$/;
const EMAIL_SETUP_HINT =
  'Mail is not connected yet. Connect a Gmail account in Alerts & Emails (or configure Resend, EmailJS, or SMTP in the backend environment) to send expiry alert emails.';
const RESEND_SETUP_HINT =
  'Set both RESEND_API_KEY and RESEND_FROM_EMAIL. The sender address must belong to a domain verified in Resend.';
const TWILIO_SETUP_HINT =
  'Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_PHONE_NUMBER in the backend environment to enable SMS alerts.';

interface MailErrorDetails {
  code?: string;
  responseCode?: number;
  statusCode?: number;
  provider?: 'emailjs' | 'resend' | 'smtp' | 'twilio';
}

type EmailSender =
  | {
      provider: 'emailjs';
      serviceId: string;
      templateId: string;
      publicKey: string;
      privateKey: string;
    }
  | { provider: 'resend'; apiKey: string; fromEmail: string }
  | { provider: 'smtp'; transporter: Transporter; fromEmail: string };

interface EmailTemplateParams {
  to_email: string;
  item_name: string;
  expiry_date: string;
  subject: string;
  message: string;
}

class EmailJsDeliveryError extends Error {
  readonly provider = 'emailjs' as const;

  constructor(
    readonly code: string,
    readonly statusCode?: number
  ) {
    super('EmailJS email delivery failed.');
    this.name = 'EmailJsDeliveryError';
  }
}

class ResendDeliveryError extends Error {
  readonly provider = 'resend' as const;

  constructor(
    readonly code: string,
    readonly statusCode?: number
  ) {
    super('Resend email delivery failed.');
    this.name = 'ResendDeliveryError';
  }
}

class TwilioDeliveryError extends Error {
  readonly provider = 'twilio' as const;

  constructor(
    readonly code: string,
    readonly statusCode?: number
  ) {
    super('Twilio SMS delivery failed.');
    this.name = 'TwilioDeliveryError';
  }
}

interface TwilioConfig {
  accountSid: string;
  authToken: string;
  fromPhone: string;
}

function getMailErrorDetails(error: unknown): MailErrorDetails {
  if (!error || typeof error !== 'object') return {};
  const details = error as {
    code?: unknown;
    responseCode?: unknown;
    statusCode?: unknown;
    provider?: unknown;
  };
  return {
    code: typeof details.code === 'string' ? details.code : undefined,
    responseCode: typeof details.responseCode === 'number' ? details.responseCode : undefined,
    statusCode: typeof details.statusCode === 'number' ? details.statusCode : undefined,
    provider:
      details.provider === 'emailjs' ||
      details.provider === 'resend' ||
      details.provider === 'twilio'
        ? details.provider
        : 'smtp'
  };
}

function handleEmailDeliveryError(error: unknown): string {
  const details = getMailErrorDetails(error);
  if (process.env.NODE_ENV !== 'test') {
    console.warn(
      `[FreshKeep Email] Delivery warning (${details.provider || 'smtp'}: ${details.code || 'UNKNOWN'}, status=${details.statusCode ?? 'none'})`
    );
  }
  const diagnostic = [
    details.code,
    details.responseCode ? `SMTP ${details.responseCode}` : undefined,
    details.statusCode ? `HTTP ${details.statusCode}` : undefined
  ]
    .filter((part): part is string => Boolean(part))
    .join(', ');
  const withDiagnostic = (message: string) =>
    diagnostic ? `${message} (Diagnostic: ${diagnostic}).` : message;

  if (details.provider === 'emailjs') {
    if (details.code === 'EMAILJS_AUTH') {
      return withDiagnostic('EmailJS rejected its credentials. Check the EmailJS service, template, public key, and private key settings.');
    }
    if (details.code === 'EMAILJS_TIMEOUT' || details.code === 'EMAILJS_NETWORK') {
      return withDiagnostic('Could not complete the HTTPS request to EmailJS. Check service network access and retry.');
    }
    if (details.code === 'EMAILJS_SERVER') {
      return withDiagnostic('EmailJS reported a temporary server error. Retry the email later.');
    }
    if (details.code === 'EMAILJS_RATE_LIMIT') {
      return withDiagnostic('EmailJS rate limit reached. Wait before retrying the email.');
    }
    return withDiagnostic('EmailJS did not accept the email. Check the template configuration and safe error code in the Render logs.');
  }

  if (details.provider === 'resend') {
    if (details.code === 'RESEND_AUTH') {
      return withDiagnostic('Resend rejected the API key. Check RESEND_API_KEY in Render.');
    }
    if (details.code === 'RESEND_FORBIDDEN' || details.code === 'RESEND_VALIDATION') {
      return withDiagnostic(
        'Resend rejected the sender or message. Verify the sending domain and RESEND_FROM_EMAIL, and check the recipient address.'
      );
    }
    if (details.code === 'RESEND_RATE_LIMIT') {
      return withDiagnostic('Resend rate limit reached. Wait before retrying the email.');
    }
    if (details.code === 'RESEND_TIMEOUT' || details.code === 'RESEND_NETWORK') {
      return withDiagnostic('Could not complete the HTTPS request to Resend. Check service network access and retry.');
    }
    if (details.code === 'RESEND_SERVER') {
      return withDiagnostic('Resend reported a temporary server error. Retry the email later.');
    }
    return withDiagnostic('Resend did not accept the email. Check the safe error code in the Render logs.');
  }

  if (details.code === 'EAUTH' || details.responseCode === 535) {
    return withDiagnostic(
      'Email authentication failed. Check the sender address and App Password, OAuth, or SMTP credentials in Render.'
    );
  }
  if (
    ['ECONNECTION', 'ECONNREFUSED', 'EDNS', 'ESOCKET', 'ETIMEDOUT'].includes(
      details.code || ''
    )
  ) {
    return withDiagnostic(
      'Could not connect to the email server. Check SMTP_HOST, SMTP_PORT, SMTP_SECURE, and the service network access.'
    );
  }
  if (details.code === 'EENVELOPE' || details.responseCode === 550) {
    return withDiagnostic(
      'The email provider rejected the sender or a recipient. Check the sender address and enabled household members’ notification addresses.'
    );
  }
  return withDiagnostic(
    'Email delivery failed. Check the email provider settings and the safe error code in the Render logs.'
  );
}

async function sendWithEmailJs(
  sender: Extract<EmailSender, { provider: 'emailjs' }>,
  templateParams: EmailTemplateParams
): Promise<void> {
  let response: Response;
  try {
    response = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        service_id: sender.serviceId,
        template_id: sender.templateId,
        user_id: sender.publicKey,
        accessToken: sender.privateKey,
        template_params: templateParams
      }),
      signal: AbortSignal.timeout(15000)
    });
  } catch (error) {
    const name =
      error && typeof error === 'object' && 'name' in error && typeof error.name === 'string'
        ? error.name
        : '';
    throw new EmailJsDeliveryError(
      name === 'TimeoutError' || name === 'AbortError' ? 'EMAILJS_TIMEOUT' : 'EMAILJS_NETWORK'
    );
  }

  if (!response.ok) {
    const code =
      response.status === 401 || response.status === 403
        ? 'EMAILJS_AUTH'
        : response.status === 429
          ? 'EMAILJS_RATE_LIMIT'
          : response.status >= 500
            ? 'EMAILJS_SERVER'
            : 'EMAILJS_REJECTED';
    throw new EmailJsDeliveryError(code, response.status);
  }
}

async function sendWithResend(
  sender: Extract<EmailSender, { provider: 'resend' }>,
  to: string,
  subject: string,
  html: string
): Promise<void> {
  let response: Response;
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sender.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: `"FreshKeep Business Alerts" <${sender.fromEmail}>`,
        to: [to],
        subject,
        html
      }),
      signal: AbortSignal.timeout(15000)
    });
  } catch (error) {
    const name =
      error && typeof error === 'object' && 'name' in error && typeof error.name === 'string'
        ? error.name
        : '';
    throw new ResendDeliveryError(
      name === 'TimeoutError' || name === 'AbortError' ? 'RESEND_TIMEOUT' : 'RESEND_NETWORK'
    );
  }

  if (!response.ok) {
    const code =
      response.status === 401
        ? 'RESEND_AUTH'
        : response.status === 403
          ? 'RESEND_FORBIDDEN'
          : response.status === 400 || response.status === 422
            ? 'RESEND_VALIDATION'
            : response.status === 429
              ? 'RESEND_RATE_LIMIT'
              : response.status >= 500
                ? 'RESEND_SERVER'
                : 'RESEND_REJECTED';
    throw new ResendDeliveryError(code, response.status);
  }

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new ResendDeliveryError('RESEND_INVALID_RESPONSE', response.status);
  }
  if (
    !result ||
    typeof result !== 'object' ||
    !('id' in result) ||
    typeof result.id !== 'string' ||
    !result.id
  ) {
    throw new ResendDeliveryError('RESEND_INVALID_RESPONSE', response.status);
  }
}

async function sendEmail(
  sender: EmailSender,
  to: string,
  subject: string,
  html: string,
  templateParams: EmailTemplateParams
): Promise<void> {
  if (sender.provider === 'emailjs') {
    await sendWithEmailJs(sender, templateParams);
    return;
  }
  if (sender.provider === 'resend') {
    await sendWithResend(sender, to, subject, html);
    return;
  }
  await sender.transporter.sendMail({
    from: `"FreshKeep Business Alerts" <${sender.fromEmail}>`,
    to,
    subject,
    html
  });
}

function getTwilioConfig(): TwilioConfig | null {
  const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const authToken = process.env.TWILIO_AUTH_TOKEN?.trim();
  const fromPhone = process.env.TWILIO_PHONE_NUMBER?.trim();
  if (!accountSid || !authToken || !fromPhone || !PHONE_E164_REGEX.test(fromPhone)) return null;
  return { accountSid, authToken, fromPhone };
}

function maskPhoneNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return `+${'*'.repeat(Math.max(0, digits.length - 2))}${digits.slice(-2)}`;
}

export function getSmsSystemStatus(): SmsSystemStatus {
  const config = getTwilioConfig();
  return config
    ? {
        configured: true,
        provider: 'twilio',
        senderPhoneMasked: maskPhoneNumber(config.fromPhone)
      }
    : {
        configured: false,
        provider: 'unconfigured',
        senderPhoneMasked: null,
        setupHint: TWILIO_SETUP_HINT
      };
}

function getTwilioErrorCode(body: unknown, statusCode: number): string {
  const responseCode =
    body && typeof body === 'object' && 'code' in body
      ? String(body.code)
      : '';
  if (responseCode === '20003' || statusCode === 401) return 'TWILIO_AUTH';
  if (responseCode === '21211' || responseCode === '21614') return 'TWILIO_INVALID_TO';
  if (responseCode === '21606') return 'TWILIO_INVALID_FROM';
  if (responseCode === '21608') return 'TWILIO_TRIAL_NOT_VERIFIED';
  if (responseCode === '21610') return 'TWILIO_UNSUBSCRIBED';
  if (statusCode === 429) return 'TWILIO_RATE_LIMIT';
  if (statusCode >= 500) return 'TWILIO_SERVER';
  if (statusCode === 400) return 'TWILIO_REJECTED';
  return responseCode ? `TWILIO_${responseCode}` : 'TWILIO_REJECTED';
}

async function sendTwilioSms(
  config: TwilioConfig,
  to: string,
  body: string
): Promise<{ messageId: string; providerStatus?: string }> {
  let response: Response;
  try {
    response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(config.accountSid)}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${config.accountSid}:${config.authToken}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
          To: to,
          From: config.fromPhone,
          Body: body
        }),
        signal: AbortSignal.timeout(15000)
      }
    );
  } catch (error) {
    const name =
      error && typeof error === 'object' && 'name' in error && typeof error.name === 'string'
        ? error.name
        : '';
    throw new TwilioDeliveryError(
      name === 'TimeoutError' || name === 'AbortError' ? 'TWILIO_TIMEOUT' : 'TWILIO_NETWORK'
    );
  }

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new TwilioDeliveryError(
      response.ok ? 'TWILIO_INVALID_RESPONSE' : getTwilioErrorCode(null, response.status),
      response.status
    );
  }
  if (!response.ok) {
    throw new TwilioDeliveryError(getTwilioErrorCode(result, response.status), response.status);
  }
  if (
    !result ||
    typeof result !== 'object' ||
    !('sid' in result) ||
    typeof result.sid !== 'string' ||
    !result.sid
  ) {
    throw new TwilioDeliveryError('TWILIO_INVALID_RESPONSE', response.status);
  }
  return {
    messageId: result.sid,
    providerStatus:
      'status' in result && typeof result.status === 'string' ? result.status : undefined
  };
}

function handleSmsDeliveryError(error: unknown): string {
  const details = getMailErrorDetails(error);
  if (process.env.NODE_ENV !== 'test') {
    console.warn(
      `[FreshKeep SMS] Delivery warning (${details.code || 'UNKNOWN'}, status=${details.statusCode ?? 'none'})`
    );
  }
  const diagnostic = [details.code, details.statusCode ? `HTTP ${details.statusCode}` : undefined]
    .filter((part): part is string => Boolean(part))
    .join(', ');
  const withDiagnostic = (message: string) =>
    diagnostic ? `${message} (Diagnostic: ${diagnostic}).` : message;

  if (details.provider === 'twilio') {
    if (details.code === 'TWILIO_AUTH') {
      return withDiagnostic('Twilio rejected its credentials. Check the server-side Twilio account settings.');
    }
    if (details.code === 'TWILIO_INVALID_TO' || details.code === 'TWILIO_INVALID_FROM') {
      return withDiagnostic('Twilio rejected a phone number. Check the sender and recipient numbers.');
    }
    if (details.code === 'TWILIO_TRIAL_NOT_VERIFIED') {
      return withDiagnostic('Twilio trial accounts can send only to verified destination numbers.');
    }
    if (details.code === 'TWILIO_UNSUBSCRIBED') {
      return withDiagnostic('Twilio reports that this recipient opted out of SMS.');
    }
    if (details.code === 'TWILIO_TIMEOUT' || details.code === 'TWILIO_NETWORK') {
      return withDiagnostic('Could not connect to Twilio over HTTPS. Check Render network access and retry.');
    }
    if (details.code === 'TWILIO_RATE_LIMIT') {
      return withDiagnostic('Twilio rate limit reached. Wait before retrying SMS alerts.');
    }
    if (details.code === 'TWILIO_SERVER') {
      return withDiagnostic('Twilio reported a temporary server error. Retry SMS alerts later.');
    }
  }
  return withDiagnostic('SMS delivery failed. Check the safe Twilio error code in the Render logs.');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function maskEmail(email: string): string {
  const clean = email.trim();
  const [local, domain] = clean.split('@');
  if (!local || !domain) return '***';
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

const PLACEHOLDER_EMAIL_DOMAINS = new Set(['example.com', 'example.org', 'example.net']);
const PLACEHOLDER_EMAILS = new Set([
  'sender@example.com',
  'test@test.com',
  'user@example.com',
  'noreply@example.com'
]);

function isPlaceholderEmail(value?: string): boolean {
  if (!value) return true;
  const clean = value.trim().toLowerCase();
  if (!EMAIL_REGEX.test(clean)) return true;
  if (PLACEHOLDER_EMAILS.has(clean)) return true;
  const domain = clean.split('@')[1] || '';
  if (PLACEHOLDER_EMAIL_DOMAINS.has(domain)) return true;
  if (clean.includes('placeholder') || clean.startsWith('your-') || clean.startsWith('your_')) {
    return true;
  }
  return false;
}

function isPlaceholderSecret(value?: string): boolean {
  if (!value) return true;
  const clean = value.trim().toLowerCase();
  if (!clean) return true;
  if (
    clean.includes('placeholder') ||
    clean.startsWith('your-') ||
    clean.startsWith('your_') ||
    clean === 'changeme' ||
    clean === 'example'
  ) {
    return true;
  }
  return false;
}

function isPlaceholderSmtpUser(value?: string): boolean {
  if (!value) return true;
  if (isPlaceholderSecret(value)) return true;
  return value.includes('@') && isPlaceholderEmail(value);
}

export function getEmailSystemStatus(): EmailSystemStatus {
  const emailJsServiceId = process.env.EMAILJS_SERVICE_ID?.trim();
  const emailJsTemplateId = process.env.EMAILJS_TEMPLATE_ID?.trim();
  const emailJsPublicKey = process.env.EMAILJS_PUBLIC_KEY?.trim();
  const emailJsPrivateKey = process.env.EMAILJS_PRIVATE_KEY?.trim();
  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const resendFromEmail = process.env.RESEND_FROM_EMAIL?.trim();
  const gmailSender = process.env.GMAIL_SENDER_EMAIL?.trim();
  const gmailAppPassword = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, '');
  const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const gmailRefreshToken = process.env.GMAIL_REFRESH_TOKEN?.trim();
  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();

  if (
    !isPlaceholderSecret(emailJsServiceId) &&
    !isPlaceholderSecret(emailJsTemplateId) &&
    !isPlaceholderSecret(emailJsPublicKey) &&
    !isPlaceholderSecret(emailJsPrivateKey)
  ) {
    return {
      configured: true,
      provider: 'emailjs',
      senderEmailMasked: null
    };
  }

  if (resendApiKey || resendFromEmail) {
    if (!isPlaceholderSecret(resendApiKey) && resendFromEmail && !isPlaceholderEmail(resendFromEmail)) {
      return {
        configured: true,
        provider: 'resend',
        senderEmailMasked: maskEmail(resendFromEmail)
      };
    }
    return {
      configured: false,
      provider: 'unconfigured',
      senderEmailMasked: null,
      setupHint: RESEND_SETUP_HINT
    };
  }

  if (!isPlaceholderEmail(gmailSender) && !isPlaceholderSecret(gmailAppPassword)) {
    return {
      configured: true,
      provider: 'gmail_app_password',
      senderEmailMasked: maskEmail(gmailSender!)
    };
  }
  if (
    !isPlaceholderEmail(gmailSender) &&
    !isPlaceholderSecret(googleClientId) &&
    !isPlaceholderSecret(googleClientSecret) &&
    !isPlaceholderSecret(gmailRefreshToken)
  ) {
    return {
      configured: true,
      provider: 'gmail_oauth2',
      senderEmailMasked: maskEmail(gmailSender!)
    };
  }
  if (!isPlaceholderSecret(smtpHost) && !isPlaceholderSmtpUser(smtpUser) && !isPlaceholderSecret(smtpPass)) {
    return {
      configured: true,
      provider: 'smtp',
      senderEmailMasked: maskEmail(smtpUser!)
    };
  }
  return {
    configured: false,
    provider: 'unconfigured',
    senderEmailMasked: null,
    setupHint: EMAIL_SETUP_HINT
  };
}

function createEmailSender(): EmailSender | null {
  const emailJsServiceId = process.env.EMAILJS_SERVICE_ID?.trim();
  const emailJsTemplateId = process.env.EMAILJS_TEMPLATE_ID?.trim();
  const emailJsPublicKey = process.env.EMAILJS_PUBLIC_KEY?.trim();
  const emailJsPrivateKey = process.env.EMAILJS_PRIVATE_KEY?.trim();
  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const resendFromEmail = process.env.RESEND_FROM_EMAIL?.trim();
  const gmailSender = process.env.GMAIL_SENDER_EMAIL?.trim();
  const gmailAppPassword = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, '');
  const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const gmailRefreshToken = process.env.GMAIL_REFRESH_TOKEN?.trim();
  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();

  if (
    !isPlaceholderSecret(emailJsServiceId) &&
    !isPlaceholderSecret(emailJsTemplateId) &&
    !isPlaceholderSecret(emailJsPublicKey) &&
    !isPlaceholderSecret(emailJsPrivateKey)
  ) {
    return {
      provider: 'emailjs',
      serviceId: emailJsServiceId!,
      templateId: emailJsTemplateId!,
      publicKey: emailJsPublicKey!,
      privateKey: emailJsPrivateKey!
    };
  }

  if (resendApiKey || resendFromEmail) {
    if (isPlaceholderSecret(resendApiKey) || !resendFromEmail || isPlaceholderEmail(resendFromEmail)) {
      return null;
    }
    return {
      provider: 'resend',
      apiKey: resendApiKey!,
      fromEmail: resendFromEmail
    };
  }

  if (!isPlaceholderEmail(gmailSender) && !isPlaceholderSecret(gmailAppPassword)) {
    return {
      provider: 'smtp',
      fromEmail: gmailSender!,
      transporter: nodemailer.createTransport({
        service: 'gmail',
        auth: {
          user: gmailSender!,
          pass: gmailAppPassword!
        }
      })
    };
  }

  if (
    !isPlaceholderEmail(gmailSender) &&
    !isPlaceholderSecret(googleClientId) &&
    !isPlaceholderSecret(googleClientSecret) &&
    !isPlaceholderSecret(gmailRefreshToken)
  ) {
    return {
      provider: 'smtp',
      fromEmail: gmailSender!,
      transporter: nodemailer.createTransport({
        service: 'gmail',
        auth: {
          type: 'OAuth2',
          user: gmailSender!,
          clientId: googleClientId!,
          clientSecret: googleClientSecret!,
          refreshToken: gmailRefreshToken!
        }
      })
    };
  }

  if (!isPlaceholderSecret(smtpHost) && !isPlaceholderSmtpUser(smtpUser) && !isPlaceholderSecret(smtpPass)) {
    const port = Number(process.env.SMTP_PORT || 587);
    const secure = process.env.SMTP_SECURE === 'true' || port === 465;
    return {
      provider: 'smtp',
      fromEmail: !isPlaceholderEmail(gmailSender) ? gmailSender! : smtpUser!,
      transporter: nodemailer.createTransport({
        host: smtpHost!,
        port,
        secure,
        auth: {
          user: smtpUser!,
          pass: smtpPass!
        }
      })
    };
  }

  return null;
}

interface MemberAlertTarget {
  userId: string;
  name: string;
  email: string;
  enabled: boolean;
  phoneNumber: string;
  smsEnabled: boolean;
  expiryWarningDays: number;
  notifyOnDayOfExpiry: boolean;
  notifyOnExpired: boolean;
}

export interface EmailRunSummary {
  activeMembersCount: number;
  enabledMembersCount: number;
  itemsDueCount: number;
  emailsSentCount: number;
  emailsQueuedNoSmtpCount: number;
  emailsFailedCount: number;
  smsAcceptedCount?: number;
  smsFailedCount?: number;
  smsQueuedNoProviderCount?: number;
  smsSkippedInvalidPhoneCount?: number;
}

async function resolveHouseholdMemberTargets(householdId: string): Promise<MemberAlertTarget[]> {
  const [users, memberDirectory] = await Promise.all([
    ServerDB.getUsersByHousehold(householdId),
    ServerDB.getHouseholdMembers(householdId)
  ]);

  const targetsByEmail = new Map<string, MemberAlertTarget>();

  const registerUserTarget = (u: ServerUserRecord) => {
    const email = (u.notificationEmail || u.email).trim().toLowerCase();
    if (!EMAIL_REGEX.test(email)) return;
    targetsByEmail.set(u.email.trim().toLowerCase(), {
      userId: u.userId,
      name: u.name,
      email,
      enabled: u.emailNotificationsEnabled !== false,
      phoneNumber: u.phoneNumber || '',
      smsEnabled: u.smsNotificationsEnabled === true,
      expiryWarningDays: Math.max(1, u.expiryWarningDays || 1),
      notifyOnDayOfExpiry: u.notifyOnDayOfExpiry !== false,
      notifyOnExpired: u.notifyOnExpired !== false
    });
  };

  for (const u of users) {
    registerUserTarget(u);
  }

  for (const m of memberDirectory) {
    const loginKey = m.email.trim().toLowerCase();
    if (targetsByEmail.has(loginKey)) continue;
    const notifEmail = (m.notificationEmail || m.email).trim().toLowerCase();
    if (!EMAIL_REGEX.test(notifEmail)) continue;
    targetsByEmail.set(loginKey, {
      userId: m.userId || m.memberId,
      name: m.name,
      email: notifEmail,
      enabled: m.receiveExpiryAlerts !== false,
      phoneNumber: '',
      smsEnabled: false,
      expiryWarningDays: Math.max(1, m.expiryWarningDays || 1),
      notifyOnDayOfExpiry: m.notifyOnDayOfExpiry !== false,
      notifyOnExpired: m.notifyOnExpired !== false
    });
  }

  return Array.from(targetsByEmail.values());
}

function buildAlertSubject(
  householdName: string,
  items: Array<FoodItem & { daysRemaining: number }>,
  isManual: boolean
): string {
  const tomorrow = items.filter(i => i.daysRemaining === 1);
  const today = items.filter(i => i.daysRemaining === 0);
  const expired = items.filter(i => i.daysRemaining < 0);

  let core = '';
  if (tomorrow.length > 0) {
    const names = tomorrow.map(i => i.name).slice(0, 2).join(', ');
    core = `1-Day Expiry Alert: ${names}${tomorrow.length > 2 ? ` +${tomorrow.length - 2} more` : ''} expires tomorrow`;
  } else if (today.length > 0) {
    core = `Urgent Expiry Alert: ${today.length} item(s) expire TODAY`;
  } else if (expired.length > 0) {
    core = `Expired Grocery Notice: ${expired.length} item(s) past expiry date`;
  } else {
    core = `FreshKeep Notice: ${items.length} item(s) nearing expiry`;
  }

  const prefix = isManual ? '[Alert] ' : '';
  return `${prefix}[${householdName}] ${core}`;
}

function buildAlertHtml(
  householdName: string,
  memberName: string,
  referenceDate: string,
  items: Array<FoodItem & { daysRemaining: number }>
): string {
  const rows = items
    .map(item => {
      let badge = '';
      if (item.daysRemaining < 0) {
        badge =
          '<span style="color:#b91c1c;background:#fee2e2;padding:2px 8px;border-radius:4px;font-weight:700;">EXPIRED</span>';
      } else if (item.daysRemaining === 0) {
        badge =
          '<span style="color:#c2410c;background:#ffedd5;padding:2px 8px;border-radius:4px;font-weight:700;">Expires Today</span>';
      } else if (item.daysRemaining === 1) {
        badge =
          '<span style="color:#b45309;background:#fef3c7;padding:2px 8px;border-radius:4px;font-weight:700;">Expires Tomorrow</span>';
      } else {
        badge = `<span style="color:#047857;background:#d1fae5;padding:2px 8px;border-radius:4px;font-weight:700;">${item.daysRemaining} days left</span>`;
      }

      return `
        <tr style="border-bottom:1px solid #e2e8f0;">
          <td style="padding:10px 12px;font-weight:600;color:#0f172a;">${escapeHtml(item.name)}</td>
          <td style="padding:10px 12px;color:#475569;">${escapeHtml(String(item.quantity))} ${escapeHtml(item.unit)}</td>
          <td style="padding:10px 12px;color:#475569;">${escapeHtml(item.category)} (${escapeHtml(item.storageLocation)})</td>
          <td style="padding:10px 12px;font-family:monospace;color:#334155;">${escapeHtml(formatDate(item.expiryDate))}</td>
          <td style="padding:10px 12px;">${badge}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <div style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#065f46;padding:20px 24px;color:#ffffff;">
        <h1 style="margin:0;font-size:19px;">FreshKeep · ${escapeHtml(householdName)}</h1>
        <p style="margin:4px 0 0 0;font-size:13px;color:#a7f3d0;">Shared Household Expiry Alert · ${escapeHtml(formatDate(referenceDate))}</p>
      </div>
      <div style="padding:24px;">
        <p style="font-size:14px;color:#334155;margin-top:0;">
          Hi ${escapeHtml(memberName)}, the following items in your shared household inventory need attention:
        </p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;margin:16px 0;border:1px solid #cbd5e1;">
          <thead>
            <tr style="background:#f8fafc;border-bottom:2px solid #cbd5e1;text-align:left;color:#475569;">
              <th style="padding:10px 12px;">Item</th>
              <th style="padding:10px 12px;">Quantity</th>
              <th style="padding:10px 12px;">Storage</th>
              <th style="padding:10px 12px;">Expiry Date</th>
              <th style="padding:10px 12px;">Status</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
        <p style="font-size:12px;color:#64748b;margin-bottom:0;">
          Sent by FreshKeep Household Alerts. You can update your alert preferences anytime in Profile or Notification Settings.
        </p>
      </div>
    </div>
  `;
}

function buildAlertTemplateParams(
  toEmail: string,
  subject: string,
  householdName: string,
  memberName: string,
  items: Array<FoodItem & { daysRemaining: number }>
): EmailTemplateParams {
  const itemNames = items.map(item => item.name);
  const expiryDetails = items.map(item => `${item.name}: ${item.expiryDate}`);
  const itemDetails = items.map(item => {
    const status =
      item.daysRemaining < 0
        ? `expired ${Math.abs(item.daysRemaining)} day(s) ago`
        : item.daysRemaining === 0
          ? 'expires today'
          : item.daysRemaining === 1
            ? 'expires tomorrow'
            : `expires in ${item.daysRemaining} days`;
    return `- ${item.name} (${item.quantity} ${item.unit}) — ${item.expiryDate}; ${status}`;
  });

  return {
    to_email: toEmail,
    item_name: itemNames.join(', '),
    expiry_date: expiryDetails.join('\n'),
    subject,
    message: [
      `FreshKeep expiry alert for ${householdName}.`,
      '',
      `Hi ${memberName}, these grocery items need attention:`,
      ...itemDetails
    ].join('\n')
  };
}

function buildTestAlertHtml(
  householdName: string,
  memberName: string,
  memberEmail: string,
  referenceDate: string,
  activeBatchesCount: number,
  expiringCount: number
): string {
  return `
    <div style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#065f46;padding:20px 24px;color:#ffffff;">
        <h1 style="margin:0;font-size:19px;">FreshKeep · ${escapeHtml(householdName)}</h1>
        <p style="margin:4px 0 0 0;font-size:13px;color:#a7f3d0;">Email Alert Connection Verified · ${escapeHtml(formatDate(referenceDate))}</p>
      </div>
      <div style="padding:24px;">
        <p style="font-size:14px;color:#334155;margin-top:0;">
          Hi ${escapeHtml(memberName)},
        </p>
        <p style="font-size:14px;color:#334155;line-height:1.5;">
          Your email address (<strong>${escapeHtml(memberEmail)}</strong>) is connected to receive FreshKeep grocery expiry alerts for <strong>${escapeHtml(householdName)}</strong>.
        </p>
        <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:12px 16px;margin:16px 0;font-size:13px;color:#166534;">
          <div><strong>Active pantry items:</strong> ${activeBatchesCount}</div>
          <div style="margin-top:4px;"><strong>Items currently nearing expiry / expired:</strong> ${expiringCount}</div>
        </div>
        <p style="font-size:12px;color:#64748b;margin-bottom:0;">
          You can adjust your lead time or pause alerts anytime in Household Profile or Email &amp; Notifications.
        </p>
      </div>
    </div>
  `;
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function runHouseholdNotificationsAndEmails(
  householdId: string,
  referenceDate?: string,
  options?: {
    forceManual?: boolean;
    forceOnDateChange?: boolean;
    actorUserId?: string;
    minWarningDays?: number;
  }
): Promise<{
  createdNotifications: NotificationRecord[];
  dispatchedEmails: EmailDispatchLog[];
  dispatchedSms: SmsDispatchLog[];
  emailSystemConfigured: boolean;
  smsSystemConfigured: boolean;
  pendingAlertsCount: number;
  summary: EmailRunSummary;
}> {
  const household = await ServerDB.findHouseholdById(householdId);
  if (!household) {
    return {
      createdNotifications: [],
      dispatchedEmails: [],
      dispatchedSms: [],
      emailSystemConfigured: false,
      smsSystemConfigured: Boolean(getTwilioConfig()),
      pendingAlertsCount: 0,
      summary: {
        activeMembersCount: 0,
        enabledMembersCount: 0,
        itemsDueCount: 0,
        emailsSentCount: 0,
        emailsQueuedNoSmtpCount: 0,
        emailsFailedCount: 0
      }
    };
  }

  const refDate = referenceDate || household.referenceDate || todayIsoDate();
  const inventory = await ServerDB.getInventory(householdId);
  const activeBatches = inventory.filter(i => i.status === 'active' && i.quantity > 0);

  const users = await ServerDB.getUsersByHousehold(householdId);
  const existingNotifications = await ServerDB.getNotifications(householdId);
  const existingDedupKeys = new Set(existingNotifications.map(n => n.dedupKey));

  // Build in-app notifications using max lead window across household users (min 1)
  const householdMaxWarning = Math.max(
    1,
    options?.minWarningDays || 1,
    ...users.map(u => Math.max(1, u.expiryWarningDays || 1))
  );
  const globalLowStock = users[0]?.lowStockThreshold ?? 1;
  const newlyCreated: NotificationRecord[] = [];

  for (const item of activeBatches) {
    const days = calculateDaysRemaining(item.expiryDate, refDate);
    const itemLowThreshold = item.lowStockThreshold ?? globalLowStock;

    if (days < 0) {
      const dedupKey = `expired_${item.id}_${item.expiryDate}`;
      if (!existingDedupKeys.has(dedupKey)) {
        newlyCreated.push({
          notificationId: `ntf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          userId: options?.actorUserId || household.adminUserId,
          householdId,
          inventoryId: item.id,
          itemName: item.name,
          message: `${item.name} (${item.quantity} ${item.unit}) expired ${Math.abs(days)} day(s) ago on ${item.expiryDate}.`,
          notificationType: 'expired',
          notificationDate: refDate,
          status: 'unread',
          dedupKey
        });
        existingDedupKeys.add(dedupKey);
      }
    } else if (days <= householdMaxWarning) {
      const dedupKey = `expiring_${item.id}_${item.expiryDate}_${refDate}`;
      if (!existingDedupKeys.has(dedupKey)) {
        newlyCreated.push({
          notificationId: `ntf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          userId: options?.actorUserId || household.adminUserId,
          householdId,
          inventoryId: item.id,
          itemName: item.name,
          message:
            days === 0
              ? `${item.name} (${item.quantity} ${item.unit}) expires TODAY!`
              : days === 1
              ? `${item.name} (${item.quantity} ${item.unit}) expires tomorrow (1 day left).`
              : `${item.name} (${item.quantity} ${item.unit}) expires in ${days} days.`,
          notificationType: 'expiring_soon',
          notificationDate: refDate,
          status: 'unread',
          dedupKey
        });
        existingDedupKeys.add(dedupKey);
      }
    }

    if (item.quantity <= itemLowThreshold) {
      const dedupKey = `lowstock_${item.id}_${item.quantity}`;
      if (!existingDedupKeys.has(dedupKey)) {
        newlyCreated.push({
          notificationId: `ntf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          userId: options?.actorUserId || household.adminUserId,
          householdId,
          inventoryId: item.id,
          itemName: item.name,
          message: `Low stock alert: ${item.name} is down to ${item.quantity} ${item.unit} (threshold: ${itemLowThreshold}).`,
          notificationType: 'low_stock',
          notificationDate: refDate,
          status: 'unread',
          dedupKey
        });
        existingDedupKeys.add(dedupKey);
      }
    }
  }

  if (newlyCreated.length > 0) {
    await ServerDB.insertNotificationsBulk(newlyCreated);
  }

  const targets = await resolveHouseholdMemberTargets(householdId);
  const enabledTargets = targets.filter(t => t.enabled);

  const itemsDueCount = activeBatches.filter(item => {
    const days = calculateDaysRemaining(item.expiryDate, refDate);
    return days <= householdMaxWarning;
  }).length;

  const transportInfo = createEmailSender();
  const dispatchedEmails: EmailDispatchLog[] = [];
  const pendingAlertItemIds = new Set<string>();

  for (const target of enabledTargets) {
    const effectiveWarningDays = options?.forceManual
      ? Math.max(target.expiryWarningDays, options.minWarningDays || 1)
      : target.expiryWarningDays;

    const memberItems = activeBatches
      .map(item => ({
        ...item,
        daysRemaining: calculateDaysRemaining(item.expiryDate, refDate)
      }))
      .filter(item => {
        if (item.daysRemaining < 0) return target.notifyOnExpired;
        if (item.daysRemaining === 0) return target.notifyOnDayOfExpiry;
        return item.daysRemaining <= effectiveWarningDays;
      })
      .sort((a, b) => a.daysRemaining - b.daysRemaining);

    if (memberItems.length === 0) continue;

    // Prevent duplicate automated emails per member + item + stage + date
    const pendingItems: Array<FoodItem & { daysRemaining: number; dedupId: string }> = [];
    for (const item of memberItems) {
      const stage =
        item.daysRemaining < 0
          ? 'expired'
          : item.daysRemaining === 0
          ? 'today'
          : `warn_${item.daysRemaining}`;
      const dedupId = `${householdId}:${target.userId}:${target.email}:${item.id}:${item.expiryDate}:${stage}:${refDate}`;
      if (options?.forceManual || options?.forceOnDateChange) {
        pendingItems.push({ ...item, dedupId });
      } else {
        const alreadySent = await ServerDB.hasEmailDedupKey(dedupId);
        if (!alreadySent) {
          pendingItems.push({ ...item, dedupId });
        }
      }
    }

    if (pendingItems.length === 0) continue;

    // If no backend email provider is configured, leave automated alerts pending without claiming them.
    if (!transportInfo && !options?.forceManual) {
      for (const item of pendingItems) {
        pendingAlertItemIds.add(item.id);
      }
      continue;
    }

    if (transportInfo) {
      const claimedItems: typeof pendingItems = [];
      for (const item of pendingItems) {
        const claimed = await ServerDB.claimEmailDedupKey({
          dedupId: item.dedupId,
          householdId,
          userId: target.userId,
          sentDate: refDate,
          status: 'pending',
          createdAt: new Date().toISOString()
        });
        if (claimed) claimedItems.push(item);
      }
      if (claimedItems.length === 0) continue;
      pendingItems.splice(0, pendingItems.length, ...claimedItems);
    }

    const subject = buildAlertSubject(household.name, pendingItems, Boolean(options?.forceManual));
    const html = buildAlertHtml(household.name, target.name, refDate, pendingItems);
    const templateParams = buildAlertTemplateParams(
      target.email,
      subject,
      household.name,
      target.name,
      pendingItems
    );
    const preview = pendingItems
      .map(i => `${i.name} (${i.daysRemaining < 0 ? 'expired' : i.daysRemaining === 0 ? 'today' : `${i.daysRemaining}d left`})`)
      .join(', ');

    let status: EmailDispatchLog['status'] = 'queued_no_smtp';
    let errorMessage: string | undefined;

    if (transportInfo) {
      try {
        await sendEmail(transportInfo, target.email, subject, html, templateParams);
        status = 'sent';
      } catch (err: any) {
        status = 'failed';
        errorMessage = handleEmailDeliveryError(err);
        try {
          await ServerDB.releaseEmailDedupKeys(pendingItems.map(item => item.dedupId));
        } catch (releaseError) {
          const releaseDetails = getMailErrorDetails(releaseError);
          console.error('[FreshKeep Email] Failed to release retry claims:', {
            code: releaseDetails.code || 'UNKNOWN'
          });
          errorMessage += ' The automatic retry lock could not be cleared; check the server logs.';
        }
      }
    } else {
      for (const item of pendingItems) {
        pendingAlertItemIds.add(item.id);
      }
      errorMessage = EMAIL_SETUP_HINT;
    }

    const emailLog: EmailDispatchLog = {
      id: `elog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      householdId,
      userId: target.userId,
      recipientEmail: target.email,
      recipientName: target.name,
      subject,
      itemCount: pendingItems.length,
      preview,
      status,
      errorMessage,
      sentAt: new Date().toISOString()
    };

    await ServerDB.insertEmailLog(emailLog);
    dispatchedEmails.push(emailLog);

    if (status === 'sent') {
      for (const item of pendingItems) {
        await ServerDB.recordEmailDedupKey({
          dedupId: item.dedupId,
          householdId,
          userId: target.userId,
          sentDate: refDate,
          status,
          createdAt: new Date().toISOString()
        });
      }
    }
  }

  const twilioConfig = getTwilioConfig();
  const dispatchedSms: SmsDispatchLog[] = [];
  let smsSkippedInvalidPhoneCount = 0;
  let smsQueuedNoProviderCount = 0;

  for (const target of targets) {
    if (!target.smsEnabled) continue;

    const effectiveWarningDays = options?.forceManual
      ? Math.max(target.expiryWarningDays, options.minWarningDays || 1)
      : target.expiryWarningDays;
    const smsItems = activeBatches
      .map(item => ({
        ...item,
        daysRemaining: calculateDaysRemaining(item.expiryDate, refDate)
      }))
      .filter(item => {
        if (item.daysRemaining < 0) return target.notifyOnExpired;
        if (item.daysRemaining === 0) return target.notifyOnDayOfExpiry;
        return item.daysRemaining <= effectiveWarningDays;
      })
      .sort((a, b) => a.daysRemaining - b.daysRemaining);

    if (smsItems.length === 0) continue;
    if (!PHONE_E164_REGEX.test(target.phoneNumber)) {
      smsSkippedInvalidPhoneCount += 1;
      continue;
    }
    if (!twilioConfig) {
      smsQueuedNoProviderCount += 1;
      continue;
    }

    const pendingItems: Array<FoodItem & { daysRemaining: number; dedupId: string }> = [];
    for (const item of smsItems) {
      const stage =
        item.daysRemaining < 0
          ? 'expired'
          : item.daysRemaining === 0
            ? 'today'
            : `warn_${item.daysRemaining}`;
      const dedupId = `sms:${householdId}:${target.userId}:${item.id}:${item.expiryDate}:${stage}:${refDate}`;
      if (options?.forceManual || options?.forceOnDateChange) {
        pendingItems.push({ ...item, dedupId });
      } else if (!(await ServerDB.hasSmsDedupKey(dedupId))) {
        pendingItems.push({ ...item, dedupId });
      }
    }
    if (pendingItems.length === 0) continue;

    const claimedItems: typeof pendingItems = [];
    for (const item of pendingItems) {
      const claimed = await ServerDB.claimSmsDedupKey({
        dedupId: item.dedupId,
        householdId,
        userId: target.userId,
        sentDate: refDate,
        status: 'pending',
        createdAt: new Date().toISOString()
      });
      if (claimed) claimedItems.push(item);
    }
    if (claimedItems.length === 0) continue;

    const itemPreview = claimedItems
      .slice(0, 4)
      .map(item => {
        const name = item.name.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40);
        const timing =
          item.daysRemaining < 0
            ? 'expired'
            : item.daysRemaining === 0
              ? 'today'
              : `${item.daysRemaining}d`;
        return `${name} (${timing})`;
      });
    const preview = `${itemPreview.join(', ')}${claimedItems.length > 4 ? `, +${claimedItems.length - 4} more` : ''}`;
    const message = `FreshKeep ${household.name.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80)} expiry alert: ${preview}.`;
    let status: SmsDispatchLog['status'] = 'accepted';
    let providerMessageId: string | undefined;
    let providerStatus: string | undefined;
    let errorMessage: string | undefined;

    try {
      const result = await sendTwilioSms(twilioConfig, target.phoneNumber, message);
      providerMessageId = result.messageId;
      providerStatus = result.providerStatus;
      for (const item of claimedItems) {
        await ServerDB.recordSmsDedupKey({
          dedupId: item.dedupId,
          householdId,
          userId: target.userId,
          sentDate: refDate,
          status: 'accepted',
          createdAt: new Date().toISOString()
        });
      }
    } catch (error) {
      status = 'failed';
      errorMessage = handleSmsDeliveryError(error);
      try {
        await ServerDB.releaseSmsDedupKeys(claimedItems.map(item => item.dedupId));
      } catch (releaseError) {
        const releaseDetails = getMailErrorDetails(releaseError);
        console.error('[FreshKeep SMS] Failed to release retry claims:', {
          code: releaseDetails.code || 'UNKNOWN'
        });
        errorMessage += ' The automatic retry lock could not be cleared; check the server logs.';
      }
    }

    const smsLog: SmsDispatchLog = {
      id: `slog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      householdId,
      userId: target.userId,
      recipientPhoneMasked: maskPhoneNumber(target.phoneNumber),
      recipientName: target.name,
      itemCount: claimedItems.length,
      preview,
      status,
      providerMessageId,
      providerStatus,
      errorMessage,
      sentAt: new Date().toISOString()
    };
    await ServerDB.insertSmsLog(smsLog);
    dispatchedSms.push(smsLog);
  }

  return {
    createdNotifications: newlyCreated,
    dispatchedEmails,
    dispatchedSms,
    emailSystemConfigured: Boolean(transportInfo),
    smsSystemConfigured: Boolean(twilioConfig),
    pendingAlertsCount: pendingAlertItemIds.size,
    summary: {
      activeMembersCount: targets.length,
      enabledMembersCount: enabledTargets.length,
      itemsDueCount,
      emailsSentCount: dispatchedEmails.filter(e => e.status === 'sent').length,
      emailsQueuedNoSmtpCount: dispatchedEmails.filter(e => e.status === 'queued_no_smtp').length,
      emailsFailedCount: dispatchedEmails.filter(e => e.status === 'failed').length,
      smsAcceptedCount: dispatchedSms.filter(s => s.status === 'accepted').length,
      smsFailedCount: dispatchedSms.filter(s => s.status === 'failed').length,
      smsQueuedNoProviderCount,
      smsSkippedInvalidPhoneCount
    }
  };
}

export async function sendTestEmailToHouseholdMembers(
  householdId: string,
  options: {
    actorUserId: string;
    referenceDate?: string;
  }
): Promise<{
  createdNotifications: NotificationRecord[];
  dispatchedEmails: EmailDispatchLog[];
  emailSystemConfigured: boolean;
  summary: EmailRunSummary;
}> {
  const household = await ServerDB.findHouseholdById(householdId);
  if (!household) {
    return {
      createdNotifications: [],
      dispatchedEmails: [],
      emailSystemConfigured: false,
      summary: {
        activeMembersCount: 0,
        enabledMembersCount: 0,
        itemsDueCount: 0,
        emailsSentCount: 0,
        emailsQueuedNoSmtpCount: 0,
        emailsFailedCount: 0
      }
    };
  }

  const refDate = options.referenceDate || household.referenceDate || todayIsoDate();
  const inventory = await ServerDB.getInventory(householdId);
  const activeBatches = inventory.filter(i => i.status === 'active' && i.quantity > 0);
  const expiringCount = activeBatches.filter(
    i => calculateDaysRemaining(i.expiryDate, refDate) <= 3
  ).length;

  const targets = await resolveHouseholdMemberTargets(householdId);
  const enabledTargets = targets.filter(t => t.enabled);

  const transportInfo = createEmailSender();
  const dispatchedEmails: EmailDispatchLog[] = [];

  for (const target of enabledTargets) {
    const subject = `[${household.name}] FreshKeep Email Alert Connection Verified`;
    const html = buildTestAlertHtml(
      household.name,
      target.name,
      target.email,
      refDate,
      activeBatches.length,
      expiringCount
    );
    const templateParams: EmailTemplateParams = {
      to_email: target.email,
      item_name: 'FreshKeep email connection test',
      expiry_date: 'Not applicable - this is a test message.',
      subject,
      message: [
        `This is a FreshKeep email connection test for ${household.name}.`,
        `Hi ${target.name}, this confirms that ${target.email} is configured to receive business packaged product expiry alerts.`,
        `Active packaged batches: ${activeBatches.length}.`,
        `Batches nearing expiry or expired: ${expiringCount}.`,
        `Reference date: ${refDate}.`
      ].join('\n')
    };

    let status: EmailDispatchLog['status'] = 'queued_no_smtp';
    let errorMessage: string | undefined;

    if (transportInfo) {
      try {
        await sendEmail(transportInfo, target.email, subject, html, templateParams);
        status = 'sent';
      } catch (err: any) {
        status = 'failed';
        errorMessage = handleEmailDeliveryError(err);
      }
    } else {
      errorMessage = EMAIL_SETUP_HINT;
    }

    const emailLog: EmailDispatchLog = {
      id: `elog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      householdId,
      userId: target.userId,
      recipientEmail: target.email,
      recipientName: target.name,
      subject,
      itemCount: activeBatches.length,
      preview: `Test alert verified for ${target.email} (${activeBatches.length} active pantry items)`,
      status,
      errorMessage,
      sentAt: new Date().toISOString()
    };

    await ServerDB.insertEmailLog(emailLog);
    dispatchedEmails.push(emailLog);
  }

  return {
    createdNotifications: [],
    dispatchedEmails,
    emailSystemConfigured: Boolean(transportInfo),
    summary: {
      activeMembersCount: targets.length,
      enabledMembersCount: enabledTargets.length,
      itemsDueCount: expiringCount,
      emailsSentCount: dispatchedEmails.filter(e => e.status === 'sent').length,
      emailsQueuedNoSmtpCount: dispatchedEmails.filter(e => e.status === 'queued_no_smtp').length,
      emailsFailedCount: dispatchedEmails.filter(e => e.status === 'failed').length
    }
  };
}

let schedulerInterval: NodeJS.Timeout | null = null;

export function startBackendEmailScheduler(): void {
  if (schedulerInterval) return;
  schedulerInterval = setInterval(async () => {
    try {
      const households = await ServerDB.getAllHouseholds();
      for (const h of households) {
        await runHouseholdNotificationsAndEmails(h.householdId, h.referenceDate || todayIsoDate());
      }
    } catch (err) {
      console.error('[FreshTrack Scheduler] Error during periodic check:', err);
    }
  }, 60000);
}
