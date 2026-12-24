import { useEffect, useId, useRef, useState } from 'react';
import { UserCheck } from 'lucide-react';
import { CampaignToolbarActions } from './CampaignLayoutContext';
import { EnrollmentDialog } from './EnrollmentDialog';
import type { AcademicClassSummary, LecturerInfo } from '../../shared/academic';
import { Button, FormField, toast } from '../../shared/ui';
import { academicApi } from './client';
import { academicInput } from './form';

const reasons: Record<string, string> = { same_work_unit: 'Cùng bộ môn', cross_work_unit: 'Khác bộ môn', missing_work_unit: 'Thiếu bộ môn', missing_primary: 'Chưa có GVHD', no_eligible_reviewer: 'Không có GV phù hợp', quota_exhausted: 'Hết chỉ tiêu', manual_preview: 'Khoa điều chỉnh' };
export function ReviewerPanel({ token, c, lecturers, quotas, refresh, disabled = false }: { token: string; c: AcademicClassSummary; lecturers: LecturerInfo[]; quotas: any[]; refresh: () => Promise<void>; disabled?: boolean }) {
  const [visible, setVisible] = useState(false);
  const triggerId = useId();
  const request = useRef<AbortController | null>(null), epoch = useRef(0);
  useEffect(() => () => { epoch.current++; request.current?.abort(); }, []);
  const [preview, setPreview] = useState<any>(null); const [overrides, setOverrides] = useState<Record<string, number | null>>({});
  const [scope, setScope] = useState('semester'); const [busy, setBusy] = useState(false); const [dirty, setDirty] = useState(false);
  const inspect = async (nextScope = scope, nextOverrides = overrides) => {
    request.current?.abort(); const abort = new AbortController(); request.current = abort; const version = ++epoch.current;
    setBusy(true);
    try {
      const result = await academicApi(token, `/api/admin/semesters/${c.semesterId}/reviewers/preview`, 'POST', { classIds: nextScope === 'class' ? [c.id] : undefined, overrides: Object.entries(nextOverrides).map(([enrollmentId, lecturerId]) => ({ enrollmentId, lecturerId })) }, abort.signal);
      if (version === epoch.current && !abort.signal.aborted) { setPreview(result); setDirty(false); }
    } catch (error: any) { if (error.name !== 'AbortError' && version === epoch.current) toast.error(error.message || 'Không tạo được phương án phân công.'); }
    finally { if (version === epoch.current) { setBusy(false); request.current = null; } }
  };
  const close = () => { if (request.current) { request.current.abort(); request.current = null; epoch.current++; setBusy(false); } setVisible(false); };
  const start = () => { setPreview(null); setOverrides({}); setScope('semester'); setDirty(false); setVisible(true); void inspect('semester', {}); };
  return <>
    <CampaignToolbarActions><Button id={triggerId} aria-label="Phân công GV nhận xét" variant="primary" leadingIcon={<UserCheck size={14} />} disabled={disabled || busy || c.status !== 'active'} onClick={start}>Phân công GVNX</Button></CampaignToolbarActions>
    {visible && <EnrollmentDialog title="Phân công GV nhận xét" close={close} returnFocus={()=>document.getElementById(triggerId)}><section className="space-y-4">
    <p className="text-sm text-slate-600 leading-relaxed">Hệ thống tối ưu phân công để <strong>số bài nhận xét xấp xỉ số sinh viên hướng dẫn</strong> (tính cả hướng dẫn chính và đồng hướng dẫn), đồng thời ưu tiên tối đa giảng viên cùng bộ môn trong ngưỡng tải cân bằng và luân chuyển sang bộ môn khác khi cần. Các phân công đã có được giữ nguyên; vui lòng rà soát rồi bấm <strong>Xác nhận phân công</strong>.</p>
    <div className="flex flex-wrap gap-3 items-end"><FormField label="Phạm vi"><select className={academicInput} disabled={busy} value={scope} onChange={e => { setScope(e.target.value); setPreview(null); setOverrides({}); setDirty(false); }}><option value="semester">Tất cả lớp trong nhóm môn</option><option value="class">Chỉ lớp {c.code}</option></select></FormField><Button disabled={disabled || busy || c.status !== 'active'} onClick={()=>inspect()}>{busy ? 'Đang xử lý…' : dirty ? 'Kiểm tra lại phương án' : 'Xem trước phân công'}</Button></div>
    {preview && <>
      {preview.stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
            <span className="text-slate-500 block">Đã đề xuất</span>
            <strong className="text-sm text-slate-900">{preview.stats.assigned} / {preview.rows.length}</strong>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
            <span className="text-slate-500 block">Cùng bộ môn</span>
            <strong className="text-sm text-emerald-700">{preview.stats.sameWorkUnit}</strong>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
            <span className="text-slate-500 block">Khác bộ môn</span>
            <strong className="text-sm text-amber-700">{preview.stats.crossWorkUnit}</strong>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
            <span className="text-slate-500 block">Lệch tối đa |PB − Mục tiêu|</span>
            <strong className={`text-sm ${preview.stats.maxAbsDiff <= 1 ? 'text-emerald-700' : 'text-amber-700'}`}>±{preview.stats.maxAbsDiff}</strong>
          </div>
        </div>
      )}
      {preview.summary?.length > 0 && (
        <details open className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <summary className="cursor-pointer px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-800 select-none">
            Đối soát cân bằng theo giảng viên ({preview.summary.length} giảng viên)
          </summary>
          <div className="overflow-x-auto max-h-56">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 text-slate-500 sticky top-0 border-b border-slate-200">
                <tr>
                  <th className="p-2.5 font-semibold">Giảng viên</th>
                  <th className="p-2.5 font-semibold">Bộ môn</th>
                  <th className="p-2.5 font-semibold text-right whitespace-nowrap">Hướng dẫn (Chính + ĐHD)</th>
                  <th className="p-2.5 font-semibold text-right whitespace-nowrap">Mục tiêu PB</th>
                  <th className="p-2.5 font-semibold text-right whitespace-nowrap">Phản biện (Trước → Sau)</th>
                  <th className="p-2.5 font-semibold text-right whitespace-nowrap">Chênh lệch</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {preview.summary.map((item: any) => {
                  const diff = Math.round((item.reviewsAfter - item.targetReviews) * 10) / 10;
                  const diffLabel = diff > 0 ? `+${diff}` : String(diff);
                  return (
                    <tr key={item.lecturerId} className="hover:bg-slate-50/60">
                      <td className="p-2.5 font-medium text-slate-900 whitespace-nowrap">
                        {item.name}
                        {item.maxReviews != null && <span className="ml-1.5 text-[10px] text-slate-500">(trần {item.maxReviews})</span>}
                      </td>
                      <td className="p-2.5 text-slate-500">{item.work_unit || '—'}</td>
                      <td className="p-2.5 text-right tabular-nums whitespace-nowrap">
                        <strong className="text-slate-900">{item.advisedCount}</strong>
                        <span className="text-slate-400 ml-1">({item.primaryCount}+{item.coCount})</span>
                      </td>
                      <td className="p-2.5 text-right tabular-nums text-slate-600">{item.targetReviews}</td>
                      <td className="p-2.5 text-right tabular-nums whitespace-nowrap">
                        <span className="text-slate-500">{item.reviewsBefore} → </span>
                        <strong className="text-[#034ea1]">{item.reviewsAfter}</strong>
                      </td>
                      <td className={`p-2.5 text-right tabular-nums font-semibold ${Math.abs(diff) <= 1 ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {diffLabel}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <div className="overflow-x-auto max-h-96 rounded-xl border border-slate-200 bg-white"><table className="w-full text-left text-sm"><thead className="bg-slate-50 sticky top-0 border-b border-slate-200"><tr><th className="p-3">Sinh viên / lớp</th><th className="p-3">GVNX dự kiến</th><th className="p-3">Tải</th><th className="p-3">Căn cứ</th></tr></thead><tbody>{preview.rows.map(row => <tr key={row.enrollmentId} className="border-b last:border-b-0"><td className="p-3"><strong>{row.studentName}</strong><div className="text-xs text-slate-500">{row.studentId} · {row.classCode}</div></td><td className="p-3"><select className={academicInput} disabled={busy} value={Object.prototype.hasOwnProperty.call(overrides, row.enrollmentId) ? overrides[row.enrollmentId] ?? '' : row.lecturerId ?? ''} onChange={e => { setOverrides(previous => ({ ...previous, [row.enrollmentId]: e.target.value ? Number(e.target.value) : null })); setDirty(true); }}><option value="">Chưa phân công</option>{preview.candidates.map(l => <option key={l.id} value={l.id}>{l.name} · {l.work_unit}</option>)}</select></td><td className="p-3 whitespace-nowrap">{row.loadBefore} → {row.loadAfter}</td><td className={`p-3 text-xs ${row.reason === 'same_work_unit' ? 'text-emerald-700' : 'text-amber-700'}`}>{reasons[row.reason] || row.reason}</td></tr>)}</tbody></table>{!preview.rows.length && <p className="p-4 text-slate-500">Không có sinh viên cần bổ sung GVNX.</p>}</div>
      <Button variant="primary" disabled={busy || dirty || c.status !== 'active' || !preview.rows.some(r => r.lecturerId != null)} onClick={async () => { setBusy(true); try { const result = await academicApi(token, `/api/admin/reviewer-previews/${preview.id}/apply`, 'POST'); toast.success(`Đã phân công ${result.assigned} sinh viên; ${result.unassigned} chưa phân công.`); setPreview(null); setOverrides({}); await refresh(); } catch (error: any) { toast.error(error.message || 'Phân công GVNX thất bại.'); } finally { setBusy(false); } }}>Xác nhận phân công</Button>
    </>}
    <details className="border-t pt-4"><summary className="cursor-pointer text-sm font-medium">Chỉ tiêu nhận xét theo giảng viên / học kỳ</summary><form className="space-y-3 mt-4" onSubmit={async event => { event.preventDefault(); const f = new FormData(event.currentTarget); setBusy(true); try { await academicApi(token, `/api/admin/semesters/${c.semesterId}/reviewer-quotas`, 'PUT', { quotas: lecturers.map(l => ({ lecturerId: l.id, maxReviews: f.get(String(l.id)) === '' ? null : Number(f.get(String(l.id))) })) }); setPreview(null); await refresh(); toast.success('Đã cập nhật chỉ tiêu. Tạo lại phương án phân công để dùng dữ liệu mới.'); } catch (error: any) { toast.error(error.message || 'Cập nhật chỉ tiêu thất bại.'); } finally { setBusy(false); } }}><p className="text-xs text-slate-500">Để trống nếu không giới hạn số lượng bài nhận xét; nhập 0 nếu giảng viên không nhận thêm bài. Thiết lập này không ảnh hưởng đến chỉ tiêu hướng dẫn Thực tập.</p><div className="grid md:grid-cols-3 gap-3 max-h-72 overflow-y-auto">{lecturers.filter(l => !/(^|\s)CN[.\s]/i.test(l.name)).map(l => <FormField key={l.id} label={l.name}><input className={academicInput} name={String(l.id)} type="number" min="0" step="1" defaultValue={quotas.find(q => q.lecturerId === l.id)?.maxReviews ?? ''} /></FormField>)}</div><Button type="submit" disabled={disabled || busy || c.status !== 'active'}>Lưu chỉ tiêu</Button></form></details>
  </section></EnrollmentDialog>}
  </>;
}
