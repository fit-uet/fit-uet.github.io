import { randomUUID } from 'node:crypto';
import {
  COURSE_CATALOG, DEFAULT_AUTO_NOTIFICATIONS, EMPTY_CLASS_SETTINGS, TERM_NAMES, campaignKey,
  type AcademicClass, type AcademicSemester, type AutoNotificationKey, type AutoNotificationMode,
  type AutoNotificationSettings, type ClassSettings, type CourseEnrollment,
  type CourseEvaluation, type LecturerInfo, type SubmissionVersion, type Term,
} from '../../src/shared/academic';
import { fail, type Snapshot } from './store';
import { parseDriveUrl } from '../../src/shared/drive';
import type { AuthenticatedUser } from '../types';
import { emptyTopicReview } from './topicMigration';

export const now = () => new Date().toISOString();
export const text = (value: unknown) => String(value ?? '').normalize('NFC').trim();
export const normalized = (value: unknown) => text(value).replace(/\s+/g, ' ').toLowerCase();
export const course = (c: AcademicClass) => COURSE_CATALOG.find(x => x.code === c.courseCode)!;
export const isBachelor = (l: LecturerInfo) => /(^|[\s.])CN[.\s]|\bCử nhân\b|^CN$/iu.test(l.name);
export function lecturerFor(s: Snapshot, actor: AuthenticatedUser) {
  if (actor.role !== 'lecturer' && actor.role !== 'admin' && !actor.is_lecturer) return undefined;
  return s.lecturers.find(l => normalized(l.email) === normalized(actor.email));
}
export function getClass(s: Snapshot, id: string) {
  return s.classes.find(c => c.id === id) || fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp học phần.');
}
export function getEnrollment(s: Snapshot, id: string) {
  return structuredClone(s.enrollments.find(e => e.id === id) || fail(404, 'ENROLLMENT_NOT_FOUND', 'Không tìm thấy lần học.'));
}
export function requireAdmin(actor: AuthenticatedUser) {
  if (actor.role !== 'admin') fail(403, 'ADMIN_ONLY', 'Chỉ Khoa được thực hiện thao tác này.');
}
export function mayRead(s: Snapshot, c: AcademicClass, actor: AuthenticatedUser, e?: CourseEnrollment) {
  if (actor.role === 'admin') return true;
  if (c.status === 'draft') return false;
  const l = lecturerFor(s, actor);
  const matches = e ? [e] : s.enrollments.filter(x => x.classId === c.id);
  return matches.some(x => x.status !== 'withdrawn' && (actor.role === 'student' && normalized(x.email) === normalized(actor.email) || l && x.assignments.some(a => a.lecturerId === l.id)));
}
export function requireRead(s: Snapshot, c: AcademicClass, actor: AuthenticatedUser, e?: CourseEnrollment) {
  if (!mayRead(s, c, actor, e)) fail(403, 'CLASS_ACCESS_DENIED', 'Bạn không có quyền truy cập dữ liệu lớp này.');
}
export function requireWritable(c: AcademicClass, e?: CourseEnrollment) {
  if (c.legacy) fail(409, 'LEGACY_CONTEXT', 'Dữ liệu đợt cũ được xử lý tại các màn Thực tập hiện có.');
  if (c.status !== 'active') fail(409, 'CLASS_READ_ONLY', 'Lớp chưa hoạt động hoặc đã lưu trữ.');
  if (e?.status === 'withdrawn') fail(403, 'ENROLLMENT_WITHDRAWN', 'Sinh viên đã được rút khỏi lớp.');
}
export function requireRevision(actual: number, expected: unknown) {
  if (!Number.isInteger(expected) || actual !== expected) fail(409, 'REVISION_CONFLICT', 'Dữ liệu đã thay đổi. Vui lòng tải lại trước khi lưu.');
}
export function inWindow(open: string, close: string, at = Date.now()) {
  return (!open || at >= Date.parse(open)) && (!close || at <= Date.parse(close));
}
export function hasTopicSubmissionExtension(c: AcademicClass, e?: CourseEnrollment) {
  const until = Date.parse(e?.topicSubmissionUntil || ''), gradingClose = Date.parse(c.settings.gradingCloseAt);
  return Number.isFinite(until) && Number.isFinite(gradingClose) && Date.now() <= Math.min(until, gradingClose);
}
export function requireWindow(c: AcademicClass, kind: 'topic' | 'submission' | 'grading' | 'registration' | 'confirmation' | 'advisorRequest', e?: CourseEnrollment) {
  if ((kind === 'submission' || kind === 'topic') && e?.reopenUntil && Date.now() <= Date.parse(e.reopenUntil)) return;
  if (kind === 'submission' && hasTopicSubmissionExtension(c, e)) return;
  const cfg = c.settings;
  if (!inWindow(cfg[`${kind}OpenAt`], cfg[`${kind}CloseAt`])) fail(403, 'OUTSIDE_WINDOW', 'Thao tác nằm ngoài thời gian Khoa cho phép.');
}
const AUTO_NOTIFICATION_MODES = new Set<AutoNotificationMode>(['off', 'website_only', 'website_and_email']);
export function normalizeAutoNotifications(raw?: unknown, notifyOnCompletion?: boolean): AutoNotificationSettings {
  const result: AutoNotificationSettings = { ...DEFAULT_AUTO_NOTIFICATIONS };
  const source = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  let hasExplicitEval = false;
  for (const key of Object.keys(DEFAULT_AUTO_NOTIFICATIONS) as AutoNotificationKey[]) {
    const mode = source[key];
    if (typeof mode === 'string' && AUTO_NOTIFICATION_MODES.has(mode as AutoNotificationMode)) {
      result[key] = mode as AutoNotificationMode;
      if (key === 'evaluationComplete') hasExplicitEval = true;
    }
  }
  if (!hasExplicitEval && notifyOnCompletion === false) result.evaluationComplete = 'off';
  return result;
}
export function autoNotificationMode(c: AcademicClass, key: AutoNotificationKey): AutoNotificationMode {
  return normalizeAutoNotifications(c.settings.autoNotifications, c.settings.notifyOnCompletion)[key];
}
export function validateSettings(input: unknown, existing = EMPTY_CLASS_SETTINGS): ClassSettings {
  if (!input || typeof input !== 'object') fail(422, 'INVALID_SETTINGS', 'Cấu hình không hợp lệ.');
  const rawInput = input as Record<string, unknown>;
  const settings: ClassSettings = {
    ...existing,
    autoNotifications: normalizeAutoNotifications(existing.autoNotifications, existing.notifyOnCompletion),
  };
  let explicitEvalMode = false;
  for (const key of Object.keys(EMPTY_CLASS_SETTINGS) as (keyof ClassSettings)[]) {
    if (!(key in rawInput)) continue;
    if (key === 'autoNotifications') {
      const patch = rawInput[key];
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) fail(422, 'INVALID_SETTINGS', 'Cấu hình thông báo tự động không hợp lệ.');
      const next = { ...settings.autoNotifications };
      for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
        if (!(k in DEFAULT_AUTO_NOTIFICATIONS)) fail(422, 'INVALID_SETTINGS', `Loại thông báo không hợp lệ: ${k}.`);
        if (typeof v !== 'string' || !AUTO_NOTIFICATION_MODES.has(v as AutoNotificationMode)) fail(422, 'INVALID_SETTINGS', `Chế độ thông báo ${k} không hợp lệ.`);
        next[k as AutoNotificationKey] = v as AutoNotificationMode;
        if (k === 'evaluationComplete') explicitEvalMode = true;
      }
      settings.autoNotifications = next;
    } else if (key === 'notifyOnCompletion' || key === 'publishGradesToStudents' || key === 'allowSubmitWithoutTopicApproval') {
      if (typeof rawInput[key] !== 'boolean') fail(422, 'INVALID_SETTINGS', `Giá trị ${key} phải là boolean.`);
      settings[key] = rawInput[key] as boolean;
    } else {
      const value = text(rawInput[key]);
      if (value.length > 100_000) fail(422, 'INVALID_SETTINGS', 'Nội dung cấu hình quá dài.');
      if (key.endsWith('At') && value && (!/(Z|[+-]\d\d:\d\d)$/.test(value) || !Number.isFinite(Date.parse(value)))) fail(422, 'INVALID_TIME', 'Thời gian phải có múi giờ (ví dụ +07:00).');
      (settings as unknown as Record<string, unknown>)[key] = value;
    }
  }
  if (explicitEvalMode) {
    settings.notifyOnCompletion = settings.autoNotifications.evaluationComplete !== 'off';
  } else if ('notifyOnCompletion' in rawInput) {
    if (!settings.notifyOnCompletion) settings.autoNotifications.evaluationComplete = 'off';
    else if (settings.autoNotifications.evaluationComplete === 'off') settings.autoNotifications.evaluationComplete = 'website_and_email';
  }
  for (const kind of ['topic', 'submission', 'grading', 'registration', 'confirmation', 'advisorRequest'] as const) {
    if (settings[`${kind}OpenAt`] && settings[`${kind}CloseAt`] && Date.parse(settings[`${kind}OpenAt`]) > Date.parse(settings[`${kind}CloseAt`])) fail(422, 'INVALID_WINDOW', 'Thời điểm mở phải trước thời điểm đóng.');
  }
  return settings;
}
export function newSemester(year: number, term: Term): AcademicSemester {
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !['1', '2', 'summer'].includes(term)) fail(422, 'INVALID_SEMESTER', 'Năm học hoặc học kỳ không hợp lệ.');
  return { id: `${year}-${year + 1}-${term}`, year, term, name: `${TERM_NAMES[term]} ${year}–${year + 1}` };
}
export function newClass(semesterId: string, code: string, section: string): AcademicClass {
  if (!COURSE_CATALOG.some(x => x.code === code) || !/^[\p{L}\p{N}_-]{1,30}$/u.test(section)) fail(422, 'INVALID_CLASS', 'Mã học phần hoặc số lớp không hợp lệ.');
  return { id: randomUUID(), campaignId: campaignKey(semesterId, COURSE_CATALOG.find(x => x.code === code)!.group), semesterId, courseCode: code, section, code: `${code} ${section}`, status: 'draft', legacy: false, settings: { ...EMPTY_CLASS_SETTINGS }, revision: 0 };
}
export function emptyVersion(title = ''): SubmissionVersion {
  return { id: randomUUID(), number: 1, title, objectKey: null, filename: null, size: 0, slidesUrl: '', demoUrl: '', state: 'empty', createdAt: now(), submittedAt: null };
}
export function newEnrollment(c: AcademicClass, data: { studentId: string; name: string; dob?: string; className?: string; note?: string }): CourseEnrollment {
  if (!/^\d{8}$/.test(data.studentId) || !text(data.name)) fail(422, 'INVALID_STUDENT', 'MSSV phải gồm 8 chữ số và có họ tên.');
  return {
    id: randomUUID(), classId: c.id, studentId: data.studentId, email: `${data.studentId}@vnu.edu.vn`,
    name: text(data.name), dob: data.dob || '', className: data.className || '', note: data.note || '',
    ...(course(c).group === 'internship' ? {status: 'active' as const} : {}), legacy: false, topic: '', assignments: [], versions: [emptyVersion()], evaluations: {},
    ...(course(c).group === 'project' ? { topicReview: emptyTopicReview(), topicSubmissionUntil: null } : {}),
    internshipGrade: null, lockedAt: null, submissionLockedAt: null, reopenUntil: null,
    reviewComment: '', needsRevision: false, preferences: [], finalInternship: null, advisorRequest: null, advisorChangeRequest: null, revision: 0,
  };
}
export const currentVersion = (e: CourseEnrollment) => e.versions[e.versions.length - 1];
export const hasGrade = (e: CourseEnrollment) => !!e.internshipGrade || Object.values(e.evaluations[currentVersion(e).id] || {}).some(Boolean);
export function score(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 10) fail(422, 'INVALID_SCORE', 'Điểm phải là số từ 0 đến 10.');
  return value as number;
}
export function weightedScore(a: number | null | undefined, b: number | null | undefined) {
  if (a == null || b == null) return null;
  return Math.round((a * 6 + b * 4 + Number.EPSILON * 100) ) / 10;
}
export function totalScore(c: AcademicClass, e: CourseEnrollment) {
  if (course(c).group === 'internship') {
    const g = e.internshipGrade;
    return g ? Math.round((g.progress * 2 + g.report * 2 + g.company * 6 + Number.EPSILON * 100)) / 10 : null;
  }
  const pair = e.evaluations[currentVersion(e).id] || {};
  const active = (role: 'advisor' | 'reviewer', g?: CourseEvaluation) => g && e.assignments.some(a => a.id === g.assignmentId && a.lecturerId === g.lecturerId && a.role === (role === 'advisor' ? 'primary' : 'reviewer')) ? g.score : null;
  return weightedScore(active('advisor', pair.advisor), active('reviewer', pair.reviewer));
}
export function driveUrl(value: unknown) {
  const parsed = parseDriveUrl(value);
  if (parsed) return parsed.openUrl;
  return fail(422, 'INVALID_DRIVE_URL', 'Cần liên kết HTTPS trực tiếp tới tệp Google Drive hoặc Google Slides hợp lệ (không dùng đường dẫn thư mục hay trang chủ Drive).');
}
export function validateAssignments(s: Snapshot, c: AcademicClass, e: CourseEnrollment, input: { lecturerId: number; role: string }[]) {
  if (!Array.isArray(input) || input.length > 20) fail(422, 'INVALID_ASSIGNMENTS', 'Phân công không hợp lệ.');
  const seen = new Set<string>();
  for (const a of input) {
    const l = s.lecturers.find(l => l.id === a.lecturerId);
    if (!l || !l.email || !['primary', 'co', 'reviewer'].includes(a.role) || seen.has(`${a.role}:${a.lecturerId}`)) fail(422, 'INVALID_ASSIGNMENTS', 'Giảng viên hoặc vai trò không hợp lệ/trùng lặp.');
    if (a.role !== 'co' && isBachelor(l)) fail(422, 'BACHELOR_RESTRICTION', 'Giảng viên CN chỉ được đồng hướng dẫn.');
    if (a.role === 'co' && input.some(x => x.role === 'primary' && x.lecturerId === a.lecturerId)) fail(422, 'ADVISOR_CONFLICT', 'GVHD chính không đồng thời là đồng hướng dẫn trong cùng lần học.');
    if (a.role === 'reviewer') {
      if (course(c).group !== 'project') fail(422, 'INVALID_ROLE', 'Thực tập không có vai trò GVNX.');
      if (input.some(x => x.lecturerId === a.lecturerId && x.role !== 'reviewer')) fail(422, 'REVIEWER_CONFLICT', 'GVNX không được trùng GVHD hoặc đồng hướng dẫn.');
      if (!reviewerPool(s, c.semesterId).some(x => x.id === a.lecturerId)) fail(422, 'REVIEWER_NOT_ELIGIBLE', 'GVNX phải đang hướng dẫn Thực hành nghiên cứu trong học kỳ.');
      const q = s.quotas.find(q => q.semesterId === c.semesterId && q.lecturerId === a.lecturerId)?.maxReviews;
      const load = reviewerLoad(s, c.semesterId, a.lecturerId, e.id);
      if (q != null && load >= q && !e.assignments.some(x => x.role === 'reviewer' && x.lecturerId === a.lecturerId)) fail(422, 'REVIEWER_QUOTA', 'Giảng viên đã hết chỉ tiêu nhận xét.');
    }
    seen.add(`${a.role}:${a.lecturerId}`);
  }
  for (const role of ['primary', 'reviewer']) if (input.filter(x => x.role === role).length > 1) fail(422, 'DUPLICATE_ROLE', 'Mỗi lần học chỉ có một GVHD chính và một GVNX.');
  if (input.some(a => a.role === 'reviewer') && !input.some(a => a.role === 'primary')) fail(422, 'PRIMARY_REQUIRED', 'Cần có GVHD chính trước khi phân công GVNX.');
  return input.map(a => e.assignments.find(x => x.role === a.role && x.lecturerId === a.lecturerId) || { id: randomUUID(), lecturerId: a.lecturerId, role: a.role as 'primary' | 'co' | 'reviewer', assignedAt: now() });
}
export function reviewerPool(s: Snapshot, semesterId: string) {
  const classIds = new Set(s.classes.filter(c => c.semesterId === semesterId && c.status === 'active' && course(c).group === 'project').map(c => c.id));
  const ids = new Set(s.enrollments.filter(e => classIds.has(e.classId) && e.status !== 'withdrawn').flatMap(e => e.assignments.filter(a => a.role !== 'reviewer').map(a => a.lecturerId)));
  return s.lecturers.filter(l => ids.has(l.id) && l.email && !isBachelor(l));
}
export function reviewerLoad(s: Snapshot, semesterId: string, lecturerId: number, exceptId = '') {
  const classIds = new Set(s.classes.filter(c => c.semesterId === semesterId && course(c).group === 'project').map(c => c.id));
  return s.enrollments.filter(e => e.id !== exceptId && classIds.has(e.classId) && e.status !== 'withdrawn' && e.assignments.some(a => a.role === 'reviewer' && a.lecturerId === lecturerId)).length;
}
export { allocateReviewers, advisorCounts, buildReviewerSummary, computeFairTargets } from './reviewerAllocator';
export type { LecturerFairnessSummary, ReviewerAllocationRow, ReviewerPreviewStats } from './reviewerAllocator';
