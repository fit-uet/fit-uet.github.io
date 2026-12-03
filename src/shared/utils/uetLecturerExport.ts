import { cleanStudentName } from './format';

export interface LecturerDirectoryItem {
  id: number;
  name: string;
  email?: string | null;
  work_unit?: string | null;
}

export interface LecturerSummaryClass {
  id: string;
  campaignId: string;
  semesterId: string;
  courseCode: string;
  courseName: string;
  section: string;
  code: string;
  status: string;
  legacy: boolean;
}

export interface LecturerSummaryEnrollment {
  id: string;
  classId: string;
  classCode: string;
  courseCode: string;
  studentId: string;
  name: string;
  email: string;
  className: string;
  primaryLecturerIds: number[];
  coLecturerIds: number[];
  primaryNames: string;
  coNames: string;
  hasPositiveScore: boolean;
  finalScore: number | null;
  gradeStatus: string;
}

export interface ParsedRosterFile {
  fileName: string;
  courseCode: string;
  classCode: string;
  semesterLine: string;
  courseName: string;
  studentIds: string[];
}

export type StudentCountMode = 'scored' | 'assigned';

export interface ClassLecturerCountRow {
  lecturer: LecturerDirectoryItem;
  hdCount: number;
  dhdCount: number;
}

export interface ReconciledStudentRow extends LecturerSummaryEnrollment {
  displayName: string;
  inRoster: boolean;
  note: string;
}

export interface ClassReconciliationResult {
  classInfo: LecturerSummaryClass;
  group: 'internship' | 'project';
  displayClassCode: string;
  courseName: string;
  semesterLine: string;
  matchedRosterFile?: ParsedRosterFile;
  lecturerRows: ClassLecturerCountRow[];
  studentRows: ReconciledStudentRow[];
  totalHd: number;
  totalDhd: number;
  extraGradedCount: number;
  rosterUnassignedStudentIds: string[];
}

function normalizeHeader(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ');
}

export function defaultDisplayClassCode(classInfo: Pick<LecturerSummaryClass, 'code' | 'courseCode' | 'legacy'>): string {
  if (classInfo.legacy && /legacy/i.test(classInfo.code)) {
    return classInfo.courseCode;
  }
  return classInfo.code || classInfo.courseCode;
}

export function extractClassCodeFromFilename(fileName: string): string {
  const base = String(fileName || '')
    .replace(/\.[^.]+$/, '')
    .replace(/[_\-\s]+(mid[\s_-]?term|final[\s_-]?term|final[\s_-]?score|bang[\s_-]?diem)$/i, '')
    .trim();
  return base;
}

export function extractCourseCode(value: string): string {
  const upper = String(value || '').toUpperCase();
  const bounded = upper.match(/(?:^|[^A-Z0-9])(INT\d{4})(?:$|[^A-Z0-9])/);
  if (bounded) return bounded[1];
  const fallback = upper.match(/INT\d{4}/);
  return fallback ? fallback[0] : '';
}

export async function parseUniversityRosterWorkbook(
  buffer: ArrayBuffer | Uint8Array,
  fileName: string,
): Promise<ParsedRosterFile> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, defval: '' });

  let classCode = '';
  let semesterLine = '';
  let courseName = '';
  let headerRowIdx = -1;
  let studentIdColIdx = -1;

  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const row = rows[r] || [];
    for (let c = 0; c < row.length; c++) {
      const raw = String(row[c] ?? '').trim();
      if (!raw) continue;
      if (!classCode) {
        const mClass = raw.match(/^Lớp học phần\s*:\s*(.+)$/i);
        if (mClass) classCode = mClass[1].trim();
      }
      if (!semesterLine && /^Năm học\s+/i.test(raw)) {
        semesterLine = raw;
      }
      if (!courseName) {
        const mCourse = raw.match(/^Môn học\s*:\s*(.+)$/i);
        if (mCourse) courseName = mCourse[1].trim();
      }
      const norm = normalizeHeader(raw);
      if (headerRowIdx < 0 && ['ma sv', 'mssv', 'ma sinh vien', 'student id'].includes(norm)) {
        headerRowIdx = r;
        studentIdColIdx = c;
      }
    }
  }

  if (!classCode) {
    classCode = extractClassCodeFromFilename(fileName);
  }
  const courseCode = extractCourseCode(classCode) || extractCourseCode(fileName);

  const seen = new Set<string>();
  const studentIds: string[] = [];
  const startRow = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;

  for (let r = startRow; r < rows.length; r++) {
    const row = rows[r] || [];
    let found = '';
    if (studentIdColIdx >= 0) {
      const cell = String(row[studentIdColIdx] ?? '').trim();
      if (/^\d{8}$/.test(cell)) found = cell;
    } else {
      for (let c = 0; c < Math.min(row.length, 4); c++) {
        const cell = String(row[c] ?? '').trim();
        if (/^\d{8}$/.test(cell)) {
          found = cell;
          break;
        }
      }
    }
    if (found && !seen.has(found)) {
      seen.add(found);
      studentIds.push(found);
    }
  }

  return {
    fileName,
    courseCode,
    classCode,
    semesterLine,
    courseName,
    studentIds,
  };
}

export function computeLecturerCounts(
  lecturers: LecturerDirectoryItem[],
  enrollments: LecturerSummaryEnrollment[],
  options: {
    classId?: string;
    courseCode?: string;
    countMode: StudentCountMode;
  },
): Map<number, { hd: number; dhd: number }> {
  const counts = new Map<number, { hd: number; dhd: number }>();
  for (const l of lecturers) {
    counts.set(Number(l.id), { hd: 0, dhd: 0 });
  }
  for (const e of enrollments) {
    if (options.classId && e.classId !== options.classId) continue;
    if (options.courseCode && e.courseCode.toUpperCase() !== options.courseCode.toUpperCase()) continue;
    if (options.countMode === 'scored' && !e.hasPositiveScore) continue;
    for (const lid of e.primaryLecturerIds) {
      const cur = counts.get(lid) || { hd: 0, dhd: 0 };
      cur.hd += 1;
      counts.set(lid, cur);
    }
    for (const lid of e.coLecturerIds) {
      const cur = counts.get(lid) || { hd: 0, dhd: 0 };
      cur.dhd += 1;
      counts.set(lid, cur);
    }
  }
  return counts;
}

export function computeClassReconciliation(
  classInfo: LecturerSummaryClass,
  group: 'internship' | 'project',
  enrollments: LecturerSummaryEnrollment[],
  lecturers: LecturerDirectoryItem[],
  options: {
    countMode: StudentCountMode;
    onlyNonZeroLecturers: boolean;
    rosterFile?: ParsedRosterFile;
    includeExtraScoredOutsideRoster: boolean;
    displayClassCode?: string;
    semesterLine?: string;
  },
): ClassReconciliationResult {
  const classEnrollments = enrollments.filter(e => e.classId === classInfo.id);
  const rosterSet = options.rosterFile ? new Set(options.rosterFile.studentIds) : null;
  const lecturerOrder = new Map<number, number>();
  const lecturerById = new Map<number, LecturerDirectoryItem>();
  lecturers.forEach((l, idx) => {
    const id = Number(l.id);
    lecturerOrder.set(id, idx);
    lecturerById.set(id, l);
  });

  const includedStudents: ReconciledStudentRow[] = [];
  const matchedRosterIds = new Set<string>();
  const hdMap = new Map<number, number>();
  const dhdMap = new Map<number, number>();

  for (const e of classEnrollments) {
    const hasAdvisor = e.primaryLecturerIds.length > 0 || e.coLecturerIds.length > 0;
    if (!hasAdvisor) continue;

    let include = false;
    let inRoster = true;
    let note = '';

    if (rosterSet) {
      inRoster = rosterSet.has(e.studentId);
      if (inRoster) {
        include = true;
        matchedRosterIds.add(e.studentId);
      } else if (options.includeExtraScoredOutsideRoster && e.hasPositiveScore) {
        include = true;
        note = 'Ngoài BĐ lớp';
      }
    } else {
      include = options.countMode === 'assigned' || e.hasPositiveScore;
    }

    if (!include) continue;

    for (const lid of e.primaryLecturerIds) {
      hdMap.set(lid, (hdMap.get(lid) || 0) + 1);
    }
    for (const lid of e.coLecturerIds) {
      dhdMap.set(lid, (dhdMap.get(lid) || 0) + 1);
    }

    includedStudents.push({
      ...e,
      displayName: cleanStudentName(e.name, e.studentId, e.email),
      inRoster,
      note,
    });
  }

  // Sort verification students by primary lecturer order, then studentId
  includedStudents.sort((a, b) => {
    const ra = a.primaryLecturerIds.length ? (lecturerOrder.get(a.primaryLecturerIds[0]) ?? 99999) : 99999;
    const rb = b.primaryLecturerIds.length ? (lecturerOrder.get(b.primaryLecturerIds[0]) ?? 99999) : 99999;
    if (ra !== rb) return ra - rb;
    return String(a.studentId).localeCompare(String(b.studentId), 'vi', { numeric: true });
  });

  // Preserve directory order; also append any lecturer id referenced in assignments if missing from directory
  const allLecturerIds = new Set<number>([...lecturers.map(l => Number(l.id)), ...hdMap.keys(), ...dhdMap.keys()]);
  const orderedLecturers: LecturerDirectoryItem[] = [];
  for (const l of lecturers) {
    orderedLecturers.push(l);
  }
  for (const lid of allLecturerIds) {
    if (!lecturerById.has(lid)) {
      orderedLecturers.push({ id: lid, name: `Giảng viên #${lid}`, email: '', work_unit: '' });
    }
  }

  const lecturerRows: ClassLecturerCountRow[] = [];
  let totalHd = 0;
  let totalDhd = 0;
  for (const lecturer of orderedLecturers) {
    const id = Number(lecturer.id);
    const hdCount = hdMap.get(id) || 0;
    const dhdCount = dhdMap.get(id) || 0;
    if (options.onlyNonZeroLecturers && hdCount + dhdCount === 0) continue;
    lecturerRows.push({ lecturer, hdCount, dhdCount });
    totalHd += hdCount;
    totalDhd += dhdCount;
  }

  const rosterUnassignedStudentIds = options.rosterFile
    ? options.rosterFile.studentIds.filter(sid => !matchedRosterIds.has(sid))
    : [];

  return {
    classInfo,
    group,
    displayClassCode: (options.displayClassCode || '').trim() || options.rosterFile?.classCode || defaultDisplayClassCode(classInfo),
    courseName: options.rosterFile?.courseName || classInfo.courseName || classInfo.courseCode,
    semesterLine: (options.semesterLine || '').trim() || options.rosterFile?.semesterLine || '',
    matchedRosterFile: options.rosterFile,
    lecturerRows,
    studentRows: includedStudents,
    totalHd,
    totalDhd,
    extraGradedCount: includedStudents.filter(s => !s.inRoster).length,
    rosterUnassignedStudentIds,
  };
}

const THIN_BLACK_BORDER = {
  top: { style: 'thin' as const, color: { argb: 'FF000000' } },
  left: { style: 'thin' as const, color: { argb: 'FF000000' } },
  bottom: { style: 'thin' as const, color: { argb: 'FF000000' } },
  right: { style: 'thin' as const, color: { argb: 'FF000000' } },
};

export async function buildUetClassWorkbookBuffer(
  result: ClassReconciliationResult,
  options: {
    includeVerificationSheet: boolean;
    yearNumber?: number;
  },
): Promise<ArrayBuffer> {
  const mod = await import('exceljs');
  const ExcelJS = (mod as any).default ?? mod;
  const wb = new ExcelJS.Workbook();
  wb.calcProperties.fullCalcOnLoad = true;

  const yearNumber = options.yearNumber || new Date().getFullYear();
  const isProject = result.group === 'project';
  const docTitle = isProject
    ? 'DANH SÁCH GIẢNG VIÊN HƯỚNG DẪN THỰC HÀNH NGHIÊN CỨU'
    : 'DANH SÁCH GIẢNG VIÊN HƯỚNG DẪN THỰC TẬP';
  const verifyTitle = isProject
    ? 'DANH SÁCH SINH VIÊN ĐỐI SOÁT THỰC HÀNH NGHIÊN CỨU'
    : 'DANH SÁCH SINH VIÊN ĐỐI SOÁT HƯỚNG DẪN THỰC TẬP';

  const fOrg = { name: 'Times New Roman', size: 11, bold: false, color: { argb: 'FF000000' } };
  const fOrgBold = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF000000' } };
  const fTitle = { name: 'Times New Roman', size: 13, bold: true, color: { argb: 'FF000000' } };
  const fSub = { name: 'Times New Roman', size: 11, bold: false, color: { argb: 'FF000000' } };
  const fSubItalic = { name: 'Times New Roman', size: 11, italic: true, color: { argb: 'FF000000' } };
  const fTh = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF000000' } };
  const fTd = { name: 'Times New Roman', size: 11, bold: false, color: { argb: 'FF000000' } };
  const fTdBold = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF000000' } };

  const alCenter = { horizontal: 'center' as const, vertical: 'middle' as const, wrapText: true };
  const alLeft = { horizontal: 'left' as const, vertical: 'middle' as const, wrapText: true };

  // ==================== SHEET 1: Giảng viên ====================
  const ws1 = wb.addWorksheet('Giảng viên', {
    views: [{ showGridLines: true }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
      printTitlesRow: '8:8',
    },
  });

  ws1.columns = [
    { width: 6 },
    { width: 28 },
    { width: 28 },
    { width: 30 },
    { width: 12 },
    { width: 12 },
  ];

  ws1.mergeCells('A1:C1');
  ws1.getCell('A1').value = 'ĐẠI HỌC QUỐC GIA HÀ NỘI';
  ws1.getCell('A1').font = fOrg;
  ws1.getCell('A1').alignment = alCenter;

  ws1.mergeCells('D1:F1');
  ws1.getCell('D1').value = 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM';
  ws1.getCell('D1').font = fOrgBold;
  ws1.getCell('D1').alignment = alCenter;
  ws1.getRow(1).height = 18;

  ws1.mergeCells('A2:C2');
  ws1.getCell('A2').value = 'TRƯỜNG ĐẠI HỌC CÔNG NGHỆ';
  ws1.getCell('A2').font = fOrgBold;
  ws1.getCell('A2').alignment = alCenter;

  ws1.mergeCells('D2:F2');
  ws1.getCell('D2').value = 'Độc lập - Tự do - Hạnh phúc';
  ws1.getCell('D2').font = fOrgBold;
  ws1.getCell('D2').alignment = alCenter;
  ws1.getRow(2).height = 18;

  ws1.getRow(3).height = 10;

  ws1.mergeCells('A4:F4');
  ws1.getCell('A4').value = docTitle;
  ws1.getCell('A4').font = fTitle;
  ws1.getCell('A4').alignment = alCenter;
  ws1.getRow(4).height = 22;

  ws1.mergeCells('A5:F5');
  ws1.getCell('A5').value = result.semesterLine || '';
  ws1.getCell('A5').font = fSubItalic;
  ws1.getCell('A5').alignment = alCenter;
  ws1.getRow(5).height = 18;

  ws1.mergeCells('A6:F6');
  ws1.getCell('A6').value = `Lớp học phần: ${result.displayClassCode}  -  Môn học: ${result.courseName}`;
  ws1.getCell('A6').font = fSub;
  ws1.getCell('A6').alignment = alCenter;
  ws1.getRow(6).height = 18;

  ws1.getRow(7).height = 8;

  const hdrRow1 = 8;
  const headers1 = ['STT', 'Họ và tên', 'Email', 'Đơn vị công tác', 'Số SV HD', 'Số SV ĐHD'];
  ws1.getRow(hdrRow1).height = 26;
  headers1.forEach((label, idx) => {
    const cell = ws1.getCell(hdrRow1, idx + 1);
    cell.value = label;
    cell.font = fTh;
    cell.alignment = alCenter;
    cell.border = THIN_BLACK_BORDER;
  });

  const firstRow1 = hdrRow1 + 1;
  result.lecturerRows.forEach((item, idx) => {
    const r = firstRow1 + idx;
    ws1.getRow(r).height = 20;
    const vals = [
      idx + 1,
      item.lecturer.name || '',
      item.lecturer.email || '',
      item.lecturer.work_unit || '',
      item.hdCount,
      item.dhdCount,
    ];
    vals.forEach((val, cIdx) => {
      const cell = ws1.getCell(r, cIdx + 1);
      cell.value = val;
      cell.font = fTd;
      cell.alignment = cIdx === 0 || cIdx >= 4 ? alCenter : alLeft;
      cell.border = THIN_BLACK_BORDER;
      if (cIdx >= 4) cell.numFmt = '0';
    });
  });

  const lastRow1 = firstRow1 + Math.max(result.lecturerRows.length, 1) - 1;
  if (result.lecturerRows.length === 0) {
    ws1.mergeCells(`A${firstRow1}:F${firstRow1}`);
    const emptyCell = ws1.getCell(firstRow1, 1);
    emptyCell.value = 'Không có giảng viên trong phạm vi đã chọn.';
    emptyCell.font = fSubItalic;
    emptyCell.alignment = alCenter;
    for (let c = 1; c <= 6; c++) ws1.getCell(firstRow1, c).border = THIN_BLACK_BORDER;
  }

  const totRow1 = lastRow1 + 1;
  ws1.getRow(totRow1).height = 22;
  ws1.mergeCells(`A${totRow1}:D${totRow1}`);
  ws1.getCell(totRow1, 1).value = 'Tổng cộng';
  for (let c = 1; c <= 6; c++) {
    const cell = ws1.getCell(totRow1, c);
    cell.font = fTdBold;
    cell.alignment = alCenter;
    cell.border = THIN_BLACK_BORDER;
  }
  if (result.lecturerRows.length > 0) {
    ws1.getCell(totRow1, 5).value = { formula: `SUM(E${firstRow1}:E${lastRow1})`, result: result.totalHd };
    ws1.getCell(totRow1, 6).value = { formula: `SUM(F${firstRow1}:F${lastRow1})`, result: result.totalDhd };
  } else {
    ws1.getCell(totRow1, 5).value = 0;
    ws1.getCell(totRow1, 6).value = 0;
  }
  ws1.getCell(totRow1, 5).numFmt = '0';
  ws1.getCell(totRow1, 6).numFmt = '0';

  const sigRow = totRow1 + 2;
  ws1.mergeCells(`D${sigRow}:F${sigRow}`);
  ws1.getCell(sigRow, 4).value = `Hà Nội, ngày ... tháng ... năm ${yearNumber}`;
  ws1.getCell(sigRow, 4).font = fSubItalic;
  ws1.getCell(sigRow, 4).alignment = alCenter;
  ws1.getRow(sigRow).height = 18;

  ws1.mergeCells(`D${sigRow + 1}:F${sigRow + 1}`);
  ws1.getCell(sigRow + 1, 4).value = 'NGƯỜI LẬP BẢNG';
  ws1.getCell(sigRow + 1, 4).font = fOrgBold;
  ws1.getCell(sigRow + 1, 4).alignment = alCenter;
  ws1.getRow(sigRow + 1).height = 18;

  // ==================== SHEET 2: Danh sách đối soát ====================
  if (options.includeVerificationSheet) {
    const ws2 = wb.addWorksheet('Danh sách đối soát', {
      views: [{ showGridLines: true, state: 'frozen', ySplit: 4 }],
      pageSetup: {
        paperSize: 9,
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: { left: 0.45, right: 0.45, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
        printTitlesRow: '4:4',
      },
    });

    ws2.columns = [
      { width: 6 },
      { width: 12 },
      { width: 25 },
      { width: 21 },
      { width: 27 },
      { width: 27 },
      { width: 14 },
      { width: 18 },
    ];

    ws2.mergeCells('A1:H1');
    ws2.getCell('A1').value = verifyTitle;
    ws2.getCell('A1').font = fTitle;
    ws2.getCell('A1').alignment = alCenter;
    ws2.getRow(1).height = 22;

    ws2.mergeCells('A2:H2');
    const subParts = [result.semesterLine, `Lớp học phần: ${result.displayClassCode}`, `Môn học: ${result.courseName}`].filter(Boolean);
    ws2.getCell('A2').value = subParts.join('  -  ');
    ws2.getCell('A2').font = fSubItalic;
    ws2.getCell('A2').alignment = alCenter;
    ws2.getRow(2).height = 18;

    ws2.getRow(3).height = 8;

    const hdrRow2 = 4;
    const headers2 = ['STT', 'Mã SV', 'Họ và tên', 'Lớp', 'GVHD chính', 'Đồng hướng dẫn', 'Điểm tổng kết', 'Ghi chú'];
    ws2.getRow(hdrRow2).height = 26;
    headers2.forEach((label, idx) => {
      const cell = ws2.getCell(hdrRow2, idx + 1);
      cell.value = label;
      cell.font = fTh;
      cell.alignment = alCenter;
      cell.border = THIN_BLACK_BORDER;
    });

    const firstRow2 = hdrRow2 + 1;
    result.studentRows.forEach((s, idx) => {
      const r = firstRow2 + idx;
      ws2.getRow(r).height = 20;
      const vals = [
        idx + 1,
        s.studentId || '',
        s.displayName || s.name || '',
        s.className || '',
        s.primaryNames || '',
        s.coNames || '',
        s.finalScore != null ? Number(s.finalScore) : '',
        s.note || '',
      ];
      vals.forEach((val, cIdx) => {
        const cell = ws2.getCell(r, cIdx + 1);
        cell.value = val;
        cell.font = fTd;
        cell.alignment = [0, 1, 3, 6].includes(cIdx) ? alCenter : alLeft;
        cell.border = THIN_BLACK_BORDER;
        if (cIdx === 1) cell.numFmt = '@';
        if (cIdx === 6 && typeof val === 'number') cell.numFmt = '0.0';
      });
    });

    const lastRow2 = firstRow2 + Math.max(result.studentRows.length, 1) - 1;
    ws2.autoFilter = {
      from: { row: hdrRow2, column: 1 },
      to: { row: lastRow2, column: 8 },
    };
  }

  return wb.xlsx.writeBuffer();
}

export function sanitizeFilenameSegment(value: string): string {
  return String(value || 'lop')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function exportUetLecturerClasses(
  results: ClassReconciliationResult[],
  options: {
    includeVerificationSheet: boolean;
    zipBaseName: string;
    yearNumber?: number;
  },
): Promise<void> {
  if (results.length === 0) return;

  const fsMod = await import('file-saver');
  const saveAs = fsMod.saveAs || (fsMod as any).default?.saveAs || (fsMod as any).default;

  if (results.length === 1) {
    const item = results[0];
    const buffer = await buildUetClassWorkbookBuffer(item, options);
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    saveAs(blob, `Danh sach giang vien_${sanitizeFilenameSegment(item.displayClassCode)}.xlsx`);
    return;
  }

  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const usedNames = new Set<string>();

  for (const item of results) {
    const buffer = await buildUetClassWorkbookBuffer(item, options);
    const base = `Danh sach giang vien_${sanitizeFilenameSegment(item.displayClassCode)}`;
    let filename = `${base}.xlsx`;
    let suffix = 2;
    while (usedNames.has(filename.toLowerCase())) {
      filename = `${base}_${suffix}.xlsx`;
      suffix += 1;
    }
    usedNames.add(filename.toLowerCase());
    zip.file(filename, buffer);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  saveAs(zipBlob, `${sanitizeFilenameSegment(options.zipBaseName)}.zip`);
}
