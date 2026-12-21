import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight } from 'lucide-react';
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
  hasPrev = false,
  hasNext = false,
  positionLabel,
  onMove,
  refresh,
  close,
}: {
  token: string;
  id: string;
  initialTab?: SubmissionMediaTab;
  hasPrev?: boolean;
  hasNext?: boolean;
  positionLabel?: string;
  onMove?: (direction: -1 | 1) => Promise<void> | void;
  refresh?: () => Promise<void>;
  close: () => void;
}) {
  const layout = useCampaignLayout();
  const meta = layout?.meta;
  const actor = layout?.actor;
  const [data, setData] = useState<EnrollmentView | null>(null);
  const [version, setVersion] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [moving, setMoving] = useState(false);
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
    setLoading(true);
    setError('');
    academicApi<EnrollmentView>(token, `/api/enrollments/${id}`, 'GET', undefined, a.signal)
      .then(e => {
        if (!a.signal.aborted) install(e);
      })
      .catch(e => {
        if (e.name !== 'AbortError') setError(e.message);
      })
      .finally(() => {
        if (!a.signal.aborted) setLoading(false);
      });
    return () => a.abort();
  }, [token, id]);

  const dirty = score !== baseline.current.score || comment !== baseline.current.comment;
  const discard = () => {
    setScore(baseline.current.score);
    setComment(baseline.current.comment);
  };

  const handleClose = () => {
    if (busy || approving || moving) return;
    if (dirty && !window.confirm('Bạn có điểm hoặc nhận xét chưa lưu. Đóng mà không lưu?')) return;
    close();
  };

  const handleMove = async (direction: -1 | 1, skipConfirm = false) => {
    if (!onMove || busy || approving || loading || moving) return;
    if (direction < 0 && !hasPrev) return;
    if (direction > 0 && !hasNext) return;
    if (!skipConfirm && dirty && !window.confirm('Bạn có điểm hoặc nhận xét chưa lưu. Chuyển sinh viên và bỏ thay đổi?')) return;
    if (dirty) discard();
    setMoving(true);
    try {
      await onMove(direction);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể chuyển sang sinh viên khác.');
    } finally {
      setMoving(false);
    }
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

  const saveGrade = async (): Promise<boolean> => {
    if (!e || !role || !current || busy || loading || moving) return false;
    if (!dirty) return true;
    if (score === '' || !Number.isFinite(Number(score)) || Number(score) < 0 || Number(score) > 10) {
      toast.warning('Nhập điểm trong khoảng 0–10.');
      return false;
    }
    if (Number(score) === 0 && !comment.trim()) {
      toast.warning('Điểm 0 cần nhận xét / lý do.');
      return false;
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
      return true;
    } catch (err: any) {
      toast.error(err.message || 'Lưu điểm thất bại.');
      return false;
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

  const headerContent = e ? (
    <div className="flex items-center gap-2 min-w-0">
      <h2 className="font-semibold text-sm text-slate-900 truncate">{e.name}</h2>
      <span className="text-xs font-mono text-slate-500 shrink-0">{e.studentId}</span>
      {c && (
        <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold shrink-0">
          {c.code}
        </span>
      )}
    </div>
  ) : (
    <h2 className="font-semibold text-sm text-slate-900 truncate">Báo cáo</h2>
  );

  const versionSelector = e && current ? (
    <select
      aria-label="Phiên bản báo cáo"
      className="border border-slate-200 rounded-lg px-2 py-1 text-xs font-semibold bg-white text-slate-800 outline-none focus:border-[#034ea1] max-w-[140px] sm:max-w-none"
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
  ) : null;

  const headerActions = (
    <div className="flex items-center gap-1.5 sm:gap-2">
      {onMove && (
        <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden">
          <button
            type="button"
            aria-label="Sinh viên trước"
            title="Sinh viên trước"
            disabled={!hasPrev || busy || approving || loading || moving}
            onClick={() => void handleMove(-1)}
            className="inline-flex items-center justify-center w-7 h-7 text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35 disabled:hover:bg-transparent cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <ChevronLeft size={16} />
          </button>
          {positionLabel && (
            <span className="px-2 text-[11px] font-semibold text-slate-600 tabular-nums border-x border-slate-200 leading-7 select-none">
              {positionLabel}
            </span>
          )}
          <button
            type="button"
            aria-label="Sinh viên tiếp"
            title="Sinh viên tiếp"
            disabled={!hasNext || busy || approving || loading || moving}
            onClick={() => void handleMove(1)}
            className="inline-flex items-center justify-center w-7 h-7 text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35 disabled:hover:bg-transparent cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}
      {versionSelector}
    </div>
  );

  return (
    <EnrollmentDialog
      title={headerTitle}
      headerContent={headerContent}
      actions={headerActions}
      close={handleClose}
      busy={busy || approving || moving}
      fullHeight
    >
      {error ? (
        <div className="p-4">
          <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">{error}</p>
        </div>
      ) : !e || !v || !current ? (
        <p role="status" className="p-8 text-center text-sm text-slate-500">Đang tải báo cáo…</p>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Mobile view switcher */}
          <div role="tablist" aria-label="Chế độ xem báo cáo và chấm điểm" className="shrink-0 flex gap-2 border-b border-slate-200 bg-white px-3 py-1.5 lg:hidden">
            {([['report', 'Báo cáo / Slide / Video'], ['grade', 'Đánh giá & Điểm']] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={mobile === key}
                onClick={() => setMobile(key)}
                className={`rounded-lg border px-3 py-1 text-xs font-semibold cursor-pointer ${
                  mobile === key ? 'border-blue-200 bg-blue-50 text-[#034ea1]' : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Edge-to-edge full-height 2-column split: Left = Report/Slides/Video (~76%), Right = Grading Panel (330-350px) */}
          <div className="flex-1 min-h-0 grid lg:grid-cols-[minmax(0,1fr)_330px] xl:grid-cols-[minmax(0,1fr)_350px]">
            <section
              aria-label="Tài liệu báo cáo"
              className={`${mobile === 'report' ? 'flex' : 'hidden lg:flex'} flex-col min-w-0 min-h-0 bg-white lg:border-r border-slate-200`}
            >
              {historical && (
                <p className="shrink-0 text-xs font-medium text-amber-800 bg-amber-50 border-b border-amber-200 px-3 py-1.5">
                  Đang xem bản cũ (chỉ dùng để tham khảo, không thể nhập điểm).
                </p>
              )}
              <SubmissionBundleView token={token} enrollmentId={id} version={v} showDriveTabs initialTab={initialTab} fillHeight />
            </section>

            <section
              aria-label="Đánh giá trong hộp thoại"
              className={`${mobile === 'grade' ? 'block' : 'hidden lg:block'} min-w-0 min-h-0 overflow-y-auto bg-slate-50/50 p-3.5 sm:p-4 space-y-3.5`}
            >
              {/* Topic displayed once in the grading sidebar */}
              <div className="rounded-xl border border-slate-200/80 bg-white p-3 space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Đề tài</p>
                <p className="text-xs sm:text-[13px] font-medium text-slate-800 leading-snug">
                  {v.title || e.topic || 'Chưa khai đề tài'}
                </p>
              </div>

              {e.topicPermissions?.canApprove && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-2 text-xs text-amber-900">
                  <p>Tên đề tài đang chờ GVHD chính duyệt.</p>
                  <Button size="sm" variant="primary" disabled={approving || busy} onClick={approveTopic} leadingIcon={<CheckCircle2 size={14} />}>
                    {approving ? 'Đang duyệt…' : 'Duyệt đề tài ngay'}
                  </Button>
                </div>
              )}

              {e.topicPermissions?.requiresResubmission && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5 leading-relaxed">
                  Bài nộp hiện tại thuộc tên đề tài cũ. Sinh viên cần xác nhận nộp lại bài theo đề tài mới trước khi giảng viên chấm điểm lớn hơn 0.
                </p>
              )}

              <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 space-y-3.5">
                {e.canSeeGrades ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2.5 rounded-lg bg-slate-50 border border-slate-100 px-3 py-2 text-xs">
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

                {role ? (
                  <form
                    className="space-y-3 pt-3 border-t border-slate-100"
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
                    <fieldset disabled={!canGrade || busy || approving || loading || moving} className="space-y-3">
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
                      <Button type="submit" variant="primary" disabled={!canGrade || !dirty || busy || approving || loading || moving}>
                        {busy ? 'Đang lưu…' : 'Lưu điểm'}
                      </Button>
                      {onMove && hasNext && (
                        <Button
                          type="button"
                          disabled={!canGrade || busy || approving || loading || moving}
                          onClick={async () => {
                            if (await saveGrade()) await handleMove(1, true);
                          }}
                        >
                          Lưu & tiếp theo
                        </Button>
                      )}
                      <Button type="button" disabled={!dirty || busy || loading || moving} onClick={discard}>
                        Hủy thay đổi
                      </Button>
                    </div>
                  </form>
                ) : actor?.role === 'admin' ? (
                  <p className="text-xs text-slate-500 leading-relaxed pt-2 border-t border-slate-100">
                    Quản trị viên chỉ theo dõi kết quả đánh giá; điểm số do giảng viên được phân công trực tiếp nhập theo đúng vai trò.
                  </p>
                ) : null}
              </div>
            </section>
          </div>
        </div>
      )}
    </EnrollmentDialog>
  );
}
