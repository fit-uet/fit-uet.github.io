import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Client } from '@libsql/client';
import { createAcademicFixture } from './fixture';
import { db } from '../../server/db';
import type { AuthenticatedUser } from '../../server/types';
import { createClass, createSemester, enrollmentAction, grade } from '../../server/academic/service';
import { updateCampaign } from '../../server/academic/campaigns';
import { newEnrollment } from '../../server/academic/domain';
import { commit, snapshot } from '../../server/academic/store';
import { deliverAcademicOutbox, queueAcademicReminders } from '../../server/academic/outbox';
import { submitBundle } from '../../server/academic/submissions';
import { announcementPreview, announcementRecipients, applyAnnouncementPreview, campaignNotifications, deleteCampaignNotifications } from '../../server/academic/communications';

const admin: AuthenticatedUser = { id: 1, email: 'admin@vnu.edu.vn', name: 'Khoa', role: 'admin' };
const alpha: AuthenticatedUser = { id: 2, email: 'alpha@vnu.edu.vn', name: 'TS. Alpha', role: 'lecturer' };
const beta: AuthenticatedUser = { id: 3, email: 'beta@vnu.edu.vn', name: 'TS. Beta', role: 'lecturer' };

let client: Client, directory: string, previousCwd: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'auto-notifs-'));
  previousCwd = process.cwd();
  process.chdir(directory);
  client = await createAcademicFixture();
});

afterEach(async () => {
  client.close();
  process.chdir(previousCwd);
  await rm(directory, { recursive: true, force: true });
});

async function setupProjectCampaign() {
  await createSemester(admin, 2026, '1');
  const c1 = await createClass(admin, { semesterId: '2026-2027-1', courseCode: 'INT3131', section: '1' });
  const c2 = await createClass(admin, { semesterId: '2026-2027-1', courseCode: 'INT3132', section: '1' });
  let s = await snapshot();
  const camp = s.campaigns!.find(p => p.id === c1.campaignId)!;
  const soon = new Date(Date.now() + 24 * 60 * 60_000).toISOString();
  await updateCampaign(admin, camp.id, {
    expectedRevision: camp.revision,
    status: 'active',
    settings: { gradingCloseAt: soon, submissionCloseAt: soon },
  });
  s = await snapshot();
  const e1 = newEnrollment(c1, { studentId: '24020001', name: 'SV Một' });
  const e2 = newEnrollment(c2, { studentId: '24020002', name: 'SV Hai' });
  e1.topic = 'Đề tài 1';
  e1.topicReview = { status: 'approved', version: 1, updatedAt: new Date().toISOString(), source: 'advisor', approvedById: 2, approvedByLecturerId: 1, approvedByName: 'TS. Alpha', approvedAssignmentId: 'a1', approvedAt: new Date().toISOString() };
  e1.assignments = [
    { id: 'a1', lecturerId: 1, role: 'primary', assignedAt: new Date().toISOString() },
    { id: 'r1', lecturerId: 2, role: 'reviewer', assignedAt: new Date().toISOString() },
  ];
  e2.assignments = [
    { id: 'a2', lecturerId: 1, role: 'primary', assignedAt: new Date().toISOString() },
    { id: 'r2', lecturerId: 2, role: 'reviewer', assignedAt: new Date().toISOString() },
  ];
  await commit(s, 1, 'test.seed', {
    enrollments: [e1, e2],
    users: [
      { studentId: e1.studentId, name: e1.name, email: e1.email, dob: '', className: '' },
      { studentId: e2.studentId, name: e2.name, email: e2.email, dob: '', className: '' },
    ],
  });
  const sv1: AuthenticatedUser = {
    id: Number((await db.execute({ sql: 'SELECT id FROM users WHERE email=?', args: [e1.email] })).rows[0].id),
    email: e1.email,
    name: e1.name,
    role: 'student',
  };
  return { campaignId: camp.id, c1, c2, e1, e2, sv1 };
}

test('gradingReminder defaults to off, consolidates 1 digest per lecturer when enabled, and cleans up queued emails when turned off or web-only', async () => {
  const { campaignId } = await setupProjectCampaign();

  // Default gradingReminder is off -> 0 grading reminders queued even within 72h of deadline
  await queueAcademicReminders();
  let gradeRows = (await db.execute("SELECT * FROM notifications WHERE type='course_grading_reminder'")).rows as any[];
  assert.equal(gradeRows.length, 0);

  // Enable gradingReminder as website_and_email -> 1 consolidated reminder per lecturer (Alpha + Beta = 2 rows total, NOT 4!)
  let s = await snapshot();
  let camp = s.campaigns!.find(p => p.id === campaignId)!;
  await updateCampaign(admin, camp.id, {
    expectedRevision: camp.revision,
    settings: { autoNotifications: { gradingReminder: 'website_and_email' } },
  });
  await queueAcademicReminders();
  gradeRows = (await db.execute("SELECT recipient_email, status, subject, body FROM notifications WHERE type='course_grading_reminder' ORDER BY recipient_email")).rows as any[];
  assert.equal(gradeRows.length, 2);
  assert.equal(gradeRows[0].recipient_email, 'alpha@vnu.edu.vn');
  assert.equal(gradeRows[0].status, 'queued');
  assert.match(String(gradeRows[0].subject), /2 sinh viên/);
  assert.match(String(gradeRows[0].body), /24020001/);
  assert.match(String(gradeRows[0].body), /24020002/);
  assert.equal(gradeRows[1].recipient_email, 'beta@vnu.edu.vn');
  assert.equal(gradeRows[1].status, 'queued');

  // Switching to website_only converts queued rows immediately
  s = await snapshot();
  camp = s.campaigns!.find(p => p.id === campaignId)!;
  const webRes: any = await updateCampaign(admin, camp.id, {
    expectedRevision: camp.revision,
    settings: { autoNotifications: { gradingReminder: 'website_only' } },
  });
  assert.equal(webRes.queuedCleanup?.convertedToWebOnly, 2);
  gradeRows = (await db.execute("SELECT status FROM notifications WHERE type='course_grading_reminder'")).rows as any[];
  assert.deepEqual(gradeRows.map(r => r.status), ['website_only', 'website_only']);

  // Put rows back to queued and switch to off -> deletes queued rows immediately
  await db.execute("UPDATE notifications SET status='queued' WHERE type='course_grading_reminder'");
  s = await snapshot();
  camp = s.campaigns!.find(p => p.id === campaignId)!;
  const offRes: any = await updateCampaign(admin, camp.id, {
    expectedRevision: camp.revision,
    settings: { autoNotifications: { gradingReminder: 'off' } },
  });
  assert.equal(offRes.queuedCleanup?.deleted, 2);
  assert.equal(Number((await db.execute("SELECT count(*) n FROM notifications WHERE type='course_grading_reminder'")).rows[0].n), 0);
});

test('event-driven auto-notifications honor off, website_only, and website_and_email modes and sync notifyOnCompletion', async () => {
  const { campaignId, e1, sv1 } = await setupProjectCampaign();

  // Set submissionReceived=off, submissionReview=website_only, evaluationComplete=website_only
  let s = await snapshot();
  let camp = s.campaigns!.find(p => p.id === campaignId)!;
  const updated = await updateCampaign(admin, camp.id, {
    expectedRevision: camp.revision,
    settings: {
      autoNotifications: {
        submissionReceived: 'off',
        submissionReview: 'website_only',
        evaluationComplete: 'website_only',
      },
    },
  });
  assert.equal(updated.settings.notifyOnCompletion, true);

  // Student submits -> submissionReceived is off, so 0 rows created
  let fresh = (await snapshot()).enrollments.find(e => e.id === e1.id)!;
  await submitBundle(
    sv1,
    e1.id,
    { expectedRevision: fresh.revision, slidesUrl: 'https://docs.google.com/presentation/d/slide1/edit', demoUrl: 'https://drive.google.com/file/d/demo1/view' },
    { name: 'report.pdf', mime: 'application/pdf', bytes: Buffer.from('%PDF-1.4\n%%EOF') }
  );
  await deliverAcademicOutbox();
  assert.equal(Number((await db.execute("SELECT count(*) n FROM notifications WHERE type='course_submission_received'")).rows[0].n), 0);

  // Advisor requests review -> submissionReview is website_only
  fresh = (await snapshot()).enrollments.find(e => e.id === e1.id)!;
  await enrollmentAction(alpha, e1.id, { expectedRevision: fresh.revision, needsRevision: true, comment: 'Sửa hình 1' }, 'review');
  await deliverAcademicOutbox();
  const revRows = (await db.execute("SELECT status FROM notifications WHERE type='submission_review'")).rows as any[];
  assert.equal(revRows.length, 1);
  assert.equal(revRows[0].status, 'website_only');

  // Both lecturers grade -> evaluationComplete is website_only
  fresh = (await snapshot()).enrollments.find(e => e.id === e1.id)!;
  const versionId = fresh.versions[fresh.versions.length - 1].id;
  await grade(alpha, e1.id, 'advisor', { expectedRevision: fresh.revision, submissionVersionId: versionId, score: 9, comment: 'Tốt' });
  fresh = (await snapshot()).enrollments.find(e => e.id === e1.id)!;
  await grade(beta, e1.id, 'reviewer', { expectedRevision: fresh.revision, submissionVersionId: versionId, score: 8.5, comment: 'Khá tốt' });
  await deliverAcademicOutbox();
  const evalRows = (await db.execute("SELECT status FROM notifications WHERE type='course_evaluation_complete'")).rows as any[];
  assert.equal(evalRows.length, 1);
  assert.equal(evalRows[0].status, 'website_only');

  // Turning evaluationComplete off syncs notifyOnCompletion to false
  s = await snapshot();
  camp = s.campaigns!.find(p => p.id === campaignId)!;
  const offEval = await updateCampaign(admin, camp.id, {
    expectedRevision: camp.revision,
    settings: { autoNotifications: { evaluationComplete: 'off' } },
  });
  assert.equal(offEval.settings.notifyOnCompletion, false);
});

test('announcements support lecturers-only and single/custom individual recipients within campaign scope', async () => {
  const { campaignId } = await setupProjectCampaign();

  const pool = await announcementRecipients(admin, campaignId);
  assert.deepEqual(pool.lecturers.map(l => l.email).sort(), ['alpha@vnu.edu.vn', 'beta@vnu.edu.vn']);
  assert.deepEqual(pool.students.map(st => st.studentId), ['24020001', '24020002']);

  // Lecturers-only audience excludes students
  const lecPreview = await announcementPreview(admin, campaignId, {
    subject: 'Nhắc riêng giảng viên',
    body: 'Kính gửi các thầy cô.',
    deliveryMode: 'website_only',
    audience: 'lecturers',
  });
  assert.deepEqual(lecPreview.recipients.map(r => r.email).sort(), ['alpha@vnu.edu.vn', 'beta@vnu.edu.vn']);
  assert.ok(lecPreview.recipients.every(r => r.role === 'lecturer'));

  // Custom individual recipient (1 lecturer + 1 student)
  const customPreview = await announcementPreview(admin, campaignId, {
    subject: 'Nhắc cá nhân',
    body: 'Nội dung gửi riêng.',
    deliveryMode: 'website_only',
    audience: 'custom',
    recipientEmails: ['alpha@vnu.edu.vn'],
  });
  assert.equal(customPreview.recipients.length, 1);
  assert.equal(customPreview.recipients[0].email, 'alpha@vnu.edu.vn');
  const applied = await applyAnnouncementPreview(admin, customPreview.id);
  assert.equal(applied.created, 1);
  await deliverAcademicOutbox();
  const rows = (await db.execute("SELECT recipient_email, status FROM notifications WHERE type='course_announcement'")).rows as any[];
  assert.equal(rows.length, 1);
  assert.equal(rows[0].recipient_email, 'alpha@vnu.edu.vn');
  assert.equal(rows[0].status, 'website_only');

  // Empty custom recipients or out-of-scope email are rejected
  await assert.rejects(
    announcementPreview(admin, campaignId, { subject: 'A', body: 'B', deliveryMode: 'website_only', audience: 'custom', recipientEmails: [] }),
    (err: any) => err.code === 'RECIPIENTS_REQUIRED'
  );
  await assert.rejects(
    announcementPreview(admin, campaignId, { subject: 'A', body: 'B', deliveryMode: 'website_only', audience: 'custom', recipientEmails: ['stranger@vnu.edu.vn'] }),
    (err: any) => err.code === 'INVALID_RECIPIENT'
  );

  // Campaign notifications listing returns scoped rows with counts & supports deletion
  const listed = await campaignNotifications(admin, campaignId, { q: 'Nhắc cá nhân' });
  assert.equal(listed.total, 1);
  assert.equal(listed.counts.website_only, 1);
  assert.equal(listed.items[0].recipient_email, 'alpha@vnu.edu.vn');
  assert.equal(listed.items[0].recipient_name, 'TS. Alpha');

  const del = await deleteCampaignNotifications(admin, campaignId, { ids: [listed.items[0].id] });
  assert.equal(del.deleted, 1);
  const afterDel = await campaignNotifications(admin, campaignId);
  assert.equal(afterDel.total, 0);
});
