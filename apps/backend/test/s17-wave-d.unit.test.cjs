const { test } = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');
const { plainToInstance } = require('class-transformer');
const { validate } = require('class-validator');
const { StaffPermission } = require('@prisma/client');
const { staffPermissions, hasAction } = require('../dist/identity/permissions.js');
const { NotificationReplayDto } = require('../dist/notifications/notification.dto.js');
const { SubmitAttendanceDto, ReaffirmAttendanceDto } = require('../dist/attendance/attendance.dto.js');

test('Staff permission registry includes approved delegation and rejects unsupported grants', () => {
  const effective = new Set([
    'payment.correction.request',
    'client.manage',
    'catalog.read',
    'catalog.manage',
    'audit.read',
    'payment.record',
    'attendance.verify',
    'finance.read', 'installment.manage', 'payment.verify', 'payment.allocate', 'payment.authorize',
    'membership.activate', 'membership.manage', 'schedule.read', 'schedule.manage',
    'booking.read', 'booking.assist', 'booking.approve', 'booking.cancel.decide', 'attendance.read',
    'refund.request', 'refund.decide', 'refund.execute', 'refund.reconcile',
  ]);
  assert.deepEqual(new Set(staffPermissions.keys()), effective);

  const allEnumActions = Object.values(StaffPermission).map((v) =>
    v.toLowerCase().replaceAll('_', '.'),
  );
  const dormant = allEnumActions.filter((a) => !effective.has(a));
  assert.ok(dormant.length >= 8, `Expected dormant permissions to be filtered, found ${dormant.length}`);
  for (const action of dormant) {
    assert.equal(staffPermissions.has(action), false, `Dormant grant ${action} must be rejected`);
  }
  assert.equal(hasAction('STAFF', ['PAYMENT_RECORD'], 'payment.record'), true);
  assert.equal(hasAction('STAFF', ['PAYMENT_RECORD'], 'payment.verify'), false);
});

test('F-21: NotificationReplayDto trims whitespace and rejects blank reasons', async () => {
  const blank = plainToInstance(NotificationReplayDto, { reason: '    ' });
  const blankErrors = await validate(blank);
  assert.ok(blankErrors.length > 0, 'Whitespace-only replay reason must fail validation');

  const valid = plainToInstance(NotificationReplayDto, { reason: '  Retry after outage  ' });
  const validErrors = await validate(valid);
  assert.equal(validErrors.length, 0);
  assert.equal(valid.reason, 'Retry after outage');
});

test('F-14: Attendance DTOs allow ATTENDED/NO_SHOW on submit and ATTENDED/NO_SHOW/RETRACTED on reaffirm', async () => {
  const bookingId = '11111111-1111-4111-8111-111111111111';
  const reviewedReturnId = '22222222-2222-4222-8222-222222222222';
  for (const outcome of ['ATTENDED', 'NO_SHOW']) {
    const dto = plainToInstance(SubmitAttendanceDto, {
      expectedScheduleRevision: 1,
      entries: [{ bookingId, expectedRevision: 0, outcome }],
    });
    assert.equal((await validate(dto)).length, 0, `submit should accept ${outcome}`);
  }
  const submitRetracted = plainToInstance(SubmitAttendanceDto, {
    expectedScheduleRevision: 1,
    entries: [{ bookingId, expectedRevision: 0, outcome: 'RETRACTED' }],
  });
  assert.ok((await validate(submitRetracted)).length > 0, 'submit must reject RETRACTED');

  for (const outcome of ['ATTENDED', 'NO_SHOW', 'RETRACTED']) {
    const dto = plainToInstance(ReaffirmAttendanceDto, {
      expectedScheduleRevision: 1,
      expectedRevision: 1,
      reviewedReturnId,
      outcome,
    });
    assert.equal((await validate(dto)).length, 0, `reaffirm should accept ${outcome}`);
  }
  const invalidReaffirm = plainToInstance(ReaffirmAttendanceDto, {
    expectedScheduleRevision: 1,
    expectedRevision: 1,
    reviewedReturnId,
    outcome: 'LATE_CANCELLED',
  });
  assert.ok((await validate(invalidReaffirm)).length > 0, 'reaffirm must reject unsupported outcomes');
});
