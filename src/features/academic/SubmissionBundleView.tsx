import { useEffect, useState } from 'react';
import { Download, ExternalLink, FileText, Presentation, Video, AlertCircle } from 'lucide-react';
import type { SubmissionVersion } from '../../shared/academic';
import { parseDriveUrl } from '../../shared/drive';
import { toast } from '../../shared/ui';
import { academicDownload } from './client';
import { PdfView } from './PdfView';

export type SubmissionMediaTab = 'pdf' | 'slides' | 'demo';

export function SubmissionBundleView({
  token,
  enrollmentId,
  version,
  showDriveTabs = true,
  initialTab = 'pdf',
  fillHeight = false,
}: {
  token: string;
  enrollmentId: string;
  version: SubmissionVersion;
  showDriveTabs?: boolean;
  initialTab?: SubmissionMediaTab;
  fillHeight?: boolean;
}) {
  const [activeTab, setActiveTab] = useState<SubmissionMediaTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [enrollmentId, version.id, initialTab]);

  if (!showDriveTabs) {
    return <PdfView token={token} enrollmentId={enrollmentId} version={version} fillHeight={fillHeight} />;
  }

  const tabs: { id: SubmissionMediaTab; label: string; ready: boolean; icon: typeof FileText }[] = [
    { id: 'pdf', label: 'Báo cáo PDF', ready: Boolean(version.objectKey), icon: FileText },
    { id: 'slides', label: 'Slide thuyết trình', ready: Boolean(version.slidesUrl), icon: Presentation },
    { id: 'demo', label: 'Video demo', ready: Boolean(version.demoUrl), icon: Video },
  ];

  const activeDriveUrl = activeTab === 'slides' ? version.slidesUrl : activeTab === 'demo' ? version.demoUrl : '';
  const activeDriveName =
    activeTab === 'slides'
      ? version.slidesName || 'Slide thuyết trình'
      : activeTab === 'demo'
        ? version.demoName || 'Video demo sản phẩm'
        : '';

  const renderDrivePane = (role: 'slides' | 'demo') => {
    const isSlides = role === 'slides';
    const rawUrl = isSlides ? version.slidesUrl : version.demoUrl;
    const fileName = (isSlides ? version.slidesName : version.demoName) || (isSlides ? 'Slide thuyết trình' : 'Video demo sản phẩm');

    if (!rawUrl) {
      const Icon = isSlides ? Presentation : Video;
      return (
        <div className={`${fillHeight ? 'flex-1 min-h-0' : 'p-10 sm:p-12'} bg-[#f8fafc]/60 p-10 text-center flex flex-col items-center justify-center`}>
          <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400 mb-3 shadow-2xs">
            <Icon size={24} />
          </div>
          <h4 className="text-sm font-bold text-slate-700">
            {isSlides ? 'Chưa có đường dẫn slide thuyết trình' : 'Chưa có đường dẫn video demo'}
          </h4>
          <p className="text-xs text-slate-500 mt-1 max-w-sm leading-relaxed">
            Phiên bản này chưa có liên kết Google Drive cho {isSlides ? 'slide thuyết trình' : 'video demo'}.
          </p>
        </div>
      );
    }

    const parsed = parseDriveUrl(rawUrl);

    if (!parsed?.previewUrl) {
      return (
        <div className={`${fillHeight ? 'flex-1 min-h-0 p-4' : 'p-4'} bg-white`}>
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2.5 text-xs text-amber-900">
            <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p>Liên kết đã nộp không hỗ trợ nhúng xem trực tiếp trên trang.</p>
              <a href={rawUrl} target="_blank" rel="noreferrer" className="font-semibold text-[#034ea1] underline inline-flex items-center gap-1">
                Mở liên kết trong tab mới <ExternalLink size={12} />
              </a>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className={fillHeight ? 'flex-1 min-h-0 flex flex-col bg-white' : 'flex flex-col bg-white'}>
        <iframe
          key={`${enrollmentId}:${version.id}:${role}`}
          title={`${isSlides ? 'Slide thuyết trình' : 'Video demo'} ${fileName}`.trim()}
          src={parsed.previewUrl}
          allow="autoplay; fullscreen"
          allowFullScreen
          referrerPolicy="no-referrer"
          className={
            fillHeight
              ? 'w-full flex-1 h-full min-h-0 border-0 bg-slate-950/5'
              : `w-full border-0 bg-slate-950/5 ${isSlides ? 'h-[76vh] min-h-[540px]' : 'h-[72vh] min-h-[480px]'}`
          }
        />
        <p className="shrink-0 px-3 py-1 bg-slate-50/90 border-t border-slate-100 text-[11px] text-slate-500 truncate">
          Nếu khung xem yêu cầu đăng nhập hoặc không hiển thị, vui lòng bấm <strong>Mở trong tab mới</strong> ở góc phải thanh công cụ.
        </p>
      </div>
    );
  };

  return (
    <div
      className={
        fillHeight
          ? 'flex-1 min-h-0 flex flex-col bg-white overflow-hidden'
          : 'rounded-xl border border-slate-200/90 overflow-hidden bg-white shadow-2xs flex flex-col'
      }
    >
      {/* Unified compact single-row toolbar: media tabs on the left, file metadata + action on the right */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-2.5 sm:px-3 py-1.5 border-b border-slate-200 bg-slate-50/85">
        <div
          role="tablist"
          aria-label="Tài liệu bài nộp"
          className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/60 p-0.5"
        >
          {tabs.map(({ id, label, ready, icon: Icon }) => {
            const selected = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  selected
                    ? 'bg-white text-[#034ea1] shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <Icon size={13} className={selected ? 'text-[#034ea1]' : 'text-slate-400'} />
                <span>{label}</span>
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-1.5 rounded-full ${ready ? 'bg-emerald-500' : 'bg-slate-300'}`}
                />
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 min-w-0">
          {activeTab === 'pdf' && version.objectKey ? (
            <>
              <span
                className="hidden xl:inline-block max-w-[260px] truncate text-[11px] text-slate-500"
                title={`${version.filename || 'Bao_cao.pdf'} (${(version.size / 1024 / 1024).toFixed(2)} MB)`}
              >
                {version.filename || 'Bao_cao.pdf'} · {(version.size / 1024 / 1024).toFixed(2)} MB
              </span>
              <button
                type="button"
                onClick={() =>
                  academicDownload(
                    token,
                    `/api/enrollments/${enrollmentId}/submissions/${version.id}/download`,
                    version.filename || 'report.pdf',
                  ).catch(e => toast.error(e.message || 'Không thể tải file PDF.'))
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold shadow-2xs transition-all cursor-pointer active:scale-[0.98] shrink-0"
              >
                <Download size={13} className="text-[#034ea1]" /> Tải file PDF
              </button>
            </>
          ) : activeDriveUrl ? (
            <>
              <span
                className="hidden xl:inline-block max-w-[260px] truncate text-[11px] text-slate-500"
                title={activeDriveName}
              >
                {activeDriveName}
              </span>
              <a
                href={activeDriveUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold shadow-2xs transition-all active:scale-[0.98] shrink-0"
              >
                <ExternalLink size={13} className="text-[#034ea1]" /> Mở trong tab mới
              </a>
            </>
          ) : null}
        </div>
      </div>

      {activeTab === 'pdf' ? (
        <PdfView token={token} enrollmentId={enrollmentId} version={version} hideHeader fillHeight={fillHeight} />
      ) : (
        renderDrivePane(activeTab)
      )}
    </div>
  );
}
