import { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, RefreshCw, Upload, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import {
  computeClassReconciliation,
  defaultDisplayClassCode,
  exportUetLecturerClasses,
  parseUniversityRosterWorkbook,
  type ClassReconciliationResult,
  type LecturerDirectoryItem,
  type LecturerSummaryClass,
  type LecturerSummaryEnrollment,
  type ParsedRosterFile,
  type StudentCountMode,
} from '../../../shared/utils/uetLecturerExport';

interface LecturerClassExportModalProps {
  open: boolean;
  onClose: () => void;
  campaignName: string;
  semesterName: string;
  semesterYear?: number;
  group: 'internship' | 'project';
  classes: LecturerSummaryClass[];
  enrollments: LecturerSummaryEnrollment[];
  lecturers: LecturerDirectoryItem[];
  initialCountMode: StudentCountMode;
}

export function LecturerClassExportModal({
  open,
  onClose,
  campaignName,
  semesterName,
  semesterYear,
  group,
  classes,
  enrollments,
  lecturers,
  initialCountMode,
}: LecturerClassExportModalProps) {
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [classCodeOverrides, setClassCodeOverrides] = useState<Record<string, string>>({});
  const [semesterLine, setSemesterLine] = useState(semesterName || '');
  const [countMode, setCountMode] = useState<StudentCountMode>(initialCountMode);
  const [onlyNonZero, setOnlyNonZero] = useState(true);
  const [includeVerificationSheet, setIncludeVerificationSheet] = useState(true);
  const [includeExtraScoredOutsideRoster, setIncludeExtraScoredOutsideRoster] = useState(true);
  const [rosterFiles, setRosterFiles] = useState<ParsedRosterFile[]>([]);
  const [rosterErrors, setRosterErrors] = useState<string[]>([]);
  const [parsingFiles, setParsingFiles] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCountMode(initialCountMode);
    setSemesterLine(prev => prev || semesterName || '');
    setSelectedClassIds(classes.map(c => c.id));
    setClassCodeOverrides(prev => {
      const next = { ...prev };
      for (const c of classes) {
        if (!(c.id in next)) {
          next[c.id] = defaultDisplayClassCode(c);
        }
      }
      return next;
    });
  }, [open, classes, semesterName, initialCountMode]);

  // Reset overrides when campaign changes
  useEffect(() => {
    setSemesterLine(semesterName || '');
    setRosterFiles([]);
    setRosterErrors([]);
    const nextOverrides: Record<string, string> = {};
    for (const c of classes) {
      nextOverrides[c.id] = defaultDisplayClassCode(c);
    }
    setClassCodeOverrides(nextOverrides);
    setSelectedClassIds(classes.map(c => c.id));
  }, [campaignName, semesterName]);

  const rosterByCourseCode = useMemo(() => {
    const map = new Map<string, ParsedRosterFile>();
    for (const rf of rosterFiles) {
      if (rf.courseCode) map.set(rf.courseCode.toUpperCase(), rf);
    }
    return map;
  }, [rosterFiles]);

  const unmatchedRosterFiles = useMemo(() => {
    const knownCodes = new Set(classes.map(c => c.courseCode.toUpperCase()));
    return rosterFiles.filter(rf => !rf.courseCode || !knownCodes.has(rf.courseCode.toUpperCase()));
  }, [rosterFiles, classes]);

  const classResults = useMemo<ClassReconciliationResult[]>(() => {
    return classes.map(cls => {
      const matchedRoster = rosterByCourseCode.get(cls.courseCode.toUpperCase());
      return computeClassReconciliation(cls, group, enrollments, lecturers, {
        countMode,
        onlyNonZeroLecturers: onlyNonZero,
        rosterFile: matchedRoster,
        includeExtraScoredOutsideRoster,
        displayClassCode: classCodeOverrides[cls.id],
        semesterLine,
      });
    });
  }, [
    classes,
    group,
    enrollments,
    lecturers,
    countMode,
    onlyNonZero,
    rosterByCourseCode,
    includeExtraScoredOutsideRoster,
    classCodeOverrides,
    semesterLine,
  ]);

  const selectedResults = useMemo(
    () => classResults.filter(r => selectedClassIds.includes(r.classInfo.id)),
    [classResults, selectedClassIds],
  );

  if (!open) return null;

  const toggleClass = (classId: string) => {
    setSelectedClassIds(prev => (prev.includes(classId) ? prev.filter(id => id !== classId) : [...prev, classId]));
  };

  const handleRosterUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setParsingFiles(true);
    setRosterErrors([]);
    const nextParsed: ParsedRosterFile[] = [];
    const errors: string[] = [];

    try {
      for (const file of Array.from(fileList)) {
        try {
          const parsed = await parseUniversityRosterWorkbook(await file.arrayBuffer(), file.name);
          if (parsed.studentIds.length === 0) {
            errors.push(`${file.name}: không tìm thấy danh sách Mã SV (8 chữ số).`);
            continue;
          }
          nextParsed.push(parsed);
        } catch (err: any) {
          errors.push(`${file.name}: ${err?.message || 'không đọc được file Excel.'}`);
        }
      }

      if (nextParsed.length > 0) {
        setRosterFiles(prev => {
          const merged = new Map<string, ParsedRosterFile>();
          for (const item of prev) merged.set(item.courseCode || item.fileName, item);
          for (const item of nextParsed) merged.set(item.courseCode || item.fileName, item);
          return Array.from(merged.values());
        });

        // Auto-fill displayClassCode and semesterLine from uploaded UET roster files
        setClassCodeOverrides(prev => {
          const updated = { ...prev };
          for (const parsed of nextParsed) {
            if (!parsed.courseCode || !parsed.classCode) continue;
            const matchedClass = classes.find(c => c.courseCode.toUpperCase() === parsed.courseCode.toUpperCase());
            if (matchedClass) {
              updated[matchedClass.id] = parsed.classCode;
            }
          }
          return updated;
        });

        const detectedSemester = nextParsed.find(p => p.semesterLine)?.semesterLine;
        if (detectedSemester) {
          setSemesterLine(detectedSemester);
        }
      }
      if (errors.length > 0) setRosterErrors(errors);
    } finally {
      setParsingFiles(false);
    }
  };

  const removeRosterFile = (fileName: string) => {
    setRosterFiles(prev => prev.filter(f => f.fileName !== fileName));
  };

  const handleExport = async () => {
    if (selectedResults.length === 0) return;
    setExporting(true);
    try {
      const zipBaseName = `Danh sach giang vien_${campaignName || 'theo_lop'}`;
      const detectedYear = Number(semesterLine.match(/\b(20\d{2})\b/)?.[1]) || (semesterYear ? semesterYear + 1 : new Date().getFullYear());
      await exportUetLecturerClasses(selectedResults, {
        includeVerificationSheet,
        zipBaseName,
        yearNumber: detectedYear,
      });
    } catch (e: any) {
      alert(e?.message || 'Không xuất được file Excel.');
    } finally {
      setExporting(false);
    }
  };

  const totalSelectedHd = selectedResults.reduce((acc, r) => acc + r.totalHd, 0);
  const totalSelectedDhd = selectedResults.reduce((acc, r) => acc + r.totalDhd, 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-5xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="text-[#034ea1]" size={20} />
              Xuất danh sách giảng viên theo lớp (chuẩn UET)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Đợt đang chọn: <strong className="text-slate-700">{campaignName}</strong> · Mẫu hành chính Times New Roman đen trắng (6 cột: STT, Họ và tên, Email, Đơn vị công tác, Số SV HD, Số SV ĐHD).
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            aria-label="Đóng"
          >
            <X size={20} />
          </button>
        </div>

        <div className="space-y-5 p-6">
          {/* 1. Header & Options */}
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Dòng Học kỳ / Năm học trên biên bản
              </label>
              <input
                type="text"
                value={semesterLine}
                onChange={e => setSemesterLine(e.target.value)}
                placeholder="Ví dụ: Năm học 2026-2027 - Học kỳ 1"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#034ea1] focus:outline-none focus:ring-2 focus:ring-[#034ea1]/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Điều kiện tính SV (khi không tải file Bảng điểm lớp)
              </label>
              <select
                value={countMode}
                onChange={e => setCountMode(e.target.value as StudentCountMode)}
                disabled={rosterFiles.length > 0 && classes.every(c => rosterByCourseCode.has(c.courseCode.toUpperCase()))}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#034ea1] focus:outline-none focus:ring-2 focus:ring-[#034ea1]/20 disabled:bg-slate-100 disabled:text-slate-500"
              >
                <option value="scored">Chỉ tính SV có điểm (&gt; 0)</option>
                <option value="assigned">Tất cả SV đã phân công chính thức</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
            <label className="flex items-center gap-2 font-medium cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyNonZero}
                onChange={e => setOnlyNonZero(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#034ea1] focus:ring-[#034ea1]"
              />
              Chỉ xuất giảng viên có số SV ≠ 0
            </label>
            <label className="flex items-center gap-2 font-medium cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeVerificationSheet}
                onChange={e => setIncludeVerificationSheet(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#034ea1] focus:ring-[#034ea1]"
              />
              Kèm sheet &ldquo;Danh sách đối soát&rdquo;
            </label>
            {rosterFiles.length > 0 && (
              <label className="flex items-center gap-2 font-medium cursor-pointer select-none text-amber-900">
                <input
                  type="checkbox"
                  checked={includeExtraScoredOutsideRoster}
                  onChange={e => setIncludeExtraScoredOutsideRoster(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#034ea1] focus:ring-[#034ea1]"
                />
                Cộng thêm SV có điểm (&gt; 0) ngoài BĐ lớp (ghi chú &ldquo;Ngoài BĐ lớp&rdquo;)
              </label>
            )}
          </div>

          {/* 2. Optional University Grade Sheet Reconciliation */}
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-slate-800">
                  Đối soát file Bảng điểm của Phòng Đào tạo (tuỳ chọn)
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Chọn cùng lúc các file <code className="text-slate-700">261_INT*_final-score.xlsx</code> hoặc <code className="text-slate-700">mid-term.xlsx</code> để tự lấy mã lớp học phần, lọc đúng sĩ số lớp và đánh dấu SV ngoài BĐ lớp (xử lý hoàn toàn trên trình duyệt).
                </p>
              </div>
              <label className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-xs hover:bg-slate-50 cursor-pointer whitespace-nowrap ${parsingFiles ? 'opacity-60 pointer-events-none' : ''}`}>
                {parsingFiles ? <RefreshCw size={14} className="animate-spin" /> : <Upload size={14} />}
                {parsingFiles ? 'Đang đọc file...' : 'Chọn file Bảng điểm (.xlsx)'}
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  multiple
                  className="hidden"
                  onChange={e => {
                    handleRosterUpload(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>

            {rosterFiles.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {rosterFiles.map(rf => {
                  const matched = classes.some(c => c.courseCode.toUpperCase() === rf.courseCode.toUpperCase());
                  return (
                    <span
                      key={rf.fileName}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                        matched
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-amber-200 bg-amber-50 text-amber-800'
                      }`}
                    >
                      {matched ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
                      <span className="font-medium">{rf.fileName}</span>
                      <span className="text-[11px] opacity-80">
                        ({rf.courseCode || 'Chưa rõ mã HP'} · {rf.studentIds.length} SV)
                      </span>
                      <button
                        type="button"
                        onClick={() => removeRosterFile(rf.fileName)}
                        className="ml-0.5 rounded p-0.5 hover:bg-black/10 cursor-pointer"
                        title="Bỏ file này"
                      >
                        <X size={12} />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            {(rosterErrors.length > 0 || unmatchedRosterFiles.length > 0) && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 space-y-1">
                {rosterErrors.map((err, i) => (
                  <div key={i}>{err}</div>
                ))}
                {unmatchedRosterFiles.map(rf => (
                  <div key={rf.fileName}>
                    File <strong>{rf.fileName}</strong> ({rf.courseCode || 'không nhận diện được mã HP'}) không khớp lớp học phần nào trong đợt hiện tại.
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 3. Class Selection & Live Preview */}
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="p-3 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={classes.length > 0 && selectedClassIds.length === classes.length}
                      onChange={e => setSelectedClassIds(e.target.checked ? classes.map(c => c.id) : [])}
                      className="h-4 w-4 rounded border-slate-300 text-[#034ea1] cursor-pointer"
                    />
                  </th>
                  <th className="p-3">Học phần</th>
                  <th className="p-3">Mã lớp (in trên biên bản)</th>
                  <th className="p-3">Nguồn đối soát</th>
                  <th className="p-3 text-center">Số GV</th>
                  <th className="p-3 text-center">Tổng SV HD</th>
                  <th className="p-3 text-center">Tổng SV ĐHD</th>
                  <th className="p-3">Lưu ý</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classResults.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-500">
                      Đợt học kỳ này chưa có lớp học phần nào.
                    </td>
                  </tr>
                ) : (
                  classResults.map(res => {
                    const checked = selectedClassIds.includes(res.classInfo.id);
                    return (
                      <tr key={res.classInfo.id} className={checked ? 'bg-white' : 'bg-slate-50/70 text-slate-400'}>
                        <td className="p-3 text-center">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleClass(res.classInfo.id)}
                            className="h-4 w-4 rounded border-slate-300 text-[#034ea1] cursor-pointer"
                          />
                        </td>
                        <td className="p-3">
                          <div className="font-semibold text-slate-900">{res.classInfo.courseCode}</div>
                          <div className="text-[11px] text-slate-500">{res.courseName}</div>
                        </td>
                        <td className="p-3">
                          <input
                            type="text"
                            value={classCodeOverrides[res.classInfo.id] ?? res.displayClassCode}
                            onChange={e =>
                              setClassCodeOverrides(prev => ({
                                ...prev,
                                [res.classInfo.id]: e.target.value,
                              }))
                            }
                            placeholder="VD: 261_INT3508 80"
                            className="w-44 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#034ea1] focus:outline-none"
                          />
                        </td>
                        <td className="p-3">
                          {res.matchedRosterFile ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                              File BĐ ({res.matchedRosterFile.studentIds.length} SV)
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-500">
                              Dữ liệu Web ({countMode === 'scored' ? 'điểm > 0' : 'đã phân công'})
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-center font-semibold text-slate-800">{res.lecturerRows.length}</td>
                        <td className="p-3 text-center font-semibold text-slate-800">{res.totalHd}</td>
                        <td className="p-3 text-center font-semibold text-slate-800">{res.totalDhd}</td>
                        <td className="p-3 text-[11px] space-y-0.5">
                          {res.extraGradedCount > 0 && (
                            <div className="text-amber-700 font-medium">
                              +{res.extraGradedCount} SV ngoài BĐ (có điểm)
                            </div>
                          )}
                          {res.rosterUnassignedStudentIds.length > 0 && (
                            <div
                              className="text-rose-700"
                              title={`MSSV trên BĐ lớp chưa có GVHD: ${res.rosterUnassignedStudentIds.join(', ')}`}
                            >
                              {res.rosterUnassignedStudentIds.length} SV trên BĐ chưa có GVHD
                            </div>
                          )}
                          {res.extraGradedCount === 0 && res.rosterUnassignedStudentIds.length === 0 && (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer */}
        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
          <div className="text-xs text-slate-600">
            Đã chọn <strong>{selectedResults.length}</strong> lớp · Tổng <strong>{totalSelectedHd}</strong> SV HD ·{' '}
            <strong>{totalSelectedDhd}</strong> SV ĐHD
            {selectedResults.length >= 2 && <span className="ml-1 text-slate-500">(đóng gói 1 file .zip)</span>}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={handleExport}
              disabled={exporting || selectedResults.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#034ea1] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#023a7a] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
            >
              {exporting ? <RefreshCw size={14} className="animate-spin" /> : <Download size={14} />}
              {exporting
                ? 'Đang tạo file...'
                : selectedResults.length >= 2
                  ? `Xuất ZIP (${selectedResults.length} lớp)`
                  : 'Xuất XLSX chuẩn UET'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
