import { AlertCircle, CheckCircle2, ClipboardCheck, Eye, GraduationCap } from 'lucide-react';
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
              className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-[#034ea1]"
            >
              <GraduationCap size={11} aria-hidden="true" />
              GVHD · 60%
            </span>
          );
        }
        if (role === 'reviewer') {
          return (
            <span
              key={role}
              className="inline-flex items-center gap-1 rounded-md border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[11px] font-semibold text-violet-700"
            >
              <ClipboardCheck size={11} aria-hidden="true" />
              GVNX · 40%
            </span>
          );
        }
        return (
          <span
            key={role}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600"
          >
            <Eye size={11} aria-hidden="true" />
            Đồng HD
          </span>
        );
      })}
    </div>
  );
}

export function lecturerRowAccentClass(roles: AssignmentRole[], active: boolean): string {
  if (!active || !roles.length) return '';
  if (roles.includes('primary')) return 'border-l-[3px] border-l-[#034ea1]';
  if (roles.includes('reviewer')) return 'border-l-[3px] border-l-violet-500';
  return 'border-l-[3px] border-l-slate-300';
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
  const selfClass =
    role === 'primary'
      ? 'font-semibold text-[#034ea1]'
      : role === 'reviewer'
      ? 'font-semibold text-violet-700'
      : 'font-semibold text-slate-800';
  return (
    <>
      {assigned.map((a, idx) => {
        const name = lecturers.find(l => l.id === a.lecturerId)?.name || 'Giảng viên';
        const isSelf = selfLecturerId != null && a.lecturerId === selfLecturerId;
        return (
          <span key={a.id || `${role}-${a.lecturerId}-${idx}`}>
            {idx > 0 && '; '}
            <span className={isSelf ? selfClass : undefined}>{name}</span>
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
  const tabs: { key: string; label: string; count?: number; activeClass: string; badgeClass: string }[] = [
    {
      key: '',
      label: 'Tất cả',
      count: summary?.all,
      activeClass: 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/80',
      badgeClass: 'bg-slate-100 text-slate-700',
    },
    {
      key: 'primary',
      label: 'Hướng dẫn · 60%',
      count: summary?.primary,
      activeClass: 'bg-white text-[#034ea1] shadow-xs ring-1 ring-blue-200',
      badgeClass: 'bg-blue-50 text-[#034ea1]',
    },
    {
      key: 'reviewer',
      label: 'Nhận xét · 40%',
      count: summary?.reviewer,
      activeClass: 'bg-white text-violet-700 shadow-xs ring-1 ring-violet-200',
      badgeClass: 'bg-violet-50 text-violet-700',
    },
    ...(showCo
      ? [
          {
            key: 'co',
            label: 'Đồng HD',
            count: summary?.co,
            activeClass: 'bg-white text-slate-800 shadow-xs ring-1 ring-slate-300',
            badgeClass: 'bg-slate-100 text-slate-600',
          },
        ]
      : []),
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
        className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100/80 p-1"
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
                active ? t.activeClass : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
              }`}
            >
              <span>{t.label}</span>
              {t.count != null && (
                <span
                  className={`rounded-full px-1.5 py-0.25 text-[10px] font-bold tabular-nums ${
                    active ? t.badgeClass : 'bg-slate-200/80 text-slate-600'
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
            ? 'border-amber-400 bg-amber-100 text-amber-950 shadow-2xs'
            : missingCount && missingCount > 0
            ? 'border-amber-200 bg-amber-50/80 text-amber-900 hover:bg-amber-100/80'
            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
        }`}
      >
        {missingCount === 0 && !myMissingActive ? (
          <CheckCircle2 size={13} className="text-emerald-600" aria-hidden="true" />
        ) : (
          <AlertCircle size={13} className={myMissingActive ? 'text-amber-700' : 'text-amber-600'} aria-hidden="true" />
        )}
        <span>Chưa chấm phần của tôi</span>
        {missingCount != null && (
          <span
            className={`rounded-full px-1.5 py-0.25 text-[10px] font-bold tabular-nums ${
              myMissingActive
                ? 'bg-amber-600 text-white'
                : missingCount > 0
                ? 'bg-amber-200/90 text-amber-950'
                : 'bg-emerald-100 text-emerald-700'
            }`}
          >
            {missingCount}
          </span>
        )}
      </button>
    </div>
  );
}
