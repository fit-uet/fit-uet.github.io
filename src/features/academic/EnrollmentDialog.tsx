import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { registerToastContainer } from '../../shared/ui';

export function EnrollmentDialog({ children, close, title, returnFocus, actions, busy = false, wide = false }: { children: ReactNode; close: () => void; title: string; returnFocus?: () => HTMLElement | null; actions?: ReactNode; busy?: boolean; wide?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const dismiss = useRef(close), focusTarget = useRef(returnFocus); dismiss.current = close; focusTarget.current = returnFocus;
  useEffect(() => {
    const previous = focusTarget.current?.() || document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const element = dialog.current;
    element?.showModal();
    const unregisterToast = registerToastContainer(element);
    return () => { unregisterToast(); element?.close(); document.body.style.overflow = overflow; if(previous?.isConnected)previous.focus(); };
  }, []);
  return <dialog ref={dialog} aria-label={title} onCancel={event => { event.preventDefault(); if(!busy)dismiss.current(); }} className={`fixed inset-0 m-auto rounded-2xl border border-slate-200 bg-slate-50 p-0 shadow-xl backdrop:bg-slate-900/45 ${wide ? 'w-[calc(100%-0.75rem)] sm:w-[calc(100%-1.5rem)] max-w-[1680px] max-h-[95dvh]' : 'w-[calc(100%-1rem)] sm:w-[calc(100%-3rem)] max-w-[1400px] max-h-[94dvh]'}`}>
    <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3">
      <h2 className="font-semibold text-sm text-slate-900 truncate">{title}</h2>
      <div className="flex items-center gap-2 shrink-0">
        {actions}
        <button type="button" aria-label={`Đóng ${title.toLocaleLowerCase('vi')}`} disabled={busy} onClick={close} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer disabled:opacity-50"><X size={18} /></button>
      </div>
    </div>
    <div className="p-3 sm:p-4">{children}</div>
  </dialog>;
}
