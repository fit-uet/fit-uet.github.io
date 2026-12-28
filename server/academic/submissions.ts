import { randomUUID } from 'node:crypto';
import { MAX_REPORT_BYTES } from '../config';
import { deleteReportObject, saveReportObject, safeFilename } from '../services/storage';
import { verifyDriveLink } from '../services/googleDrive';
import type { AuthenticatedUser } from '../types';
import type { SubmissionVersion } from '../../src/shared/academic';
import { commit, enrollmentSnapshot, fail } from './store';
import { readEnrollment } from './reads';
import { course, currentVersion, driveUrl, getClass, getEnrollment, hasGrade, now, requireRead, requireRevision, requireWindow, requireWritable } from './domain';
import { enrollmentView, pushConfiguredEvent } from './service';
import type { AcademicEvent } from './store';

export async function checkSubmissionDriveLinks(actor: AuthenticatedUser, enrollmentId: string, input: { slidesUrl?: string; demoUrl?: string }) {
  const { c } = await readEnrollment(actor, enrollmentId);
  if (course(c).group !== 'project') fail(422, 'PROJECT_ONLY', 'Kiểm tra liên kết Google Drive chỉ áp dụng cho Thực hành nghiên cứu.');
  const [slides, demo] = await Promise.all([
    verifyDriveLink('slides', input?.slidesUrl ?? ''),
    verifyDriveLink('demo', input?.demoUrl ?? ''),
  ]);
  return { ok: slides.ok && demo.ok, slides, demo };
}

export async function submitBundle(actor: AuthenticatedUser, enrollmentId: string, input: { expectedRevision: number; slidesUrl?: string; demoUrl?: string; reusePdfVersionId?: string }, file?: { bytes: Buffer; name: string; mime: string }) {
  const s = await enrollmentSnapshot(enrollmentId); const e = getEnrollment(s, enrollmentId); const c = getClass(s, e.classId);
  requireRead(s, c, actor, e); requireWritable(c, e); requireRevision(e.revision, input.expectedRevision); requireWindow(c, 'submission', e);
  if (actor.role !== 'student' || e.email !== actor.email) fail(403, 'OWNER_ONLY', 'Chỉ sinh viên sở hữu được nộp bài.');
  const project = course(c).group === 'project';
  if (e.lockedAt || project && (e.submissionLockedAt || hasGrade(e))) fail(409, 'SUBMISSION_LOCKED', 'Bài đã bắt đầu chấm hoặc điểm đã khóa; cần Khoa mở lại.');
  if (project && !e.topic.trim()) fail(422, 'TOPIC_REQUIRED', 'Cần khai tên đề tài trước khi nộp.');
  if (project && !c.settings.allowSubmitWithoutTopicApproval && e.topicReview?.status !== 'approved') fail(409, 'TOPIC_PENDING', 'Cần GVHD chính duyệt đề tài trước khi nộp bài.');
  const slidesUrl = project ? driveUrl(input.slidesUrl) : '';
  const demoUrl = project ? driveUrl(input.demoUrl) : '';
  let reference: SubmissionVersion | undefined;
  if (!file) reference = e.versions.find(v => v.id === input.reusePdfVersionId && v.objectKey);
  if (!file && !reference) fail(422, 'PDF_REQUIRED', 'Cần chọn file PDF báo cáo.');
  if (file && (!file.name.toLowerCase().endsWith('.pdf') || file.mime !== 'application/pdf' || file.bytes.length < 5 || !file.bytes.subarray(0, 1024).includes(Buffer.from('%PDF-')))) fail(422, 'INVALID_PDF', 'File phải là PDF hợp lệ.');
  if (file && file.bytes.length > MAX_REPORT_BYTES) fail(413, 'PDF_TOO_LARGE', 'PDF vượt quá 10 MB. Vui lòng nén lại.');
  let slidesName: string | undefined, demoName: string | undefined, driveCheckedAt: string | undefined;
  if (project) {
    const [slidesCheck, demoCheck] = await Promise.all([
      verifyDriveLink('slides', slidesUrl),
      verifyDriveLink('demo', demoUrl),
    ]);
    if (!slidesCheck.ok) fail(slidesCheck.code === 'DRIVE_CHECK_UNAVAILABLE' ? 503 : 422, slidesCheck.code || 'DRIVE_ACCESS_DENIED', slidesCheck.message);
    if (!demoCheck.ok) fail(demoCheck.code === 'DRIVE_CHECK_UNAVAILABLE' ? 503 : 422, demoCheck.code || 'DRIVE_ACCESS_DENIED', demoCheck.message);
    slidesName = slidesCheck.name || undefined;
    demoName = demoCheck.name || undefined;
    driveCheckedAt = now();
  }
  const version: SubmissionVersion = {
    id: randomUUID(), number: currentVersion(e).number + 1, title: e.topic,
    objectKey: reference?.objectKey || null, filename: reference?.filename || null,
    size: reference?.size || 0, slidesUrl, demoUrl,
    ...(slidesName ? { slidesName } : {}),
    ...(demoName ? { demoName } : {}),
    ...(driveCheckedAt ? { driveCheckedAt } : {}),
    state: 'submitted', createdAt: now(), submittedAt: now(),
    ...(project ? { topicVersion: e.topicReview?.version ?? 0 } : {}),
  };
  let uploadedKey: string | null = null;
  try {
    if (file) {
      uploadedKey = `reports/${c.semesterId}/${c.id}/${e.id}/${version.number}/${version.id}.pdf`;
      await saveReportObject(uploadedKey, file.bytes);
      version.objectKey = uploadedKey; version.filename = safeFilename(file.name); version.size = file.bytes.length;
    }
    e.versions.push(version); e.needsRevision = false; e.reviewComment = ''; e.reopenUntil = null;
    const events: AcademicEvent[] = [];
    pushConfiguredEvent(events, c, e, 'submissionReceived', 'course_submission_received', `Đã nhận bài ${c.code}`, 'Hệ thống đã nhận bộ bài nộp của bạn.', `${e.id}:${version.id}:received`);
    await commit(s, actor.id, 'student.submission.submit', { enrollments: [e], events });
    return enrollmentView(s, c, e, actor);
  } catch (error) {
    if (uploadedKey) await deleteReportObject(uploadedKey).catch(() => undefined);
    throw error;
  }
}
