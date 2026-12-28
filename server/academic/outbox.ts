import { db } from '../db';
import { GROUP_NAMES, type AutoNotificationMode } from '../../src/shared/academic';
import { commit, snapshot, type AcademicEvent } from './store';
import { autoNotificationMode, course, currentVersion, now, totalScore } from './domain';
import { pushConfiguredEvent } from './service';
import { sendQueuedNotificationBatch } from '../services/email';
import { invalidateUnreadCountsCache } from '../services/unread';
import { invalidateMyNotificationsCache } from '../services/myNotifications';

function formatDeadlineVn(at: string) {
  const d = new Date(at);
  if (!Number.isFinite(d.getTime())) return at;
  return `${d.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })} (GMT+7)`;
}

export async function deliverAcademicOutbox() {
  // The unique event id makes retries safe if the process stops between these statements.
  const inserted = await db.execute(`INSERT OR IGNORE INTO notifications(user_id,recipient_email,type,subject,body,status,created_at,academic_event_id,academic_class_id,academic_enrollment_id,academic_campaign_id,academic_audience_class_ids)
    SELECT (SELECT id FROM users WHERE lower(email)=lower(json_extract(o.data,'$.email'))),json_extract(o.data,'$.email'),json_extract(o.data,'$.type'),json_extract(o.data,'$.subject'),json_extract(o.data,'$.body'),CASE WHEN json_extract(o.data,'$.deliveryMode')='website_only' THEN 'website_only' ELSE 'queued' END,datetime('now','+7 hours'),o.id,json_extract(o.data,'$.classId'),json_extract(o.data,'$.enrollmentId'),json_extract(o.data,'$.campaignId'),json_extract(o.data,'$.audienceClassIds')
    FROM academic_outbox o WHERE delivered_at IS NULL
    AND EXISTS(SELECT 1 FROM academic_classes c WHERE c.id=json_extract(o.data,'$.classId') AND json_extract(c.data,'$.status')='active')
    RETURNING id,academic_event_id,status`);
  await db.execute(`UPDATE academic_outbox SET delivered_at=datetime('now'),notification_id=(SELECT id FROM notifications WHERE academic_event_id=academic_outbox.id)
    WHERE delivered_at IS NULL AND EXISTS(SELECT 1 FROM notifications WHERE academic_event_id=academic_outbox.id)`);
  if (inserted.rows.length) {
    invalidateUnreadCountsCache();
    invalidateMyNotificationsCache();
    const forced = new Set((await db.execute("SELECT id FROM academic_outbox WHERE json_extract(data,'$.forceImmediate')=1")).rows.map(r => String(r.id)));
    const ids = inserted.rows.filter(r => r.status === 'queued' && (process.env.EMAIL_SEND_IMMEDIATE === 'true' || forced.has(String(r.academic_event_id)))).map(r => Number(r.id));
    if (ids.length) await sendQueuedNotificationBatch({ notificationIds: ids, requestedLimit: ids.length, ignoreBatchSize: true });
  }
}
export async function queueAcademicReminders() {
  const s = await snapshot({ includeLegacy: false }); const events: AcademicEvent[] = [];
  const today = now().slice(0, 10);
  const near = (at: string) => at && Date.parse(at) > Date.now() && Date.parse(at) - Date.now() <= 72 * 60 * 60_000;
  type GradingDigest = {
    campaignId: string;
    groupName: string;
    semesterName: string;
    deadline: string;
    mode: Exclude<AutoNotificationMode, 'off'>;
    lecturerName: string;
    lecturerEmail: string;
    classIds: Set<string>;
    items: { studentId: string; name: string; classCode: string; roleLabel: string }[];
  };
  const gradingDigests = new Map<string, GradingDigest>();

  for (const c of s.classes.filter(c => c.status === 'active' && !c.legacy)) {
    const gradingMode = autoNotificationMode(c, 'gradingReminder');
    const subMode = autoNotificationMode(c, 'submissionReminder');
    const isNearSub = subMode !== 'off' && near(c.settings.submissionCloseAt);
    const isNearGrade = gradingMode !== 'off' && near(c.settings.gradingCloseAt);
    if (!isNearSub && !isNearGrade) continue;

    for (const e of s.enrollments.filter(e => e.classId === c.id && e.status !== 'withdrawn')) {
      if (isNearSub && (currentVersion(e).state !== 'submitted' || e.needsRevision)) {
        pushConfiguredEvent(
          events,
          c,
          e,
          'submissionReminder',
          'course_submission_reminder',
          `Nhắc nộp báo cáo ${c.code}`,
          `Bạn cần hoàn tất bộ bài nộp trước ${formatDeadlineVn(c.settings.submissionCloseAt)}.`,
          `${e.id}:${today}:submission-reminder`
        );
      }
      if (isNearGrade && totalScore(c, e) == null) {
        for (const a of e.assignments.filter(a => a.role === 'primary' || a.role === 'reviewer')) {
          const pair = e.evaluations[currentVersion(e).id] || {};
          if (course(c).group === 'project' ? pair[a.role === 'primary' ? 'advisor' : 'reviewer'] : e.internshipGrade) continue;
          const l = s.lecturers.find(l => l.id === a.lecturerId);
          if (!l?.email) continue;
          const digestKey = `${c.campaignId}:${l.id}`;
          let digest = gradingDigests.get(digestKey);
          if (!digest) {
            digest = {
              campaignId: c.campaignId,
              groupName: GROUP_NAMES[course(c).group],
              semesterName: s.semesters.find(x => x.id === c.semesterId)?.name || '',
              deadline: formatDeadlineVn(c.settings.gradingCloseAt),
              mode: gradingMode as Exclude<AutoNotificationMode, 'off'>,
              lecturerName: l.name,
              lecturerEmail: l.email,
              classIds: new Set(),
              items: [],
            };
            gradingDigests.set(digestKey, digest);
          }
          digest.classIds.add(c.id);
          digest.items.push({
            studentId: e.studentId,
            name: e.name,
            classCode: c.code,
            roleLabel: a.role === 'primary' ? 'GVHD' : 'GVNX',
          });
        }
      }
    }
  }

  for (const [digestKey, d] of gradingDigests) {
    const classIds = [...d.classIds];
    d.items.sort((a, b) => a.classCode.localeCompare(b.classCode) || a.studentId.localeCompare(b.studentId));
    const lines = d.items.map((item, idx) => `${idx + 1}. ${item.studentId} — ${item.name} (${item.classCode}) · ${item.roleLabel}`);
    events.push({
      id: `${digestKey}:${today}:grade-reminder`,
      email: d.lecturerEmail,
      userId: null,
      classId: classIds[0],
      campaignId: d.campaignId,
      audienceClassIds: classIds,
      type: 'course_grading_reminder',
      subject: `Nhắc hoàn thiện điểm ${d.groupName} (${d.items.length} sinh viên chưa nộp điểm)`,
      body: `Kính gửi ${d.lecturerName},\n\nTrong đợt ${d.groupName}${d.semesterName ? ` · ${d.semesterName}` : ''}, Thầy/Cô còn ${d.items.length} phần điểm chưa hoàn thiện trước hạn ${d.deadline}:\n${lines.join('\n')}\n\nThầy/Cô vui lòng đăng nhập hệ thống để hoàn tất chấm điểm trước thời hạn.`,
      deliveryMode: d.mode,
    });
  }

  if (events.length) await commit(s, 0, 'system.reminders', { events });
  await deliverAcademicOutbox();
  return { academicReminders: events.length };
}
