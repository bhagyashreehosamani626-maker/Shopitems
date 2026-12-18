import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = mkdtempSync(path.join(tmpdir(), 'freshkeep-notification-test-'));
process.env.NODE_ENV = 'test';
process.env.FRESHKEEP_DATA_DIR = dataDir;
delete process.env.MONGODB_URI;

const { initDatabase, ServerDB } = await import('../server/db.ts');
const {
  getEmailSystemStatus,
  runHouseholdNotificationsAndEmails,
  sendTestEmailToHouseholdMembers
} = await import('../server/emailService.ts');
await initDatabase();

after(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

async function seedHousehold(
  suffix: string,
  preferences: { emailEnabled?: boolean; smsEnabled?: boolean; phoneNumber?: string }
): Promise<string> {
  const householdId = `test-household-${suffix}`;
  const userId = `test-user-${suffix}`;
  const date = '2026-02-01';
  await ServerDB.insertHousehold({
    householdId,
    name: 'Test Household',
    inviteCode: `FRESH-${suffix.toUpperCase().padEnd(6, '0').slice(0, 6)}`,
    adminUserId: userId,
    maxMembers: 5,
    currency: 'INR',
    referenceDate: date,
    createdAt: `${date}T00:00:00.000Z`
  });
  await ServerDB.insertUser({
    userId,
    householdId,
    name: `Member ${suffix}`,
    email: `${suffix}@example.test`,
    notificationEmail: `${suffix}@example.test`,
    phoneNumber: preferences.phoneNumber,
    smsNotificationsEnabled: preferences.smsEnabled === true,
    passwordHash: 'test-hash',
    relation: 'Household Admin',
    memberRole: 'household_admin',
    emailNotificationsEnabled: preferences.emailEnabled !== false,
    expiryWarningDays: 1,
    lowStockThreshold: 1,
    notifyOnDayOfExpiry: true,
    notifyOnExpired: true,
    browserNotificationsEnabled: false,
    avatar: '',
    createdAt: `${date}T00:00:00.000Z`,
    updatedAt: `${date}T00:00:00.000Z`
  });
  await ServerDB.upsertInventoryItem({
    id: `item-${suffix}`,
    userId,
    householdId,
    name: 'Test milk',
    category: 'Dairy',
    quantity: 1,
    unit: 'carton',
    purchaseDate: date,
    expiryDate: '2026-02-02',
    expirySource: 'manufacturer',
    price: 1,
    storageLocation: 'Refrigerator',
    status: 'active'
  });
  return householdId;
}

function providerResponse(body: object, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

test('EmailJS sends template-ready expiry alerts and test messages to enabled household recipients', async () => {
  const originalFetch = globalThis.fetch;
  const envKeys = [
    'EMAILJS_SERVICE_ID',
    'EMAILJS_TEMPLATE_ID',
    'EMAILJS_PUBLIC_KEY',
    'EMAILJS_PRIVATE_KEY'
  ] as const;
  const originalEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  const emailJsRequests: Array<Record<string, unknown>> = [];
  let emailJsStatus = 200;

  process.env.EMAILJS_SERVICE_ID = 'mock-service-id';
  process.env.EMAILJS_TEMPLATE_ID = 'mock-template-id';
  process.env.EMAILJS_PUBLIC_KEY = 'mock-public-key';
  process.env.EMAILJS_PRIVATE_KEY = 'mock-private-key';
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), 'https://api.emailjs.com/api/v1.0/email/send');
    assert.equal(init?.method, 'POST');
    emailJsRequests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return new Response(emailJsStatus === 200 ? 'OK' : 'Unauthorized', {
      status: emailJsStatus
    });
  };

  try {
    assert.deepEqual(getEmailSystemStatus(), {
      configured: true,
      provider: 'emailjs',
      senderEmailMasked: null
    });

    const householdId = await seedHousehold('emailjs', { emailEnabled: true });
    await ServerDB.insertUser({
      userId: 'test-user-emailjs-second',
      householdId,
      name: 'Second Member',
      email: 'emailjs-second@example.test',
      notificationEmail: 'emailjs-second@example.test',
      smsNotificationsEnabled: false,
      passwordHash: 'test-hash',
      relation: 'Household Member',
      memberRole: 'member',
      emailNotificationsEnabled: true,
      expiryWarningDays: 1,
      lowStockThreshold: 1,
      notifyOnDayOfExpiry: true,
      notifyOnExpired: true,
      browserNotificationsEnabled: false,
      avatar: '',
      createdAt: '2026-02-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z'
    });

    const expiryResult = await runHouseholdNotificationsAndEmails(householdId, '2026-02-01');
    assert.equal(expiryResult.summary.emailsSentCount, 2);
    assert.deepEqual(
      emailJsRequests.slice(0, 2).map(request => {
        const params = request.template_params as Record<string, string>;
        return params.to_email;
      }),
      ['emailjs@example.test', 'emailjs-second@example.test']
    );

    const alertParams = emailJsRequests[0]?.template_params as Record<string, string>;
    assert.equal(emailJsRequests[0]?.service_id, 'mock-service-id');
    assert.equal(emailJsRequests[0]?.template_id, 'mock-template-id');
    assert.equal(emailJsRequests[0]?.user_id, 'mock-public-key');
    assert.equal(emailJsRequests[0]?.accessToken, 'mock-private-key');
    assert.equal(alertParams.item_name, 'Test milk');
    assert.match(alertParams.expiry_date, /2026-02-02/);
    assert.match(alertParams.message, /Test milk/);
    assert.match(alertParams.message, /expires tomorrow/);
    assert.doesNotMatch(JSON.stringify(expiryResult.dispatchedEmails), /mock-private-key/);

    const testResult = await sendTestEmailToHouseholdMembers(householdId, {
      actorUserId: 'test-user-emailjs',
      referenceDate: '2026-02-01'
    });
    assert.equal(testResult.summary.emailsSentCount, 2);
    const testParams = emailJsRequests[2]?.template_params as Record<string, string>;
    assert.equal(testParams.to_email, 'emailjs@example.test');
    assert.equal(testParams.item_name, 'FreshKeep email connection test');
    assert.match(testParams.message, /confirms/);

    emailJsStatus = 401;
    const rejectedHousehold = await seedHousehold('emailjs-rejected', { emailEnabled: true });
    const rejectedResult = await runHouseholdNotificationsAndEmails(rejectedHousehold, '2026-02-01');
    assert.equal(rejectedResult.summary.emailsSentCount, 0);
    assert.equal(rejectedResult.summary.emailsFailedCount, 1);
    assert.match(rejectedResult.dispatchedEmails[0]?.errorMessage || '', /EMAILJS_AUTH/);
    assert.doesNotMatch(rejectedResult.dispatchedEmails[0]?.errorMessage || '', /mock-private-key/);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of envKeys) {
      const value = originalEnv[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('Resend and Twilio use mocked HTTPS responses and preserve safe retry deduplication', async () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = {
    emailJsServiceId: process.env.EMAILJS_SERVICE_ID,
    emailJsTemplateId: process.env.EMAILJS_TEMPLATE_ID,
    emailJsPublicKey: process.env.EMAILJS_PUBLIC_KEY,
    emailJsPrivateKey: process.env.EMAILJS_PRIVATE_KEY,
    resendKey: process.env.RESEND_API_KEY,
    resendFrom: process.env.RESEND_FROM_EMAIL,
    twilioSid: process.env.TWILIO_ACCOUNT_SID,
    twilioToken: process.env.TWILIO_AUTH_TOKEN,
    twilioPhone: process.env.TWILIO_PHONE_NUMBER
  };
  let resendCalls = 0;
  const twilioBodies: string[] = [];

  delete process.env.EMAILJS_SERVICE_ID;
  delete process.env.EMAILJS_TEMPLATE_ID;
  delete process.env.EMAILJS_PUBLIC_KEY;
  delete process.env.EMAILJS_PRIVATE_KEY;
  process.env.RESEND_API_KEY = 'mock-resend-key';
  process.env.RESEND_FROM_EMAIL = 'alerts@example.test';
  process.env.TWILIO_ACCOUNT_SID = 'AC00000000000000000000000000000000';
  process.env.TWILIO_AUTH_TOKEN = 'mock-twilio-token';
  process.env.TWILIO_PHONE_NUMBER = '+15555550123';
  globalThis.fetch = async input => {
    const url = String(input);
    if (url === 'https://api.resend.com/emails') {
      resendCalls += 1;
      return resendCalls === 1
        ? providerResponse({ id: 'mock-email-id' })
        : providerResponse({ message: 'Unauthorized' }, 401);
    }
    if (url.includes('api.twilio.com/2010-04-01/Accounts/')) {
      twilioBodies.push(url);
      return twilioBodies.length === 1
        ? providerResponse({ code: 20003, message: 'Unauthorized' }, 401)
        : providerResponse({ sid: 'SMmock-message-id', status: 'queued' }, 201);
    }
    throw new Error('Unexpected provider URL in mocked test.');
  };

  try {
    const emailHousehold = await seedHousehold('resendok', { emailEnabled: true });
    const emailResult = await sendTestEmailToHouseholdMembers(emailHousehold, {
      actorUserId: 'test-user-resendok',
      referenceDate: '2026-02-01'
    });
    assert.equal(emailResult.summary.emailsSentCount, 1);
    assert.equal(emailResult.dispatchedEmails[0]?.status, 'sent');

    const rejectedEmailHousehold = await seedHousehold('resendfail', { emailEnabled: true });
    const rejectedEmailResult = await runHouseholdNotificationsAndEmails(
      rejectedEmailHousehold,
      '2026-02-01'
    );
    assert.equal(rejectedEmailResult.summary.emailsFailedCount, 1);
    assert.match(rejectedEmailResult.dispatchedEmails[0]?.errorMessage || '', /RESEND_AUTH/);
    assert.doesNotMatch(rejectedEmailResult.dispatchedEmails[0]?.errorMessage || '', /mock-resend-key/);

    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_FROM_EMAIL;
    const smsHousehold = await seedHousehold('smsretry', {
      emailEnabled: false,
      smsEnabled: true,
      phoneNumber: '+15555550124'
    });
    const failedSmsResult = await runHouseholdNotificationsAndEmails(smsHousehold, '2026-02-01');
    assert.equal(failedSmsResult.summary.smsFailedCount, 1);
    assert.match(failedSmsResult.dispatchedSms[0]?.errorMessage || '', /TWILIO_AUTH/);
    assert.doesNotMatch(failedSmsResult.dispatchedSms[0]?.errorMessage || '', /mock-twilio-token/);

    const acceptedSmsResult = await runHouseholdNotificationsAndEmails(smsHousehold, '2026-02-01');
    assert.equal(acceptedSmsResult.summary.smsAcceptedCount, 1);
    assert.equal(acceptedSmsResult.dispatchedSms[0]?.status, 'accepted');
    assert.equal(acceptedSmsResult.dispatchedSms[0]?.providerStatus, 'queued');
    assert.equal(acceptedSmsResult.dispatchedSms[0]?.recipientPhoneMasked, '+*********24');

    const duplicateSmsResult = await runHouseholdNotificationsAndEmails(smsHousehold, '2026-02-01');
    assert.equal(duplicateSmsResult.dispatchedSms.length, 0);
    assert.equal(twilioBodies.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries({
      EMAILJS_SERVICE_ID: originalEnv.emailJsServiceId,
      EMAILJS_TEMPLATE_ID: originalEnv.emailJsTemplateId,
      EMAILJS_PUBLIC_KEY: originalEnv.emailJsPublicKey,
      EMAILJS_PRIVATE_KEY: originalEnv.emailJsPrivateKey,
      RESEND_API_KEY: originalEnv.resendKey,
      RESEND_FROM_EMAIL: originalEnv.resendFrom,
      TWILIO_ACCOUNT_SID: originalEnv.twilioSid,
      TWILIO_AUTH_TOKEN: originalEnv.twilioToken,
      TWILIO_PHONE_NUMBER: originalEnv.twilioPhone
    })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
