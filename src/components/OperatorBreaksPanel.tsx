import React, { useMemo, useState } from 'react';
import {
  BreakLogStatus,
  DayPausasRecord,
  DayRecord,
  Operator,
  OperatorPausasSchedule
} from '../types/abs';
import { getSlotKey, getWeekdayAbbr, parseMonthKey } from '../utils/calendar';
import {
  addMinutesToHHMM,
  BREAK_DEFINITIONS,
  BreakKey,
  computeOperatorBreakSummary,
  createCompletedDayPausas,
  diffMinutesHHMM,
  isWorkingDayForBreaks,
  normalizeBreakEntry,
  suggestOperatorPausas
} from '../utils/pausas';
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Coffee,
  Sparkles,
  AlertTriangle,
  CheckCheck
} from 'lucide-react';

interface OperatorBreaksPanelProps {
  operator: Operator;
  dias: DayRecord[];
  selectedMonthKey: string;
  isCrossMonth: boolean;
  periodLabel: string;
  selectedSlotKey: string | null;
  onSelectSlotKey: (slotKey: string) => void;
  onUpdateOperatorPausas: (operatorId: string, pausas: OperatorPausasSchedule) => void;
  onUpdateDays: (operatorId: string, dias: DayRecord[]) => void;
  onToast: (msg: string) => void;
  contabilizarAbsPausa?: boolean;
}

export const OperatorBreaksPanel: React.FC<OperatorBreaksPanelProps> = ({
  operator,
  dias,
  selectedMonthKey,
  isCrossMonth,
  periodLabel,
  selectedSlotKey,
  onSelectSlotKey,
  onUpdateOperatorPausas,
  onUpdateDays,
  onToast,
  contabilizarAbsPausa = false
}) => {
  const [isExpanded, setIsExpanded] = useState(true);

  const summary = useMemo(() => computeOperatorBreakSummary(dias), [dias]);

  const slotList = useMemo(() => {
    return dias.map((d) => {
      const mKey = d.sourceMonthKey || selectedMonthKey;
      const parsed = parseMonthKey(mKey);
      const key = getSlotKey(mKey, d.dia);
      const weekday = getWeekdayAbbr(parsed.year, parsed.month, d.dia);
      const dateText = isCrossMonth
        ? `${String(d.dia).padStart(2, '0')}/${String(parsed.month).padStart(2, '0')}`
        : `Dia ${String(d.dia).padStart(2, '0')}`;
      return {
        record: d,
        key,
        dateText,
        weekday,
        working: isWorkingDayForBreaks(d.status)
      };
    });
  }, [dias, selectedMonthKey, isCrossMonth]);

  const activeSlotIndex = useMemo(() => {
    if (slotList.length === 0) return -1;
    if (selectedSlotKey) {
      const idx = slotList.findIndex((s) => s.key === selectedSlotKey);
      if (idx >= 0) return idx;
    }
    const today = new Date();
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const todayIdx = slotList.findIndex((s) => s.key === todayKey && s.working);
    if (todayIdx >= 0) return todayIdx;

    const firstWorking = slotList.findIndex((s) => s.working);
    return firstWorking >= 0 ? firstWorking : 0;
  }, [slotList, selectedSlotKey]);

  const activeSlot = activeSlotIndex >= 0 ? slotList[activeSlotIndex] : null;

  const handleScheduledChange = (key: BreakKey, field: 'inicio' | 'fim', value: string, expectedMin: number) => {
    const currentSchedule = operator.pausas || {};
    const currentWin = currentSchedule[key] || { inicio: '', fim: '' };
    let nextWin = { ...currentWin, [field]: value };

    if (field === 'inicio' && value) {
      nextWin.fim = addMinutesToHHMM(value, expectedMin);
    }

    onUpdateOperatorPausas(operator.id, {
      ...currentSchedule,
      [key]: nextWin
    });
  };

  const handleSuggestSchedule = () => {
    const suggested = suggestOperatorPausas(operator.entrada, operator.saida);
    onUpdateOperatorPausas(operator.id, suggested);
    onToast(`Horários de pausas sugeridos para o turno ${operator.entrada}–${operator.saida}.`);
  };

  const updateActiveDayBreak = (
    key: BreakKey,
    patch: Partial<{
      status: BreakLogStatus;
      inicioReal: string;
      fimReal: string;
      duracaoMin: number;
    }>
  ) => {
    if (!activeSlot) return;
    const updated = dias.map((d) => {
      const slotKey = getSlotKey(d.sourceMonthKey || selectedMonthKey, d.dia);
      if (slotKey !== activeSlot.key) return d;
      const currentDayPausas: DayPausasRecord = d.pausas ? { ...d.pausas } : {};
      const currentEntry = normalizeBreakEntry(key, currentDayPausas[key], operator.pausas);
      const nextEntry = {
        ...currentEntry,
        ...patch
      };
      return {
        ...d,
        pausas: {
          ...currentDayPausas,
          [key]: nextEntry
        }
      };
    });
    onUpdateDays(operator.id, updated);
  };

  const handleRegisterAllDayBreaksOk = () => {
    if (!activeSlot || !activeSlot.working) return;
    const updated = dias.map((d) => {
      const slotKey = getSlotKey(d.sourceMonthKey || selectedMonthKey, d.dia);
      if (slotKey !== activeSlot.key) return d;
      return {
        ...d,
        pausas: createCompletedDayPausas(operator.pausas, d.pausas)
      };
    });
    onUpdateDays(operator.id, updated);
    onToast(`Pausas registradas (10m · 20m · 10m) em ${activeSlot.dateText} para ${operator.nome}.`);
  };

  const handleApplyAllWorkingDaysBreaks = () => {
    let appliedCount = 0;
    const updated = dias.map((d) => {
      if (!isWorkingDayForBreaks(d.status)) return d;
      appliedCount++;
      return {
        ...d,
        pausas: createCompletedDayPausas(operator.pausas, d.pausas)
      };
    });
    onUpdateDays(operator.id, updated);
    onToast(`3 pausas (10m / 20m / 10m) registradas em ${appliedCount} dia(s) ativo(s) de ${periodLabel}.`);
  };

  const getBreakDoneCount = (key: BreakKey) => {
    if (key === 'descanso1') return summary.descanso1Done;
    if (key === 'lanche') return summary.lancheDone;
    return summary.descanso2Done;
  };

  return (
    <section
      id="operator-breaks-panel"
      className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden"
    >
      {/* Header Bar */}
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center text-[#006772] dark:text-[#2dd4bf] shrink-0">
            <Coffee className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Registro de Pausas · {operator.nome}
              </h3>
              <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-teal-50 dark:bg-teal-950/50 text-[#006772] dark:text-[#2dd4bf] border border-teal-200 dark:border-teal-800">
                10m + 20m + 10m (40 min/dia)
              </span>
              {contabilizarAbsPausa && (
                <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                  Contabiliza ABS na pausa
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pausa Descanso 1 (10 min) · Pausa Lanche (20 min) · Pausa Descanso 2 (10 min) ·{' '}
              <strong className="font-mono text-slate-700 dark:text-slate-200">
                {summary.fullyRegisteredDays}/{summary.workingDays}
              </strong>{' '}
              dias com 3 pausas
              {summary.exceededCount > 0 && (
                <span className="ml-1.5 text-amber-700 dark:text-amber-400 font-semibold">
                  · {summary.exceededCount} estouro(s) (+{summary.exceededExtraMin}m)
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleSuggestSchedule}
            title="Sugere os horários das 3 pausas conforme o turno do operador"
            className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#d89627]" />
            <span>Sugerir Horários</span>
          </button>

          <button
            type="button"
            disabled={!activeSlot || !activeSlot.working}
            onClick={handleRegisterAllDayBreaksOk}
            title="Marca Descanso 1 (10m), Lanche (20m) e Descanso 2 (10m) como realizadas no dia selecionado"
            className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#006772] hover:bg-[#005059] disabled:opacity-45 rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Registrar 3 Pausas OK</span>
          </button>

          <button
            type="button"
            disabled={summary.workingDays === 0}
            onClick={handleApplyAllWorkingDaysBreaks}
            title="Aplica o registro OK das 3 pausas em todos os dias úteis exibidos"
            className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#006772] dark:text-[#2dd4bf] bg-teal-50 dark:bg-teal-950/50 hover:bg-teal-100 dark:hover:bg-teal-900/60 border border-teal-200 dark:border-teal-800 disabled:opacity-45 rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            <span>Todos Dias OK</span>
          </button>

          <button
            type="button"
            onClick={() => setIsExpanded((v) => !v)}
            className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
            title={isExpanded ? 'Recolher painel de pausas' : 'Expandir painel de pausas'}
          >
            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="p-5 space-y-4">
          {/* Active Day Selector Bar */}
          {activeSlot && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Dia do Registro:
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={activeSlotIndex <= 0}
                    onClick={() => {
                      if (activeSlotIndex > 0) {
                        onSelectSlotKey(slotList[activeSlotIndex - 1].key);
                      }
                    }}
                    className="w-7 h-7 inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    title="Dia anterior"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <select
                    value={activeSlot.key}
                    onChange={(e) => onSelectSlotKey(e.target.value)}
                    aria-label="Selecionar dia para registro de pausas"
                    className="h-7 px-2.5 text-xs font-mono font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100 cursor-pointer"
                  >
                    {slotList.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.dateText} ({s.weekday}) — {s.working ? s.record.status.toUpperCase() : s.record.status}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={activeSlotIndex >= slotList.length - 1}
                    onClick={() => {
                      if (activeSlotIndex < slotList.length - 1) {
                        onSelectSlotKey(slotList[activeSlotIndex + 1].key);
                      }
                    }}
                    className="w-7 h-7 inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    title="Próximo dia"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <span
                className={`text-[11px] ${
                  contabilizarAbsPausa
                    ? 'text-amber-700 dark:text-amber-300 font-medium'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {contabilizarAbsPausa
                  ? 'Pausas excedidas (acima de 10m/20m/10m) somam no ABS diário desta operação.'
                  : 'As pausas NR-17 são registradas sem impactar o cálculo do ABS diário.'}
              </span>
            </div>
          )}

          {/* 3 Symmetrical Break Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {BREAK_DEFINITIONS.map((def) => {
              const schedWin = operator.pausas?.[def.key] || { inicio: '', fim: '' };
              const doneCount = getBreakDoneCount(def.key);
              const dayEntry = activeSlot
                ? normalizeBreakEntry(def.key, activeSlot.record.pausas?.[def.key], operator.pausas)
                : normalizeBreakEntry(def.key, undefined, operator.pausas);
              const extraMin = Math.max(0, (dayEntry.duracaoMin ?? def.durationMin) - def.durationMin);

              return (
                <div
                  key={def.key}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 flex flex-col justify-between space-y-3"
                >
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-[#006772] text-white">
                          {def.code}
                        </span>
                        <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          {def.label}
                        </h4>
                      </div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5 block">
                        Duração padrão: <strong className="text-slate-700 dark:text-slate-200">{def.durationMin} min</strong>
                      </span>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums font-semibold text-[#006772] dark:text-[#2dd4bf]">
                      {doneCount}/{summary.workingDays}d
                    </span>
                  </div>

                  {/* Scheduled Operator Window */}
                  <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/70 space-y-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      Horário Programado ({def.durationMin} min)
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-slate-500 block mb-0.5">Início</label>
                        <input
                          type="time"
                          value={schedWin.inicio}
                          onChange={(e) => handleScheduledChange(def.key, 'inicio', e.target.value, def.durationMin)}
                          className="w-full h-7 px-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-slate-800 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-500 block mb-0.5">Fim</label>
                        <input
                          type="time"
                          value={schedWin.fim}
                          onChange={(e) => handleScheduledChange(def.key, 'fim', e.target.value, def.durationMin)}
                          className="w-full h-7 px-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-slate-800 dark:text-slate-100"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Daily Log Control */}
                  {activeSlot && activeSlot.working ? (
                    <div className="space-y-2.5 pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          Registro · {activeSlot.dateText}
                        </span>
                        {dayEntry.status === 'excedida' && extraMin > 0 && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-amber-700 dark:text-amber-300">
                            <AlertTriangle className="w-3 h-3" />
                            +{extraMin}m
                          </span>
                        )}
                      </div>

                      {/* 3-State Status Selector */}
                      <div className="grid grid-cols-3 gap-1 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-lg text-[11px]">
                        {(
                          [
                            { value: 'pendente', label: 'Pendente' },
                            { value: 'realizada', label: 'Realizada' },
                            { value: 'excedida', label: 'Excedida' }
                          ] as const
                        ).map((opt) => {
                          const isActive = dayEntry.status === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => {
                                const inicioReal = dayEntry.inicioReal || schedWin.inicio || '';
                                const nextDur =
                                  opt.value === 'excedida'
                                    ? Math.max(def.durationMin + 1, dayEntry.duracaoMin ?? def.durationMin + 5)
                                    : def.durationMin;
                                const fimReal =
                                  inicioReal
                                    ? addMinutesToHHMM(inicioReal, nextDur)
                                    : dayEntry.fimReal || schedWin.fim || '';
                                updateActiveDayBreak(def.key, {
                                  status: opt.value,
                                  inicioReal,
                                  fimReal,
                                  duracaoMin: nextDur
                                });
                              }}
                              className={`h-7 rounded-md font-semibold transition-colors cursor-pointer ${
                                isActive
                                  ? opt.value === 'realizada'
                                    ? 'bg-[#006772] text-white'
                                    : opt.value === 'excedida'
                                    ? 'bg-amber-600 text-white'
                                    : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      {/* Realized Start, End & Duration */}
                      <div className="grid grid-cols-3 gap-1.5">
                        <div>
                          <label className="text-[10px] text-slate-500 block mb-0.5">Início Real</label>
                          <input
                            type="time"
                            value={dayEntry.inicioReal || ''}
                            onChange={(e) => {
                              const nextStart = e.target.value;
                              const dur = dayEntry.duracaoMin ?? def.durationMin;
                              const nextEnd = nextStart ? addMinutesToHHMM(nextStart, dur) : dayEntry.fimReal || '';
                              updateActiveDayBreak(def.key, {
                                status: dayEntry.status === 'pendente' ? 'realizada' : dayEntry.status,
                                inicioReal: nextStart,
                                fimReal: nextEnd,
                                duracaoMin: dur
                              });
                            }}
                            className="w-full h-7 px-1.5 text-[11px] font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-slate-800 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-500 block mb-0.5">Fim Real</label>
                          <input
                            type="time"
                            value={dayEntry.fimReal || ''}
                            onChange={(e) => {
                              const nextEnd = e.target.value;
                              const computedDur = diffMinutesHHMM(dayEntry.inicioReal, nextEnd);
                              const nextDur =
                                computedDur !== null ? computedDur : dayEntry.duracaoMin ?? def.durationMin;
                              const nextStatus: BreakLogStatus =
                                nextDur > def.durationMin ? 'excedida' : 'realizada';
                              updateActiveDayBreak(def.key, {
                                status: nextStatus,
                                fimReal: nextEnd,
                                duracaoMin: nextDur
                              });
                            }}
                            className="w-full h-7 px-1.5 text-[11px] font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-slate-800 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-500 block mb-0.5">Duração (m)</label>
                          <input
                            type="number"
                            min={0}
                            max={180}
                            value={dayEntry.duracaoMin ?? def.durationMin}
                            onChange={(e) => {
                              const nextDur = Math.max(0, Math.min(180, parseInt(e.target.value, 10) || 0));
                              const nextEnd = dayEntry.inicioReal
                                ? addMinutesToHHMM(dayEntry.inicioReal, nextDur)
                                : dayEntry.fimReal || '';
                              const nextStatus: BreakLogStatus =
                                nextDur > def.durationMin ? 'excedida' : 'realizada';
                              updateActiveDayBreak(def.key, {
                                status: nextStatus,
                                duracaoMin: nextDur,
                                fimReal: nextEnd
                              });
                            }}
                            className={`w-full h-7 px-1.5 text-center text-[11px] font-mono font-bold rounded border ${
                              dayEntry.status === 'excedida'
                                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                            }`}
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/60 text-[11px] text-slate-400 italic">
                      {activeSlot
                        ? `Dia em "${activeSlot.record.status}" — sem registro de pausa.`
                        : 'Selecione um dia ativo.'}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
