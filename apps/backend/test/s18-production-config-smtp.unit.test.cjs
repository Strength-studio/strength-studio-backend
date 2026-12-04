const { smtpText } = require('./smtp-message.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');

const {
  loadConfig,
  assertConfigSafeForRuntime,
  isAttendanceEnabled,
  isNotificationDispatchEnabled,
  isSmtpEmailEnabled,
  isDeliveryWorkerEnabled,
} = require('../dist/platform/config.js');
const {
  SmtpEmailTransport,
  extractEnvelopeAddress,
  formatRfc5322Message,
} = require('../dist/platform/smtp-email.js');

const BASE_PROD_ENV = {
  APP_ENV: 'production',
  DATABASE_URL: 'postgresql://studio:pass@postgres:5432/strength_studio?connection_limit=4',
  AUTH_SIGNING_KEY: 'a'.repeat(64),
  ONBOARDING_DELIVERY_KEY: 'b'.repeat(64),
  DASHBOARD_ORIGIN: 'https://studio.example.com',
  TRUSTED_PROXIES: '172.29.0.10/32,172.29.0.20/32',
};

function startMockSmtpServer(options = {}) {
  const received = [];
  const server = net.createServer((socket) => {
    socket.setEncoding('utf8');
    let buffer = '';
    let inData = false;
    let current = { from: null, to: [], auth: null, data: '' };

    socket.write('220 mock-smtp.local ESMTP Ready\r\n');

    socket.on('data', (chunk) => {
      buffer += chunk;
      while (true) {
        if (inData) {
          const endIdx = buffer.indexOf('\r\n.\r\n');
          if (endIdx === -1) break;
          current.data = buffer.slice(0, endIdx);
          buffer = buffer.slice(endIdx + 5);
          inData = false;
          received.push(current);
          current = { from: null, to: [], auth: null, data: '' };
          socket.write('250 2.0.0 OK queued\r\n');
          continue;
        }
        const lineEnd = buffer.indexOf('\r\n');
        if (lineEnd === -1) break;
        const line = buffer.slice(0, lineEnd);
        buffer = buffer.slice(lineEnd + 2);
        const upper = line.toUpperCase();

        if (upper.startsWith('EHLO ')) {
          const caps = ['250-mock-smtp.local'];
          if (options.advertiseStarttls) caps.push('250-STARTTLS');
          if (options.advertiseAuth !== false) caps.push('250-AUTH PLAIN LOGIN');
          caps.push('250 SIZE 10485760');
          socket.write(caps.join('\r\n') + '\r\n');
        } else if (upper.startsWith('AUTH PLAIN ')) {
          current.auth = Buffer.from(line.slice(11).trim(), 'base64').toString('utf8');
          if (options.rejectAuth) {
            socket.write('535 5.7.8 Authentication credentials invalid\r\n');
          } else {
            socket.write('235 2.7.0 Authentication successful\r\n');
          }
        } else if (upper.startsWith('MAIL FROM:')) {
          current.from = line.slice(10).trim();
          socket.write('250 2.1.0 OK\r\n');
        } else if (upper.startsWith('RCPT TO:')) {
          current.to.push(line.slice(8).trim());
          socket.write('250 2.1.5 OK\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
        } else {
          socket.write('500 Unrecognized command\r\n');
        }
      }
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        port: addr.port,
        received,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

test('S18: production defaults remain fail-closed until explicitly opted in', () => {
  const cfg = loadConfig({ ...BASE_PROD_ENV });
  assert.equal(cfg.appEnv, 'production');
  assert.equal(isAttendanceEnabled(cfg), false);
  assert.equal(isNotificationDispatchEnabled(cfg), false);
  assert.equal(isSmtpEmailEnabled(cfg), false);
  assert.equal(isDeliveryWorkerEnabled(cfg), false);
  assert.equal(cfg.production?.deploymentAuthorized, false);
  assert.equal(cfg.production?.backupVerifiedAt, undefined);
});

test('S18: production enables attendance, notifications, worker, and SMTP when validly configured', () => {
  const cfg = loadConfig({
    ...BASE_PROD_ENV,
    PRODUCTION_ATTENDANCE_ENABLED: 'true',
    PRODUCTION_NOTIFICATIONS_ENABLED: 'true',
    PRODUCTION_WORKERS_ENABLED: 'true',
    PRODUCTION_WORKER_INTERVAL_MS: '2500',
    PRODUCTION_WORKER_BATCH_SIZE: '20',
    PRODUCTION_WORKER_CONCURRENCY: '2',
    PRODUCTION_BACKUP_VERIFIED_AT: '2026-12-04T09:30:00Z',
    PRODUCTION_DEPLOYMENT_AUTHORIZED: 'true',
    EMAIL_TRANSPORT: 'smtp',
    SMTP_HOST: 'smtp.mailprovider.example',
    SMTP_PORT: '587',
    SMTP_SECURE: 'false',
    SMTP_USER: 'mailer@studio.example.com',
    SMTP_PASS: 'super-secret-smtp-password',
    EMAIL_FROM: 'Strength Studio <no-reply@studio.example.com>',
  });

  assert.equal(isAttendanceEnabled(cfg), true);
  assert.equal(isNotificationDispatchEnabled(cfg), true);
  assert.equal(isSmtpEmailEnabled(cfg), true);
  assert.equal(isDeliveryWorkerEnabled(cfg), true);
  assert.equal(cfg.production?.smtp?.host, 'smtp.mailprovider.example');
  assert.equal(cfg.production?.smtp?.port, 587);
  assert.equal(cfg.production?.smtp?.heloDomain, 'studio.example.com');
  assert.equal(cfg.production?.backupVerifiedAt, '2026-12-04T09:30:00.000Z');
  assert.equal(cfg.production?.deploymentAuthorized, true);
});

test('S18: production config rejects unsafe SMTP and cross-environment flags', () => {
  assert.throws(
    () =>
      loadConfig({
        ...BASE_PROD_ENV,
        EMAIL_TRANSPORT: 'smtp',
        SMTP_HOST: 'smtp.remote.example',
        SMTP_ALLOW_INSECURE_LOCAL: 'true',
        EMAIL_FROM: 'no-reply@studio.example.com',
      }),
    /SMTP_ALLOW_INSECURE_LOCAL is only permitted for loopback/,
  );

  assert.throws(
    () =>
      loadConfig({
        ...BASE_PROD_ENV,
        EMAIL_TRANSPORT: 'smtp',
        SMTP_HOST: 'smtp.remote.example',
        EMAIL_FROM: 'no-reply@studio.example.com',
      }),
    /SMTP_USER and SMTP_PASS are required/,
  );

  assert.throws(
    () =>
      loadConfig({
        ...BASE_PROD_ENV,
        EMAIL_TRANSPORT: 'smtp',
        SMTP_HOST: '127.0.0.1',
        SMTP_ALLOW_INSECURE_LOCAL: 'true',
        EMAIL_FROM: 'bad\r\nBcc: attacker@evil.example',
      }),
    /EMAIL_FROM must be a valid email address/,
  );

  assert.throws(
    () =>
      loadConfig({
        ...BASE_PROD_ENV,
        APP_ENV: 'staging',
        PRODUCTION_ATTENDANCE_ENABLED: 'true',
      }),
    /PRODUCTION_ATTENDANCE_ENABLED is only allowed when APP_ENV=production/,
  );

  assert.throws(
    () =>
      loadConfig({
        ...BASE_PROD_ENV,
        APP_ENV: 'staging',
        EMAIL_TRANSPORT: 'smtp',
      }),
    /EMAIL_TRANSPORT=smtp is only allowed when APP_ENV=production/,
  );

  const stagingCfg = loadConfig({
    ...BASE_PROD_ENV,
    APP_ENV: 'staging',
  });
  stagingCfg.production = {
    attendanceEnabled: true,
    notificationsEnabled: false,
    worker: { enabled: false, intervalMs: 5000, batchSize: 25, concurrency: 2 },
    deploymentAuthorized: false,
  };
  assert.throws(
    () => assertConfigSafeForRuntime(stagingCfg),
    /Production workflow switches require APP_ENV=production/,
  );
});

test('S18: SmtpEmailTransport delivers over loopback SMTP with AUTH PLAIN, safe MIME body/link encoding, and redacted logs', async () => {
  const mock = await startMockSmtpServer();
  const capturedLogs = [];
  const origWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk, ...rest) => {
    capturedLogs.push(String(chunk));
    return origWrite(chunk, ...rest);
  };

  try {
    const cfg = loadConfig({
      ...BASE_PROD_ENV,
      EMAIL_TRANSPORT: 'smtp',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(mock.port),
      SMTP_SECURE: 'false',
      SMTP_ALLOW_INSECURE_LOCAL: 'true',
      SMTP_USER: 'smtp-user',
      SMTP_PASS: 'smtp-secret-token-999',
      EMAIL_FROM: 'Strength Studio <no-reply@studio.example.com>',
    });

    const transport = new SmtpEmailTransport(cfg);
    await transport.transport('ONBOARDING_VERIFICATION').send({
      to: 'member@client.example',
      subject: 'Verify your account',
      text: 'Hello!\n.Dot-prefixed line',
      url: 'https://studio.example.com/verify-email#token=VERY_SECRET_TOKEN_XYZ',
    });

    assert.equal(mock.received.length, 1);
    assert.equal(mock.received[0].from, '<no-reply@studio.example.com>');
    assert.deepEqual(mock.received[0].to, ['<member@client.example>']);
    assert.equal(mock.received[0].auth, '\u0000smtp-user\u0000smtp-secret-token-999');
    assert.match(mock.received[0].data, /Subject: Verify your account/);
    assert.match(smtpText(mock.received[0].data), /https:\/\/studio\.example\.com\/verify-email#token=VERY_SECRET_TOKEN_XYZ/);
    assert.match(smtpText(mock.received[0].data), /\n\.Dot-prefixed line\n/);

    const joinedLogs = capturedLogs.join('');
    assert.match(joinedLogs, /"event":"smtp_email_sent"/);
    assert.match(joinedLogs, /"recipientDomain":"client.example"/);
    assert.doesNotMatch(joinedLogs, /VERY_SECRET_TOKEN_XYZ/);
    assert.doesNotMatch(joinedLogs, /smtp-secret-token-999/);
  } finally {
    process.stdout.write = origWrite;
    await mock.close();
  }
});

test('S18: SmtpEmailTransport fails closed when STARTTLS is required but not advertised, and blocks CRLF injection', async () => {
  const mock = await startMockSmtpServer({ advertiseStarttls: false });
  try {
    const cfg = loadConfig({
      ...BASE_PROD_ENV,
      EMAIL_TRANSPORT: 'smtp',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(mock.port),
      SMTP_SECURE: 'false',
      SMTP_ALLOW_INSECURE_LOCAL: 'false',
      SMTP_USER: 'smtp-user',
      SMTP_PASS: 'smtp-pass',
      EMAIL_FROM: 'no-reply@studio.example.com',
      SMTP_LOG_EVENTS: 'false',
    });

    const transport = new SmtpEmailTransport(cfg);
    await assert.rejects(
      () =>
        transport.notificationTransport().send({
          deduplicationKey: '00000000-0000-4000-8000-000000000001',
          to: 'member@client.example',
          subject: 'Booking confirmed',
          text: 'Your booking is confirmed.',
        }),
      /SMTP_STARTTLS_REQUIRED/,
    );

    assert.throws(
      () => extractEnvelopeAddress('victim@example.com\r\nRCPT TO:<evil@example.com>'),
      /SMTP_INVALID_ADDRESS/,
    );
    assert.throws(
      () =>
        formatRfc5322Message({
          from: 'no-reply@studio.example.com',
          to: 'member@client.example',
          subject: 'Hello\r\nBcc: spy@evil.example',
          text: 'Body',
          messageId: 'id@studio.example.com',
          date: new Date(),
        }),
      /SMTP_INVALID_SUBJECT/,
    );

    const arabicMsg = formatRfc5322Message({
      from: 'no-reply@studio.example.com',
      to: 'member@client.example',
      subject: 'تم تحديث العضوية',
      text: 'مرحباً',
      messageId: 'ar-id@studio.example.com',
      date: new Date(),
    });
    assert.match(arabicMsg, /Subject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=/);
  } finally {
    await mock.close();
  }
});

test('S18 SMTP whole-message deadline bounds a trickling peer below the outbox lease', async () => {
  const sockets = new Set(), timers = new Set();
  const server = net.createServer(socket => {
    sockets.add(socket);socket.on('error',()=>{});socket.write('220 deadline fixture\r\n');
    socket.on('data',()=>{
      if(timers.size)return;
      const timer=setInterval(()=>socket.write('250-still waiting\r\n'),40);timers.add(timer);
      socket.on('close',()=>{clearInterval(timer);timers.delete(timer);sockets.delete(socket);});
    });
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try {
    const cfg=loadConfig({...BASE_PROD_ENV,EMAIL_TRANSPORT:'smtp',SMTP_HOST:'127.0.0.1',SMTP_PORT:String(server.address().port),SMTP_ALLOW_INSECURE_LOCAL:'true',SMTP_TIMEOUT_MS:'1000',EMAIL_FROM:'mail@studio.example.com',SMTP_LOG_EVENTS:'false'});
    const start=Date.now();await assert.rejects(()=>new SmtpEmailTransport(cfg).notificationTransport().send({deduplicationKey:'deadline-test',to:'member@client.example',subject:'Notice',text:'Synthetic'}));
    assert(Date.now()-start<2500,'Trickle must not renew an SMTP job beyond its fixed deadline');
  }finally{for(const t of timers)clearInterval(t);for(const s of sockets)s.destroy();await new Promise(r=>server.close(r));}
});
