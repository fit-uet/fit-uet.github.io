import test from 'node:test';
import assert from 'node:assert/strict';
import { allocateReviewers, buildReviewerSummary } from '../../server/academic/reviewerAllocator';
import type { Snapshot } from '../../server/academic/store';
import type { AcademicClass, CourseEnrollment, LecturerInfo } from '../../src/shared/academic';
import { EMPTY_CLASS_SETTINGS } from '../../src/shared/academic';
import { createAcademicFixture } from './fixture';
import { applyReviewers, createClass, createSemester, reviewerPreview, updateQuotas } from '../../server/academic/service';
import { resetProjectReviewers } from '../../server/academic/reviewerReset';
import { updateCampaign } from '../../server/academic/campaigns';
import { getClass, newEnrollment } from '../../server/academic/domain';
import { commit, commitEnrollmentBatches, snapshot } from '../../server/academic/store';

function makeSnapshot(
  lecturers: LecturerInfo[],
  specs: { primaryId: number; coIds?: number[]; reviewerId?: number }[],
  quotas: { lecturerId: number; maxReviews: number | null }[] = [],
): Snapshot {
  const semesterId = '2026-2027-1';
  const classId = 'cls-1';
  const cls: AcademicClass = {
    id: classId,
    semesterId,
    campaignId: `${semesterId}:project`,
    courseCode: 'INT3132',
    section: '1',
    code: 'INT3132 1',
    status: 'active',
    legacy: false,
    settings: { ...EMPTY_CLASS_SETTINGS },
    revision: 1,
  };
  const enrollments: CourseEnrollment[] = specs.map((spec, idx) => {
    const id = `enr-${String(idx + 1).padStart(4, '0')}`;
    const studentId = String(24020001 + idx);
    const assignments: CourseEnrollment['assignments'] = [
      { id: `p-${idx}`, lecturerId: spec.primaryId, role: 'primary', assignedAt: '2026-09-01T00:00:00Z' },
      ...(spec.coIds || []).map((coId, ci) => ({
        id: `c-${idx}-${ci}`,
        lecturerId: coId,
        role: 'co' as const,
        assignedAt: '2026-09-01T00:00:00Z',
      })),
      ...(spec.reviewerId != null
        ? [{ id: `r-${idx}`, lecturerId: spec.reviewerId, role: 'reviewer' as const, assignedAt: '2026-09-01T00:00:00Z' }]
        : []),
    ];
    return {
      id,
      classId,
      studentId,
      email: `${studentId}@vnu.edu.vn`,
      name: `Sinh viên ${idx + 1}`,
      dob: '',
      className: 'K69',
      status: 'active',
      legacy: false,
      topic: `Đề tài ${idx + 1}`,
      note: '',
      assignments,
      preferences: [],
      finalInternship: null,
      advisorRequest: null,
      versions: [],
      evaluations: {},
      internshipGrade: null,
      needsRevision: false,
      reviewComment: '',
      lockedAt: null,
      submissionLockedAt: null,
      reopenUntil: null,
      revision: 1,
    };
  });
  const reviewerQuotas: Snapshot['quotas'] = quotas.map(q => ({
    id: `${semesterId}:${q.lecturerId}`,
    semesterId,
    lecturerId: q.lecturerId,
    maxReviews: q.maxReviews,
    internshipMax: null,
  }));
  return {
    revision: 1,
    semesters: [{ id: semesterId, year: 2026, term: '1', name: 'HKI 2026-2027' }],
    campaigns: [],
    classes: [cls],
    enrollments,
    quotas: reviewerQuotas,
    lecturers,
  };
}

test('balances reviews proportionally to advising load (10-2-10-2 yields exact 10-2-10-2 instead of 6-6-6-6)', () => {
  const lecturers: LecturerInfo[] = [
    { id: 1, name: 'TS. A', email: 'a@vnu.edu.vn', work_unit: 'BM1' },
    { id: 2, name: 'TS. B', email: 'b@vnu.edu.vn', work_unit: 'BM1' },
    { id: 3, name: 'TS. C', email: 'c@vnu.edu.vn', work_unit: 'BM2' },
    { id: 4, name: 'TS. D', email: 'd@vnu.edu.vn', work_unit: 'BM2' },
  ];
  const specs = [
    ...Array.from({ length: 10 }, () => ({ primaryId: 1 })),
    ...Array.from({ length: 2 }, () => ({ primaryId: 2 })),
    ...Array.from({ length: 10 }, () => ({ primaryId: 3 })),
    ...Array.from({ length: 2 }, () => ({ primaryId: 4 })),
  ];
  const s = makeSnapshot(lecturers, specs);
  const rows = allocateReviewers(s, '2026-2027-1');
  const { summary, stats } = buildReviewerSummary(s, '2026-2027-1', rows);
  const byId = new Map(summary.map(x => [x.lecturerId, x]));

  assert.equal(stats.assigned, 24);
  assert.equal(stats.unassigned, 0);
  assert.equal(byId.get(1)!.reviewsAfter, 10);
  assert.equal(byId.get(2)!.reviewsAfter, 2);
  assert.equal(byId.get(3)!.reviewsAfter, 10);
  assert.equal(byId.get(4)!.reviewsAfter, 2);
  assert.equal(stats.maxAbsDiff, 0);
  // Every student is never reviewed by their own advisor
  for (const row of rows) {
    const e = s.enrollments.find(x => x.id === row.enrollmentId)!;
    assert.ok(!e.assignments.some(a => a.lecturerId === row.lecturerId));
  }
});

test('routes overflow across work units when a department is heavily skewed (15-1-2 in BM1 + 5-5-5-5 in BM2)', () => {
  const lecturers: LecturerInfo[] = [
    { id: 1, name: 'TS. Heavy', email: 'h@vnu.edu.vn', work_unit: 'BM1' },
    { id: 2, name: 'ThS. Light1', email: 'l1@vnu.edu.vn', work_unit: 'BM1' },
    { id: 3, name: 'ThS. Light2', email: 'l2@vnu.edu.vn', work_unit: 'BM1' },
    { id: 4, name: 'TS. Other1', email: 'o1@vnu.edu.vn', work_unit: 'BM2' },
    { id: 5, name: 'TS. Other2', email: 'o2@vnu.edu.vn', work_unit: 'BM2' },
    { id: 6, name: 'TS. Other3', email: 'o3@vnu.edu.vn', work_unit: 'BM2' },
    { id: 7, name: 'TS. Other4', email: 'o4@vnu.edu.vn', work_unit: 'BM2' },
  ];
  const specs = [
    ...Array.from({ length: 15 }, () => ({ primaryId: 1 })),
    ...Array.from({ length: 1 }, () => ({ primaryId: 2 })),
    ...Array.from({ length: 2 }, () => ({ primaryId: 3 })),
    ...Array.from({ length: 5 }, () => ({ primaryId: 4 })),
    ...Array.from({ length: 5 }, () => ({ primaryId: 5 })),
    ...Array.from({ length: 5 }, () => ({ primaryId: 6 })),
    ...Array.from({ length: 5 }, () => ({ primaryId: 7 })),
  ];
  const s = makeSnapshot(lecturers, specs);
  const rows = allocateReviewers(s, '2026-2027-1');
  const { summary, stats } = buildReviewerSummary(s, '2026-2027-1', rows);
  const byId = new Map(summary.map(x => [x.lecturerId, x]));

  assert.equal(stats.assigned, 38);
  assert.equal(stats.maxAbsDiff, 0);
  // Every lecturer achieves exact 1:1 fairness without overloading Light1/Light2
  assert.equal(byId.get(1)!.reviewsAfter, 15);
  assert.equal(byId.get(2)!.reviewsAfter, 1);
  assert.equal(byId.get(3)!.reviewsAfter, 2);
  for (const id of [4, 5, 6, 7]) assert.equal(byId.get(id)!.reviewsAfter, 5);
  // Maximum possible same-unit matches are preserved (6 in BM1 + 8 in BM2 = 14)
  assert.equal(stats.sameWorkUnit, 14);
  assert.equal(stats.crossWorkUnit, 24);
});

test('counts co-advised students in fairness targets and never assigns a co-advisor as reviewer', () => {
  const lecturers: LecturerInfo[] = [
    { id: 1, name: 'TS. Primary1', email: 'p1@vnu.edu.vn', work_unit: 'BM1' },
    { id: 2, name: 'TS. Primary2', email: 'p2@vnu.edu.vn', work_unit: 'BM1' },
    { id: 3, name: 'ThS. CoOnly', email: 'co@vnu.edu.vn', work_unit: 'BM1' },
  ];
  // 16 enrollments total: Primary1 advises 8 (4 co-advised by CoOnly), Primary2 advises 8.
  // Advised counts = 8, 8, 4 (sum = 20) -> proportional targets = 6.4, 6.4, 3.2.
  const specs = [
    ...Array.from({ length: 4 }, () => ({ primaryId: 1, coIds: [3] })),
    ...Array.from({ length: 4 }, () => ({ primaryId: 1 })),
    ...Array.from({ length: 8 }, () => ({ primaryId: 2 })),
  ];
  const s = makeSnapshot(lecturers, specs);
  const rows = allocateReviewers(s, '2026-2027-1');
  const { summary, stats } = buildReviewerSummary(s, '2026-2027-1', rows);
  const byId = new Map(summary.map(x => [x.lecturerId, x]));

  assert.equal(stats.assigned, 16);
  assert.equal(byId.get(3)!.primaryCount, 0);
  assert.equal(byId.get(3)!.coCount, 4);
  assert.equal(byId.get(3)!.advisedCount, 4);
  assert.equal(byId.get(3)!.reviewsAfter, 3);
  assert.ok([6, 7].includes(byId.get(1)!.reviewsAfter));
  assert.ok([6, 7].includes(byId.get(2)!.reviewsAfter));
  assert.ok(stats.maxAbsDiff <= 0.6);
  for (const row of rows) {
    const e = s.enrollments.find(x => x.id === row.enrollmentId)!;
    assert.ok(!e.assignments.some(a => a.lecturerId === row.lecturerId));
  }
});

test('maximizes same-work-unit pairings when departments are internally balanced', () => {
  const lecturers: LecturerInfo[] = [
    { id: 1, name: 'TS. A1', email: 'a1@vnu.edu.vn', work_unit: 'BM1' },
    { id: 2, name: 'TS. A2', email: 'a2@vnu.edu.vn', work_unit: 'BM1' },
    { id: 3, name: 'TS. B1', email: 'b1@vnu.edu.vn', work_unit: 'BM2' },
    { id: 4, name: 'TS. B2', email: 'b2@vnu.edu.vn', work_unit: 'BM2' },
  ];
  const specs = [
    ...Array.from({ length: 4 }, () => ({ primaryId: 1 })),
    ...Array.from({ length: 4 }, () => ({ primaryId: 2 })),
    ...Array.from({ length: 4 }, () => ({ primaryId: 3 })),
    ...Array.from({ length: 4 }, () => ({ primaryId: 4 })),
  ];
  const s = makeSnapshot(lecturers, specs);
  const rows = allocateReviewers(s, '2026-2027-1');
  const { stats } = buildReviewerSummary(s, '2026-2027-1', rows);

  assert.equal(stats.assigned, 16);
  assert.equal(stats.sameWorkUnit, 16);
  assert.equal(stats.crossWorkUnit, 0);
  assert.equal(stats.maxAbsDiff, 0);
});

test('respects manual maxReviews caps and redistributes remaining load proportionally via water-filling', () => {
  const lecturers: LecturerInfo[] = [
    { id: 1, name: 'TS. Exempt', email: 'ex@vnu.edu.vn', work_unit: 'BM1' },
    { id: 2, name: 'TS. High', email: 'hi@vnu.edu.vn', work_unit: 'BM1' },
    { id: 3, name: 'TS. Low', email: 'lo@vnu.edu.vn', work_unit: 'BM2' },
  ];
  const specs = [
    ...Array.from({ length: 6 }, () => ({ primaryId: 1 })),
    ...Array.from({ length: 9 }, () => ({ primaryId: 2 })),
    ...Array.from({ length: 3 }, () => ({ primaryId: 3 })),
  ];
  // Lecturer 1 has maxReviews=0; remaining 18 reviews split 9:3 -> High gets ~13-14? Wait: High can review at most 9 (non-self), Low can review at most 15 (non-self).
  // Use 4 lecturers so everyone has enough non-self students to hit water-filled targets cleanly.
  const lecturers4: LecturerInfo[] = [
    ...lecturers,
    { id: 4, name: 'TS. High2', email: 'hi2@vnu.edu.vn', work_unit: 'BM2' },
  ];
  const specs4 = [
    ...specs,
    ...Array.from({ length: 9 }, () => ({ primaryId: 4 })),
  ];
  // Total reviews = 27; Exempt(cap 0) -> 0; remaining weights High=9, High2=9, Low=3 (sum=21)
  // Water-filled targets: High = 27*9/21 = 11.57, High2 = 11.57, Low = 27*3/21 = 3.86
  const s = makeSnapshot(lecturers4, specs4, [{ lecturerId: 1, maxReviews: 0 }]);
  const rows = allocateReviewers(s, '2026-2027-1');
  const { summary, stats } = buildReviewerSummary(s, '2026-2027-1', rows);
  const byId = new Map(summary.map(x => [x.lecturerId, x]));

  assert.equal(stats.assigned, 27);
  assert.equal(byId.get(1)!.reviewsAfter, 0);
  assert.equal(byId.get(3)!.reviewsAfter, 4);
  assert.ok([11, 12].includes(byId.get(2)!.reviewsAfter));
  assert.ok([11, 12].includes(byId.get(4)!.reviewsAfter));
  assert.ok(stats.maxAbsDiff <= 0.6);
});

test('scales smoothly to 300 students and 30 lecturers with <= 1 deviation and fast runtime', () => {
  const lecturers: LecturerInfo[] = Array.from({ length: 30 }, (_, i) => ({
    id: i + 1,
    name: `TS. GV ${i + 1}`,
    email: `gv${i + 1}@vnu.edu.vn`,
    work_unit: `Bộ môn ${(i % 5) + 1}`,
  }));
  const specs: { primaryId: number }[] = [];
  for (let i = 0; i < 30; i++) {
    const count = (i % 6) * 3 + 2; // workloads ranging from 2 to 17 students (total = 285)
    for (let k = 0; k < count; k++) specs.push({ primaryId: i + 1 });
  }
  const s = makeSnapshot(lecturers, specs);
  const t0 = performance.now();
  const rows = allocateReviewers(s, '2026-2027-1');
  const elapsedMs = performance.now() - t0;
  const { stats } = buildReviewerSummary(s, '2026-2027-1', rows);

  assert.equal(stats.assigned, specs.length);
  assert.equal(stats.unassigned, 0);
  assert.equal(stats.maxAbsDiff, 0);
  assert.ok(elapsedMs < 500, `Expected fast runtime, got ${elapsedMs.toFixed(1)}ms`);
});

test('reviewerPreview service returns lecturer fairness summary and updates loads after manual overrides', async () => {
  await createAcademicFixture();
  const admin = { id: 1, email: 'admin@vnu.edu.vn', name: 'Khoa', role: 'admin' as const };
  const sem = await createSemester(admin, 2026, '1');
  const created = await createClass(admin, { semesterId: sem.id, courseCode: 'INT3132', section: '1' });
  const camp = (await snapshot()).campaigns!.find(p => p.id === created.campaignId)!;
  await updateCampaign(admin, camp.id, { expectedRevision: camp.revision, status: 'active' });
  const s = await snapshot();
  const cls = getClass(s, created.id);
  const e1 = newEnrollment(cls, { studentId: '24020001', name: 'SV 1', className: 'K69' });
  e1.assignments.push({ id: 'a1', lecturerId: 1, role: 'primary', assignedAt: '2026-09-01' });
  const e2 = newEnrollment(cls, { studentId: '24020002', name: 'SV 2', className: 'K69' });
  e2.assignments.push({ id: 'a2', lecturerId: 2, role: 'primary', assignedAt: '2026-09-01' });
  const e3 = newEnrollment(cls, { studentId: '24020003', name: 'SV 3', className: 'K69' });
  e3.assignments.push({ id: 'a3', lecturerId: 3, role: 'primary', assignedAt: '2026-09-01' });
  await commit(s, 1, 'test.seed', { enrollments: [e1, e2, e3] });

  const preview = await reviewerPreview(admin, sem.id, {});
  assert.equal(preview.summary.length, 3);
  assert.equal(preview.stats.assigned, 3);
  assert.equal(preview.stats.maxAbsDiff, 0);

  await updateQuotas(admin, sem.id, [{ lecturerId: 3, maxReviews: 0 }]);
  const capped = await reviewerPreview(admin, sem.id, {});
  const l3 = capped.summary.find(x => x.lecturerId === 3)!;
  assert.equal(l3.reviewsAfter, 0);
  assert.equal(l3.maxReviews, 0);
});

test('applyReviewers and resetProjectReviewers automatically batch >1.8MB payloads cleanly without COMMAND_TOO_LARGE', async () => {
  await createAcademicFixture();
  const admin = { id: 1, email: 'admin@vnu.edu.vn', name: 'Khoa', role: 'admin' as const };
  const sem = await createSemester(admin, 2026, '1');
  const created = await createClass(admin, { semesterId: sem.id, courseCode: 'INT3132', section: '1' });
  const camp = (await snapshot()).campaigns!.find(p => p.id === created.campaignId)!;
  await updateCampaign(admin, camp.id, { expectedRevision: camp.revision, status: 'active' });

  const s0 = await snapshot();
  const cls = getClass(s0, created.id);
  const longTopic = 'Nghiên cứu, thiết kế và triển khai hệ thống phân tích dữ liệu thời gian thực quy mô lớn trên nền tảng phân tán đa cụm với cơ chế giám sát chất lượng dữ liệu tự động và tối ưu hiệu năng truy vấn ';
  const enrollments: CourseEnrollment[] = [];
  for (let i = 0; i < 700; i++) {
    const sid = String(24020001 + i);
    const e = newEnrollment(cls, { studentId: sid, name: `Sinh viên kiểm thử tải lớn ${i + 1}`, className: 'K69-CS' });
    e.topic = `${longTopic} #${i + 1}`;
    e.versions[0].title = e.topic;
    e.versions[0].slidesUrl = `https://docs.google.com/presentation/d/slide-very-long-identifier-for-student-${i + 1}/edit`;
    e.versions[0].demoUrl = `https://drive.google.com/file/d/video-very-long-identifier-for-student-${i + 1}/view`;
    e.assignments.push({ id: `p-${i}`, lecturerId: (i % 3) + 1, role: 'primary', assignedAt: '2026-09-01T00:00:00Z' });
    enrollments.push(e);
  }
  // Verify raw combined size would have blown past the 1.8MB single-command cap (~2x with before + events).
  assert.ok(Buffer.byteLength(JSON.stringify(enrollments)) * 2 > 1_800_000);
  await commitEnrollmentBatches(s0, admin.id, 'test.seed_large', { enrollments });

  const preview = await reviewerPreview(admin, sem.id, {});
  assert.equal(preview.stats.assigned, 700);
  assert.equal(preview.stats.unassigned, 0);
  assert.ok(preview.stats.maxAbsDiff <= 1);

  const applied = await applyReviewers(admin, preview.id);
  assert.equal(applied.assigned, 700);
  assert.equal(applied.unassigned, 0);
  // Idempotent replay still returns cached result cleanly
  assert.deepEqual(await applyReviewers(admin, preview.id), applied);

  const afterApply = await snapshot();
  assert.equal(afterApply.enrollments.filter(e => e.assignments.some(a => a.role === 'reviewer')).length, 700);

  // Resetting all 700 reviewers also succeeds cleanly across chunks
  const reset = await resetProjectReviewers(admin, created.campaignId, { expectedRevision: afterApply.revision, reason: 'Kiểm thử gỡ hàng loạt lớn' });
  assert.equal(reset.changed, 700);
  const afterReset = await snapshot();
  assert.equal(afterReset.enrollments.filter(e => e.assignments.some(a => a.role === 'reviewer')).length, 0);
});
