import { GROUP_NAMES } from '../../src/shared/academic';
import { randomUUID, createHash } from 'node:crypto';
import { db } from '../db';
import type { AuthenticatedUser } from '../types';
import { getClass, normalized, now, requireAdmin, requireRead, text } from './domain';
import { commit, fail, metadataSnapshot, readPreview, savePreview, snapshot, type AcademicEvent, type Snapshot } from './store';
import { campaignClasses, requireCampaign } from './campaigns';
import { readCommunicationContext } from './reads';
import { invalidateUnreadCountsCache } from '../services/unread';
import { invalidateMyNotificationsCache } from '../services/myNotifications';
const legacyQuestionRevision = (q: any) => createHash('sha256').update(`${q.answer || ''}\n${q.answered_at || ''}`).digest().readUInt32BE(0);

function context(s: Snapshot, target: string, actor: AuthenticatedUser, writing = false) {
  const direct = s.campaigns?.find(p => p.id === target);
  if (!direct) requireRead(s, getClass(s, target), actor);
  const p = requireCampaign(s, direct?.id || getClass(s, target).campaignId, actor, writing);
  const classes = campaignClasses(s, p.id); return { p, classes, ids: JSON.stringify(classes.map(c => c.id)) };
}
export async function classQuestions(actor: AuthenticatedUser, target: string) {
  const { s } = await readCommunicationContext(actor, target); const { p, ids } = context(s, target, actor);
  const rows = (await db.execute({ sql: `SELECT q.id,q.question,q.answer,q.created_at,q.answered_at,q.user_id,q.revision,CASE WHEN ?='admin' THEN u.name ELSE NULL END asker_name
    FROM academic_questions q JOIN users u ON u.id=q.user_id WHERE q.class_id IN (SELECT value FROM json_each(?)) AND (q.answer IS NOT NULL OR q.user_id=? OR ?='admin') ORDER BY q.created_at DESC LIMIT 200`, args: [actor.role, ids, actor.id, actor.role] })).rows;
  if (p.legacy && (await db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='faq_questions'")).rows.length) {
    // Historical private questions keep their original audience after the UI move.
    const old = (await db.execute({ sql: "SELECT q.*,CASE WHEN ?='admin' THEN u.name ELSE NULL END asker_name FROM faq_questions q JOIN users u ON u.id=q.user_id WHERE q.user_id=? OR ?='admin' ORDER BY q.created_at DESC LIMIT 200", args: [actor.role, actor.id, actor.role] })).rows;
    rows.push(...old.map(q => ({ ...q, id: `legacy-${q.id}`, revision: legacyQuestionRevision(q) })));
  }
  return rows;
}
export async function askQuestion(actor: AuthenticatedUser, target: string, value: unknown) {
  const { s } = await readCommunicationContext(actor, target); const { p, classes } = context(s, target, actor, true);
  const question = text(value); if (!question || question.length > 2000) fail(422, 'INVALID_QUESTION', 'Câu hỏi cần từ 1 đến 2.000 ký tự.');
  if (!classes.length) fail(422, 'CLASS_REQUIRED', 'Nhóm chưa có lớp học phần.');
  const id = randomUUID(); const result = await db.execute({ sql: `INSERT INTO academic_questions(id,class_id,campaign_id,user_id,question,created_at) SELECT ?,?,?,?,?,? WHERE (SELECT revision FROM academic_meta WHERE id=1)=?`, args: [id, classes[0].id, p.id, actor.id, question, now(), s.revision] });
  if (!result.rowsAffected) fail(409, 'STALE_CONTEXT', 'Nhóm môn đã thay đổi, vui lòng tải lại.'); return { id };
}
export async function answerQuestion(actor: AuthenticatedUser, target: string, id: string, input: any) {
  requireAdmin(actor); const { s } = await readCommunicationContext(actor, target); const { p, ids } = context(s, target, actor, true);
  const answer = text(input.answer); if (!answer || answer.length > 10000 || !Number.isInteger(input.expectedRevision)) fail(422, 'INVALID_ANSWER', 'Câu trả lời không hợp lệ.');
  const legacy = /^legacy-(\d+)$/.exec(id);
  if (legacy) {
    if (!p.legacy) fail(403, 'CAMPAIGN_ACCESS_DENIED', 'Câu hỏi cũ không thuộc nhóm môn này.');
    const q = (await db.execute({ sql: 'SELECT * FROM faq_questions WHERE id=?', args: [Number(legacy[1])] })).rows[0];
    if (!q || legacyQuestionRevision(q) !== input.expectedRevision) fail(409, 'STALE_QUESTION', 'Câu hỏi đã thay đổi.');
    const changed = await db.execute({ sql: "UPDATE faq_questions SET answer=?,status='answered',answered_by=?,answered_at=datetime('now') WHERE id=? AND COALESCE(answer,'')=? AND COALESCE(answered_at,'')=? AND (SELECT revision FROM academic_meta WHERE id=1)=?", args: [answer, actor.id, Number(legacy[1]), q.answer || '', q.answered_at || '', s.revision] });
    if (!changed.rowsAffected) fail(409, 'STALE_QUESTION', 'Câu hỏi đã thay đổi.'); return { answered: true };
  }
  const result = await db.execute({ sql: `UPDATE academic_questions SET answer=?,answered_at=?,revision=revision+1 WHERE id=? AND class_id IN (SELECT value FROM json_each(?)) AND revision=? AND (SELECT revision FROM academic_meta WHERE id=1)=?`, args: [answer, now(), id, ids, input.expectedRevision, s.revision] });
  if (!result.rowsAffected) fail(409, 'STALE_QUESTION', 'Câu hỏi/nhóm môn đã thay đổi, vui lòng tải lại.'); return { answered: true };
}
function announcementScope(s: Snapshot, actor: AuthenticatedUser, target: string, filter: { classId?: string; courseCode?: string }, writing: boolean) {
  requireAdmin(actor);
  const { p, classes } = context(s, target, actor, writing);
  const allowedIds = s.campaigns?.some(item => item.id === target)
    ? classes.filter(c => (!filter.classId || c.id === filter.classId) && (!filter.courseCode || c.courseCode === filter.courseCode)).map(c => c.id)
    : [target];
  if (filter.classId && !classes.some(c => c.id === filter.classId) || filter.courseCode && !classes.some(c => c.courseCode === filter.courseCode)) {
    fail(422, 'INVALID_CAMPAIGN_FILTER', 'Lớp/học phần không thuộc nhóm môn.');
  }
  const allowedSet = new Set(allowedIds);
  const enrollments = s.enrollments.filter(e => allowedSet.has(e.classId) && e.status !== 'withdrawn');
  const classCodeById = new Map(classes.map(c => [c.id, c.code]));
  return { p, classes, allowedIds, enrollments, classCodeById };
}
export async function announcementRecipients(actor: AuthenticatedUser, target: string, query: { classId?: string; courseCode?: string } = {}) {
  const s = await snapshot({ includeLegacy: !target.endsWith(':project') });
  const { enrollments, classCodeById } = announcementScope(s, actor, target, query, false);
  const lecturerById = new Map(s.lecturers.map(l => [l.id, l]));
  const lecturerMap = new Map<string, { email: string; name: string; role: 'lecturer'; workUnit: string; roles: Set<string>; count: number }>();
  const studentMap = new Map<string, { email: string; name: string; studentId: string; role: 'student'; classCodes: Set<string> }>();
  const roleLabel = (role: string) => role === 'primary' ? 'GVHD' : role === 'co' ? 'Đồng HD' : 'GVNX';

  for (const e of enrollments) {
    const studentKey = normalized(e.email);
    if (studentKey) {
      let st = studentMap.get(studentKey);
      if (!st) {
        st = { email: e.email, name: e.name, studentId: e.studentId, role: 'student', classCodes: new Set() };
        studentMap.set(studentKey, st);
      }
      const code = classCodeById.get(e.classId);
      if (code) st.classCodes.add(code);
    }
    const seenLecturerInRow = new Set<string>();
    for (const a of e.assignments) {
      const l = lecturerById.get(a.lecturerId);
      if (!l?.email) continue;
      const key = normalized(l.email);
      let entry = lecturerMap.get(key);
      if (!entry) {
        entry = { email: l.email, name: l.name, role: 'lecturer', workUnit: l.work_unit || '', roles: new Set(), count: 0 };
        lecturerMap.set(key, entry);
      }
      entry.roles.add(roleLabel(a.role));
      if (!seenLecturerInRow.has(key)) {
        seenLecturerInRow.add(key);
        entry.count++;
      }
    }
  }

  return {
    lecturers: [...lecturerMap.values()]
      .map(l => ({ email: l.email, name: l.name, role: l.role, workUnit: l.workUnit, roles: [...l.roles], count: l.count }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi')),
    students: [...studentMap.values()]
      .map(st => ({ email: st.email, name: st.name, studentId: st.studentId, role: st.role, classCodes: [...st.classCodes].sort() }))
      .sort((a, b) => a.studentId.localeCompare(b.studentId)),
  };
}
function announcementPlan(s: Snapshot, actor: AuthenticatedUser, target: string, input: any) {
  const { p, allowedIds, enrollments } = announcementScope(s, actor, target, { classId: input.classId, courseCode: input.courseCode }, true);
  const subject = text(input.subject), body = text(input.body);
  if (!subject || subject.length > 300 || !body || body.length > 10000 || !['website_only', 'website_and_email'].includes(input.deliveryMode)) fail(422, 'INVALID_ANNOUNCEMENT', 'Cần tiêu đề, nội dung và phương thức gửi hợp lệ.');
  const audience = input.audience === undefined ? (input.includeLecturers ? 'all' : 'students') : String(input.audience);
  if (!['students', 'lecturers', 'all', 'custom'].includes(audience)) fail(422, 'INVALID_AUDIENCE', 'Đối tượng nhận thông báo không hợp lệ.');

  const lecturerEmailById = new Map(s.lecturers.map(l => [l.id, l.email]));
  const events: AcademicEvent[] = []; const seen = new Set<string>(); const operation = randomUUID();
  const semesterName = s.semesters.find(x => x.id === p.semesterId)?.name;
  const pushEvent = (email: string, classId: string) => {
    const key = normalized(email);
    if (!key || seen.has(key)) return;
    seen.add(key);
    events.push({
      id: `${operation}:${email}`,
      email,
      userId: null,
      classId,
      campaignId: p.id,
      audienceClassIds: allowedIds,
      type: 'course_announcement',
      subject: `[${GROUP_NAMES[p.group]}] ${subject}`,
      body: `${semesterName}\n\n${body}`,
      deliveryMode: input.deliveryMode,
      forceImmediate: input.deliveryMode === 'website_and_email',
    });
  };

  if (audience === 'custom') {
    const requested = Array.isArray(input.recipientEmails) ? input.recipientEmails.map((v: unknown) => text(v)).filter(Boolean) : [];
    if (!requested.length) fail(422, 'RECIPIENTS_REQUIRED', 'Cần chọn ít nhất một sinh viên hoặc giảng viên nhận thông báo.');
    const eligible = new Map<string, { email: string; classId: string }>();
    for (const e of enrollments) {
      const sKey = normalized(e.email);
      if (sKey && !eligible.has(sKey)) eligible.set(sKey, { email: e.email, classId: e.classId });
      for (const a of e.assignments) {
        const lEmail = lecturerEmailById.get(a.lecturerId);
        const lKey = normalized(lEmail);
        if (lEmail && lKey && !eligible.has(lKey)) eligible.set(lKey, { email: lEmail, classId: e.classId });
      }
    }
    for (const rawEmail of requested) {
      const match = eligible.get(normalized(rawEmail));
      if (!match) fail(422, 'INVALID_RECIPIENT', `Người nhận ${rawEmail} không thuộc phạm vi nhóm môn đang chọn.`);
      pushEvent(match.email, match.classId);
    }
    return events;
  }

  for (const e of enrollments) {
    const emails = [
      ...(audience === 'students' || audience === 'all' ? [e.email] : []),
      ...(audience === 'lecturers' || audience === 'all' ? e.assignments.map(a => lecturerEmailById.get(a.lecturerId)).filter(Boolean) as string[] : []),
    ];
    for (const email of emails) pushEvent(email, e.classId);
  }
  return events;
}
export async function announce(actor: AuthenticatedUser, target: string, input: any) {
  const s = await snapshot({ includeLegacy: !target.endsWith(':project') }); const events = announcementPlan(s, actor, target, input);
  await commit(s, actor.id, 'admin.campaign.announce', { events }); return { created: events.length };
}
export async function announcementPreview(actor: AuthenticatedUser, target: string, input: any) {
  const s = await snapshot({ includeLegacy: !target.endsWith(':project') }); const events = announcementPlan(s, actor, target, input);
  const preview = await savePreview(actor.id, 'campaign-announcement', s, { target, input, events });
  const lecturerByEmail = new Map(s.lecturers.map(l => [normalized(l.email), l]));
  const enrollmentByEmail = new Map<string, typeof s.enrollments[number]>();
  for (const e of s.enrollments) {
    const k = normalized(e.email);
    if (!enrollmentByEmail.has(k)) enrollmentByEmail.set(k, e);
  }
  return { ...preview, subject: text(input.subject), body: text(input.body), deliveryMode: input.deliveryMode, recipients: events.map(event => {
    const k = normalized(event.email);
    const lecturer = lecturerByEmail.get(k);
    const enrollment = enrollmentByEmail.get(k);
    return { email: event.email, name: lecturer?.name || enrollment?.name || event.email, role: lecturer ? 'lecturer' : 'student' };
  }) };
}
export async function applyAnnouncementPreview(actor: AuthenticatedUser, id: string) {
  requireAdmin(actor); const p = await readPreview(actor.id, id, 'campaign-announcement'); if (p.result) return p.result;
  const target = String(p.payload.target || '');
  const s = await snapshot({ includeLegacy: !target.endsWith(':project') }); if (s.revision !== p.revision) fail(409, 'STALE_PREVIEW', 'Danh sách người nhận hoặc nhóm môn đã thay đổi; cần xem trước lại.');
  // Legacy assignments can change in their original tables without incrementing the native revision.
  const current = announcementPlan(s, actor, p.payload.target, p.payload.input);
  const audience = (events: AcademicEvent[]) => JSON.stringify(events.map(e => e.email).sort());
  if (audience(current) !== audience(p.payload.events)) fail(409, 'STALE_PREVIEW', 'Người nhận đã thay đổi; cần xem trước lại.');
  const result = { created: p.payload.events.length };
  await commit(s, actor.id, 'admin.campaign.announce', { events: p.payload.events, previewId: id, previewResult: result }); return result;
}
export async function campaignNotifications(
  actor: AuthenticatedUser,
  target: string,
  query: { page?: unknown; limit?: unknown; status?: unknown; type?: unknown; q?: unknown } = {}
) {
  requireAdmin(actor);
  const s = await metadataSnapshot();
  const { p, classes } = context(s, target, actor, false);
  const classIds = classes.map(c => c.id);
  const classJson = JSON.stringify(classIds);
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const offset = (page - 1) * limit;
  const status = text(query.status);
  const type = text(query.type);
  const q = text(query.q);

  const scopeSql = p.legacy
    ? `(n.academic_campaign_id = ? OR n.academic_class_id IN (SELECT value FROM json_each(?)) OR n.academic_class_id IS NULL)`
    : `(n.academic_campaign_id = ? OR n.academic_class_id IN (SELECT value FROM json_each(?)))`;
  const scopeArgs: any[] = [p.id, classJson];

  const conditions = [scopeSql];
  const args: any[] = [...scopeArgs];
  if (status && ['queued', 'sent', 'website_only', 'failed'].includes(status)) {
    conditions.push('n.status = ?');
    args.push(status);
  }
  if (type) {
    conditions.push('n.type = ?');
    args.push(type);
  }
  if (q) {
    conditions.push('(n.recipient_email LIKE ? OR n.subject LIKE ? OR n.body LIKE ? OR COALESCE(u.name,\'\') LIKE ? OR COALESCE(u.student_id,\'\') LIKE ?)');
    const like = `%${q}%`;
    args.push(like, like, like, like, like);
  }
  const whereSql = conditions.join(' AND ');

  const [countsRes, totalRes, itemsRes] = await Promise.all([
    db.execute({
      sql: `SELECT n.status, COUNT(*) as count FROM notifications n WHERE ${scopeSql} GROUP BY n.status`,
      args: scopeArgs,
    }),
    db.execute({
      sql: `SELECT COUNT(*) as count FROM notifications n LEFT JOIN users u ON u.id = n.user_id WHERE ${whereSql}`,
      args,
    }),
    db.execute({
      sql: `SELECT n.id, n.user_id, n.recipient_email, n.type, n.subject, n.body, n.status, n.error, n.created_at, n.sent_at, n.read_at,
                   n.academic_class_id, n.academic_campaign_id, u.name as user_name, u.student_id
            FROM notifications n
            LEFT JOIN users u ON u.id = n.user_id
            WHERE ${whereSql}
            ORDER BY n.created_at DESC, n.id DESC
            LIMIT ? OFFSET ?`,
      args: [...args, limit, offset],
    }),
  ]);

  const counts = { total: 0, queued: 0, sent: 0, website_only: 0, failed: 0 };
  for (const row of countsRes.rows as any[]) {
    const st = String(row.status || '');
    const c = Number(row.count || 0);
    counts.total += c;
    if (st === 'queued' || st === 'sent' || st === 'website_only' || st === 'failed') counts[st] = c;
  }

  const lecturerByEmail = new Map(s.lecturers.map(l => [normalized(l.email), l.name]));
  const total = Number((totalRes.rows[0] as any)?.count || 0);
  const items = (itemsRes.rows as any[]).map(r => ({
    ...r,
    recipient_name: r.user_name || lecturerByEmail.get(normalized(r.recipient_email)) || '',
  }));

  return {
    items,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    counts,
  };
}
export async function deleteCampaignNotifications(
  actor: AuthenticatedUser,
  target: string,
  input: { ids?: unknown; status?: unknown } = {}
) {
  requireAdmin(actor);
  const s = await metadataSnapshot();
  const { p, classes } = context(s, target, actor, false);
  const classJson = JSON.stringify(classes.map(c => c.id));
  const scopeSql = p.legacy
    ? `(academic_campaign_id = ? OR academic_class_id IN (SELECT value FROM json_each(?)) OR academic_class_id IS NULL)`
    : `(academic_campaign_id = ? OR academic_class_id IN (SELECT value FROM json_each(?)))`;
  const rawIds = Array.isArray(input.ids) ? input.ids : [];
  const ids = rawIds.map(v => Number(v)).filter(n => Number.isInteger(n) && n > 0);
  const status = text(input.status);
  let deleted = 0;
  if (ids.length) {
    const res = await db.execute({
      sql: `DELETE FROM notifications WHERE id IN (SELECT value FROM json_each(?)) AND ${scopeSql}`,
      args: [JSON.stringify(ids), p.id, classJson],
    });
    deleted = Number(res.rowsAffected || 0);
  } else if (status && ['queued', 'sent', 'website_only', 'failed'].includes(status)) {
    const res = await db.execute({
      sql: `DELETE FROM notifications WHERE status = ? AND ${scopeSql}`,
      args: [status, p.id, classJson],
    });
    deleted = Number(res.rowsAffected || 0);
  } else {
    fail(422, 'INVALID_DELETE', 'Cần chọn thông báo hoặc trạng thái cần xóa.');
  }
  if (deleted > 0) {
    invalidateUnreadCountsCache();
    invalidateMyNotificationsCache();
  }
  return { deleted };
}
