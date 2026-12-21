import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, X, AlertTriangle, Info } from 'lucide-react';
import { cn } from './cn';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastOptions {
  title?: string;
  durationMs?: number;
  id?: string;
}

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  title?: string;
  message: string;
  durationMs: number;
  createdAt: number;
}

const DEFAULT_DURATIONS: Record<ToastVariant, number> = {
  success: 4500,
  info: 4500,
  warning: 6000,
  error: 7000,
};

const MAX_VISIBLE_TOASTS = 4;

type Listener = (items: ToastItem[]) => void;

let items: ToastItem[] = [];
let seq = 0;
const listeners = new Set<Listener>();
const timers = new Map<string, { handle: number; startedAt: number; remaining: number }>();
const containerStack: HTMLElement[] = [];
const containerListeners = new Set<(el: HTMLElement | null) => void>();

function notifyContainer() {
  const top = containerStack.at(-1) || null;
  for (const listener of containerListeners) listener(top);
}

export function registerToastContainer(el: HTMLElement | null) {
  if (!el) return () => {};
  containerStack.push(el);
  notifyContainer();
  return () => {
    const idx = containerStack.lastIndexOf(el);
    if (idx >= 0) containerStack.splice(idx, 1);
    notifyContainer();
  };
}

function emit() {
  const snapshot = items;
  for (const listener of listeners) listener(snapshot);
}

function clearTimer(id: string) {
  const entry = timers.get(id);
  if (entry) {
    window.clearTimeout(entry.handle);
    timers.delete(id);
  }
}

function startTimer(id: string, durationMs: number) {
  if (typeof window === 'undefined' || durationMs <= 0) return;
  clearTimer(id);
  const handle = window.setTimeout(() => {
    dismissToast(id);
  }, durationMs);
  timers.set(id, { handle, startedAt: Date.now(), remaining: durationMs });
}

function pauseTimer(id: string) {
  const entry = timers.get(id);
  if (!entry) return;
  window.clearTimeout(entry.handle);
  const elapsed = Date.now() - entry.startedAt;
  entry.remaining = Math.max(800, entry.remaining - elapsed);
}

function resumeTimer(id: string) {
  const entry = timers.get(id);
  if (!entry) return;
  startTimer(id, entry.remaining);
}

export function dismissToast(id?: string) {
  if (!id) {
    for (const existing of items) clearTimer(existing.id);
    items = [];
    emit();
    return;
  }
  clearTimer(id);
  const next = items.filter(t => t.id !== id);
  if (next.length !== items.length) {
    items = next;
    emit();
  }
}

export function pushToast(variant: ToastVariant, message: string, options: ToastOptions = {}): string {
  const text = String(message || '').trim();
  if (!text) return '';

  const durationMs = options.durationMs ?? DEFAULT_DURATIONS[variant];
  // Deduplicate identical active toast so rapid clicks refresh timer instead of stacking duplicates
  const existing = items.find(t => t.variant === variant && t.message === text && t.title === options.title);
  if (existing) {
    startTimer(existing.id, durationMs);
    return existing.id;
  }

  const id = options.id || `toast-${++seq}-${Date.now()}`;
  const entry: ToastItem = {
    id,
    variant,
    title: options.title,
    message: text,
    durationMs,
    createdAt: Date.now(),
  };

  items = [...items, entry];
  while (items.length > MAX_VISIBLE_TOASTS) {
    const oldest = items.shift();
    if (oldest) clearTimer(oldest.id);
  }
  emit();
  startTimer(id, durationMs);
  return id;
}

export const toast = {
  success: (message: string, options?: ToastOptions) => pushToast('success', message, options),
  error: (message: string, options?: ToastOptions) => pushToast('error', message, options),
  warning: (message: string, options?: ToastOptions) => pushToast('warning', message, options),
  info: (message: string, options?: ToastOptions) => pushToast('info', message, options),
  dismiss: dismissToast,
  clear: () => dismissToast(),
};

const VARIANT_STYLES: Record<
  ToastVariant,
  {
    card: string;
    iconBg: string;
    closeBtn: string;
    title: string;
    message: string;
  }
> = {
  success: {
    card: 'bg-[#ecfdf3] border-[#bbf7d0] text-[#14532d]',
    iconBg: 'bg-[#15803d] text-white',
    closeBtn: 'bg-[#ecfdf3] border-[#bbf7d0] text-[#15803d] hover:bg-[#dcfce7]',
    title: 'text-[#14532d]',
    message: 'text-[#166534]',
  },
  error: {
    card: 'bg-[#fef2f2] border-[#fecaca] text-[#7f1d1d]',
    iconBg: 'bg-[#dc2626] text-white',
    closeBtn: 'bg-[#fef2f2] border-[#fecaca] text-[#b91c1c] hover:bg-[#fee2e2]',
    title: 'text-[#7f1d1d]',
    message: 'text-[#991b1b]',
  },
  warning: {
    card: 'bg-[#fffbeb] border-[#fde68a] text-[#78350f]',
    iconBg: 'bg-[#d97706] text-white',
    closeBtn: 'bg-[#fffbeb] border-[#fde68a] text-[#b45309] hover:bg-[#fef3c7]',
    title: 'text-[#78350f]',
    message: 'text-[#92400e]',
  },
  info: {
    card: 'bg-[#eff6ff] border-[#bfdbfe] text-[#0d1d35]',
    iconBg: 'bg-[#034ea1] text-white',
    closeBtn: 'bg-[#eff6ff] border-[#bfdbfe] text-[#034ea1] hover:bg-[#dbeafe]',
    title: 'text-[#0d1d35]',
    message: 'text-[#1e3a8a]',
  },
};

function ToastIcon({ variant }: { variant: ToastVariant }) {
  const iconClass = VARIANT_STYLES[variant].iconBg;
  return (
    <span
      aria-hidden="true"
      className={cn('w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 shadow-2xs', iconClass)}
    >
      {variant === 'success' && <Check size={12} strokeWidth={3} />}
      {variant === 'error' && <X size={12} strokeWidth={3} />}
      {variant === 'warning' && <AlertTriangle size={11} strokeWidth={2.5} />}
      {variant === 'info' && <Info size={12} strokeWidth={2.75} />}
    </span>
  );
}

export function ToastViewport() {
  const [list, setList] = useState<ToastItem[]>(() => items);
  const [host, setHost] = useState<HTMLElement | null>(() => containerStack.at(-1) || null);

  useEffect(() => {
    listeners.add(setList);
    containerListeners.add(setHost);
    setList(items);
    setHost(containerStack.at(-1) || null);
    return () => {
      listeners.delete(setList);
      containerListeners.delete(setHost);
    };
  }, []);

  if (!list.length) return null;

  const content = (
    <div
      aria-label="Thông báo hệ thống"
      className="fixed bottom-5 right-5 z-[100] flex flex-col gap-3 w-[min(420px,calc(100vw-2rem))] pointer-events-none"
    >
      {list.map(item => {
        const style = VARIANT_STYLES[item.variant];
        const isAlert = item.variant === 'error';
        return (
          <div
            key={item.id}
            role={isAlert ? 'alert' : 'status'}
            aria-live={isAlert ? 'assertive' : 'polite'}
            data-toast-variant={item.variant}
            onMouseEnter={() => pauseTimer(item.id)}
            onMouseLeave={() => resumeTimer(item.id)}
            onFocus={() => pauseTimer(item.id)}
            onBlur={() => resumeTimer(item.id)}
            className={cn(
              'toast-enter pointer-events-auto relative rounded-2xl border px-4 py-3.5 shadow-[0_10px_28px_-8px_rgba(15,23,42,0.18)] flex items-start gap-3',
              style.card,
            )}
          >
            <button
              type="button"
              aria-label="Đóng thông báo"
              onClick={() => dismissToast(item.id)}
              className={cn(
                'absolute -top-2 -left-2 w-6 h-6 rounded-full border shadow-xs flex items-center justify-center transition-colors cursor-pointer',
                style.closeBtn,
              )}
            >
              <X size={12} strokeWidth={2.5} />
            </button>
            <ToastIcon variant={item.variant} />
            <div className="min-w-0 flex-1 text-sm leading-snug">
              {item.title && <p className={cn('font-semibold mb-0.5', style.title)}>{item.title}</p>}
              <p className={cn('font-medium break-words', style.message)}>{item.message}</p>
            </div>
          </div>
        );
      })}
    </div>
  );

  if (typeof document === 'undefined') return content;
  return createPortal(content, host || document.body);
}
