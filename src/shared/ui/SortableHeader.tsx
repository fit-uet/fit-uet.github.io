import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from './cn';

export type SortDirection = 'asc' | 'desc';
export type SortState = { key: string; dir: SortDirection } | null;

export function cycleSort(
  current: SortState,
  key: string,
  defaultDir: SortDirection = 'asc',
): SortState {
  if (!current || current.key !== key) return { key, dir: defaultDir };
  if (current.dir === defaultDir) return { key, dir: defaultDir === 'asc' ? 'desc' : 'asc' };
  return null;
}

export function compareSortValues(
  a: unknown,
  b: unknown,
  dir: SortDirection,
): number {
  const emptyA = a === null || a === undefined || a === '';
  const emptyB = b === null || b === undefined || b === '';
  if (emptyA && emptyB) return 0;
  if (emptyA) return 1;
  if (emptyB) return -1;

  let diff = 0;
  if (typeof a === 'number' && typeof b === 'number') {
    diff = a - b;
  } else {
    diff = String(a).localeCompare(String(b), 'vi', { numeric: true, sensitivity: 'base' });
  }
  return dir === 'asc' ? diff : -diff;
}

export function SortableTh({
  label,
  sortKey,
  sort,
  onSort,
  defaultDir = 'asc',
  align = 'left',
  className,
  title,
}: {
  label: string;
  sortKey: string;
  sort: SortState;
  onSort: (key: string, defaultDir: SortDirection) => void;
  defaultDir?: SortDirection;
  align?: 'left' | 'center' | 'right';
  className?: string;
  title?: string;
}) {
  const active = sort?.key === sortKey;
  const ariaSort = active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';

  return (
    <th
      aria-sort={ariaSort}
      title={title}
      className={cn(
        align === 'center' && 'text-center',
        align === 'right' && 'text-right',
        className,
      )}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey, defaultDir)}
        className={cn(
          'inline-flex items-center gap-1 cursor-pointer select-none transition-colors hover:text-[#034ea1] focus:outline-none focus-visible:underline',
          align === 'center' && 'justify-center',
          align === 'right' && 'justify-end ml-auto',
          active && 'text-[#034ea1]',
        )}
      >
        <span>{label}</span>
        {active ? (
          sort.dir === 'asc' ? (
            <ArrowUp size={12} aria-hidden="true" className="shrink-0 text-[#034ea1]" />
          ) : (
            <ArrowDown size={12} aria-hidden="true" className="shrink-0 text-[#034ea1]" />
          )
        ) : (
          <ArrowUpDown size={12} aria-hidden="true" className="shrink-0 text-slate-400/75" />
        )}
      </button>
    </th>
  );
}
