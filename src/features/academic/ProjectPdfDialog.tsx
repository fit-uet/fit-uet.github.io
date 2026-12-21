import { useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { EnrollmentView } from '../../shared/academic';
import { Button, FormField, toast } from '../../shared/ui';
import { academicApi } from './client';
import { academicInput } from './form';
import { useCampaignLayout } from './CampaignLayoutContext';
import { gradeNames, projectVersionResult } from './campaignPresentation';
import { EnrollmentDialog } from './EnrollmentDialog';
import { SubmissionBundleView, type SubmissionMediaTab } from './SubmissionBundleView';

export function ProjectPdfDialog({
  token,
  id,
  initialTab = 'pdf',
  refresh,
  close,
}: {
  token: string;
  id: string;
  initialTab?: SubmissionMediaTab;
  refresh?: () => Promise<void>;
  close: () => void;
}) {
  const layout = useCampaignLayout();
  const meta = layout?.meta;
  const actor = layout?.actor;
  const [data, setData] = useState<EnrollmentView | null>(null);
  const [version, setVersion] = useState('');
  const [error, setError] = useState('');
  const [score, setScore] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [approving, setApproving] = useState(false);
  const [mobile, setMobile] = useState<'report' | 'grade'>('report');
  const baseline = useRef({ score: '', comment: '' });

  const roleFor = (e: EnrollmentView) =>
    e.myAssignment.includes('primary') ? 'advisor' : e.myAssignment.includes('reviewer') ? 'reviewer' : null;

  const install = (e: EnrollmentView) => {
    setData(e);
    const latestId = e.versions.at(-1)!.id;
    setVersion(latestId);
    const r = roleFor(e);
    const ev = r ? e.evaluations?.[latestId]?.[r] : null;
    baseline.current = {
      score: ev?.score == null ? '' : String(ev.score),
      comment: ev?.comment || '',
    };
    setScore(baseline.current.score);
    setComment(baseline.current.comment);
  };

  useEffect(() => {
    const a = new AbortController();
    setError('');
    academicApi<EnrollmentView>(token, `/api/enrollments/${id}`, 'GET', undefined, a.signal)
      .then(install)
      .catch(e => {
        if (e.name !== 'AbortError') setError(e.message);
      });
    return () => a.abort();
  }, [token, id]);

  const dirty = score !== baseline.current.score || comment !== baseline.current.comment;
  const discard = () => {
    setScore(baseline.current.score);
    setComment(baseline.current.comment);
  };

  const handleClose = () => {
    if (busy || approving) return;
    if (dirty && !window.confirm('Bạn có điểm hoặc nhận xét chưa lưu. Đóng mà không lưu?')) return;
    close();
  };

  const e = data;
  const c = meta?.classes.find(cls => cls.id === e?.classId);
  const current = e?.versions.at(-1);
  const v = e?.versions.find(item => item.id === version);
  const role = e ? roleFor(e) : null;
  const historical = !!v && v.id !== current?.id;
  const shown = e && v ? projectVersionResult(e, v.id) : { pair: {}, total: null };
  const writable = !meta || meta.campaign.status === 'active';
  const inWindow = !c || ((!c.settings.gradingOpenAt || Date.now() >= Date.parse(c.settings.gradingOpenAt)) && (!c.settings.gradingCloseAt || Date.now() <= Date.parse(c.settings.gradingCloseAt)));
  const canGrade = !!e && !!role && writable && inWindow && !e.lockedAt && !historical;

  const saveGrade = async () => {
    if (!e || !role || !current || busy) return;
    if (!dirty) return;
    if (score === '' || !Number.isFinite(Number(score)) || Number(score) < 0 || Number(score) > 10) {
      toast.warning('Nhập điểm trong khoảng 0–10.');
      return;
    }
    if (Number(score) === 0 && !comment.trim()) {
      toast.warning('Điểm 0 cần nhận xét / lý do.');
      return;
    }
    setBusy(true);
    try {
      const result = await academicApi<EnrollmentView>(
        token,
        `/api/enrollments/${e.id}/project-evaluations/${role}`,
        'PUT',
        {
          score: Number(score),
          comment,
          submissionVersionId: current.id,
          expectedRevision: e.revision,
        },
      );
      install(result);
      try {
        await refresh?.();
        toast.success('Đã lưu điểm về Khoa.');
      } catch {
        toast.warning('Đã lưu điểm về Khoa. Chưa tải lại được danh sách; dùng Tải lại để cập nhật.');
      }
    } catch (err: any) {
      toast.error(err.message || 'Lưu điểm thất bại.');
    } finally {
      setBusy(false);
    }
  };

  const approveTopic = async () => {
    if (!e || approving || busy) return;
    setApproving(true);
    try {
      const updated = await academicApi<EnrollmentView>(
        token,
        `/api/enrollments/${e.id}/topic/approve`,
        'POST',
        { expectedRevision: e.revision },
      );
      setData(updated);
      try {
        await refresh?.();
        toast.success(`Đã duyệt đề tài của ${e.name}.`);
      } catch {
        toast.warning(`Đã duyệt đề tài của ${e.name}. Chưa tải lại được danh sách.`);
      }
    } catch (err: any) {
      toast.error(err.message || 'Duyệt đề tài thất bại.');
    } finally {
      setApproving(false);
    }
  };

  const headerTitle = e ? `Báo cáo · ${e.name} (${e.studentId})` : 'Báo cáo';

  return (
    <EnrollmentDialog title={headerTitle} close={handleClose} busy={busy || approving} wide>
      {error ? (
        <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">{error}</p>
      ) : !e || !v || !current ? (
        <p role="status" className="p-8 text-center text-sm text-slate-500">Đang tải báo cáo…</p>
      ) : (
        <div className="space-y-3">
          {/* Compact student & version bar */}
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                <strong className="text-sm text-slate-900">{e.name}</strong>
                <span>·</span>
                <span className="font-mono">{e.studentId}</span>
                {c && <><span>·</span><span className="font-semibold text-slate-700">{c.code}</span></>}
              </div>
              <p className="text-xs sm:text-sm text-slate-700 mt-0.5 line-clamp-2" title={v.title || e.topic}>
                {v.title || e.topic || 'Chưa khai đề tài'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label className="text-xs font-medium text-slate-500 whitespace-nowrap" htmlFor="modal-report-version">
                Phiên bản
              </label>
              <select
                id="modal-report-version"
                aria-label="Phiên bản báo cáo"
                className="border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold bg-white text-slate-800 outline-none focus:border-[#034ea1]"
                value={version}
                onChange={ev => {
                  if (dirty && !window.confirm('Bạn có điểm chưa lưu. Chuyển phiên bản và bỏ thay đổi?')) return;
                  discard();
                  setVersion(ev.target.value);
                }}
              >
                {[...e.versions].reverse().map(ver => (
                  <option key={ver.id} value={ver.id}>
                    Phiên bản {ver.number}{ver.id === current.id ? ' · Hiện hành' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Mobile view switcher */}
          <div role="tablist" aria-label="Chế độ xem báo cáo và chấm điểm" className="flex gap-2 lg:hidden">
            {([['report', 'Báo cáo / Slide / Video'], ['grade', 'Đánh giá & Điểm']] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={mobile === key}
                onClick={() => setMobile(key)}
                className={`rounded-lg border px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                  mobile === key ? 'border-blue-200 bg-blue-50 text-[#034ea1]' : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Wide 2-column split: Left = Report/Slides/Video (~73%), Right = Grading Panel (340-370px) */}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_370px] items-start">
            <section
              aria-label="Tài liệu báo cáo"
              className={`${mobile === 'report' ? '' : 'hidden lg:block'} min-w-0 rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5`}
            >
              {historical && (
                <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Đang xem bản cũ (chỉ dùng để tham khảo, không thể nhập điểm).
                </p>
              )}
              <SubmissionBundleView token={token} enrollmentId={id} version={v} showDriveTabs initialTab={initialTab} />
            </section>

            <section
              aria-label="Đánh giá trong hộp thoại"
              className={`${mobile === 'grade' ? '' : 'hidden lg:block'} min-w-0 rounded-xl border border-slate-200 bg-white p-4 space-y-3.5 lg:sticky lg:top-16`}
            >
              {e.canSeeGrades ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2.5 rounded-xl bg-slate-50 border border-slate-100 p-3 text-xs">
                    <div>
                      <span className="text-slate-500 block">GVHD — 60%</span>
                      <strong className="text-base text-slate-900 mt-0.5 block">
                        {shown.pair.advisor?.score?.toFixed(1) ?? '—'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">GVNX — 40%</span>
                      <strong className="text-base text-slate-900 mt-0.5 block">
                        {shown.pair.reviewer?.score?.toFixed(1) ?? '—'}
                      </strong>
                    </div>
                  </div>
                  <p className="text-xs text-slate-600">
                    Tổng kết: <strong className="text-slate-900">{shown.total?.toFixed(1) ?? 'Chưa đủ điểm'}</strong> · {historical ? 'Lịch sử đánh giá · Chỉ xem' : gradeNames[e.gradeStatus]}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-500 leading-relaxed">
                  Giảng viên đồng hướng dẫn chỉ có quyền xem bài nộp, không xem hoặc nhập điểm đánh giá.
                </p>
              )}

              {e.topicPermissions?.canApprove && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-2 text-xs text-amber-900">
                  <p>Tên đề tài đang chờ GVHD chính duyệt.</p>
                  <Button size="sm" variant="primary" disabled={approving || busy} onClick={approveTopic} leadingIcon={<CheckCircle2 size={14} />}>
                    {approving ? 'Đang duyệt…' : 'Duyệt đề tài ngay'}
                  </Button>
                </div>
              )}

              {e.topicPermissions?.requiresResubmission && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5 leading-relaxed">
                  Bài nộp hiện tại thuộc tên đề tài cũ. Sinh viên cần xác nhận nộp lại bài theo đề tài mới trước khi giảng viên chấm điểm lớn hơn 0.
                </p>
              )}

              {role ? (
                <form
                  className="space-y-3 pt-1 border-t border-slate-100"
                  onSubmit={ev => {
                    ev.preventDefault();
                    void saveGrade();
                  }}
                >
                  <h3 className="text-sm font-bold text-slate-900">
                    Chấm điểm ({role === 'advisor' ? 'GVHD — 60%' : 'GVNX — 40%'})
                  </h3>
                  {!inWindow && <p className="text-xs text-amber-800">Chưa đến hoặc đã hết hạn chấm điểm.</p>}
                  {e.lockedAt && <p className="text-xs text-amber-800">Điểm đã khóa.</p>}
                  {!e.topicPermissions?.canGradeSubmitted && (
                    <p className="text-xs text-amber-800 leading-relaxed">
                      {c?.settings.allowSubmitWithoutTopicApproval
                        ? 'Sinh viên chưa có bộ bài nộp hợp lệ theo đề tài hiện tại. Trong trường hợp này, giảng viên chỉ có thể nhập điểm 0 kèm lý do cụ thể.'
                        : 'Sinh viên chưa có bộ bài nộp hợp lệ theo đề tài đã được duyệt. Trong trường hợp này, giảng viên chỉ có thể nhập điểm 0 kèm lý do cụ thể.'}
                    </p>
                  )}
                  <fieldset disabled={!canGrade || busy || approving} className="space-y-3">
                    <FormField label="Điểm (0–10)" required>
                      <input
                        aria-label={`Điểm ${role === 'advisor' ? 'GVHD' : 'GVNX'}`}
                        className={academicInput}
                        type="number"
                        min="0"
                        max={e.topicPermissions?.canGradeSubmitted ? 10 : 0}
                        step="any"
                        required
                        value={historical ? shown.pair[role]?.score ?? '' : score}
                        onChange={ev => setScore(ev.target.value)}
                      />
                    </FormField>
                    <FormField label="Nhận xét / lý do">
                      <textarea
                        aria-label="Nhận xét chấm điểm"
                        rows={5}
                        className={academicInput}
                        required={score !== '' && Number(score) === 0}
                        value={historical ? shown.pair[role]?.comment ?? '' : comment}
                        onChange={ev => setComment(ev.target.value)}
                        placeholder="Nhập nhận xét chuyên môn về báo cáo, slide và sản phẩm..."
                      />
                    </FormField>
                  </fieldset>
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" variant="primary" disabled={!canGrade || !dirty || busy || approving}>
                      {busy ? 'Đang lưu…' : 'Lưu điểm'}
                    </Button>
                    <Button type="button" disabled={!dirty || busy} onClick={discard}>
                      Hủy thay đổi
                    </Button>
                  </div>
                </form>
              ) : actor?.role === 'admin' ? (
                <p className="text-xs text-slate-500 leading-relaxed pt-2 border-t border-slate-100">
                  Quản trị viên chỉ theo dõi kết quả đánh giá; điểm số do giảng viên được phân công trực tiếp nhập theo đúng vai trò.
                </p>
              ) : null}
            </section>
          </div>
        </div>
      )}
    </EnrollmentDialog>
  );
}
