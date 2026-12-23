import { CampaignLegacyHeader } from '../../academic/CampaignLayoutContext';
import { useLegacyPager } from '../../academic/useLegacyPager';
import { PaginationControls } from '../../../shared';
import { apiFetch as fetch } from '../../../shared/utils/requestCache';
import { useLegacyPage, useLegacyMembership, legacyStudentInScope } from '../../academic/LegacyListScope';
import { matchesCourseCode } from '../../../shared/utils/format';
import { useCampaignNavigate as useNavigate } from '../../academic/useCampaignNavigate';
import { useState, useEffect, useMemo } from 'react';
import { RefreshCw, FileText, Download, ChevronLeft, Award, Clock, AlertCircle, Lock, Users, CheckCircle2 } from 'lucide-react';
import { saveAs } from 'file-saver';
import { API_BASE, PageDescriptionTooltip, CACHE_TTL, cachedJsonFetch } from '../../../shared';
import { SortableTh, cycleSort, compareSortValues, type SortDirection, type SortState } from '../../../shared/ui';
import { ReportReviewPanel, type ReviewTarget } from './ReportReviewPanel';

const SCORE_FIELDS = ['progress_score', 'report_score', 'company_score'] as const;
type ScoreField = typeof SCORE_FIELDS[number];

export function LecturerGradeView({ token, user, initialCourseCode = '' }: { token: string; user: any; initialCourseCode?: string }) {
  const navigate = useNavigate();
  const legacyMembership = useLegacyMembership();
  const [grades, setGrades] = useState<any[]>([]);
  const [gradeEdits, setGradeEdits] = useState<Record<string, any>>({});
  const [campaign, setCampaign] = useState<any>(null);
  const [loadingGrades, setLoadingGrades] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [scoreErrors, setScoreErrors] = useState<Record<string, string>>({});

  const [currentPage,setCurrentPage] = useLegacyPage();
  const [sortConfig, setSortConfig] = useState<SortState>(null);
  const paging = useLegacyPager(token, '/api/lecturer/grades', {page:currentPage,courseCode:initialCourseCode,sort:sortConfig?.key,direction:sortConfig?.dir});
  const handleSort = (key: string, defaultDir: SortDirection) => {
    setSortConfig(prev => cycleSort(prev, key, defaultDir));
    setCurrentPage(1);
  };
  const fetchGrades = () => {
    setLoadingGrades(true);
    paging.load()
      .then((data) => {
        const list = Array.isArray(data) ? data : [];
        setGrades(list.filter(row => legacyStudentInScope(legacyMembership, row.student_id) && (!initialCourseCode || matchesCourseCode(row.course_code, initialCourseCode))));
        setGradeEdits(
          Object.fromEntries(
            list.map((row: any) => [
              String(row.user_id),
              {
                progress_score: row.progress_score ?? '',
                report_score: row.report_score ?? '',
                company_score: row.company_score ?? '',
                comment: row.comment || '',
              },
            ])
          )
        );
        setScoreErrors({});
      })
      .catch(error => { if(error.name!=='AbortError')setGrades([]); })
      .finally(() => setLoadingGrades(false));
  };

  paging.bind(fetchGrades);
  useEffect(() => {
    fetchGrades();
    cachedJsonFetch<any>(`${API_BASE}/api/settings/campaign`, {
      cacheKey: 'settings:campaign',
      ttlMs: CACHE_TTL.campaign,
      headers: { Authorization: `Bearer ${token}` },
    }).then((data) => {
      if (data && !data.error) setCampaign(data);
    });
  }, [token, initialCourseCode, legacyMembership, paging.key]);

  const isRowGraded = (row: any) =>
    row.grade_status === 'submitted' ||
    (row.final_score !== null && row.final_score !== undefined && row.final_score !== '');

  const statusLabel = (status?: string, gradeStatus?: string, finalScore?: any) =>
    (gradeStatus === 'submitted' || (finalScore !== null && finalScore !== undefined && finalScore !== ''))
      ? 'Đã nộp điểm'
      : status === 'needs_revision'
      ? 'Cần nộp lại'
      : (status === 'submitted' || status === 'accepted')
      ? 'Chưa chấm điểm'
      : 'Chưa nộp';

  const gradeStatusLabel = (status?: string) =>
    status === 'submitted' ? 'Đã nộp điểm' : 'Chưa nhập';

  const gradingWindowStatus = useMemo(() => {
    if (user?.role === 'admin') return { status: 'open', message: '' };
    const openStr = String(campaign?.grading_open_at || '').trim();
    const closeStr = String(campaign?.grading_close_at || '').trim();
    if (!openStr && !closeStr) return { status: 'open', message: '' };
    const toUTC = (s: string) => (s ? new Date(s + ':00+07:00') : null);
    const now = new Date();
    const openUTC = openStr ? toUTC(openStr) : null;
    const closeUTC = closeStr ? toUTC(closeStr) : null;
    if (openUTC && now < openUTC) {
      return {
        status: 'not_open_yet',
        message: `Chưa đến thời gian nhập điểm học phần (Mở lúc: ${openStr.replace('T', ' ')} GMT+7).`,
      };
    }
    if (closeUTC && now > closeUTC) {
      return {
        status: 'closed',
        message: `Đã hết thời hạn nhập điểm học phần (Hạn cuối: ${closeStr.replace('T', ' ')} GMT+7). Vui lòng liên hệ Văn phòng Khoa nếu cần hỗ trợ.`,
      };
    }
    return {
      status: 'open',
      message: closeStr ? `Hạn chót nhập điểm: ${closeStr.replace('T', ' ')} (GMT+7)` : '',
    };
  }, [campaign, user?.role]);

  const previewFinalScore = (edit: any) => {
    const p = edit?.progress_score === '' ? null : Number(edit?.progress_score);
    const r = edit?.report_score === '' ? null : Number(edit?.report_score);
    const c = edit?.company_score === '' ? null : Number(edit?.company_score);
    if (![p, r, c].every((v) => v !== null && Number.isFinite(v) && v >= 0 && v <= 10)) return '-';
    // Làm tròn đến 1 chữ số sau phần thập phân theo quy chế đào tạo
    const score = Math.round(((p as number) * 0.2 + (r as number) * 0.2 + (c as number) * 0.6) * 10) / 10;
    return score.toFixed(1);
  };

  const updateGradeEdit = (userId: number, key: string, value: string) => {
    setGradeEdits((prev) => ({ ...prev, [userId]: { ...(prev[String(userId)] || {}), [key]: value } }));
  };

  const scoreErrorKey = (userId: number, field: ScoreField) => `${userId}:${field}`;
  const clearScoreError = (userId: number, field: ScoreField) => {
    const errorKey = scoreErrorKey(userId, field);
    setScoreErrors((prev) => {
      if (!prev[errorKey]) return prev;
      const next = { ...prev };
      delete next[errorKey];
      return next;
    });
  };

  const updateScoreEdit = (userId: number, field: ScoreField, value: string) => {
    if (value === '') {
      clearScoreError(userId, field);
      updateGradeEdit(userId, field, value);
      return;
    }
    const score = Number(value);
    if (!Number.isFinite(score) || score < 0 || score > 10) {
      setScoreErrors((prev) => ({ ...prev, [scoreErrorKey(userId, field)]: 'Từ 0 đến 10' }));
      return;
    }
    clearScoreError(userId, field);
    updateGradeEdit(userId, field, value);
  };

  const saveGrade = async (row: any) => {
    const edit = gradeEdits[String(row.user_id)] || {};
    const validationErrors: Record<string, string> = {};
    SCORE_FIELDS.forEach((field) => {
      const value = edit[field];
      const score = value === '' || value === null || value === undefined ? null : Number(value);
      if (score === null) validationErrors[scoreErrorKey(row.user_id, field)] = 'Bắt buộc';
      else if (!Number.isFinite(score) || score < 0 || score > 10) {
        validationErrors[scoreErrorKey(row.user_id, field)] = 'Từ 0 đến 10';
      }
    });
    const hasExistingInputError = SCORE_FIELDS.some((field) => scoreErrors[scoreErrorKey(row.user_id, field)]);
    if (Object.keys(validationErrors).length > 0 || hasExistingInputError) {
      if (Object.keys(validationErrors).length > 0) setScoreErrors((prev) => ({ ...prev, ...validationErrors }));
      return;
    }
    const key = `${row.user_id}:submit`;
    setSavingKey(key);
    try {
      const endpoint = `${API_BASE}/api/lecturer/grades/${row.user_id}/submit`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(edit),
      });
      const data = await res.json();
      if (!res.ok) return alert(data.error || 'Nộp điểm thất bại.');
      fetchGrades();
    } finally {
      setSavingKey(null);
    }
  };

  const downloadReport = async (row: any) => {
    const res = await fetch(`${API_BASE}/api/reports/final/${row.user_id}/download`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return alert('Không tải được báo cáo.');
    saveAs(await res.blob(), row.original_filename || `bao-cao-${row.student_id || row.user_id}.pdf`);
  };


  const [reviewIndex, setReviewIndex] = useState<number | null>(null);

  const rowToReviewTarget = (row: any): ReviewTarget => {
    const edit = gradeEdits[String(row.user_id)] || {};
    return {
      user_id: row.user_id,
      userId: row.user_id,
      student_name: row.student_name,
      studentName: row.student_name,
      student_id: row.student_id,
      studentId: row.student_id,
      class_name: row.class_name,
      className: row.class_name,
      course_code: row.course_code,
      internship_place: row.internship_place,
      report_status: row.report_status,
      reportStatus: row.report_status,
      report_filename: row.original_filename,
      report_file_size: row.file_size,
      report_submitted_at: row.report_submitted_at,
      lecturer_comment: edit.comment ?? row.comment,
      progress_score: edit.progress_score ?? row.progress_score,
      report_score: edit.report_score ?? row.report_score,
      company_score: edit.company_score ?? row.company_score,
      final_score: row.final_score,
      comment: edit.comment ?? row.comment,
      grade_status: row.grade_status,
      locked_at: row.locked_at,
      is_primary: row.advisor_role !== 'co',
      advisor_role: row.advisor_role,
    };
  };

  const sortedGrades = useMemo(() => {
    if (paging.page || !sortConfig) return grades;
    const rankReport = (s?: string) => (s === 'accepted' ? 3 : s === 'submitted' ? 2 : s === 'needs_revision' ? 1 : 0);
    const num = (v: any) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
    const val = (r: any) => {
      if (sortConfig.key === 'student') return `${r.student_name || ''} ${r.student_id || ''}`;
      if (sortConfig.key === 'report_status') return rankReport(r.report_status);
      if (['progress_score', 'report_score', 'company_score', 'final_score'].includes(sortConfig.key)) return num(r[sortConfig.key]);
      return r[sortConfig.key] || '';
    };
    return [...grades].sort((a, b) => compareSortValues(val(a), val(b), sortConfig.dir));
  }, [grades, paging.page, sortConfig]);

  const openReviewByIndex = (index: number) => {
    setReviewIndex(index);
  };

  const handlePrevStudent = () => {
    if (reviewIndex !== null && reviewIndex > 0) {
      setReviewIndex(reviewIndex - 1);
    }
  };

  const handleNextStudent = () => {
    if (reviewIndex !== null && reviewIndex < sortedGrades.length - 1) {
      setReviewIndex(reviewIndex + 1);
    }
  };

  const stats = {
    total: paging.page?.total ?? grades.length,
    missing: paging.summary?.grade_missing ?? grades.filter((row) => !row.grade_status || row.grade_status === 'missing').length,
    submitted: paging.summary?.graded ?? grades.filter((row) => row.grade_status === 'submitted').length,
    locked: paging.summary?.locked ?? grades.filter((row) => row.locked_at).length,
  };

  return (
    <>
      {/* Review Panel overlay */}
      {reviewIndex !== null && sortedGrades[reviewIndex] && (
        <ReportReviewPanel
          target={rowToReviewTarget(sortedGrades[reviewIndex])}
          token={token}
          onClose={() => setReviewIndex(null)}
          onReportStatusChange={fetchGrades}
          onGradeChange={fetchGrades}
          currentIndex={reviewIndex}
          totalCount={sortedGrades.length}
          onPrev={handlePrevStudent}
          onNext={handleNextStudent}
          hasPrev={reviewIndex > 0}
          hasNext={reviewIndex < sortedGrades.length - 1}
          windowClosed={gradingWindowStatus.status !== 'open'}
          windowMessage={gradingWindowStatus.message}
        />
      )}

      <div className="max-w-7xl mx-auto space-y-6 pb-12">
        {/* Banner cảnh báo thời hạn chấm điểm */}
        {gradingWindowStatus.status === 'closed' && (
          <div className="bg-[#fee2e2] border border-[#fecaca] text-[#d70015] rounded-2xl p-4 text-xs flex items-center gap-2.5 font-medium shadow-xs">
            <AlertCircle size={18} className="shrink-0 text-[#d70015]" />
            <div>
              <strong>Đã đóng cổng nhập điểm học phần:</strong> {gradingWindowStatus.message}
            </div>
          </div>
        )}

        {gradingWindowStatus.status === 'not_open_yet' && (
          <div className="bg-[#ffedd5] border border-[#ffe1a6] text-[#b25e00] rounded-2xl p-4 text-xs flex items-center gap-2.5 font-medium shadow-xs">
            <Clock size={18} className="shrink-0 text-[#b25e00]" />
            <div>
              <strong>Chưa mở cổng nhập điểm:</strong> {gradingWindowStatus.message}
            </div>
          </div>
        )}

        {gradingWindowStatus.status === 'open' && gradingWindowStatus.message && (
          <div className="bg-[#f0f9ff] border border-[#bae6fd] text-[#0369a1] rounded-2xl p-3 text-xs flex items-center gap-2.5 font-medium shadow-xs">
            <Clock size={15} className="shrink-0 text-[#0284c7]" />
            <div>
              <strong>Thời hạn chấm điểm:</strong> {gradingWindowStatus.message}
            </div>
          </div>
        )}
        {/* Apple Large Title & Navigation Toolbar */}
        <CampaignLegacyHeader><div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <button
              onClick={() => navigate(user?.role === 'admin' ? '/admin' : '/')}
              className="group inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium text-[#64748b] bg-white border border-black/[0.06] shadow-[0_1px_2px_rgba(0,0,0,0.04)] hover:text-[#0f172a] hover:bg-[#f8fafc] active:scale-[0.98] transition-all cursor-pointer mb-3"
            >
              <ChevronLeft size={14} className="group-hover:-translate-x-0.5 transition-transform" />
              {user?.role === 'admin' ? 'Quản trị hệ thống' : 'Trang chủ'}
            </button>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#034ea1]/10 text-[#034ea1] flex items-center justify-center shadow-inner shrink-0">
                <Award size={22} />
              </div>
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold text-[#0f172a] tracking-tight flex items-center gap-2">
                  Chấm điểm thực tập
                  <PageDescriptionTooltip
                    description={
                      <div>
                        <p>Chỉ giảng viên hướng dẫn chính được nhập và nộp điểm trên hệ thống.</p>
                        <p className="mt-1 font-semibold">Công thức: 20% định kỳ + 20% báo cáo + 60% doanh nghiệp/GVHD.</p>
                      </div>
                    }
                  />
                </h1>
              </div>
            </div>
          </div>

          <button
            onClick={fetchGrades}
            disabled={loadingGrades}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold text-[#0f172a] bg-white border border-black/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.04)] hover:bg-[#f8fafc] active:scale-[0.98] transition-all cursor-pointer self-start sm:self-auto"
          >
            <RefreshCw size={13} className={loadingGrades ? 'animate-spin text-[#034ea1]' : 'text-[#64748b]'} />
            Tải lại
          </button>
        </div></CampaignLegacyHeader>

        {/* Apple Executive KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-black/[0.06] rounded-2xl p-4.5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
            <div className="flex items-center justify-between text-[#64748b] text-[11px] font-bold uppercase tracking-wider mb-2">
              <span>Tổng sinh viên</span>
              <Users size={16} className="text-[#034ea1]" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-extrabold text-[#034ea1] tracking-tight">{stats.total}</span>
              <span className="text-xs text-[#64748b]">sinh viên</span>
            </div>
            <span className="text-[11px] text-[#034ea1] mt-1.5 font-medium">Danh sách sinh viên phân công</span>
          </div>

          <div className="bg-white border border-black/[0.06] rounded-2xl p-4.5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
            <div className="flex items-center justify-between text-[#64748b] text-[11px] font-bold uppercase tracking-wider mb-2">
              <span>Chưa có điểm</span>
              <Clock size={16} className="text-[#c2410c]" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-extrabold text-[#c2410c] tracking-tight">{stats.missing}</span>
              <span className="text-xs text-[#64748b]">sinh viên</span>
            </div>
            <span className="text-[11px] text-[#c2410c] mt-1.5 font-medium">Cần hoàn thành chấm điểm</span>
          </div>

          <div className="bg-white border border-black/[0.06] rounded-2xl p-4.5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
            <div className="flex items-center justify-between text-[#64748b] text-[11px] font-bold uppercase tracking-wider mb-2">
              <span>Đã nộp điểm</span>
              <CheckCircle2 size={16} className="text-[#15803d]" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-extrabold text-[#15803d] tracking-tight">{stats.submitted}</span>
              <span className="text-xs text-[#64748b]">sinh viên</span>
            </div>
            <span className="text-[11px] text-[#15803d] mt-1.5 font-medium">
              {stats.total > 0 ? `${Math.round((stats.submitted / stats.total) * 100)}% hoàn thành chấm` : 'Đã lưu điểm'}
            </span>
          </div>

          <div className="bg-white border border-black/[0.06] rounded-2xl p-4.5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
            <div className="flex items-center justify-between text-[#64748b] text-[11px] font-bold uppercase tracking-wider mb-2">
              <span>Khoa đã khóa</span>
              <Lock size={16} className="text-slate-700" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-extrabold text-slate-700 tracking-tight">{stats.locked}</span>
              <span className="text-xs text-[#64748b]">sinh viên</span>
            </div>
            <span className="text-[11px] text-slate-500 mt-1.5 font-medium">Điểm chính thức đã chốt</span>
          </div>
        </div>

        {/* Apple Inset Grouped Table */}
        <div className="bg-white border border-black/[0.06] rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.03)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-[#334155]">
              <thead className="bg-[#f8fafc] text-[11px] uppercase font-bold text-[#64748b] tracking-wider border-b border-black/[0.05] select-none">
                <tr>
                  <SortableTh label="Sinh viên" sortKey="student" sort={sortConfig} onSort={handleSort} className="px-5 py-3.5" />
                  <SortableTh label="Nơi thực tập" sortKey="internship_place" sort={sortConfig} onSort={handleSort} className="px-5 py-3.5" />
                  <SortableTh label="Báo cáo & Trạng thái" sortKey="report_status" defaultDir="desc" sort={sortConfig} onSort={handleSort} className="px-5 py-3.5" />
                  <SortableTh label="20% Định kỳ" sortKey="progress_score" defaultDir="desc" align="center" sort={sortConfig} onSort={handleSort} className="px-5 py-3.5" />
                  <SortableTh label="20% Báo cáo" sortKey="report_score" defaultDir="desc" align="center" sort={sortConfig} onSort={handleSort} className="px-5 py-3.5" />
                  <SortableTh label="60% Doanh nghiệp" sortKey="company_score" defaultDir="desc" align="center" sort={sortConfig} onSort={handleSort} className="px-5 py-3.5" title="Đánh giá của DN/GVHD (nếu thực tập ở Trường)" />
                  <SortableTh label="Tổng" sortKey="final_score" defaultDir="desc" align="center" sort={sortConfig} onSort={handleSort} className="px-5 py-3.5" />
                  <th className="px-5 py-3.5 text-right">Nhận xét & Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.04]">
                {loadingGrades ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-16 text-center text-[#64748b]">
                      Đang tải bảng điểm học phần...
                    </td>
                  </tr>
                ) : sortedGrades.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-16 text-center text-[#64748b]">
                      Chưa có sinh viên trong danh sách phụ trách.
                    </td>
                  </tr>
                ) : (
                  sortedGrades.map((row: any, idx: number) => {
                    const edit = gradeEdits[String(row.user_id)] || {};
                    const disabled = !!row.locked_at || gradingWindowStatus.status !== 'open';
                    const hasReport = !!row.report_status;

                    return (
                      <tr key={row.user_id} className="hover:bg-[#f8fafc]/60 transition-colors align-top">
                        <td className="px-5 py-4">
                          <div className="font-bold text-[#0f172a] text-xs">{row.student_name}</div>
                          <div className="text-xs text-[#64748b] font-mono mt-0.5">{row.student_id || '-'}</div>
                          <div className="text-[11px] text-[#64748b] mt-0.5">{row.class_name || '-'}</div>
                          {row.advisor_role === 'co' ? (
                            <span className="inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-purple-50 text-purple-700 border border-purple-200">
                              Đồng hướng dẫn
                            </span>
                          ) : (
                            <span className="inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-100">
                              Hướng dẫn chính
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-4 text-[#0f172a] font-medium max-w-[180px] truncate">
                          {row.internship_place || '-'}
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex flex-col gap-1 items-start">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                                isRowGraded(row)
                                  ? 'bg-[#dcfce7] text-[#1d833f] border-emerald-200/60'
                                  : row.report_status === 'needs_revision'
                                  ? 'bg-[#ffedd5] text-[#b25e00] border-amber-200/60'
                                  : (row.report_status === 'submitted' || row.report_status === 'accepted' || row.original_filename)
                                  ? 'bg-blue-50 text-blue-700 border-blue-200/60'
                                  : 'bg-[#fee2e2] text-[#b91c1c] border-red-200/60'
                              }`}
                            >
                              {statusLabel(row.report_status, row.grade_status, row.final_score)}
                            </span>

                            <div className="flex items-center gap-1 mt-0.5">
                              <span
                                className={`text-[10px] font-semibold ${
                                  row.grade_status === 'submitted'
                                    ? 'text-[#1d833f]'
                                    : 'text-[#64748b]'
                                }`}
                              >
                                {gradeStatusLabel(row.grade_status)}
                              </span>
                              {row.locked_at && (
                                <span className="text-[9px] font-bold text-[#b91c1c] bg-[#fee2e2] border border-[#fecaca] px-1.5 py-0.2 rounded-full inline-flex items-center gap-0.5">
                                  <Lock size={8} /> Đã khóa
                                </span>
                              )}
                            </div>

                            <div className="mt-1.5 flex items-center gap-1.5">
                              <button
                                onClick={() => openReviewByIndex(idx)}
                                className="inline-flex items-center gap-1 text-[#034ea1] hover:bg-[#034ea1]/15 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer bg-[#034ea1]/10 shadow-xs"
                              >
                                <FileText size={11} /> Xem & Chấm
                              </button>
                              {hasReport && (
                                <button
                                  onClick={() => downloadReport(row)}
                                  title="Tải file PDF"
                                  className="p-1 rounded-full text-[#64748b] hover:text-[#0f172a] hover:bg-black/[0.05] transition-colors cursor-pointer border border-black/[0.08]"
                                >
                                  <Download size={11} />
                                </button>
                              )}
                            </div>
                          </div>
                        </td>

                        {SCORE_FIELDS.map((field) => {
                          const errorKey = scoreErrorKey(row.user_id, field);
                          const error = scoreErrors[errorKey];
                          return (
                            <td key={field} className="px-3 py-4 text-center">
                              <input
                                type="number"
                                min="0"
                                max="10"
                                step="0.1"
                                inputMode="decimal"
                                disabled={disabled}
                                value={edit[field] ?? ''}
                                onChange={(e) => updateScoreEdit(row.user_id, field, e.target.value)}
                                className={`w-18 rounded-xl px-2 py-1.5 text-xs font-bold text-center outline-none transition-all disabled:bg-[#f8fafc] disabled:text-[#64748b] bg-[#f8fafc] focus:bg-white ${
                                  error
                                    ? 'border border-[#b91c1c] focus:ring-2 focus:ring-[#b91c1c]/20'
                                    : 'border border-black/[0.08] focus:border-[#034ea1] focus:ring-2 focus:ring-[#034ea1]/20'
                                }`}
                              />
                              {error && <div className="mt-1 text-[9px] text-[#b91c1c] font-semibold">{error}</div>}
                            </td>
                          );
                        })}

                        <td className="px-5 py-4 text-center">
                          <span className="font-mono font-black text-sm text-[#1d833f]">
                            {previewFinalScore(edit)}
                          </span>
                        </td>

                        <td className="px-5 py-4 text-right">
                          <div className="flex flex-col gap-2 items-end min-w-[180px]">
                            <input
                              disabled={disabled}
                              value={edit.comment ?? ''}
                              onChange={(e) => updateGradeEdit(row.user_id, 'comment', e.target.value)}
                              placeholder="Nhận xét của giảng viên..."
                              className="w-full border border-black/[0.08] rounded-xl px-3 py-1.5 text-xs bg-[#f8fafc] focus:bg-white focus:ring-2 focus:ring-[#034ea1]/20 focus:border-[#034ea1] outline-none transition-all disabled:bg-[#f8fafc] disabled:text-[#64748b]"
                            />
                            <div className="flex items-center gap-1.5">
                              <button
                                disabled={disabled || savingKey === `${row.user_id}:submit`}
                                onClick={() => saveGrade(row)}
                                className="rounded-full bg-[#034ea1] px-4 py-1 text-xs font-semibold text-white hover:bg-[#023a7a] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-xs active:scale-[0.98]"
                              >
                                {savingKey === `${row.user_id}:submit`
                                  ? 'Đang lưu...'
                                  : row.grade_status === 'submitted'
                                  ? 'Cập nhật điểm'
                                  : 'Nộp điểm'}
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            {paging.page && <PaginationControls total={paging.page.total} currentPage={currentPage} pageSize={25} onPageChange={setCurrentPage} label="dòng điểm" />}
          </div>
        </div>
      </div>
    </>
  );
}
