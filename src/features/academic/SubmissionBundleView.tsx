import { useEffect, useState } from 'react';
import { ExternalLink, FileText, Presentation, Video, AlertCircle } from 'lucide-react';
import type { SubmissionVersion } from '../../shared/academic';
import { parseDriveUrl } from '../../shared/drive';
import { PdfView } from './PdfView';

export type SubmissionMediaTab = 'pdf' | 'slides' | 'demo';

export function SubmissionBundleView({
  token,
  enrollmentId,
  version,
  showDriveTabs = true,
  initialTab = 'pdf',
}: {
  token: string;
  enrollmentId: string;
  version: SubmissionVersion;
  showDriveTabs?: boolean;
  initialTab?: SubmissionMediaTab;
}) {
  const [activeTab, setActiveTab] = useState<SubmissionMediaTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [enrollmentId, version.id, initialTab]);

  if (!showDriveTabs) {
    return <PdfView token={token} enrollmentId={enrollmentId} version={version} />;
  }

  const tabs: { id: SubmissionMediaTab; label: string; ready: boolean; icon: typeof FileText }[] = [
    { id: 'pdf', label: 'Báo cáo PDF', ready: Boolean(version.objectKey), icon: FileText },
    { id: 'slides', label: 'Slide thuyết trình', ready: Boolean(version.slidesUrl), icon: Presentation },
    { id: 'demo', label: 'Video demo', ready: Boolean(version.demoUrl), icon: Video },
  ];

  const renderDrivePane = (role: 'slides' | 'demo') => {
    const isSlides = role === 'slides';
    const rawUrl = isSlides ? version.slidesUrl : version.demoUrl;
    const fileName = (isSlides ? version.slidesName : version.demoName) || (isSlides ? 'Slide thuyết trình' : 'Video demo sản phẩm');

    if (!rawUrl) {
      const Icon = isSlides ? Presentation : Video;
      return (
        <div className="rounded-2xl border border-dashed border-slate-200/90 bg-[#f8fafc]/60 p-10 sm:p-12 text-center flex flex-col items-center justify-center">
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
    const kindLabel = parsed?.kind === 'google_slides' ? 'Google Slides' : 'Google Drive';

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#f8fafc] border border-slate-200/70 rounded-xl px-4 py-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                isSlides
                  ? 'bg-amber-50 text-amber-600 border-amber-100'
                  : 'bg-indigo-50 text-indigo-600 border-indigo-100'
              }`}
            >
              {isSlides ? <Presentation size={16} /> : <Video size={16} />}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-800 truncate" title={fileName}>
                {fileName}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {kindLabel} · Phiên bản {version.number}
              </p>
            </div>
          </div>

          <a
            href={rawUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold shadow-2xs transition-all active:scale-[0.98]"
          >
            <ExternalLink size={13} className="text-[#034ea1]" /> Mở trong tab mới
          </a>
        </div>

        {parsed?.previewUrl ? (
          <>
            <div className="rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs bg-white">
              <iframe
                key={`${enrollmentId}:${version.id}:${role}`}
                title={`${isSlides ? 'Slide thuyết trình' : 'Video demo'} ${fileName}`.trim()}
                src={parsed.previewUrl}
                allow="autoplay; fullscreen"
                allowFullScreen
                referrerPolicy="no-referrer"
                className={`w-full border-0 bg-slate-950/5 ${
                  isSlides ? 'h-[68vh] min-h-[500px]' : 'aspect-video min-h-[420px]'
                }`}
              />
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Nếu khung xem yêu cầu đăng nhập hoặc báo chưa có quyền truy cập, vui lòng bấm <strong>Mở trong tab mới</strong> (hoặc kiểm tra tài khoản Google đang đăng nhập trên trình duyệt).
            </p>
          </>
        ) : (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2.5 text-xs text-amber-900">
            <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p>Liên kết đã nộp không hỗ trợ nhúng xem trực tiếp trên trang.</p>
              <a href={rawUrl} target="_blank" rel="noreferrer" className="font-semibold text-[#034ea1] underline inline-flex items-center gap-1">
                Mở liên kết trong tab mới <ExternalLink size={12} />
              </a>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <div
        role="tablist"
        aria-label="Tài liệu bài nộp"
        className="flex flex-wrap gap-1.5 rounded-xl bg-slate-100/80 p-1 border border-slate-200/70"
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
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                selected
                  ? 'bg-white text-[#034ea1] shadow-2xs border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 border border-transparent'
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

      {activeTab === 'pdf'
        ? <PdfView token={token} enrollmentId={enrollmentId} version={version} />
        : renderDrivePane(activeTab)}
    </div>
  );
}
