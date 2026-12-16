import React, { useEffect, useMemo, useState } from 'react';
import {
  BreakLogStatus,
  DayPausasRecord,
  DayRecord,
  Operation,
  Operator,
  OperatorMonthlyData,
  OperatorPausasSchedule,
  PeriodFilterSelection
} from '../types/abs';
import {
  expandPeriodSlots,
  formatMonthLabel,
  getSlotKey,
  parseMonthKey
} from '../utils/calendar';
import {
  addMinutesToHHMM,
  BREAK_DEFINITIONS,
  BreakKey,
  computeOperatorBreakSummary,
  createCompletedDayPausas,
  diffMinutesHHMM,
  formatSchedulePausasCompact,
  isWorkingDayForBreaks,
  normalizeBreakEntry
} from '../utils/pausas';
import { formatPeriodSummary } from './PeriodCalendarPopover';
import {
  AlertTriangle,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Coffee,
  ExternalLink,
  FileUp,
  Search,
  TimerOff,
  Users
} from 'lucide-react';

interface PausasViewProps {
  operation?: Operation;
  operators: Operator[];
  monthlyData: Record<string, OperatorMonthlyData>;
  selectedMonthKey: string;
  selectedPeriod?: PeriodFilterSelection | null;
  activeSupervisorView?: string;
  contabilizarAbsPausa?: boolean;
  onUpdateDays: (operatorId: string, dias: DayRecord[]) => void;
  onUpdateOperatorPausas?: (operatorId: string, pausas: OperatorPausasSchedule) => void;
  onSelectOperatorForAudit: (operatorId: string) => void;
  onOpenPontomaisImport?: (supervisor?: string) => void;
}

type ViewMode = 'consolidado' | 'diario';
type AlertFilter = 'todos' | 'alertas' | 'estouros' | 'atrasos' | 'regulares';

interface BreakTypeMetrics {
  doneCount: number;
  exceededCount: number;
  exceededMin: number;
}

interface OperatorBreakRowMetrics {
  operator: Operator;
  dias: DayRecord[];
  summary: ReturnType<typeof computeOperatorBreakSummary>;
  byBreak: Record<BreakKey, BreakTypeMetrics>;
  delayDays: number;
  delayMinutes: number;
  alertDays: DayRecord[];
  hasExceeded: boolean;
  hasDelay: boolean;
  hasAnyAlert: boolean;
}

function getBreakExtraMin(
  key: BreakKey,
  entry: { status?: string; duracaoMin?: number } | undefined
): number {
  if (!entry) return 0;
  if (entry.status !== 'excedida' && entry.status !== 'realizada') return 0;
  const def = BREAK_DEFINITIONS.find((b) => b.key === key);
  const expected = def ? def.durationMin : 10;
  const actual = entry.duracaoMin ?? expected;
  return actual > expected ? actual - expected : 0;
}

export const PausasView: React.FC<PausasViewProps> = ({
  operation,
  operators,
  monthlyData,
  selectedMonthKey,
  selectedPeriod = null,
  activeSupervisorView = 'gestor',
  contabilizarAbsPausa = false,
  onUpdateDays,
  onSelectOperatorForAudit,
  onOpenPontomaisImport
}) => {
  const [viewMode, setViewMode] = useState<ViewMode>('consolidado');
  const [alertFilter, setAlertFilter] = useState<AlertFilter>('todos');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedSupervisor, setSelectedSupervisor] = useState<string>(() =>
    activeSupervisorView && activeSupervisorView !== 'gestor' ? activeSupervisorView : 'todos'
  );
  const [expandedOperatorIds, setExpandedOperatorIds] = useState<Record<string, boolean>>({});
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  // Sync supervisor filter when top navbar Visão changes
  useEffect(() => {
    if (activeSupervisorView && activeSupervisorView !== 'gestor') {
      setSelectedSupervisor(activeSupervisorView);
    } else if (activeSupervisorView === 'gestor') {
      setSelectedSupervisor('todos');
    }
  }, [activeSupervisorView]);

  const monthLabel = formatMonthLabel(selectedMonthKey);
  const periodLabel = useMemo(
    () => (selectedPeriod ? formatPeriodSummary(selectedPeriod, selectedMonthKey) : monthLabel),
    [selectedPeriod, selectedMonthKey, monthLabel]
  );

  const displayedSlots = useMemo(
    () => expandPeriodSlots(selectedMonthKey, selectedPeriod),
    [selectedMonthKey, selectedPeriod]
  );

  // Pick a sensible default day for "Detalhado por Dia" mode
  const [selectedDayKey, setSelectedDayKey] = useState<string>('');
  const activeDaySlot = useMemo(() => {
    if (displayedSlots.length === 0) return null;
    const found = displayedSlots.find((s) => s.key === selectedDayKey);
    if (found) return found;

    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    const todaySlot = displayedSlots.find((s) => s.key === todayIso);
    if (todaySlot) return todaySlot;

    return displayedSlots[0];
  }, [displayedSlots, selectedDayKey]);

  const activeDayIndex = useMemo(() => {
    if (!activeDaySlot) return -1;
    return displayedSlots.findIndex((s) => s.key === activeDaySlot.key);
  }, [displayedSlots, activeDaySlot]);

  const supervisorsList = useMemo(() => {
    const set = new Set<string>();
    operators.forEach((op) => {
      if (op.supervisor) set.add(op.supervisor);
    });
    return Array.from(set).sort();
  }, [operators]);

  // Compute full metrics per operator for the active period
  const operatorMetrics = useMemo<OperatorBreakRowMetrics[]>(() => {
    return operators.map((op) => {
      const opData = monthlyData[op.id] || { operatorId: op.id, dias: [] };
      const dias = opData.dias;
      const summary = computeOperatorBreakSummary(dias);

      const byBreak: Record<BreakKey, BreakTypeMetrics> = {
        descanso1: { doneCount: summary.descanso1Done, exceededCount: 0, exceededMin: 0 },
        lanche: { doneCount: summary.lancheDone, exceededCount: 0, exceededMin: 0 },
        descanso2: { doneCount: summary.descanso2Done, exceededCount: 0, exceededMin: 0 }
      };

      let delayDays = 0;
      let delayMinutes = 0;
      const alertDays: DayRecord[] = [];

      dias.forEach((d) => {
        const dayDelay =
          d.status === 'dia ok/atraso'
            ? Math.max(0, Math.min(op.jornadaMin, Number(d.atraso) || 0))
            : 0;
        if (d.status === 'dia ok/atraso') {
          delayDays++;
          delayMinutes += dayDelay;
        }

        let dayBreakExtra = 0;
        if (isWorkingDayForBreaks(d.status) && d.pausas) {
          BREAK_DEFINITIONS.forEach((def) => {
            const extra = getBreakExtraMin(def.key, d.pausas?.[def.key]);
            if (extra > 0) {
              byBreak[def.key].exceededCount += 1;
              byBreak[def.key].exceededMin += extra;
              dayBreakExtra += extra;
            }
          });
        }

        if (dayDelay > 0 || dayBreakExtra > 0) {
          alertDays.push(d);
        }
      });

      const hasExceeded = summary.exceededCount > 0;
      const hasDelay = delayDays > 0 || delayMinutes > 0;

      return {
        operator: op,
        dias,
        summary,
        byBreak,
        delayDays,
        delayMinutes,
        alertDays,
        hasExceeded,
        hasDelay,
        hasAnyAlert: hasExceeded || hasDelay
      };
    });
  }, [operators, monthlyData]);

  // Supervisor + search filtered rows (base for alert filter counts)
  const teamFilteredRows = useMemo(() => {
    const supLower = selectedSupervisor.toLowerCase().trim();
    const term = searchTerm.trim().toLowerCase();

    return operatorMetrics.filter((row) => {
      if (selectedSupervisor !== 'todos' && row.operator.supervisor.toLowerCase().trim() !== supLower) {
        return false;
      }
      if (term) {
        const matchesName = row.operator.nome.toLowerCase().includes(term);
        const matchesSup = row.operator.supervisor.toLowerCase().includes(term);
        const matchesShift = `${row.operator.entrada} ${row.operator.saida}`.includes(term);
        if (!matchesName && !matchesSup && !matchesShift) return false;
      }
      return true;
    });
  }, [operatorMetrics, selectedSupervisor, searchTerm]);

  // Alert filter counts & final sorted list (alerts surfaced first)
  const filterCounts = useMemo(() => {
    const todos = teamFilteredRows.length;
    const alertas = teamFilteredRows.filter((r) => r.hasAnyAlert).length;
    const estouros = teamFilteredRows.filter((r) => r.hasExceeded).length;
    const atrasos = teamFilteredRows.filter((r) => r.hasDelay).length;
    const regulares = teamFilteredRows.filter((r) => !r.hasAnyAlert).length;
    return { todos, alertas, estouros, atrasos, regulares };
  }, [teamFilteredRows]);

  const displayedRows = useMemo(() => {
    const filtered = teamFilteredRows.filter((row) => {
      if (alertFilter === 'alertas') return row.hasAnyAlert;
      if (alertFilter === 'estouros') return row.hasExceeded;
      if (alertFilter === 'atrasos') return row.hasDelay;
      if (alertFilter === 'regulares') return !row.hasAnyAlert;
      return true;
    });

    return [...filtered].sort((a, b) => {
      const aScore = a.summary.exceededExtraMin + a.delayMinutes;
      const bScore = b.summary.exceededExtraMin + b.delayMinutes;
      if (bScore !== aScore) return bScore - aScore;
      return a.operator.nome.localeCompare(b.operator.nome);
    });
  }, [teamFilteredRows, alertFilter]);

  // Global KPIs for the current team/search scope
  const kpis = useMemo(() => {
    let totalOperators = teamFilteredRows.length;
    let totalWorkingDays = 0;
    let totalFullyRegisteredDays = 0;
    let totalExceededCount = 0;
    let totalExceededExtraMin = 0;
    let operatorsWithExceeded = 0;
    let totalDelayDays = 0;
    let totalDelayMinutes = 0;
    let operatorsWithDelay = 0;

    teamFilteredRows.forEach((row) => {
      totalWorkingDays += row.summary.workingDays;
      totalFullyRegisteredDays += row.summary.fullyRegisteredDays;
      totalExceededCount += row.summary.exceededCount;
      totalExceededExtraMin += row.summary.exceededExtraMin;
      if (row.hasExceeded) operatorsWithExceeded++;
      totalDelayDays += row.delayDays;
      totalDelayMinutes += row.delayMinutes;
      if (row.hasDelay) operatorsWithDelay++;
    });

    const adherencePct =
      totalWorkingDays > 0 ? Math.round((totalFullyRegisteredDays / totalWorkingDays) * 100) : 0;

    return {
      totalOperators,
      totalWorkingDays,
      totalFullyRegisteredDays,
      adherencePct,
      totalExceededCount,
      totalExceededExtraMin,
      operatorsWithExceeded,
      totalDelayDays,
      totalDelayMinutes,
      operatorsWithDelay
    };
  }, [teamFilteredRows]);

  // Handlers for updating breaks directly from Pausas tab
  const handleUpdateDayBreak = (
    op: Operator,
    dias: DayRecord[],
    slotKey: string,
    key: BreakKey,
    patch: Partial<{
      status: BreakLogStatus;
      inicioReal: string;
      fimReal: string;
      duracaoMin: number;
    }>
  ) => {
    const updated = dias.map((d) => {
      const currentKey = getSlotKey(d.sourceMonthKey || selectedMonthKey, d.dia);
      if (currentKey !== slotKey) return d;
      const currentDayPausas: DayPausasRecord = d.pausas ? { ...d.pausas } : {};
      const currentEntry = normalizeBreakEntry(key, currentDayPausas[key], op.pausas);
      return {
        ...d,
        pausas: {
          ...currentDayPausas,
          [key]: {
            ...currentEntry,
            ...patch
          }
        }
      };
    });
    onUpdateDays(op.id, updated);
  };

  const handleMarkDayBreaksOk = (op: Operator, dias: DayRecord[], slotKey: string) => {
    const updated = dias.map((d) => {
      const currentKey = getSlotKey(d.sourceMonthKey || selectedMonthKey, d.dia);
      if (currentKey !== slotKey) return d;
      if (!isWorkingDayForBreaks(d.status)) return d;
      return {
        ...d,
        pausas: createCompletedDayPausas(op.pausas, d.pausas)
      };
    });
    onUpdateDays(op.id, updated);
    showToast(`3 pausas marcadas como realizadas para ${op.nome}.`);
  };

  const toggleExpandOperator = (opId: string) => {
    setExpandedOperatorIds((prev) => ({ ...prev, [opId]: !prev[opId] }));
  };

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl bg-slate-900 text-white text-xs font-semibold shadow-xl border border-slate-700 animate-fade-in">
          <CheckCircle2 className="w-4 h-4 text-[#2dd4bf] shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header & Controls Card */}
      <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center text-[#006772] dark:text-[#2dd4bf] shrink-0">
              <Coffee className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                Controle Geral de Pausas, Estouros e Atrasos · {operation?.nome || 'Operação'}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Competência: {periodLabel} · Padrão NR-17: Descanso 1 (10 min), Lanche (20 min) e Descanso 2 (10 min)
                {contabilizarAbsPausa
                  ? ' · Estouros de pausa contabilizam no ABS desta operação'
                  : ' · Monitoramento preventivo sem impacto no ABS'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {/* Mode Switcher: Consolidado vs Por Dia */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setViewMode('consolidado')}
                className={`h-8 px-3 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'consolidado'
                    ? 'bg-white dark:bg-slate-900 text-[#006772] dark:text-[#2dd4bf]'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Consolidado por Operador
              </button>
              <button
                type="button"
                onClick={() => setViewMode('diario')}
                className={`h-8 px-3 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'diario'
                    ? 'bg-white dark:bg-slate-900 text-[#006772] dark:text-[#2dd4bf]'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Detalhado por Dia
              </button>
            </div>

            {onOpenPontomaisImport && (
              <button
                type="button"
                onClick={() =>
                  onOpenPontomaisImport(
                    selectedSupervisor !== 'todos'
                      ? selectedSupervisor
                      : activeSupervisorView && activeSupervisorView !== 'gestor'
                      ? activeSupervisorView
                      : undefined
                  )
                }
                className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#006772] hover:bg-[#005059] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileUp className="w-3.5 h-3.5" />
                <span>Importar PDF Pontomais</span>
              </button>
            )}
          </div>
        </div>

        {/* 4-Column Symmetrical KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
              Operadores Monitorados
            </span>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <strong className="font-display text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {kpis.totalOperators}
              </strong>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {kpis.totalWorkingDays} dias úteis
              </span>
            </div>
          </div>

          <div
            className={`p-3.5 rounded-lg border ${
              kpis.totalExceededCount > 0
                ? 'border-amber-200 dark:border-amber-800/70 bg-amber-50/60 dark:bg-amber-950/25'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40'
            }`}
          >
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <AlertTriangle
                className={`w-3.5 h-3.5 ${
                  kpis.totalExceededCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'
                }`}
              />
              <span>Estouros de Pausa</span>
            </span>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <strong
                className={`font-display text-2xl font-bold font-mono tabular-nums ${
                  kpis.totalExceededCount > 0
                    ? 'text-amber-800 dark:text-amber-300'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {kpis.totalExceededCount}
              </strong>
              <span className="text-xs font-mono tabular-nums text-amber-800 dark:text-amber-300">
                +{kpis.totalExceededExtraMin}m · {kpis.operatorsWithExceeded} op.
              </span>
            </div>
          </div>

          <div
            className={`p-3.5 rounded-lg border ${
              kpis.totalDelayMinutes > 0
                ? 'border-rose-200 dark:border-rose-800/70 bg-rose-50/60 dark:bg-rose-950/25'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40'
            }`}
          >
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <TimerOff
                className={`w-3.5 h-3.5 ${
                  kpis.totalDelayMinutes > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'
                }`}
              />
              <span>Atrasos na Entrada</span>
            </span>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <strong
                className={`font-display text-2xl font-bold font-mono tabular-nums ${
                  kpis.totalDelayMinutes > 0
                    ? 'text-rose-700 dark:text-rose-300'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {kpis.totalDelayMinutes}m
              </strong>
              <span className="text-xs font-mono tabular-nums text-rose-700 dark:text-rose-300">
                {kpis.totalDelayDays} ocorr. · {kpis.operatorsWithDelay} op.
              </span>
            </div>
          </div>

          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
              Pausas 3/3 Registradas
            </span>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <strong className="font-display text-2xl font-bold font-mono tabular-nums text-[#006772] dark:text-[#2dd4bf]">
                {kpis.adherencePct}%
              </strong>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {kpis.totalFullyRegisteredDays}/{kpis.totalWorkingDays}d
              </span>
            </div>
          </div>
        </div>

        {/* Filter Bar: Search + Supervisor + Alert Filters */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar colaborador, supervisor ou turno..."
                className="w-full h-9 pl-9 pr-3 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#006772]/30"
              />
            </div>

            {supervisorsList.length > 0 && (
              <select
                value={selectedSupervisor}
                onChange={(e) => setSelectedSupervisor(e.target.value)}
                aria-label="Filtrar por supervisor"
                className="h-9 px-3 text-xs font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-[#006772]/30 cursor-pointer"
              >
                <option value="todos">Todos os Supervisores ({operators.length})</option>
                {supervisorsList.map((sup) => (
                  <option key={sup} value={sup}>
                    {sup}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Signal / Alert Filter Buttons */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs overflow-x-auto">
            {(
              [
                { id: 'todos', label: `Todos (${filterCounts.todos})` },
                { id: 'alertas', label: `Com Alertas (${filterCounts.alertas})` },
                { id: 'estouros', label: `Estouros (${filterCounts.estouros})` },
                { id: 'atrasos', label: `Atrasos (${filterCounts.atrasos})` },
                { id: 'regulares', label: `Regulares (${filterCounts.regulares})` }
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAlertFilter(opt.id)}
                className={`h-7 px-2.5 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  alertFilter === opt.id
                    ? opt.id === 'estouros'
                      ? 'bg-amber-600 text-white'
                      : opt.id === 'atrasos'
                      ? 'bg-rose-600 text-white'
                      : opt.id === 'alertas'
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'bg-white dark:bg-slate-900 text-[#006772] dark:text-[#2dd4bf]'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Empty State */}
      {displayedRows.length === 0 ? (
        <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-10 text-center">
          <Users className="w-9 h-9 text-[#006772] mx-auto mb-2.5 opacity-80" />
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            Nenhum colaborador encontrado para os filtros aplicados
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            Ajuste a busca, troque o filtro de alertas ou importe o relatório de jornada do PontoMais para preencher as pausas e atrasos.
          </p>
          {(alertFilter !== 'todos' || searchTerm || selectedSupervisor !== 'todos') && (
            <button
              type="button"
              onClick={() => {
                setAlertFilter('todos');
                setSearchTerm('');
                setSelectedSupervisor('todos');
              }}
              className="mt-4 h-8 px-3.5 text-xs font-semibold text-white bg-[#006772] hover:bg-[#005059] rounded-lg cursor-pointer"
            >
              Limpar Filtros
            </button>
          )}
        </section>
      ) : viewMode === 'consolidado' ? (
        /* MODE 1: CONSOLIDADO POR OPERADOR (COM DETALHAMENTO EXPANSÍVEL POR DIA) */
        <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Exibindo {displayedRows.length} colaborador(es) · ordenados por maior volume de estouros e atrasos
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Clique na linha para expandir os dias e conferir horários reais das pausas (D1 / Lanche / D2)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#005059] text-white font-semibold text-[11px]">
                <tr>
                  <th className="py-2.5 px-3 w-8 text-center border-r border-[#003e45]"></th>
                  <th className="py-2.5 px-3 border-r border-[#003e45]">Colaborador / Turno</th>
                  <th className="py-2.5 px-3 border-r border-[#003e45]">Supervisão</th>
                  <th className="py-2.5 px-3 border-r border-[#003e45]">Escala de Pausas (10/20/10)</th>
                  <th className="py-2.5 px-2.5 text-center border-r border-[#003e45]">D1 (10m)</th>
                  <th className="py-2.5 px-2.5 text-center border-r border-[#003e45]">Lanche (20m)</th>
                  <th className="py-2.5 px-2.5 text-center border-r border-[#003e45]">D2 (10m)</th>
                  <th className="py-2.5 px-3 border-r border-[#003e45]">Estouros de Pausa</th>
                  <th className="py-2.5 px-3 border-r border-[#003e45]">Atrasos</th>
                  <th className="py-2.5 px-3 text-center">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {displayedRows.map((row) => {
                  const { operator, summary, byBreak, delayDays, delayMinutes, hasExceeded, hasDelay } = row;
                  const isExpanded = Boolean(expandedOperatorIds[operator.id]);
                  const activeDays = row.dias.filter((d) => isWorkingDayForBreaks(d.status) || d.status === 'dia ok/atraso');

                  return (
                    <React.Fragment key={operator.id}>
                      <tr
                        className={`transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                          hasExceeded && hasDelay
                            ? 'bg-rose-50/40 dark:bg-rose-950/15'
                            : hasExceeded
                            ? 'bg-amber-50/35 dark:bg-amber-950/15'
                            : hasDelay
                            ? 'bg-rose-50/25 dark:bg-rose-950/10'
                            : ''
                        }`}
                      >
                        <td className="py-2.5 px-2 text-center border-r border-slate-100 dark:border-slate-800/80">
                          <button
                            type="button"
                            onClick={() => toggleExpandOperator(operator.id)}
                            title={isExpanded ? 'Recolher dias' : 'Ver dias e pausas deste colaborador'}
                            className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </button>
                        </td>

                        <td
                          onClick={() => toggleExpandOperator(operator.id)}
                          className="py-2.5 px-3 border-r border-slate-100 dark:border-slate-800/80 cursor-pointer"
                        >
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {operator.nome}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {operator.entrada.slice(0, 5)}–{operator.saida.slice(0, 5)} · {summary.fullyRegisteredDays}/{summary.workingDays}d 3/3 OK
                          </div>
                        </td>

                        <td className="py-2.5 px-3 border-r border-slate-100 dark:border-slate-800/80 text-slate-600 dark:text-slate-300">
                          {operator.supervisor}
                        </td>

                        <td className="py-2.5 px-3 border-r border-slate-100 dark:border-slate-800/80 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {formatSchedulePausasCompact(operator.pausas)}
                        </td>

                        {(['descanso1', 'lanche', 'descanso2'] as BreakKey[]).map((bKey) => {
                          const b = byBreak[bKey];
                          return (
                            <td
                              key={bKey}
                              className="py-2.5 px-2.5 text-center border-r border-slate-100 dark:border-slate-800/80 font-mono tabular-nums"
                            >
                              <div className="text-slate-800 dark:text-slate-200 font-semibold">
                                {b.doneCount}/{summary.workingDays}
                              </div>
                              {b.exceededCount > 0 ? (
                                <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                  {b.exceededCount} est. (+{b.exceededMin}m)
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-400">sem est.</span>
                              )}
                            </td>
                          );
                        })}

                        {/* Estouro Signaler (Icon + Explicit Text) */}
                        <td className="py-2.5 px-3 border-r border-slate-100 dark:border-slate-800/80">
                          {hasExceeded ? (
                            <div className="inline-flex items-center gap-1.5 text-amber-800 dark:text-amber-300 font-semibold">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                              <span className="font-mono tabular-nums">
                                {summary.exceededCount} estouro(s) (+{summary.exceededExtraMin}m)
                              </span>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5 text-[#006772] dark:text-[#2dd4bf] font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Dentro do limite</span>
                            </div>
                          )}
                        </td>

                        {/* Delay Signaler (Icon + Explicit Text) */}
                        <td className="py-2.5 px-3 border-r border-slate-100 dark:border-slate-800/80">
                          {hasDelay ? (
                            <div className="inline-flex items-center gap-1.5 text-rose-700 dark:text-rose-300 font-semibold">
                              <TimerOff className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                              <span className="font-mono tabular-nums">
                                {delayDays} dia(s) · {delayMinutes}m
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-400 font-mono tabular-nums">Sem atrasos</span>
                          )}
                        </td>

                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onSelectOperatorForAudit(operator.id)}
                            className="h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#006772] dark:text-[#2dd4bf] hover:bg-teal-50 dark:hover:bg-teal-950/50 border border-teal-200 dark:border-teal-800 rounded-md transition-colors cursor-pointer"
                          >
                            <span>Folha</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        </td>
                      </tr>

                      {/* Expanded Daily Breakdown */}
                      {isExpanded && (
                        <tr className="bg-slate-50/90 dark:bg-slate-950/60">
                          <td colSpan={10} className="p-4 border-b border-slate-200 dark:border-slate-800">
                            <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
                              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                                Detalhamento Diário de Pausas e Atrasos · {operator.nome}
                              </span>
                              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                {row.alertDays.length > 0
                                  ? `${row.alertDays.length} dia(s) com alerta sinalizado abaixo`
                                  : 'Nenhum estouro de pausa ou atraso registrado neste período'}
                              </span>
                            </div>

                            {activeDays.length === 0 ? (
                              <p className="text-xs text-slate-400 py-2">
                                Nenhum dia trabalhado encontrado neste período.
                              </p>
                            ) : (
                              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                                <table className="w-full text-left text-[11px] border-collapse">
                                  <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                                    <tr>
                                      <th className="py-1.5 px-2.5 border-r border-slate-200 dark:border-slate-700">Data</th>
                                      <th className="py-1.5 px-2.5 border-r border-slate-200 dark:border-slate-700">Status / Atraso</th>
                                      <th className="py-1.5 px-2.5 border-r border-slate-200 dark:border-slate-700">Descanso 1 (10m)</th>
                                      <th className="py-1.5 px-2.5 border-r border-slate-200 dark:border-slate-700">Lanche (20m)</th>
                                      <th className="py-1.5 px-2.5 border-r border-slate-200 dark:border-slate-700">Descanso 2 (10m)</th>
                                      <th className="py-1.5 px-2.5 border-r border-slate-200 dark:border-slate-700">Sinalização</th>
                                      <th className="py-1.5 px-2.5 text-center">Ação Rápida</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {activeDays.map((d) => {
                                      const mKey = d.sourceMonthKey || selectedMonthKey;
                                      const parsed = parseMonthKey(mKey);
                                      const slotKey = getSlotKey(mKey, d.dia);
                                      const dayDelay =
                                        d.status === 'dia ok/atraso'
                                          ? Math.max(0, Math.min(operator.jornadaMin, Number(d.atraso) || 0))
                                          : 0;
                                      const d1Extra = getBreakExtraMin('descanso1', d.pausas?.descanso1);
                                      const lExtra = getBreakExtraMin('lanche', d.pausas?.lanche);
                                      const d2Extra = getBreakExtraMin('descanso2', d.pausas?.descanso2);
                                      const totalExtra = d1Extra + lExtra + d2Extra;

                                      return (
                                        <tr
                                          key={slotKey}
                                          className={
                                            totalExtra > 0 || dayDelay > 0
                                              ? 'bg-amber-50/40 dark:bg-amber-950/15'
                                              : ''
                                          }
                                        >
                                          <td className="py-1.5 px-2.5 font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200 border-r border-slate-100 dark:border-slate-800 whitespace-nowrap">
                                            {String(d.dia).padStart(2, '0')}/{String(parsed.month).padStart(2, '0')}
                                          </td>
                                          <td className="py-1.5 px-2.5 border-r border-slate-100 dark:border-slate-800 whitespace-nowrap">
                                            {dayDelay > 0 ? (
                                              <span className="inline-flex items-center gap-1 font-semibold text-rose-700 dark:text-rose-300 font-mono tabular-nums">
                                                <TimerOff className="w-3 h-3" />
                                                Atraso {dayDelay}m
                                              </span>
                                            ) : (
                                              <span className="text-slate-600 dark:text-slate-300 capitalize">
                                                {d.status}
                                              </span>
                                            )}
                                          </td>

                                          {BREAK_DEFINITIONS.map((def) => {
                                            const entry = d.pausas?.[def.key];
                                            const extra = getBreakExtraMin(def.key, entry);
                                            const isDone = entry?.status === 'realizada' || entry?.status === 'excedida';
                                            return (
                                              <td
                                                key={def.key}
                                                className="py-1.5 px-2.5 font-mono tabular-nums border-r border-slate-100 dark:border-slate-800 whitespace-nowrap"
                                              >
                                                {!entry || !isDone ? (
                                                  <span className="text-slate-400">Pendente</span>
                                                ) : (
                                                  <span
                                                    className={
                                                      extra > 0
                                                        ? 'font-bold text-amber-800 dark:text-amber-300'
                                                        : 'text-[#006772] dark:text-[#2dd4bf] font-semibold'
                                                    }
                                                  >
                                                    {entry.inicioReal || '--:--'}–{entry.fimReal || '--:--'} ({entry.duracaoMin ?? def.durationMin}m
                                                    {extra > 0 ? ` · +${extra}m` : ''})
                                                  </span>
                                                )}
                                              </td>
                                            );
                                          })}

                                          <td className="py-1.5 px-2.5 border-r border-slate-100 dark:border-slate-800 whitespace-nowrap">
                                            {totalExtra > 0 && dayDelay > 0 ? (
                                              <span className="inline-flex items-center gap-1 font-semibold text-rose-700 dark:text-rose-300">
                                                <AlertTriangle className="w-3 h-3" />
                                                Estouro +{totalExtra}m e Atraso {dayDelay}m
                                              </span>
                                            ) : totalExtra > 0 ? (
                                              <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300">
                                                <AlertTriangle className="w-3 h-3" />
                                                Estouro +{totalExtra}m
                                              </span>
                                            ) : dayDelay > 0 ? (
                                              <span className="inline-flex items-center gap-1 font-semibold text-rose-700 dark:text-rose-300">
                                                <TimerOff className="w-3 h-3" />
                                                Atraso {dayDelay}m
                                              </span>
                                            ) : (
                                              <span className="text-[#006772] dark:text-[#2dd4bf]">Regular</span>
                                            )}
                                          </td>

                                          <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
                                            <button
                                              type="button"
                                              onClick={() => handleMarkDayBreaksOk(operator, row.dias, slotKey)}
                                              className="px-2 py-0.5 text-[10px] font-semibold text-[#006772] dark:text-[#2dd4bf] hover:bg-teal-50 dark:hover:bg-teal-950/50 border border-teal-200 dark:border-teal-800 rounded cursor-pointer"
                                            >
                                              Marcar 3 OK
                                            </button>
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        /* MODE 2: DETALHADO POR DIA (TODOS OS OPERADORES PARA UM DIA ESPECÍFICO + EDIÇÃO DIRETA) */
        <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#006772] dark:text-[#2dd4bf]" />
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                Mapa de Pausas e Atrasos do Dia:
              </span>
              {activeDaySlot && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={activeDayIndex <= 0}
                    onClick={() =>
                      activeDayIndex > 0 && setSelectedDayKey(displayedSlots[activeDayIndex - 1].key)
                    }
                    className="w-7 h-7 inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                    title="Dia anterior"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <select
                    value={activeDaySlot.key}
                    onChange={(e) => setSelectedDayKey(e.target.value)}
                    aria-label="Selecionar dia"
                    className="h-7 px-2.5 text-xs font-mono font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 cursor-pointer"
                  >
                    {displayedSlots.map((slot) => (
                      <option key={slot.key} value={slot.key}>
                        {slot.fullLabel} ({slot.weekday})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={activeDayIndex >= displayedSlots.length - 1}
                    onClick={() =>
                      activeDayIndex < displayedSlots.length - 1 &&
                      setSelectedDayKey(displayedSlots[activeDayIndex + 1].key)
                    }
                    className="w-7 h-7 inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                    title="Próximo dia"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Ajuste a duração (min) diretamente para sinalizar estouros acima de 10m / 20m / 10m
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#005059] text-white font-semibold text-[11px]">
                <tr>
                  <th className="py-2.5 px-3 border-r border-[#003e45]">Colaborador</th>
                  <th className="py-2.5 px-3 border-r border-[#003e45]">Supervisão</th>
                  <th className="py-2.5 px-2.5 border-r border-[#003e45]">Status / Atraso</th>
                  <th className="py-2.5 px-2.5 border-r border-[#003e45]">Descanso 1 (10m)</th>
                  <th className="py-2.5 px-2.5 border-r border-[#003e45]">Lanche (20m)</th>
                  <th className="py-2.5 px-2.5 border-r border-[#003e45]">Descanso 2 (10m)</th>
                  <th className="py-2.5 px-3 border-r border-[#003e45]">Sinalização</th>
                  <th className="py-2.5 px-2.5 text-center">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {displayedRows.map((row) => {
                  const { operator, dias } = row;
                  const slotKey = activeDaySlot?.key || '';
                  const dayRec =
                    dias.find(
                      (d) => getSlotKey(d.sourceMonthKey || selectedMonthKey, d.dia) === slotKey
                    ) ||
                    ({
                      dia: activeDaySlot?.dia || 1,
                      status: 'dia ok',
                      atraso: 0,
                      sourceMonthKey: activeDaySlot?.monthKey || selectedMonthKey
                    } as DayRecord);

                  const working = isWorkingDayForBreaks(dayRec.status);
                  const dayDelay =
                    dayRec.status === 'dia ok/atraso'
                      ? Math.max(0, Math.min(operator.jornadaMin, Number(dayRec.atraso) || 0))
                      : 0;
                  const d1Extra = working ? getBreakExtraMin('descanso1', dayRec.pausas?.descanso1) : 0;
                  const lExtra = working ? getBreakExtraMin('lanche', dayRec.pausas?.lanche) : 0;
                  const d2Extra = working ? getBreakExtraMin('descanso2', dayRec.pausas?.descanso2) : 0;
                  const totalExtra = d1Extra + lExtra + d2Extra;

                  return (
                    <tr
                      key={operator.id}
                      className={
                        totalExtra > 0 && dayDelay > 0
                          ? 'bg-rose-50/45 dark:bg-rose-950/20'
                          : totalExtra > 0
                          ? 'bg-amber-50/40 dark:bg-amber-950/15'
                          : dayDelay > 0
                          ? 'bg-rose-50/30 dark:bg-rose-950/15'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                      }
                    >
                      <td className="py-2 px-3 border-r border-slate-100 dark:border-slate-800/80">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {operator.nome}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500">
                          {operator.entrada.slice(0, 5)}–{operator.saida.slice(0, 5)}
                        </div>
                      </td>

                      <td className="py-2 px-3 border-r border-slate-100 dark:border-slate-800/80 text-slate-600 dark:text-slate-300">
                        {operator.supervisor}
                      </td>

                      <td className="py-2 px-2.5 border-r border-slate-100 dark:border-slate-800/80 whitespace-nowrap">
                        {dayDelay > 0 ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-rose-700 dark:text-rose-300 font-mono tabular-nums">
                            <TimerOff className="w-3.5 h-3.5" />
                            Atraso {dayDelay}m
                          </span>
                        ) : (
                          <span className="text-slate-600 dark:text-slate-300 capitalize">
                            {dayRec.status}
                          </span>
                        )}
                      </td>

                      {BREAK_DEFINITIONS.map((def) => {
                        if (!working) {
                          return (
                            <td
                              key={def.key}
                              className="py-2 px-2.5 text-center border-r border-slate-100 dark:border-slate-800/80 text-slate-400 font-mono"
                            >
                              —
                            </td>
                          );
                        }

                        const entry = normalizeBreakEntry(
                          def.key,
                          dayRec.pausas?.[def.key],
                          operator.pausas
                        );
                        const extra = getBreakExtraMin(def.key, dayRec.pausas?.[def.key]);
                        const isDone = entry.status === 'realizada' || entry.status === 'excedida';

                        return (
                          <td
                            key={def.key}
                            className="py-2 px-2.5 border-r border-slate-100 dark:border-slate-800/80 whitespace-nowrap"
                          >
                            <div className="flex items-center gap-1.5 font-mono tabular-nums">
                              <span className="text-[11px] text-slate-600 dark:text-slate-300">
                                {isDone && entry.inicioReal
                                  ? `${entry.inicioReal}–${entry.fimReal || '--:--'}`
                                  : 'Pend.'}
                              </span>
                              <input
                                type="number"
                                min={0}
                                max={180}
                                aria-label={`${def.label} de ${operator.nome}`}
                                value={isDone ? entry.duracaoMin ?? def.durationMin : ''}
                                placeholder={`${def.durationMin}`}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  if (raw === '') {
                                    handleUpdateDayBreak(operator, dias, slotKey, def.key, {
                                      status: 'pendente',
                                      duracaoMin: def.durationMin
                                    });
                                    return;
                                  }
                                  const nextDur = Math.max(0, Math.min(180, parseInt(raw, 10) || 0));
                                  const startStr =
                                    entry.inicioReal || operator.pausas?.[def.key]?.inicio || '';
                                  const computedEnd = startStr
                                    ? addMinutesToHHMM(startStr, nextDur)
                                    : entry.fimReal || '';
                                  const computedDurFromTimes =
                                    diffMinutesHHMM(startStr, computedEnd) ?? nextDur;
                                  handleUpdateDayBreak(operator, dias, slotKey, def.key, {
                                    status: nextDur > def.durationMin ? 'excedida' : 'realizada',
                                    inicioReal: startStr,
                                    fimReal: computedEnd,
                                    duracaoMin: computedDurFromTimes
                                  });
                                }}
                                className={`w-12 h-7 px-1 text-center text-[11px] font-bold rounded border ${
                                  extra > 0
                                    ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300'
                                    : isDone
                                    ? 'bg-teal-50/70 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800 text-[#006772] dark:text-[#2dd4bf]'
                                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
                                }`}
                              />
                              <span className="text-[10px] text-slate-400">m</span>
                              {extra > 0 && (
                                <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                  +{extra}m
                                </span>
                              )}
                            </div>
                          </td>
                        );
                      })}

                      <td className="py-2 px-2.5 border-r border-slate-100 dark:border-slate-800/80 whitespace-nowrap">
                        {!working ? (
                          <span className="text-slate-400">Não escalado</span>
                        ) : totalExtra > 0 && dayDelay > 0 ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-rose-700 dark:text-rose-300">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Estouro +{totalExtra}m · Atraso {dayDelay}m
                          </span>
                        ) : totalExtra > 0 ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Estouro +{totalExtra}m
                          </span>
                        ) : dayDelay > 0 ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-rose-700 dark:text-rose-300">
                            <TimerOff className="w-3.5 h-3.5" />
                            Atraso {dayDelay}m
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#006772] dark:text-[#2dd4bf] font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            OK
                          </span>
                        )}
                      </td>

                      <td className="py-2 px-2.5 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {working && (
                            <button
                              type="button"
                              onClick={() => handleMarkDayBreaksOk(operator, dias, slotKey)}
                              title="Marcar 3 pausas como realizadas neste dia"
                              className="h-7 px-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#006772] dark:text-[#2dd4bf] bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 border border-teal-200 dark:border-teal-800 rounded-md cursor-pointer"
                            >
                              <CheckCheck className="w-3 h-3" />
                              <span>3 OK</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onSelectOperatorForAudit(operator.id)}
                            title="Abrir folha individual do operador"
                            className="h-7 px-2 inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
