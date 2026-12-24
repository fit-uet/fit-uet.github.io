import { CheckCircle2, Filter } from 'lucide-react';
import type { AssignmentRole, EnrollmentView, LecturerInfo } from '../../shared/academic';
import type { RoleSummary } from './campaignPresentation';

export function LecturerRoleBadges({ roles }: { roles: AssignmentRole[] }) {
  if (!roles.length) return null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1">
      {roles.map(role => {
        if (role === 'primary') {
          return (
            <span
              key={role}
              className="inline-flex items-center rounded-md border border-[#034ea1]/20 bg-[#e8f1fb] px-1.5 py-0.5 text-[11px] font-semibold text-[#034ea1]"
            >
              GVHD · 60%
            </span>
          );
        }
        if (role === 'reviewer') {
          return (
            <span
              key={role}
              className="inline-flex items-center rounded-md border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-700"
            >
              GVNX · 40%
            </span>
          );
        }
        return (
          <span
            key={role}
            className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-500"
          >
            Đồng HD
          </span>
        );
      })}
    </div>
  );
}

export function HighlightedLecturerNames({
  enrollment,
  lecturers,
  role,
  selfLecturerId,
  emptyLabel = 'Chưa phân công',
}: {
  enrollment: EnrollmentView;
  lecturers: LecturerInfo[];
  role: AssignmentRole;
  selfLecturerId?: number;
  emptyLabel?: string;
}) {
  const assigned = enrollment.assignments.filter(a => a.role === role);
  if (!assigned.length) return <span className="text-slate-400">{emptyLabel}</span>;
  return (
    <>
      {assigned.map((a, idx) => {
        const name = lecturers.find(l => l.id === a.lecturerId)?.name || 'Giảng viên';
        const isSelf = selfLecturerId != null && a.lecturerId === selfLecturerId;
        return (
          <span key={a.id || `${role}-${a.lecturerId}-${idx}`}>
            {idx > 0 && '; '}
            <span className={isSelf ? 'font-semibold text-slate-900' : 'text-slate-600'}>{name}</span>
          </span>
        );
      })}
    </>
  );
}

export function RoleFilterBar({
  summary,
  myRole,
  gradeStatus,
  disabled,
  onSelectRole,
  onToggleMyMissing,
}: {
  summary?: RoleSummary;
  myRole: string;
  gradeStatus: string;
  disabled?: boolean;
  onSelectRole: (role: string) => void;
  onToggleMyMissing: () => void;
}) {
  const showCo = Boolean((summary && summary.co > 0) || myRole === 'co');
  const myMissingActive = gradeStatus === 'myMissing';
  const tabs: { key: string; label: string; count?: number }[] = [
    { key: '', label: 'Tất cả', count: summary?.all },
    { key: 'primary', label: 'Hướng dẫn · 60%', count: summary?.primary },
    { key: 'reviewer', label: 'Nhận xét · 40%', count: summary?.reviewer },
    ...(showCo ? [{ key: 'co', label: 'Đồng HD', count: summary?.co }] : []),
  ];

  const missingCount = summary?.myMissing;
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2"
      aria-label="Lọc nhanh theo vai trò phân công"
    >
      <div
        role="group"
        aria-label="Vai trò của tôi"
        className="inline-flex flex-wrap items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-100/90 p-1"
      >
        {tabs.map(t => {
          const active = myRole === t.key;
          return (
            <button
              key={t.key || 'all'}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => onSelectRole(t.key)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all cursor-pointer disabled:opacity-50 ${
                active
                  ? 'bg-white text-[#034ea1] shadow-2xs ring-1 ring-slate-200/90'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>{t.label}</span>
              {t.count != null && (
                <span
                  className={`text-[11px] font-semibold tabular-nums ${
                    active ? 'text-[#034ea1]/80' : 'text-slate-400'
                  }`}
                >
                  {t.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        disabled={disabled}
        aria-pressed={myMissingActive}
        onClick={onToggleMyMissing}
        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer disabled:opacity-50 ${
          myMissingActive
            ? 'border-[#034ea1]/35 bg-[#e8f1fb] text-[#034ea1]'
            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
        }`}
      >
        {missingCount === 0 && !myMissingActive ? (
          <CheckCircle2 size={13} className="text-emerald-600" aria-hidden="true" />
        ) : (
          <Filter size={13} className={myMissingActive ? 'text-[#034ea1]' : 'text-slate-400'} aria-hidden="true" />
        )}
        <span>Chưa chấm phần của tôi</span>
        {missingCount != null && (
          <span
            className={`rounded-full px-1.5 py-0.25 text-[11px] font-semibold tabular-nums ${
              myMissingActive
                ? 'bg-[#034ea1] text-white'
                : missingCount > 0
                ? 'bg-slate-100 text-slate-700'
                : 'bg-emerald-50 text-emerald-700'
            }`}
          >
            {missingCount}
          </span>
        )}
      </button>
    </div>
  );
}
