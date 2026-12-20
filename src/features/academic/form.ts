export const academicInput = 'w-full border border-slate-200 rounded-xl px-3 py-2 text-xs bg-white text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#034ea1]/20 focus:border-[#034ea1] transition-all shadow-xs disabled:bg-slate-50 disabled:text-slate-500';
export const isoLocal = (value: FormDataEntryValue | null) => {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  if (/(?:Z|[+-]\d\d:\d\d)$/.test(raw)) return raw;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(raw)) return `${raw}+07:00`;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) return `${raw}:00+07:00`;
  return raw;
};
