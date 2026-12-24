import { beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createAcademicFixture } from './fixture';
import { db } from '../../server/db';
import { myNotifications, invalidateMyNotificationsCache } from '../../server/services/myNotifications';
import { unreadCounts, invalidateUnreadCountsCache } from '../../server/services/unread';
import { insertNotification } from '../../server/services/notifications';
import { createSemester, createClass, enrollmentAction, grade, updateQuotas } from '../../server/academic/service';
import { updateCampaign } from '../../server/academic/campaigns';
import { newEnrollment } from '../../server/academic/domain';
import { commit, snapshot, metadataSnapshot, enrollmentSnapshot } from '../../server/academic/store';
import type { AuthenticatedUser } from '../../server/types';

let client: Awaited<ReturnType<typeof createAcademicFixture>>;
const admin: AuthenticatedUser = { id: 1, email: 'admin@vnu.edu.vn', role: 'admin', name: 'Khoa' };
const lecturer: AuthenticatedUser = { id: 2, email: 'alpha@vnu.edu.vn', role: 'lecturer', name: 'TS. Alpha' };
const adminLecturer: AuthenticatedUser = { id: 2, email: 'alpha@vnu.edu.vn', role: 'admin', is_lecturer: true, name: 'TS. Alpha' };
const student: AuthenticatedUser = { id: 100, email: '24020001@vnu.edu.vn', role: 'student', name: 'Sinh viên', personal_email: 'sv@example.org' };

beforeEach(async () => {
  client = await createAcademicFixture();
  invalidateMyNotificationsCache();
  invalidateUnreadCountsCache();
  await db.executeMultiple(`
    CREATE TABLE system_notifications(id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT, subject TEXT, body TEXT, target_role TEXT, active INTEGER, created_by INTEGER, created_at TEXT);
    CREATE TABLE system_notification_reads(system_notification_id INTEGER, user_id INTEGER, read_at TEXT, PRIMARY KEY(system_notification_id, user_id));
    CREATE TABLE chat_messages(id INTEGER PRIMARY KEY, student_user_id INTEGER, lecturer_id INTEGER, sender_user_id INTEGER, read_at TEXT);
    CREATE TABLE chat_group_messages(id INTEGER PRIMARY KEY, lecturer_id INTEGER, sender_user_id INTEGER, created_at TEXT);
    CREATE TABLE chat_group_message_reads(message_id INTEGER, user_id INTEGER, PRIMARY KEY(message_id, user_id));
    CREATE INDEX idx_notifications_user_created ON notifications(user_id, created_at DESC);
    CREATE INDEX idx_notifications_unbound_recipient_created ON notifications(recipient_email COLLATE NOCASE, created_at DESC) WHERE user_id IS NULL;
    INSERT INTO users(id, email, name, role, student_id) VALUES(100, '24020001@vnu.edu.vn', 'Sinh viên', 'student', '24020001');
  `);
});

afterEach(() => {
  invalidateMyNotificationsCache();
  invalidateUnreadCountsCache();
  client.close();
});

test('myNotifications respects limit=15 while reporting full unread/total and matching unreadCounts', async () => {
  for (let i = 0; i < 20; i++) {
    await db.execute({
      sql: "INSERT INTO notifications(user_id, recipient_email, type, subject, body, status, created_at) VALUES(100, '24020001@vnu.edu.vn', 'notice', ?, 'body', 'website_only', ?)",
      args: [`Notice ${i}`, `2026-01-${String(i + 1).padStart(2, '0')} 10:00:00`],
    });
  }
  await db.execute("INSERT INTO notifications(recipient_email, type, subject, body, status, created_at) VALUES('SV@EXAMPLE.ORG', 'notice', 'Alias', 'body', 'website_only', '2026-02-01 10:00:00')");
  await db.execute("INSERT INTO notifications(user_id, recipient_email, type, subject, body, status, created_at) VALUES(100, '24020001@vnu.edu.vn', 'advisor_quota_exceeded', 'Hidden', 'body', 'website_only', '2026-02-02 10:00:00')");
  await db.execute("INSERT INTO notifications(user_id, recipient_email, type, subject, body, status, created_at) VALUES(100, '24020001@vnu.edu.vn', 'faq_question_created', 'Admin only', 'body', 'website_only', '2026-02-02 10:00:00')");
  await db.execute("INSERT INTO system_notifications(type, subject, body, target_role, active, created_by, created_at) VALUES('system_announcement', 'Sys All', 'body', 'all', 1, 1, '2026-02-03 10:00:00')");
  await db.execute("INSERT INTO system_notifications(type, subject, body, target_role, active, created_by, created_at) VALUES('system_announcement', 'Sys Admin', 'body', 'admin', 1, 1, '2026-02-04 10:00:00')");

  const compact = await myNotifications(student, 15);
  assert.equal(compact.rows.length, 15);
  assert.equal(compact.total, 22);
  assert.equal(compact.unread, 22);
  assert.equal(compact.rows[0].source, 'system');
  assert.equal(compact.rows[0].subject, 'Sys All');
  assert.equal(compact.rows[1].subject, 'Alias');

  const counts = await unreadCounts(student);
  assert.equal(counts.notifications, compact.unread);

  // Inserting a new notification invalidates both caches immediately
  await insertNotification({
    user_id: student.id,
    recipient_email: student.email,
    type: 'notice',
    subject: 'Fresh Notice',
    body: 'Hello',
    status: 'website_only',
  });
  const refreshed = await myNotifications(student, 15);
  assert.equal(refreshed.unread, 23);
  assert.equal(refreshed.total, 23);
  assert.equal((await unreadCounts(student)).notifications, 23);
});

test('myNotifications filters academic permissions, hides draft/revoked classes, and executes zero legacy queries', async () => {
  const semester = await createSemester(admin, 2026, '1');
  const activeClass = await createClass(admin, { semesterId: semester.id, courseCode: 'INT3132', section: '1' });
  const otherClass = await createClass(admin, { semesterId: semester.id, courseCode: 'INT3131', section: '1' });
  const draftSem = await createSemester(admin, 2027, '1');
  const draftClass = await createClass(admin, { semesterId: draftSem.id, courseCode: 'INT3132', section: '1' });

  let s = await snapshot();
  const activeEnroll = newEnrollment(activeClass, { studentId: '24020001', name: 'Sinh viên' });
  activeEnroll.assignments = [{ id: 'a1', lecturerId: 1, role: 'primary', assignedAt: new Date().toISOString() }];
  const draftEnroll = newEnrollment(draftClass, { studentId: '24020001', name: 'Sinh viên' });
  draftEnroll.assignments = [{ id: 'a2', lecturerId: 1, role: 'primary', assignedAt: new Date().toISOString() }];
  await commit(s, 1, 'admin.test.setup', {
    campaigns: [{ ...s.campaigns!.find(p => p.id === activeClass.campaignId)!, status: 'active' }],
    enrollments: [activeEnroll, draftEnroll],
  });

  // Insert visible, forbidden-class, and draft-class notifications for both student and adminLecturer
  await db.execute({
    sql: `INSERT INTO notifications(user_id, recipient_email, type, subject, body, status, created_at, academic_class_id, academic_enrollment_id, academic_campaign_id, academic_audience_class_ids)
          VALUES
            (100, ?, 'course_announcement', 'Active Class', 'body', 'website_only', '2026-03-01', ?, NULL, ?, ?),
            (100, ?, 'course_announcement', 'Other Class', 'body', 'website_only', '2026-03-02', ?, NULL, ?, ?),
            (2, ?, 'course_announcement', 'Admin Active', 'body', 'website_only', '2026-03-03', ?, NULL, ?, ?),
            (2, ?, 'course_announcement', 'Admin Draft', 'body', 'website_only', '2026-03-04', ?, NULL, ?, ?)`,
    args: [
      student.email, activeClass.id, activeClass.campaignId, JSON.stringify([activeClass.id]),
      student.email, otherClass.id, otherClass.campaignId, JSON.stringify([otherClass.id]),
      adminLecturer.email, activeClass.id, activeClass.campaignId, JSON.stringify([activeClass.id]),
      adminLecturer.email, draftClass.id, draftClass.campaignId, JSON.stringify([draftClass.id]),
    ],
  });

  // Spy on SQL statements during myNotifications for admin+lecturer
  const executedSql: string[] = [];
  const originalExecute = db.execute.bind(db);
  (db as any).execute = async (stmt: any) => {
    executedSql.push(typeof stmt === 'string' ? stmt : String(stmt.sql));
    return originalExecute(stmt);
  };
  try {
    const adminFeed = await myNotifications(adminLecturer, 15);
    assert.deepEqual(adminFeed.rows.map(r => r.subject), ['Admin Active']);
    assert.equal(adminFeed.unread, 1);
    // Must execute at most 2 queries (revision check + single feed query) and NEVER touch legacy report/grade/registration tables
    assert.ok(executedSql.length <= 2, `Expected <=2 SQL queries, got ${executedSql.length}`);
    for (const sql of executedSql) {
      assert.doesNotMatch(sql, /\b(registrations|final_internships|final_reports|grades)\b/i);
      assert.doesNotMatch(sql, /actor\.role='admin'\s+OR\s+actor\.role='student'/i);
    }

    // Second call hits RAM cache (only 1 lightweight revision check!)
    executedSql.length = 0;
    const cachedFeed = await myNotifications(adminLecturer, 15);
    assert.equal(cachedFeed.unread, 1);
    assert.equal(executedSql.length, 1);
    assert.match(executedSql[0], /SELECT revision FROM academic_meta/i);
  } finally {
    (db as any).execute = originalExecute;
  }

  // Student sees only activeClass notification; revoking enrollment immediately removes visibility
  assert.deepEqual((await myNotifications(student, 15)).rows.map(r => r.subject), ['Active Class']);
  s = await snapshot();
  await commit(s, 1, 'admin.test.revoke', { deletedEnrollmentIds: [activeEnroll.id] });
  assert.deepEqual((await myNotifications(student, 15)).rows, []);
});

test('scoped snapshots (metadataSnapshot, enrollmentSnapshot) and project writes avoid full scans and legacy hydration', async () => {
  const semester = await createSemester(admin, 2026, '1');
  const cls = await createClass(admin, { semesterId: semester.id, courseCode: 'INT3132', section: '1' });
  const s0 = await snapshot();
  const e1 = newEnrollment(cls, { studentId: '24020001', name: 'Sinh viên 1' });
  const e2 = newEnrollment(cls, { studentId: '24020002', name: 'Sinh viên 2' });
  e1.assignments = [{ id: 'a1', lecturerId: 1, role: 'primary', assignedAt: new Date().toISOString() }];
  await commit(s0, 1, 'admin.test.seed', {
    campaigns: [{ ...s0.campaigns!.find(p => p.id === cls.campaignId)!, status: 'active' }],
    enrollments: [e1, e2],
  });

  const executedSql: string[] = [];
  const originalExecute = db.execute.bind(db);
  (db as any).execute = async (stmt: any) => {
    executedSql.push(typeof stmt === 'string' ? stmt : String(stmt.sql));
    return originalExecute(stmt);
  };
  try {
    // 1. metadataSnapshot never reads academic_enrollments
    const meta = await metadataSnapshot();
    assert.equal(meta.enrollments.length, 0);
    assert.equal(executedSql.length, 1);
    assert.doesNotMatch(executedSql[0], /\bacademic_enrollments\b/i);

    // 2. enrollmentSnapshot reads ONLY the 1 target enrollment via WHERE id=?
    executedSql.length = 0;
    const single = await enrollmentSnapshot(e1.id);
    assert.equal(single.enrollments.length, 1);
    assert.equal(single.enrollments[0].id, e1.id);
    assert.equal(executedSql.length, 1);
    assert.match(executedSql[0], /FROM academic_enrollments WHERE id=\?/i);

    // 3. Topic edit, topic approve, grade, updateQuotas, updateCampaign never touch legacy tables or full enrollment scans
    executedSql.length = 0;
    const afterTopic = await enrollmentAction(lecturer, e1.id, { title: 'Đề tài tối ưu', expectedRevision: 1 }, 'topic');
    assert.equal(afterTopic.topic, 'Đề tài tối ưu');
    await grade(lecturer, e1.id, 'advisor', {
      score: 0,
      comment: 'Chưa nộp bài',
      submissionVersionId: afterTopic.versions[0].id,
      expectedRevision: afterTopic.revision,
    });
    await updateQuotas(admin, semester.id, [{ lecturerId: 1, maxReviews: 5 }]);
    const camp = (await metadataSnapshot()).campaigns!.find(p => p.id === cls.campaignId)!;
    await updateCampaign(admin, cls.campaignId, { expectedRevision: camp.revision, settings: { allowSubmitWithoutTopicApproval: true } });

    for (const sql of executedSql) {
      assert.doesNotMatch(sql, /\b(registrations|final_internships|final_reports|grades)\b/i);
      assert.doesNotMatch(sql, /SELECT 'enrollments',data FROM academic_enrollments(?:\s+UNION|\s*$)/i);
    }
  } finally {
    (db as any).execute = originalExecute;
  }
});
