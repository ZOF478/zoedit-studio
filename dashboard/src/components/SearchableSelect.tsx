import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import {createPortal} from 'react-dom';
import {Check, ChevronDown, Loader2, RefreshCw, Search, X} from 'lucide-react';
import {useI18n} from '../i18n';

export type SearchableSelectOption = {
  value: string;
  label: string;
  description?: string;
  meta?: string;
  badge?: string;
  isFree?: boolean;
  disabled?: boolean;
  keywords?: string;
};

type PricingTier = 'all' | 'free' | 'paid';

interface SearchableSelectProps {
  options: SearchableSelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  pricing?: boolean;
  loading?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
  footer?: ReactNode;
  errorText?: string | null;
  ariaLabel?: string;
  menuMaxHeight?: number;
  className?: string;
  triggerClassName?: string;
}

type MenuPosition = {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
};

function matchesPricing(option: SearchableSelectOption, tier: PricingTier): boolean {
  if (tier === 'all') return true;
  if (tier === 'free') return option.isFree === true;
  return option.isFree !== true;
}

export function SearchableSelect({
  options,
  value,
  onChange,
  placeholder,
  searchPlaceholder,
  emptyMessage,
  disabled = false,
  pricing = false,
  loading = false,
  onRefresh,
  refreshing = false,
  footer,
  errorText,
  ariaLabel,
  menuMaxHeight = 360,
  className = '',
  triggerClassName = '',
}: SearchableSelectProps) {
  const {t} = useI18n();
  const listboxId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [tier, setTier] = useState<PricingTier>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState<MenuPosition | null>(null);

  const selected = options.find((option) => option.value === value);
  const freeCount = useMemo(
    () => options.filter((option) => option.isFree === true).length,
    [options],
  );
  const paidCount = options.length - freeCount;

  useEffect(() => {
    if (!pricing) return;
    if (tier === 'free' && freeCount === 0) setTier('all');
    if (tier === 'paid' && paidCount === 0) setTier('all');
  }, [freeCount, paidCount, pricing, tier]);

  const visibleOptions = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return options.filter((option) => {
      if (!matchesPricing(option, pricing ? tier : 'all')) return false;
      if (!needle) return true;
      const haystack = `${option.label} ${option.value} ${option.description ?? ''} ${
        option.meta ?? ''
      } ${option.badge ?? ''} ${option.keywords ?? ''}`.toLowerCase();
      return haystack.includes(needle);
    });
  }, [options, pricing, query, tier]);

  const selectedIndex = visibleOptions.findIndex((option) => option.value === value);

  useEffect(() => {
    if (!open) return;
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
  }, [open, selectedIndex]);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => searchRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    optionRefs.current[activeIndex]?.scrollIntoView({block: 'nearest'});
  }, [activeIndex, open]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 4;
    const edge = 12;
    const spaceBelow = window.innerHeight - rect.bottom - edge;
    const spaceAbove = rect.top - edge;
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
    const available = Math.max(160, Math.min(menuMaxHeight, openUp ? spaceAbove : spaceBelow));
    const width = Math.max(220, Math.min(rect.width, window.innerWidth - edge * 2));
    const left = Math.max(edge, Math.min(rect.left, window.innerWidth - width - edge));
    setPosition({
      left,
      width,
      ...(openUp
        ? {bottom: window.innerHeight - rect.top + gap}
        : {top: rect.bottom + gap}),
      maxHeight: available,
    });
  }, [menuMaxHeight]);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, updatePosition]);

  const selectOption = (option: SearchableSelectOption) => {
    if (option.disabled) return;
    onChange(option.value);
    setOpen(false);
    setQuery('');
  };

  const handleSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((current) =>
        visibleOptions.length === 0 ? 0 : Math.min(visibleOptions.length - 1, current + 1),
      );
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((current) => Math.max(0, current - 1));
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(Math.max(0, visibleOptions.length - 1));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const option = visibleOptions[activeIndex];
      if (option) selectOption(option);
    }
  };

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setOpen(true);
    }
  };

  const filterButton = (target: PricingTier, label: string, count: number) => {
    const active = tier === target;
    const unavailable = target !== 'all' && count === 0;
    return (
      <button
        type="button"
        disabled={unavailable}
        onClick={() => {
          setTier(target);
          setActiveIndex(0);
        }}
        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
          active
            ? target === 'free'
              ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-100'
              : target === 'paid'
                ? 'border-amber-400/50 bg-amber-500/15 text-amber-100'
                : 'border-sky-400/50 bg-sky-500/15 text-sky-100'
            : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-slate-200'
        } ${unavailable ? 'cursor-not-allowed opacity-35' : 'cursor-pointer'}`}
        title={
          unavailable
            ? t('لا توجد عناصر في هذه الفئة', 'No items in this tier')
            : label
        }
      >
        {label}
        <span className="font-mono text-[9px] tabular-nums opacity-70">{count}</span>
      </button>
    );
  };

  const menu = open && position ? (
    <div
      ref={menuRef}
      className="fixed z-[1000] flex flex-col overflow-hidden rounded-xl border border-white/15 bg-[#10141D] shadow-2xl"
      style={{
        left: position.left,
        width: position.width,
        ...(position.top !== undefined ? {top: position.top} : {bottom: position.bottom}),
        maxHeight: position.maxHeight,
      }}
    >
      <div className="flex shrink-0 items-center gap-1.5 border-b border-white/8 p-2">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
            style={{insetInlineStart: 9}}
          />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder={searchPlaceholder ?? t('ابحث...', 'Search...')}
            aria-label={t('بحث', 'Search')}
            aria-controls={listboxId}
            aria-activedescendant={
              visibleOptions[activeIndex]
                ? `${listboxId}-option-${activeIndex}`
                : undefined
            }
            className="w-full min-w-0 rounded-lg border border-white/10 bg-[#0B0E14] py-1.5 pe-8 ps-8 text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setActiveIndex(0);
                searchRef.current?.focus();
              }}
              aria-label={t('مسح البحث', 'Clear search')}
              className="absolute top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200 cursor-pointer"
              style={{insetInlineEnd: 8}}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
        {onRefresh ? (
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            aria-label={t('تحديث القائمة', 'Refresh list')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#0B0E14] text-slate-300 hover:border-sky-400/40 hover:text-slate-100 disabled:opacity-50 cursor-pointer"
          >
            {refreshing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
          </button>
        ) : null}
      </div>

      {pricing ? (
        <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-white/8 px-2 py-1.5">
          {filterButton('all', t('الكل', 'All'), options.length)}
          {filterButton('free', t('مجاني', 'Free'), freeCount)}
          {filterButton('paid', t('مدفوع', 'Paid'), paidCount)}
          <span className="ms-auto font-mono text-[10px] text-slate-500 tabular-nums">
            {visibleOptions.length}
          </span>
        </div>
      ) : null}

      <div
        id={listboxId}
        role="listbox"
        aria-label={ariaLabel ?? placeholder ?? t('اختر عنصراً', 'Select an item')}
        className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overflow-x-hidden p-1"
      >
        {loading && visibleOptions.length === 0 ? (
          <div className="flex items-center justify-center gap-2 px-3 py-6 text-xs text-slate-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {t('جارٍ التحميل...', 'Loading...')}
          </div>
        ) : visibleOptions.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-slate-400">
            {emptyMessage ?? t('لا توجد نتائج مطابقة.', 'No matching results.')}
          </div>
        ) : (
          visibleOptions.map((option, index) => {
            const active = option.value === value;
            const highlighted = index === activeIndex;
            return (
              <button
                key={option.value}
                ref={(element) => {
                  optionRefs.current[index] = element;
                }}
                id={`${listboxId}-option-${index}`}
                type="button"
                role="option"
                aria-selected={active}
                disabled={option.disabled}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectOption(option)}
                className={`flex w-full min-w-0 items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-start transition-colors ${
                  option.disabled
                    ? 'cursor-not-allowed opacity-40'
                    : highlighted
                      ? 'bg-sky-500/15 text-sky-100'
                      : 'text-slate-300 hover:bg-white/5 hover:text-slate-100'
                } ${active ? 'ring-1 ring-inset ring-sky-400/30' : ''}`}
              >
                <span className="min-w-0">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-xs font-semibold">{option.label}</span>
                    {option.badge ? (
                      <span className="shrink-0 rounded-full border border-sky-400/25 bg-sky-500/10 px-1.5 py-0.5 text-[9px] font-bold text-sky-200">
                        {option.badge}
                      </span>
                    ) : null}
                    {option.isFree ? (
                      <span className="shrink-0 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-bold text-emerald-200">
                        FREE
                      </span>
                    ) : null}
                  </span>
                  {option.description ? (
                    <span className="mt-0.5 block line-clamp-2 text-[10px] leading-relaxed text-slate-500">
                      {option.description}
                    </span>
                  ) : null}
                  {option.meta ? (
                    <span
                      className="mt-0.5 block truncate font-mono text-[10px] text-slate-600"
                      dir="ltr"
                    >
                      {option.meta}
                    </span>
                  ) : null}
                </span>
                {active ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-300" /> : null}
              </button>
            );
          })
        )}
      </div>

      {errorText ? (
        <p className="shrink-0 border-t border-white/8 px-3 py-2 text-[10px] leading-relaxed text-amber-300">
          {errorText}
        </p>
      ) : null}
      {footer ? <div className="shrink-0 border-t border-white/8 p-2">{footer}</div> : null}
    </div>
  ) : null;

  return (
    <div className={`relative min-w-0 w-full max-w-full ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={handleTriggerKeyDown}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        className={`flex w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0B0E14] px-3 py-2 text-start text-xs text-slate-100 transition-colors hover:border-sky-400/40 focus:border-sky-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer ${triggerClassName}`}
      >
        <span className="min-w-0 flex-1 truncate">
          {selected ? selected.label : value || placeholder || t('اختر...', 'Select...')}
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {selected?.isFree ? (
            <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-bold text-emerald-200">
              FREE
            </span>
          ) : null}
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-500" /> : null}
          <ChevronDown
            className={`h-4 w-4 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </span>
      </button>
      {menu ? createPortal(menu, document.body) : null}
    </div>
  );
}
