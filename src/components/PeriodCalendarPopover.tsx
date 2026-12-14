import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  CalendarRange,
  Calendar as CalendarIcon,
  Check,
  X,
  RotateCcw,
  MousePointerClick,
  ChevronLeft,
  ChevronRight,
  Layers
} from 'lucide-react';
import { PeriodFilterSelection } from '../types/abs';
import {
  AVAILABLE_YEARS,
  MAX_CROSS_MONTH_DAYS,
  MAX_YEAR,
  MIN_YEAR,
  MONTH_ABBR_PT,
  MONTH_NAMES_PT,
  WEEKDAYS_ABBR_REAL,
  countDaysBetweenIsoDates,
  formatMonthKey,
  formatMonthLabel,
  getCrossMonthCycleDates,
  getDaysInMonth,
  getNextMonthKey,
  getPrevMonthKey,
  getWeekdayIndex,
  isWeekendDate,
  parseIsoDate,
  parseMonthKey,
  toIsoDate
} from '../utils/calendar';

interface PeriodCalendarPopoverProps {
  selectedMonthKey: string;
  selectedPeriod: PeriodFilterSelection | null;
  onApplyPeriod: (period: PeriodFilterSelection | null) => void;
  externalOpenTrigger?: number;
  align?: 'left' | 'right';
}

export function formatPeriodSummary(
  selectedPeriod: PeriodFilterSelection | null | undefined,
  monthKey: string
): string {
  if (!selectedPeriod) {
    return 'Mês Inteiro';
  }

  if (selectedPeriod.mode === 'cross-month' && selectedPeriod.startDate && selectedPeriod.endDate) {
    const p1 = parseIsoDate(selectedPeriod.startDate);
    const p2 = parseIsoDate(selectedPeriod.endDate);
    if (!p1 || !p2) return 'Mês Inteiro';

    const sUtc = Date.UTC(p1.year, p1.month - 1, p1.day);
    const eUtc = Date.UTC(p2.year, p2.month - 1, p2.day);
    const start = sUtc <= eUtc ? p1 : p2;
    const end = sUtc <= eUtc ? p2 : p1;
    const count = countDaysBetweenIsoDates(selectedPeriod.startDate, selectedPeriod.endDate);

    const dd1 = String(start.day).padStart(2, '0');
    const mm1 = String(start.month).padStart(2, '0');
    const dd2 = String(end.day).padStart(2, '0');
    const mm2 = String(end.month).padStart(2, '0');

    if (count === 1) {
      return `${dd1}/${mm1} (1 dia)`;
    }

    if (start.year === end.year) {
      return `${dd1}/${mm1} a ${dd2}/${mm2} (${count}d)`;
    }

    const yy1 = String(start.year).slice(-2);
    const yy2 = String(end.year).slice(-2);
    return `${dd1}/${mm1}/${yy1} a ${dd2}/${mm2}/${yy2} (${count}d)`;
  }

  const days = selectedPeriod.days;
  const { year, month } = parseMonthKey(monthKey);
  const totalDays = getDaysInMonth(year, month);
  if (!days || days.length === 0 || days.length === totalDays) {
    return 'Mês Inteiro';
  }

  const sorted = [...days].sort((a, b) => a - b);
  const mStr = String(month).padStart(2, '0');

  if (sorted.length === 1) {
    return `${String(sorted[0]).padStart(2, '0')}/${mStr} (1 dia)`;
  }

  const isContiguous = sorted.every((val, idx) => idx === 0 || val === sorted[idx - 1] + 1);
  if (isContiguous) {
    const start = String(sorted[0]).padStart(2, '0');
    const end = String(sorted[sorted.length - 1]).padStart(2, '0');
    return `${start}/${mStr} a ${end}/${mStr} (${sorted.length}d)`;
  }

  return `${sorted.length} dias selec.`;
}

export const PeriodCalendarPopover: React.FC<PeriodCalendarPopoverProps> = ({
  selectedMonthKey,
  selectedPeriod,
  onApplyPeriod,
  externalOpenTrigger = 0,
  align = 'left'
}) => {
  const { year, month } = parseMonthKey(selectedMonthKey);
  const totalDays = getDaysInMonth(year, month);
  const monthLabel = formatMonthLabel(selectedMonthKey);
  const firstWeekday = getWeekdayIndex(year, month, 1);

  const [isOpen, setIsOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState<'range' | 'multiple' | 'cross'>('range');
  const [rangeStart, setRangeStart] = useState<number | null>(null);
  const [draftDays, setDraftDays] = useState<number[]>([]);

  // Cross-month state
  const [crossStart, setCrossStart] = useState<string>(() =>
    getCrossMonthCycleDates(selectedMonthKey, 'cycle16').startDate
  );
  const [crossEnd, setCrossEnd] = useState<string>(() =>
    getCrossMonthCycleDates(selectedMonthKey, 'cycle16').endDate
  );
  const [crossBrowseMonthKey, setCrossBrowseMonthKey] = useState<string>(selectedMonthKey);
  const [crossAnchor, setCrossAnchor] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);

  // Sync draft state when opening
  useEffect(() => {
    if (!isOpen) return;

    if (selectedPeriod?.mode === 'cross-month' && selectedPeriod.startDate && selectedPeriod.endDate) {
      setSelectionMode('cross');
      setCrossStart(selectedPeriod.startDate);
      setCrossEnd(selectedPeriod.endDate);
      const parsedEnd = parseIsoDate(selectedPeriod.endDate);
      setCrossBrowseMonthKey(
        parsedEnd ? formatMonthKey(parsedEnd.year, parsedEnd.month) : selectedMonthKey
      );
      setCrossAnchor(null);
      setDraftDays(Array.from({ length: totalDays }, (_, i) => i + 1));
    } else {
      if (selectedPeriod?.mode === 'single-month' && selectedPeriod.days && selectedPeriod.days.length > 0) {
        setDraftDays([...selectedPeriod.days].sort((a, b) => a - b));
      } else {
        setDraftDays(Array.from({ length: totalDays }, (_, i) => i + 1));
      }
      if (selectionMode === 'cross') {
        setSelectionMode('range');
      }
      const defaultCycle = getCrossMonthCycleDates(selectedMonthKey, 'cycle16');
      setCrossStart(defaultCycle.startDate);
      setCrossEnd(defaultCycle.endDate);
      setCrossBrowseMonthKey(selectedMonthKey);
      setCrossAnchor(null);
    }
    setRangeStart(null);
  }, [isOpen, selectedPeriod, selectedMonthKey, totalDays]);

  useEffect(() => {
    if (externalOpenTrigger > 0) {
      setIsOpen(true);
    }
  }, [externalOpenTrigger]);

  // Close on click outside or Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const isFiltered = useMemo(() => {
    if (!selectedPeriod) return false;
    if (selectedPeriod.mode === 'cross-month') {
      return Boolean(selectedPeriod.startDate && selectedPeriod.endDate);
    }
    return Boolean(
      selectedPeriod.days &&
        selectedPeriod.days.length > 0 &&
        selectedPeriod.days.length < totalDays
    );
  }, [selectedPeriod, totalDays]);

  const summaryLabel = useMemo(
    () => formatPeriodSummary(selectedPeriod, selectedMonthKey),
    [selectedPeriod, selectedMonthKey]
  );

  // Single-month calendar click
  const handleDayClick = (dayNum: number) => {
    if (selectionMode === 'range') {
      if (rangeStart === null) {
        setRangeStart(dayNum);
        setDraftDays([dayNum]);
      } else {
        const minD = Math.min(rangeStart, dayNum);
        const maxD = Math.max(rangeStart, dayNum);
        const range = Array.from({ length: maxD - minD + 1 }, (_, i) => minD + i);
        setDraftDays(range);
        setRangeStart(null);
      }
    } else {
      setRangeStart(null);
      setDraftDays(prev => {
        if (prev.includes(dayNum)) {
          return prev.filter(d => d !== dayNum);
        }
        return [...prev, dayNum].sort((a, b) => a - b);
      });
    }
  };

  // Single-month quick presets
  const handlePreset = (preset: 'all' | 'q1' | 'q2' | 'last7' | 'weekdays' | 'weekends') => {
    setRangeStart(null);
    const allDays = Array.from({ length: totalDays }, (_, i) => i + 1);
    switch (preset) {
      case 'all':
        setDraftDays(allDays);
        break;
      case 'q1':
        setDraftDays(allDays.filter(d => d <= 15));
        break;
      case 'q2':
        setDraftDays(allDays.filter(d => d >= 16));
        break;
      case 'last7':
        setDraftDays(allDays.filter(d => d > Math.max(0, totalDays - 7)));
        break;
      case 'weekdays':
        setDraftDays(allDays.filter(d => !isWeekendDate(year, month, d)));
        break;
      case 'weekends':
        setDraftDays(allDays.filter(d => isWeekendDate(year, month, d)));
        break;
    }
  };

  // Cross-month calendar helpers
  const browseParsed = useMemo(
    () => parseMonthKey(crossBrowseMonthKey),
    [crossBrowseMonthKey]
  );
  const browseTotalDays = getDaysInMonth(browseParsed.year, browseParsed.month);
  const browseFirstWeekday = getWeekdayIndex(browseParsed.year, browseParsed.month, 1);
  const browsePrevKey = getPrevMonthKey(crossBrowseMonthKey);
  const browseNextKey = getNextMonthKey(crossBrowseMonthKey);

  const normalizedCrossRange = useMemo(() => {
    const p1 = parseIsoDate(crossStart);
    const p2 = parseIsoDate(crossEnd);
    if (!p1 || !p2) return null;
    const iso1 = toIsoDate(p1.year, p1.month, p1.day);
    const iso2 = toIsoDate(p2.year, p2.month, p2.day);
    const startIso = iso1 <= iso2 ? iso1 : iso2;
    const endIso = iso1 <= iso2 ? iso2 : iso1;
    const count = countDaysBetweenIsoDates(startIso, endIso);
    return { startIso, endIso, count };
  }, [crossStart, crossEnd]);

  const isCrossValid = Boolean(
    normalizedCrossRange &&
      normalizedCrossRange.count >= 1 &&
      normalizedCrossRange.count <= MAX_CROSS_MONTH_DAYS
  );

  const handleCrossDayClick = (dayNum: number) => {
    const clickedIso = toIsoDate(browseParsed.year, browseParsed.month, dayNum);
    if (crossAnchor === null) {
      setCrossAnchor(clickedIso);
      setCrossStart(clickedIso);
      setCrossEnd(clickedIso);
    } else {
      const startIso = crossAnchor <= clickedIso ? crossAnchor : clickedIso;
      const endIso = crossAnchor <= clickedIso ? clickedIso : crossAnchor;
      setCrossStart(startIso);
      setCrossEnd(endIso);
      setCrossAnchor(null);
    }
  };

  const handleCrossPreset = (
    preset: 'cycle16' | 'cycle21' | 'prev16ToEnd' | 'startToMidNext'
  ) => {
    const { startDate, endDate } = getCrossMonthCycleDates(selectedMonthKey, preset);
    setCrossStart(startDate);
    setCrossEnd(endDate);
    setCrossAnchor(null);
    const parsedEnd = parseIsoDate(endDate);
    if (parsedEnd) {
      setCrossBrowseMonthKey(formatMonthKey(parsedEnd.year, parsedEnd.month));
    }
  };

  const crossPresetLabels = useMemo(() => {
    const prevKey = getPrevMonthKey(selectedMonthKey);
    const nextKey = getNextMonthKey(selectedMonthKey);
    const currAbbr = MONTH_ABBR_PT[month - 1];
    const prevAbbr = prevKey ? MONTH_ABBR_PT[parseMonthKey(prevKey).month - 1] : null;
    const nextAbbr = nextKey ? MONTH_ABBR_PT[parseMonthKey(nextKey).month - 1] : null;
    return { currAbbr, prevAbbr, nextAbbr };
  }, [selectedMonthKey, month]);

  const handleApply = () => {
    if (selectionMode === 'cross') {
      if (!normalizedCrossRange || !isCrossValid) return;
      const startParsed = parseIsoDate(normalizedCrossRange.startIso);
      const endParsed = parseIsoDate(normalizedCrossRange.endIso);
      // If both start & end are inside selectedMonthKey, we can still keep cross-month or convert cleanly;
      // keeping cross-month when spanning multiple months (or single-month if within selectedMonthKey) is crisp.
      if (
        startParsed &&
        endParsed &&
        formatMonthKey(startParsed.year, startParsed.month) === selectedMonthKey &&
        formatMonthKey(endParsed.year, endParsed.month) === selectedMonthKey
      ) {
        if (normalizedCrossRange.count === totalDays) {
          onApplyPeriod(null);
        } else {
          const days = Array.from(
            { length: endParsed.day - startParsed.day + 1 },
            (_, i) => startParsed.day + i
          );
          onApplyPeriod({ mode: 'single-month', days });
        }
      } else {
        onApplyPeriod({
          mode: 'cross-month',
          startDate: normalizedCrossRange.startIso,
          endDate: normalizedCrossRange.endIso
        });
      }
      setIsOpen(false);
      return;
    }

    if (draftDays.length === 0) return;
    if (draftDays.length === totalDays) {
      onApplyPeriod(null);
    } else {
      onApplyPeriod({
        mode: 'single-month',
        days: [...draftDays].sort((a, b) => a - b)
      });
    }
    setIsOpen(false);
  };

  const handleResetAll = () => {
    onApplyPeriod(null);
    setIsOpen(false);
  };

  const draftPreviewText = useMemo(() => {
    if (selectionMode === 'cross') {
      if (!normalizedCrossRange) {
        return 'Selecione a data inicial e a data final entre 2025 e 2030.';
      }
      const p1 = parseIsoDate(normalizedCrossRange.startIso)!;
      const p2 = parseIsoDate(normalizedCrossRange.endIso)!;
      const lbl1 = `${String(p1.day).padStart(2, '0')}/${String(p1.month).padStart(2, '0')}/${p1.year}`;
      const lbl2 = `${String(p2.day).padStart(2, '0')}/${String(p2.month).padStart(2, '0')}/${p2.year}`;
      if (normalizedCrossRange.count > MAX_CROSS_MONTH_DAYS) {
        return `Intervalo de ${normalizedCrossRange.count} dias excede o limite de ${MAX_CROSS_MONTH_DAYS} dias para exibição na matriz.`;
      }
      const m1 = MONTH_ABBR_PT[p1.month - 1];
      const m2 = MONTH_ABBR_PT[p2.month - 1];
      const spanText = m1 === m2 && p1.year === p2.year ? m1 : `${m1} → ${m2}`;
      return `De ${lbl1} até ${lbl2} (${normalizedCrossRange.count} dias · ${spanText})`;
    }

    if (draftDays.length === 0) return 'Nenhum dia selecionado';
    if (draftDays.length === totalDays) return `Mês inteiro selecionado (1 a ${totalDays})`;
    const sorted = [...draftDays].sort((a, b) => a - b);
    const isContiguous = sorted.every((val, idx) => idx === 0 || val === sorted[idx - 1] + 1);
    const mStr = String(month).padStart(2, '0');
    if (isContiguous) {
      return `De ${String(sorted[0]).padStart(2, '0')}/${mStr} até ${String(sorted[sorted.length - 1]).padStart(2, '0')}/${mStr} (${sorted.length} dias)`;
    }
    const listPreview = sorted
      .slice(0, 6)
      .map(d => String(d).padStart(2, '0'))
      .join(', ');
    return `${sorted.length} dia(s): ${listPreview}${sorted.length > 6 ? '...' : ''}`;
  }, [selectionMode, normalizedCrossRange, draftDays, totalDays, month]);

  const draftSet = useMemo(() => new Set(draftDays), [draftDays]);

  return (
    <div ref={containerRef} className="relative flex items-center gap-1">
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        title="Filtrar por período no mês ou mesclando meses"
        className={`h-8 flex items-center gap-1.5 px-2.5 text-xs font-bold rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
          isFiltered
            ? 'bg-[#006772] text-white border-[#005059] shadow-xs'
            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <CalendarRange className={`w-3.5 h-3.5 ${isFiltered ? 'text-[#2dd4bf]' : 'text-[#006772] dark:text-[#2dd4bf]'}`} />
        <span className="hidden sm:inline opacity-80 font-semibold">Período:</span>
        <span className="font-mono">{summaryLabel}</span>
      </button>

      {isFiltered && (
        <button
          type="button"
          onClick={handleResetAll}
          title="Limpar filtro de período (voltar ao mês inteiro)"
          className="h-8 px-2 flex items-center gap-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/60 cursor-pointer"
        >
          <X className="w-3 h-3" />
          <span className="hidden md:inline">Limpar</span>
        </button>
      )}

      {isOpen && (
        <div
          className={`absolute ${
            align === 'right' ? 'right-0' : 'left-0'
          } top-10 z-50 w-[345px] sm:w-[400px] bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xl p-4 animate-scale-in`}
        >
          {/* Header */}
          <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <CalendarIcon className="w-4 h-4 text-[#006772] dark:text-[#2dd4bf]" />
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  Filtrar por Período
                </h4>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  {selectionMode === 'cross'
                    ? 'Mescle datas entre quaisquer meses (2025–2030)'
                    : `${monthLabel} (${totalDays} dias)`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* 3-Tab Selection Mode Switcher */}
          <div className="mt-3 grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-[11px]">
            <button
              type="button"
              onClick={() => {
                setSelectionMode('range');
                setRangeStart(null);
              }}
              className={`py-1.5 px-2 rounded-md font-semibold transition-colors cursor-pointer ${
                selectionMode === 'range'
                  ? 'bg-white dark:bg-slate-900 text-[#006772] dark:text-[#2dd4bf] shadow-2xs font-bold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              De → Até
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectionMode('multiple');
                setRangeStart(null);
              }}
              className={`py-1.5 px-2 rounded-md font-semibold transition-colors cursor-pointer ${
                selectionMode === 'multiple'
                  ? 'bg-white dark:bg-slate-900 text-[#006772] dark:text-[#2dd4bf] shadow-2xs font-bold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Dias Avulsos
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectionMode('cross');
                setRangeStart(null);
                setCrossAnchor(null);
              }}
              className={`py-1.5 px-2 rounded-md font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                selectionMode === 'cross'
                  ? 'bg-white dark:bg-slate-900 text-[#006772] dark:text-[#2dd4bf] shadow-2xs font-bold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Layers className="w-3 h-3 shrink-0" />
              <span>Mesclar Meses</span>
            </button>
          </div>

          {selectionMode === 'cross' ? (
            <>
              {/* Cross-month Date Inputs */}
              <div className="mt-3 grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Data Inicial
                  </label>
                  <input
                    type="date"
                    min={`${MIN_YEAR}-01-01`}
                    max={`${MAX_YEAR}-12-31`}
                    value={crossStart}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCrossStart(val);
                      setCrossAnchor(null);
                      const parsed = parseIsoDate(val);
                      if (parsed) {
                        setCrossBrowseMonthKey(formatMonthKey(parsed.year, parsed.month));
                      }
                    }}
                    className="w-full h-8 px-2 text-xs font-mono font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-[#006772]/40"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Data Final
                  </label>
                  <input
                    type="date"
                    min={`${MIN_YEAR}-01-01`}
                    max={`${MAX_YEAR}-12-31`}
                    value={crossEnd}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCrossEnd(val);
                      setCrossAnchor(null);
                      const parsed = parseIsoDate(val);
                      if (parsed) {
                        setCrossBrowseMonthKey(formatMonthKey(parsed.year, parsed.month));
                      }
                    }}
                    className="w-full h-8 px-2 text-xs font-mono font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-[#006772]/40"
                  />
                </div>
              </div>

              {/* Cross-month Cycle Quick Presets */}
              <div className="mt-2.5 flex flex-wrap gap-1">
                {crossPresetLabels.prevAbbr && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleCrossPreset('cycle16')}
                      className="px-2 py-0.5 text-[10px] font-semibold rounded bg-teal-50 dark:bg-teal-950/50 hover:bg-teal-100 dark:hover:bg-teal-900/60 text-[#006772] dark:text-[#2dd4bf] border border-teal-200 dark:border-teal-800 cursor-pointer"
                    >
                      16/{crossPresetLabels.prevAbbr} → 15/{crossPresetLabels.currAbbr}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCrossPreset('cycle21')}
                      className="px-2 py-0.5 text-[10px] font-semibold rounded bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/60 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer"
                    >
                      21/{crossPresetLabels.prevAbbr} → 20/{crossPresetLabels.currAbbr}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCrossPreset('prev16ToEnd')}
                      className="px-2 py-0.5 text-[10px] font-semibold rounded bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/60 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer"
                    >
                      16/{crossPresetLabels.prevAbbr} → Fim/{crossPresetLabels.currAbbr}
                    </button>
                  </>
                )}
                {crossPresetLabels.nextAbbr && (
                  <button
                    type="button"
                    onClick={() => handleCrossPreset('startToMidNext')}
                    className="px-2 py-0.5 text-[10px] font-semibold rounded bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/60 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer"
                  >
                    16/{crossPresetLabels.currAbbr} → 15/{crossPresetLabels.nextAbbr}
                  </button>
                )}
              </div>

              <p className="mt-2 text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <MousePointerClick className="w-3 h-3 text-[#006772] dark:text-[#2dd4bf] shrink-0" />
                <span>
                  {crossAnchor === null
                    ? 'Navegue pelos meses abaixo e clique na data inicial e depois na final.'
                    : `Início em ${crossAnchor.split('-').reverse().join('/')}. Navegue e clique na data final.`}
                </span>
              </p>

              {/* Cross-month Browsable Calendar Header */}
              <div className="mt-2.5 flex items-center justify-between gap-1 bg-slate-50 dark:bg-slate-800/70 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  disabled={!browsePrevKey}
                  onClick={() => browsePrevKey && setCrossBrowseMonthKey(browsePrevKey)}
                  title="Navegar para mês anterior"
                  className="w-7 h-7 flex items-center justify-center rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>

                <div className="flex items-center gap-1.5">
                  <select
                    value={browseParsed.month}
                    onChange={(e) =>
                      setCrossBrowseMonthKey(
                        formatMonthKey(browseParsed.year, parseInt(e.target.value, 10))
                      )
                    }
                    aria-label="Navegar mês no filtro de período"
                    className="h-7 px-2 text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 cursor-pointer"
                  >
                    {MONTH_NAMES_PT.map((name, idx) => (
                      <option key={name} value={idx + 1}>
                        {name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={browseParsed.year}
                    onChange={(e) =>
                      setCrossBrowseMonthKey(
                        formatMonthKey(parseInt(e.target.value, 10), browseParsed.month)
                      )
                    }
                    aria-label="Navegar ano no filtro de período"
                    className="h-7 px-2 text-xs font-mono font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-[#006772] dark:text-[#2dd4bf] cursor-pointer"
                  >
                    {AVAILABLE_YEARS.map(y => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  disabled={!browseNextKey}
                  onClick={() => browseNextKey && setCrossBrowseMonthKey(browseNextKey)}
                  title="Navegar para próximo mês"
                  className="w-7 h-7 flex items-center justify-center rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Cross-month Browsable Calendar Grid */}
              <div className="mt-2.5">
                <div className="grid grid-cols-7 gap-1 mb-1">
                  {WEEKDAYS_ABBR_REAL.map((wd, idx) => (
                    <div
                      key={wd}
                      className={`text-center text-[10px] font-bold py-0.5 ${
                        idx === 0 || idx === 6
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {wd}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1">
                  {Array.from({ length: browseFirstWeekday }, (_, idx) => (
                    <div key={`c-empty-${idx}`} className="h-8" />
                  ))}

                  {Array.from({ length: browseTotalDays }, (_, i) => i + 1).map(dayNum => {
                    const cellIso = toIsoDate(browseParsed.year, browseParsed.month, dayNum);
                    const isAnchor = crossAnchor === cellIso;
                    const isEndpoint =
                      normalizedCrossRange &&
                      (cellIso === normalizedCrossRange.startIso ||
                        cellIso === normalizedCrossRange.endIso);
                    const isInRange =
                      normalizedCrossRange &&
                      cellIso >= normalizedCrossRange.startIso &&
                      cellIso <= normalizedCrossRange.endIso;
                    const isWeekend = isWeekendDate(
                      browseParsed.year,
                      browseParsed.month,
                      dayNum
                    );

                    return (
                      <button
                        key={cellIso}
                        type="button"
                        onClick={() => handleCrossDayClick(dayNum)}
                        className={`h-8 rounded-lg font-mono text-xs font-bold transition-all cursor-pointer flex items-center justify-center border ${
                          isAnchor
                            ? 'bg-[#d89627] text-white border-[#b37718] ring-2 ring-[#d89627]/40'
                            : isEndpoint
                            ? 'bg-[#005059] text-white border-[#003e45] ring-2 ring-[#2dd4bf]/40 shadow-2xs'
                            : isInRange
                            ? 'bg-[#006772] text-white border-[#005059] shadow-2xs'
                            : isWeekend
                            ? 'bg-amber-50/70 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/50 hover:bg-amber-100'
                            : 'bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-slate-700 hover:bg-teal-50 dark:hover:bg-teal-950/40'
                        }`}
                      >
                        {dayNum}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <>
              <p className="mt-2 text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <MousePointerClick className="w-3 h-3 text-[#006772] dark:text-[#2dd4bf] shrink-0" />
                <span>
                  {selectionMode === 'range'
                    ? rangeStart === null
                      ? 'Clique no dia inicial e depois no dia final do período.'
                      : `Início no dia ${String(rangeStart).padStart(2, '0')}. Agora clique no dia final.`
                    : 'Clique nos dias individuais que deseja incluir ou remover.'}
                </span>
              </p>

              {/* Quick Presets */}
              <div className="mt-2.5 flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => handlePreset('all')}
                  className="px-2 py-0.5 text-[10px] font-semibold rounded bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/60 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Mês Inteiro
                </button>
                <button
                  type="button"
                  onClick={() => handlePreset('q1')}
                  className="px-2 py-0.5 text-[10px] font-semibold rounded bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/60 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  1ª Quinzena (1–15)
                </button>
                <button
                  type="button"
                  onClick={() => handlePreset('q2')}
                  className="px-2 py-0.5 text-[10px] font-semibold rounded bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/60 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  2ª Quinzena (16–{totalDays})
                </button>
                <button
                  type="button"
                  onClick={() => handlePreset('last7')}
                  className="px-2 py-0.5 text-[10px] font-semibold rounded bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/60 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Últimos 7d
                </button>
                <button
                  type="button"
                  onClick={() => handlePreset('weekdays')}
                  className="px-2 py-0.5 text-[10px] font-semibold rounded bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/60 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Seg–Sex
                </button>
                <button
                  type="button"
                  onClick={() => handlePreset('weekends')}
                  className="px-2 py-0.5 text-[10px] font-semibold rounded bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 cursor-pointer"
                >
                  FDS
                </button>
              </div>

              {/* Single-month Calendar Grid */}
              <div className="mt-3">
                <div className="grid grid-cols-7 gap-1 mb-1">
                  {WEEKDAYS_ABBR_REAL.map((wd, idx) => (
                    <div
                      key={wd}
                      className={`text-center text-[10px] font-bold py-0.5 ${
                        idx === 0 || idx === 6
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {wd}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1">
                  {Array.from({ length: firstWeekday }, (_, idx) => (
                    <div key={`empty-${idx}`} className="h-8" />
                  ))}

                  {Array.from({ length: totalDays }, (_, i) => i + 1).map(dayNum => {
                    const isSelected = draftSet.has(dayNum);
                    const isRangeAnchor = rangeStart === dayNum;
                    const isWeekend = isWeekendDate(year, month, dayNum);

                    return (
                      <button
                        key={dayNum}
                        type="button"
                        onClick={() => handleDayClick(dayNum)}
                        className={`h-8 rounded-lg font-mono text-xs font-bold transition-all cursor-pointer flex items-center justify-center border ${
                          isRangeAnchor
                            ? 'bg-[#d89627] text-white border-[#b37718] ring-2 ring-[#d89627]/40'
                            : isSelected
                            ? 'bg-[#006772] text-white border-[#005059] shadow-2xs'
                            : isWeekend
                            ? 'bg-amber-50/70 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/50 hover:bg-amber-100'
                            : 'bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-slate-700 hover:bg-teal-50 dark:hover:bg-teal-950/40'
                        }`}
                      >
                        {dayNum}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* Selection Preview */}
          <div
            className={`mt-3 px-2.5 py-2 rounded-lg border text-[11px] font-medium ${
              selectionMode === 'cross' && normalizedCrossRange && !isCrossValid
                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            {draftPreviewText}
          </div>

          {/* Footer Actions */}
          <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleResetAll}
              className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Mês Inteiro</span>
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="px-2.5 py-1.5 text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={selectionMode === 'cross' ? !isCrossValid : draftDays.length === 0}
                onClick={handleApply}
                className="flex items-center gap-1 px-3 py-1.5 text-[11px] font-bold text-white bg-[#006772] hover:bg-[#005059] disabled:opacity-40 rounded-lg shadow-xs cursor-pointer disabled:cursor-not-allowed"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Aplicar Período</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
