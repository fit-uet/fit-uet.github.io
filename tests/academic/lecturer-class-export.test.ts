import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import { createAcademicFixture } from './fixture';
import { createSemester, createClass } from '../../server/academic/service';
import { updateCampaign } from '../../server/academic/campaigns';
import { commit, snapshot } from '../../server/academic/store';
import { getClass, newEnrollment } from '../../server/academic/domain';
import { readCampaignLecturerSummary } from '../../server/academic/reads';
import type { AuthenticatedUser } from '../../server/types';
import {
  buildUetClassWorkbookBuffer,
  computeClassReconciliation,
  computeLecturerCounts,
  parseUniversityRosterWorkbook,
  type LecturerDirectoryItem,
  type LecturerSummaryClass,
  type LecturerSummaryEnrollment,
} from '../../src/shared/utils/uetLecturerExport';

const admin: AuthenticatedUser = { id: 1, email: 'admin@vnu.edu.vn', name: 'Khoa', role: 'admin' };
const lecturerActor: AuthenticatedUser = { id: 2, email: 'alpha@vnu.edu.vn', name: 'TS. Alpha', role: 'lecturer', is_lecturer: true };

test('readCampaignLecturerSummary returns active enrollments with HD/ĐHD and positive score flags', async () => {
  const client = await createAcademicFixture();
  try {
    const sem = await createSemester(admin, 2026, '1');
    const cls3508 = await createClass(admin, { semesterId: sem.id, courseCode: 'INT3508', section: '80' });
    const cls4002 = await createClass(admin, { semesterId: sem.id, courseCode: 'INT4002', section: '80' });
    const campaignId = cls3508.campaignId;

    let s = await snapshot();
    await updateCampaign(admin, campaignId, {
      expectedRevision: s.campaigns!.find(p => p.id === campaignId)!.revision,
      status: 'active',
    });
    s = await snapshot();

    const c3508 = getClass(s, cls3508.id);
    const c4002 = getClass(s, cls4002.id);

    const e1 = newEnrollment(c3508, { studentId: '23020001', name: 'Nguyễn Văn A', dob: '01/01/2005', className: 'QH-2023-I/CQ-I-IT1' });
    e1.assignments = [
      { id: 'a1', lecturerId: 1, role: 'primary', assignedAt: '2026-09-01T00:00:00Z' },
      { id: 'a2', lecturerId: 4, role: 'co', assignedAt: '2026-09-01T00:00:00Z' },
    ];
    e1.internshipGrade = { progress: 9, report: 8.5, company: 9.5, comment: 'Tốt', lecturerId: 1, assignmentId: 'a1', submittedAt: '2026-10-20T00:00:00Z', updatedAt: '2026-10-20T00:00:00Z' };

    const e2 = newEnrollment(c3508, { studentId: '23020002', name: 'Trần Thị B', dob: '02/02/2005', className: 'QH-2023-I/CQ-I-IT2' });
    e2.assignments = [{ id: 'a3', lecturerId: 1, role: 'primary', assignedAt: '2026-09-01T00:00:00Z' }];
    e2.internshipGrade = { progress: 0, report: 0, company: 0, comment: 'Bỏ', lecturerId: 1, assignmentId: 'a3', submittedAt: '2026-10-20T00:00:00Z', updatedAt: '2026-10-20T00:00:00Z' };

    const e3 = newEnrollment(c3508, { studentId: '23020003', name: 'Lê Văn C', dob: '03/03/2005', className: 'QH-2023-I/CQ-I-IT3' });
    e3.assignments = [{ id: 'a4', lecturerId: 2, role: 'primary', assignedAt: '2026-09-01T00:00:00Z' }];
    e3.status = 'withdrawn';

    const e4 = newEnrollment(c4002, { studentId: '23021001', name: 'Phạm Thị D', dob: '04/04/2005', className: 'QH-2023-I/CQ-I-CS1' });
    e4.assignments = [{ id: 'a5', lecturerId: 3, role: 'primary', assignedAt: '2026-09-01T00:00:00Z' }];
    e4.internshipGrade = { progress: 8, report: 9, company: 8.5, comment: 'Đạt', lecturerId: 3, assignmentId: 'a5', submittedAt: '2026-10-20T00:00:00Z', updatedAt: '2026-10-20T00:00:00Z' };

    await commit(s, 1, 'admin.test.seed', { enrollments: [e1, e2, e3, e4] });

    // Non-admin is rejected
    await assert.rejects(() => readCampaignLecturerSummary(lecturerActor, campaignId), /ADMIN_ONLY|Chỉ Khoa/);

    const summary = await readCampaignLecturerSummary(admin, campaignId);
    assert.equal(summary.semester?.id, sem.id);
    assert.equal(summary.classes.length, 2);
    // Withdrawn student 23020003 is excluded
    assert.equal(summary.enrollments.length, 3);

    const s1 = summary.enrollments.find(e => e.studentId === '23020001')!;
    const s2 = summary.enrollments.find(e => e.studentId === '23020002')!;
    assert.deepEqual(s1.primaryLecturerIds, [1]);
    assert.deepEqual(s1.coLecturerIds, [4]);
    assert.equal(s1.primaryNames, 'TS. Alpha');
    assert.equal(s1.coNames, 'CN. Delta');
    assert.equal(s1.hasPositiveScore, true);
    assert.equal(s1.finalScore, 9.2);
    assert.equal(s2.hasPositiveScore, false);
    assert.equal(s2.finalScore, 0);
  } finally {
    client.close();
  }
});

test('parseUniversityRosterWorkbook handles both final-score and mid-term UET formats', async () => {
  // Format 1: final-score.xlsx (BangDiemHocPhan)
  const wbFinal = XLSX.utils.book_new();
  const wsFinal = XLSX.utils.aoa_to_sheet([
    ['BẢNG ĐIỂM ĐÁNH GIÁ MÔN HỌC'],
    ['Năm học 2026-2027 - Học kỳ 1'],
    ['Giảng viên: Kiều Văn Tuyên'],
    ['Lớp học phần: 261_INT4002 80'],
    ['Môn học: Thực tập doanh nghiệp'],
    [],
    ['STT', 'Mã SV', 'Họ và tên', 'Ngày sinh', 'Lớp đào tạo'],
    ['', '', '', '', ''],
    [1, '23021459', 'Bùi Khánh An', '05/03/2005', 'QH-2023-I/CQ-I-CS1'],
    [2, '23021604', 'Lê Thế Lâm', '10/04/2005', 'QH-2023-I/CQ-I-CS2'],
  ]);
  XLSX.utils.book_append_sheet(wbFinal, wsFinal, 'BangDiemHocPhan');
  const bufFinal = XLSX.write(wbFinal, { type: 'array', bookType: 'xlsx' });

  const parsedFinal = await parseUniversityRosterWorkbook(bufFinal, '261_INT4002 80_final-score.xlsx');
  assert.equal(parsedFinal.courseCode, 'INT4002');
  assert.equal(parsedFinal.classCode, '261_INT4002 80');
  assert.equal(parsedFinal.semesterLine, 'Năm học 2026-2027 - Học kỳ 1');
  assert.equal(parsedFinal.courseName, 'Thực tập doanh nghiệp');
  assert.deepEqual(parsedFinal.studentIds, ['23021459', '23021604']);

  // Format 2: mid-term.xlsx (Nhapdiemthi)
  const wbMid = XLSX.utils.book_new();
  const wsMid = XLSX.utils.aoa_to_sheet([
    ['STT', 'Mã SV', 'Họ và tên', 'Ngày sinh', 'Lớp'],
    ['', '', '', '', ''],
    ['', '', '', '', ''],
    [1, '23020650', 'Nguyễn Công Quang Anh', '16/07/2005', 'QH-2023-I/CQ-I-IT20'],
    [2, '23020651', 'Nguyễn Dương Minh Anh', '28/10/2005', 'QH-2023-I/CQ-I-IT20'],
  ]);
  XLSX.utils.book_append_sheet(wbMid, wsMid, 'Nhapdiemthi');
  const bufMid = XLSX.write(wbMid, { type: 'array', bookType: 'xlsx' });

  const parsedMid = await parseUniversityRosterWorkbook(bufMid, '261_INT4003 80_mid-term.xlsx');
  assert.equal(parsedMid.courseCode, 'INT4003');
  assert.equal(parsedMid.classCode, '261_INT4003 80');
  assert.deepEqual(parsedMid.studentIds, ['23020650', '23020651']);
});

test('computeClassReconciliation and buildUetClassWorkbookBuffer produce exact UET administrative sheets', async () => {
  const lecturers: LecturerDirectoryItem[] = [
    { id: 1, name: 'TS. Alpha', email: 'alpha@vnu.edu.vn', work_unit: 'Khoa học Máy tính' },
    { id: 2, name: 'ThS. Beta', email: 'beta@vnu.edu.vn', work_unit: 'Hệ thống Thông tin' },
    { id: 3, name: 'CN. Zero', email: 'zero@vnu.edu.vn', work_unit: 'Bộ môn C' },
  ];
  const classInfo: LecturerSummaryClass = {
    id: 'cls-4002',
    campaignId: '2025-2026-summer:internship',
    semesterId: '2025-2026-summer',
    courseCode: 'INT4002',
    courseName: 'Thực tập Doanh nghiệp',
    section: 'legacy-2026',
    code: 'INT4002 legacy-2026',
    status: 'active',
    legacy: true,
  };
  const enrollments: LecturerSummaryEnrollment[] = [
    {
      id: 'e1', classId: 'cls-4002', classCode: 'INT4002 legacy-2026', courseCode: 'INT4002',
      studentId: '23021459', name: 'Bùi Khánh An', email: '23021459@vnu.edu.vn', className: 'QH-2023-I/CQ-I-CS1',
      primaryLecturerIds: [1], coLecturerIds: [2], primaryNames: 'TS. Alpha', coNames: 'ThS. Beta',
      hasPositiveScore: true, finalScore: 9.0, gradeStatus: 'complete',
    },
    {
      id: 'e2', classId: 'cls-4002', classCode: 'INT4002 legacy-2026', courseCode: 'INT4002',
      studentId: '22024526', name: 'Ngô Mạnh Tiến', email: '22024526@vnu.edu.vn', className: 'QH-2022-I/CQ-I-IS',
      primaryLecturerIds: [1], coLecturerIds: [], primaryNames: 'TS. Alpha', coNames: '',
      hasPositiveScore: true, finalScore: 8.5, gradeStatus: 'complete',
    },
    {
      id: 'e3', classId: 'cls-4002', classCode: 'INT4002 legacy-2026', courseCode: 'INT4002',
      studentId: '22028018', name: 'Nguyễn Việt Hùng', email: '22028018@vnu.edu.vn', className: 'QH-2022-I/CQ-I-C2',
      primaryLecturerIds: [3], coLecturerIds: [], primaryNames: 'CN. Zero', coNames: '',
      hasPositiveScore: false, finalScore: 0, gradeStatus: 'complete',
    },
  ];

  const counts = computeLecturerCounts(lecturers, enrollments, { countMode: 'scored' });
  assert.deepEqual(counts.get(1), { hd: 2, dhd: 0 });
  assert.deepEqual(counts.get(2), { hd: 0, dhd: 1 });
  assert.deepEqual(counts.get(3), { hd: 0, dhd: 0 });

  const result = computeClassReconciliation(classInfo, 'internship', enrollments, lecturers, {
    countMode: 'scored',
    onlyNonZeroLecturers: true,
    rosterFile: {
      fileName: '261_INT4002 80_final-score.xlsx',
      courseCode: 'INT4002',
      classCode: '261_INT4002 80',
      semesterLine: 'Năm học 2026-2027 - Học kỳ 1',
      courseName: 'Thực tập doanh nghiệp',
      studentIds: ['23021459', '23021604'],
    },
    includeExtraScoredOutsideRoster: true,
    displayClassCode: '261_INT4002 80',
    semesterLine: 'Năm học 2026-2027 - Học kỳ 1',
  });

  assert.equal(result.lecturerRows.length, 2);
  assert.equal(result.totalHd, 2);
  assert.equal(result.totalDhd, 1);
  assert.equal(result.extraGradedCount, 1);
  assert.deepEqual(result.rosterUnassignedStudentIds, ['23021604']);
  assert.equal(result.studentRows.find(s => s.studentId === '22024526')?.note, 'Ngoài BĐ lớp');
  assert.equal(result.studentRows.find(s => s.studentId === '23021459')?.note, '');

  const buffer = await buildUetClassWorkbookBuffer(result, {
    includeVerificationSheet: true,
    yearNumber: 2026,
  });
  const wbRead = new ExcelJS.Workbook();
  await wbRead.xlsx.load(buffer);
  assert.deepEqual(wbRead.worksheets.map(w => w.name), ['Giảng viên', 'Danh sách đối soát']);

  const ws1 = wbRead.getWorksheet('Giảng viên')!;
  assert.equal(ws1.getCell('A1').value, 'ĐẠI HỌC QUỐC GIA HÀ NỘI');
  assert.equal(ws1.getCell('D1').value, 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM');
  assert.equal(ws1.getCell('A4').value, 'DANH SÁCH GIẢNG VIÊN HƯỚNG DẪN THỰC TẬP');
  assert.equal(ws1.getCell('A6').value, 'Lớp học phần: 261_INT4002 80  -  Môn học: Thực tập doanh nghiệp');
  assert.equal(ws1.getCell('A8').font?.name, 'Times New Roman');
  assert.equal(ws1.getCell('E8').value, 'Số SV HD');
  assert.equal(ws1.getCell('F8').value, 'Số SV ĐHD');
  assert.equal(ws1.getCell('B9').value, 'TS. Alpha');
  assert.equal(ws1.getCell('E9').value, 2);
  assert.equal(ws1.getCell('F9').value, 0);
  assert.equal(ws1.getCell('B10').value, 'ThS. Beta');
  assert.equal(ws1.getCell('E10').value, 0);
  assert.equal(ws1.getCell('F10').value, 1);
  assert.equal(ws1.getCell('A11').value, 'Tổng cộng');
  assert.deepEqual(ws1.getCell('E11').value, { formula: 'SUM(E9:E10)', result: 2 });
  assert.deepEqual(ws1.getCell('F11').value, { formula: 'SUM(F9:F10)', result: 1 });

  const ws2 = wbRead.getWorksheet('Danh sách đối soát')!;
  assert.equal(ws2.getCell('B4').value, 'Mã SV');
  assert.equal(ws2.getCell('H4').value, 'Ghi chú');
  assert.equal(ws2.getCell('B5').value, '22024526');
  assert.equal(ws2.getCell('H5').value, 'Ngoài BĐ lớp');
  assert.equal(ws2.getCell('B6').value, '23021459');
  assert.equal(ws2.getCell('H6').value, '');
});
