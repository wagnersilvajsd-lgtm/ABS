import React, { useMemo, useState } from 'react';
import { Operation, Operator, OperatorMonthlyData, PeriodFilterSelection } from '../types/abs';
import {
  expandPeriodSlots,
  formatMonthLabel,
  getDaysInMonth,
  getSlotKey,
  isCrossMonthPeriod,
  parseMonthKey
} from '../utils/calendar';
import {
  calculateOperationSummary,
  calculateOperatorStats,
  formatMinutesToHours,
  formatPercent,
  getOperationMetaForMonth
} from '../utils/calculations';
import { computeMonthlyTrend } from '../utils/history';
import { getDayBreakExceededMinutes } from '../utils/pausas';
import {
  ExcelExportStyleConfig,
  exportOperationExcelReport,
  loadExcelStyleConfig,
  saveExcelStyleConfig
} from '../utils/reports';
import { ExcelStyleConfigModal } from './ExcelStyleConfigPanel';
import { AbsTrendChart } from './AbsTrendChart';
import { formatPeriodSummary } from './PeriodCalendarPopover';
import {
  Clock,
  Users,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Activity,
  ShieldCheck,
  Palette,
  FileUp
} from 'lucide-react';

interface WfmDashboardViewProps {
  operation?: Operation;
  operators: Operator[];
  monthlyData: Record<string, OperatorMonthlyData>;
  monthlyDataByMonth?: Record<string, Record<string, OperatorMonthlyData>>;
  onSelectMonthKey?: (monthKey: string) => void;
  onSelectOperatorForAudit: (operatorId: string) => void;
  selectedMonthKey: string;
  selectedPeriod?: PeriodFilterSelection | null;
  activeSupervisorView?: string;
  onOpenPontomaisImport?: (supervisor?: string) => void;
}

export const WfmDashboardView: React.FC<WfmDashboardViewProps> = ({
  operation,
  operators,
  monthlyData,
  monthlyDataByMonth,
  onSelectMonthKey,
  onSelectOperatorForAudit,
  selectedMonthKey,
  selectedPeriod = null,
  activeSupervisorView = 'gestor',
  onOpenPontomaisImport
}) => {
  const [trendSupervisorFilter, setTrendSupervisorFilter] = useState<string>('todos');
  const [excelStyle, setExcelStyle] = useState<ExcelExportStyleConfig>(() => loadExcelStyleConfig());
  const [isStyleModalOpen, setIsStyleModalOpen] = useState(false);
  const { year, month } = parseMonthKey(selectedMonthKey);
  const totalDays = getDaysInMonth(year, month);
  const monthLabel = formatMonthLabel(selectedMonthKey);

  const handleExcelStyleChange = (next: ExcelExportStyleConfig) => {
    setExcelStyle(next);
    saveExcelStyleConfig(next);
  };

  const displayedSlots = useMemo(
    () => expandPeriodSlots(selectedMonthKey, selectedPeriod),
    [selectedMonthKey, selectedPeriod]
  );
  const isCrossMonth = isCrossMonthPeriod(selectedPeriod);

  const supervisorsList = useMemo(() => {
    const set = new Set<string>();
    operators.forEach(op => {
      if (op.supervisor) set.add(op.supervisor);
    });
    return Array.from(set);
  }, [operators]);

  const countPauseAbs = Boolean(operation?.contabilizarAbsPausa);

  // Global calculation summary
  const summary = useMemo(() => {
    return calculateOperationSummary(operators, monthlyData, supervisorsList, countPauseAbs);
  }, [operators, monthlyData, supervisorsList, countPauseAbs]);

  // Operator ranking (Top 5 highest ABS)
  const topAbsOperators = useMemo(() => {
    const list = operators.map(op => {
      const data = monthlyData[op.id] || { operatorId: op.id, dias: [] };
      const stats = calculateOperatorStats(data.dias, op.jornadaMin, countPauseAbs);
      return {
        ...op,
        stats
      };
    });
    return list
      .filter(o => o.stats.minutosPerdidos > 0)
      .sort((a, b) => b.stats.absMensal - a.stats.absMensal)
      .slice(0, 5);
  }, [operators, monthlyData, countPauseAbs]);

  // Daily loss curve (sum of lost minutes across displayedSlots)
  const dailyLossCurve = useMemo(() => {
    const slotIndexMap = new Map<string, number>();
    const days = displayedSlots.map((slot, idx) => {
      slotIndexMap.set(slot.key, idx);
      return {
        key: slot.key,
        dia: slot.dia,
        shortLabel: slot.shortLabel,
        fullLabel: slot.fullLabel,
        weekday: slot.weekday,
        isWeekend: slot.isWeekend,
        minutosPerdidos: 0,
        ocorrencias: 0
      };
    });

    operators.forEach(op => {
      const opData = monthlyData[op.id];
      if (opData) {
        opData.dias.forEach(d => {
          const targetIdx = slotIndexMap.get(getSlotKey(d.sourceMonthKey || selectedMonthKey, d.dia));
          if (targetIdx !== undefined) {
            const extraPausa = countPauseAbs ? getDayBreakExceededMinutes(d) : 0;
            if (d.status === 'falta' || d.status === 'atestado' || d.status === 'suspensão') {
              days[targetIdx].minutosPerdidos += op.jornadaMin;
              days[targetIdx].ocorrencias += 1;
            } else if (d.status === 'dia ok/atraso') {
              const baseDelay = Math.max(0, Math.min(op.jornadaMin, d.atraso || 0));
              days[targetIdx].minutosPerdidos += Math.min(op.jornadaMin, baseDelay + extraPausa);
              days[targetIdx].ocorrencias += 1;
            } else if (d.status === 'abono') {
              const missingMin = Math.max(0, Math.min(op.jornadaMin, Number(d.abonoMin) || 0));
              const totalLoss = Math.min(op.jornadaMin, missingMin + extraPausa);
              if (totalLoss > 0) {
                days[targetIdx].minutosPerdidos += totalLoss;
                days[targetIdx].ocorrencias += 1;
              }
            } else if (d.status === 'abono_legal') {
              if (extraPausa > 0) {
                const workedMin = Math.max(0, op.jornadaMin - Math.max(0, Math.min(op.jornadaMin, Number(d.abonoMin) || 0)));
                const pauseLoss = Math.min(workedMin, extraPausa);
                if (pauseLoss > 0) {
                  days[targetIdx].minutosPerdidos += pauseLoss;
                  days[targetIdx].ocorrencias += 1;
                }
              }
            } else if (d.status === 'dia ok' && extraPausa > 0) {
              days[targetIdx].minutosPerdidos += Math.min(op.jornadaMin, extraPausa);
              days[targetIdx].ocorrencias += 1;
            }
          }
        });
      }
    });

    const maxLoss = Math.max(...days.map(d => d.minutosPerdidos), 1);
    return { days, maxLoss };
  }, [operators, monthlyData, displayedSlots, selectedMonthKey, countPauseAbs]);

  // Supervisor sorted ranking
  const sortedSupervisors = useMemo(() => {
    return [...summary.supervisores].sort((a, b) => a.absPercent - b.absPercent);
  }, [summary.supervisores]);

  const resolvedOperation: Operation = useMemo(
    () =>
      operation || {
        id: 'caern',
        nome: 'Operação Ativa',
        cliente: 'JSD Telecom',
        logoUrl: '/assets/aistudio/image_def6497f.png',
        metaAbs: 0.03,
        jornadaPadraoMin: 370,
        supervisores: supervisorsList
      },
    [operation, supervisorsList]
  );

  const trendTargetOperators = useMemo(() => {
    if (trendSupervisorFilter === 'todos') return operators;
    return operators.filter(
      op => op.supervisor.toLowerCase().trim() === trendSupervisorFilter.toLowerCase().trim()
    );
  }, [operators, trendSupervisorFilter]);

  const trendPoints3M = useMemo(() => {
    if (!monthlyDataByMonth) return [];
    return computeMonthlyTrend(selectedMonthKey, 3, trendTargetOperators, monthlyDataByMonth, countPauseAbs);
  }, [selectedMonthKey, trendTargetOperators, monthlyDataByMonth, countPauseAbs]);

  const trendPoints6M = useMemo(() => {
    if (!monthlyDataByMonth) return [];
    return computeMonthlyTrend(selectedMonthKey, 6, trendTargetOperators, monthlyDataByMonth, countPauseAbs);
  }, [selectedMonthKey, trendTargetOperators, monthlyDataByMonth, countPauseAbs]);

  const periodSummaryLabel = useMemo(
    () => (selectedPeriod ? formatPeriodSummary(selectedPeriod, selectedMonthKey) : undefined),
    [selectedPeriod, selectedMonthKey]
  );

  const targetWfmAbs = getOperationMetaForMonth(resolvedOperation, selectedMonthKey);
  const hasCustomMonthMeta =
    typeof resolvedOperation.monthlyMetas?.[selectedMonthKey] === 'number';
  const isTargetMet = summary.absGeral <= targetWfmAbs;
  const isOpExceeded = operators.length > 0 && summary.absGeral > targetWfmAbs;
  const isOpWarning =
    operators.length > 0 && !isOpExceeded && summary.absGeral >= targetWfmAbs * 0.85;
  const exceededSupervisors = sortedSupervisors.filter(
    (s) => s.totalOperadores > 0 && s.absPercent > targetWfmAbs
  );
  const warningSupervisors = sortedSupervisors.filter(
    (s) =>
      s.totalOperadores > 0 &&
      s.absPercent <= targetWfmAbs &&
      s.absPercent >= targetWfmAbs * 0.85
  );

  return (
    <div className="space-y-6">

      {/* Executive Summary Header + Alert Strip + Symmetrical 4-Column KPI Strip */}
      <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-200/70 dark:border-slate-800">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              Painel Executivo WFM · {resolvedOperation.nome}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Consolidado ponderado em minutos ({periodSummaryLabel || monthLabel}) · Capacidade operacional, lideranças e desvios críticos
              {countPauseAbs ? ' · ABS na pausa ativo' : ''}
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap shrink-0">
            <div
              className={`flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border ${
                isOpExceeded
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  : isOpWarning
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                  : 'bg-teal-50/70 dark:bg-teal-950/30 border-teal-200 dark:border-teal-800 text-[#006772] dark:text-[#2dd4bf]'
              }`}
            >
              <span>Meta {hasCustomMonthMeta ? 'do mês' : 'padrão'}:</span>
              <span className="font-mono tabular-nums font-bold">
                ABS &le; {(targetWfmAbs * 100).toFixed(1)}%
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                setExcelStyle(loadExcelStyleConfig());
                setIsStyleModalOpen(true);
              }}
              title="Escolher paleta de cores e estilo da planilha XLSX"
              className="h-9 px-3 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg btn-press whitespace-nowrap cursor-pointer"
            >
              <span
                className="w-3 h-3 rounded-xs border border-black/15"
                style={{ backgroundColor: excelStyle.headerColor }}
              />
              <span
                className="w-3 h-3 rounded-xs border border-black/15 -ml-1"
                style={{ backgroundColor: excelStyle.highlightColor }}
              />
              <Palette className="w-3.5 h-3.5 text-[#006772] dark:text-[#2dd4bf]" />
              <span>Estilo XLSX</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void exportOperationExcelReport({
                  operation: resolvedOperation,
                  operators,
                  monthlyData,
                  selectedMonthKey,
                  periodSummaryLabel,
                  periodSlots: selectedPeriod ? displayedSlots : undefined,
                  styleConfig: excelStyle
                });
              }}
              className="h-9 px-4 flex items-center gap-2 text-xs font-semibold text-white bg-[#005059] hover:bg-[#003e45] rounded-lg btn-press whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#f0ad35]" />
              <span>Relatório XLSX</span>
            </button>

            {onOpenPontomaisImport && (
              <button
                type="button"
                onClick={() =>
                  onOpenPontomaisImport(
                    activeSupervisorView && activeSupervisorView !== 'gestor'
                      ? activeSupervisorView
                      : undefined
                  )
                }
                title={
                  activeSupervisorView === 'gestor'
                    ? 'Importar PDF consolidado do PontoMais para atualizar todos os supervisores e operadores'
                    : `Importar PDF do PontoMais (${activeSupervisorView})`
                }
                className="h-9 px-3.5 flex items-center gap-1.5 text-xs font-semibold text-white bg-[#006772] hover:bg-[#005059] rounded-lg btn-press whitespace-nowrap cursor-pointer"
              >
                <FileUp className="w-3.5 h-3.5" />
                <span>
                  {activeSupervisorView === 'gestor'
                    ? 'PDF Pontomais (Todos Sup.)'
                    : 'PDF Pontomais'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Visual Alert Banner when Operation or Supervisors exceed monthly limit */}
        {operators.length > 0 && (
          <div
            className={`mt-4 px-4 py-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
              isOpExceeded
                ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/80 text-rose-900 dark:text-rose-200'
                : exceededSupervisors.length > 0
                ? 'bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/80 text-amber-900 dark:text-amber-200'
                : isOpWarning || warningSupervisors.length > 0
                ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200/80 dark:border-amber-800/60 text-amber-800 dark:text-amber-300'
                : 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200'
            }`}
          >
            <div className="flex items-start sm:items-center gap-2.5">
              {isOpExceeded || exceededSupervisors.length > 0 || isOpWarning || warningSupervisors.length > 0 ? (
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 mt-0.5 sm:mt-0 ${
                    isOpExceeded ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'
                  }`}
                />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5 sm:mt-0" />
              )}
              <div>
                {isOpExceeded ? (
                  <span>
                    <strong>Alerta de Limite Ultrapassado:</strong> a operação está com{' '}
                    <strong className="font-mono">{formatPercent(summary.absGeral)}</strong> acima do limite de{' '}
                    <strong className="font-mono">{(targetWfmAbs * 100).toFixed(1)}%</strong> para {monthLabel}
                    {exceededSupervisors.length > 0
                      ? ` · ${exceededSupervisors.length} supervisão(ões) fora da meta (${exceededSupervisors
                          .map((s) => s.supervisor.split(' ')[0])
                          .join(', ')}).`
                      : '.'}
                  </span>
                ) : exceededSupervisors.length > 0 ? (
                  <span>
                    <strong>Alerta por Supervisão:</strong> operação dentro do limite, porém{' '}
                    <strong>{exceededSupervisors.length} supervisor(es)</strong> ultrapassaram a meta de{' '}
                    <strong className="font-mono">{(targetWfmAbs * 100).toFixed(1)}%</strong>:{' '}
                    {exceededSupervisors
                      .map((s) => `${s.supervisor.split(' ')[0]} (${formatPercent(s.absPercent)})`)
                      .join(', ')}.
                  </span>
                ) : isOpWarning || warningSupervisors.length > 0 ? (
                  <span>
                    <strong>Zona de Atenção:</strong> índice próximo ao limite mensal de{' '}
                    <strong className="font-mono">{(targetWfmAbs * 100).toFixed(1)}%</strong> (≥ 85% do teto).
                  </span>
                ) : (
                  <span>
                    <strong>Meta Cumprida:</strong> operação e todas as supervisões estão abaixo do limite mensal de{' '}
                    <strong className="font-mono">{(targetWfmAbs * 100).toFixed(1)}%</strong>.
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3 font-mono tabular-nums text-[11px] shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                {exceededSupervisors.length} acima
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                {warningSupervisors.length} atenção
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                {sortedSupervisors.filter((s) => s.totalOperadores > 0 && s.absPercent < targetWfmAbs * 0.85).length} ok
              </span>
            </div>
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
          {/* KPI 1: ABS Geral (Color shifts when exceeding or approaching monthly target) */}
          <div
            className={`h-full text-white rounded-xl p-5 border flex flex-col justify-between transition-colors ${
              isOpExceeded
                ? 'bg-rose-700 border-rose-900'
                : isOpWarning
                ? 'bg-amber-700 border-amber-900'
                : 'bg-[#005059] border-[#003e45]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white/90">
                ABS Geral
              </span>
              {isOpExceeded ? (
                <AlertTriangle className="w-4 h-4 text-rose-200 shrink-0" />
              ) : (
                <Activity className="w-4 h-4 text-teal-200 shrink-0" />
              )}
            </div>
            <div className="my-4">
              <div className="text-3xl font-bold font-mono tabular-nums">
                {formatPercent(summary.absGeral)}
              </div>
              <p
                className={`text-xs mt-1 font-medium ${
                  isOpExceeded
                    ? 'text-rose-100'
                    : isOpWarning
                    ? 'text-amber-100'
                    : isTargetMet
                    ? 'text-teal-200'
                    : 'text-amber-300'
                }`}
              >
                {isOpExceeded
                  ? `Limite excedido (+${((summary.absGeral - targetWfmAbs) * 100).toFixed(2)} p.p.)`
                  : isOpWarning
                  ? `Próximo ao limite (${((summary.absGeral - targetWfmAbs) * 100).toFixed(2)} p.p.)`
                  : `Dentro da meta (${((summary.absGeral - targetWfmAbs) * 100).toFixed(2)} p.p.)`}
              </p>
            </div>
            <div className="text-xs text-white/80 border-t border-white/15 pt-3 flex items-center justify-between font-mono tabular-nums">
              <span>Perdido / Escalado</span>
              <span className="font-bold">
                {isOpExceeded ? 'ALERTA' : isOpWarning ? 'ATENÇÃO' : 'OK'}
              </span>
            </div>
          </div>

          {/* KPI 2: Minutos Perdidos */}
          <div className="h-full bg-slate-50/70 dark:bg-slate-800/40 rounded-xl p-5 border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Minutos Perdidos
              </span>
              <Clock className="w-4 h-4 text-rose-500 shrink-0" />
            </div>
            <div className="my-4">
              <div className="text-2xl font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400">
                {summary.totalMinutosPerdidos.toLocaleString('pt-BR')} min
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                ≈ {formatMinutesToHours(summary.totalMinutosPerdidos)} de ausência
              </p>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 border-t border-slate-200/80 dark:border-slate-700/80 pt-3 flex items-center justify-between gap-2 font-mono tabular-nums">
              <span>Atrasos: {summary.totalMinutosAtraso}m</span>
              {countPauseAbs && summary.totalMinutosPausaExcedida > 0 && (
                <span className="text-amber-700 dark:text-amber-400">
                  Pausa: {summary.totalMinutosPausaExcedida}m
                </span>
              )}
              <span>Faltas: {summary.totalFaltas}</span>
            </div>
          </div>

          {/* KPI 3: Minutos Escalados */}
          <div className="h-full bg-slate-50/70 dark:bg-slate-800/40 rounded-xl p-5 border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Minutos Escalados
              </span>
              <ShieldCheck className="w-4 h-4 text-[#006772] dark:text-[#2dd4bf] shrink-0" />
            </div>
            <div className="my-4">
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {summary.totalMinutosEscalados.toLocaleString('pt-BR')} min
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                ≈ {formatMinutesToHours(summary.totalMinutosEscalados)} de carga ativa
              </p>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 border-t border-slate-200/80 dark:border-slate-700/80 pt-3 font-mono tabular-nums">
              Base: {resolvedOperation.jornadaPadraoMin || 370} min/dia útil
            </div>
          </div>

          {/* KPI 4: Efetivo Total */}
          <div className="h-full bg-slate-50/70 dark:bg-slate-800/40 rounded-xl p-5 border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Efetivo Total
              </span>
              <Users className="w-4 h-4 text-slate-400 shrink-0" />
            </div>
            <div className="my-4">
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {summary.totalOperadores} operadores
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Em {supervisorsList.length} equipe(s) de supervisão
              </p>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 border-t border-slate-200/80 dark:border-slate-700/80 pt-3">
              Regime 6x1 CLT (36h semanais)
            </div>
          </div>
        </div>
      </section>

      {/* Supervisor Comparison Grid */}
      <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200/70 dark:border-slate-800">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Desempenho por Supervisão
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Comparativo ordenado do menor para o maior índice · Limite mensal: {(targetWfmAbs * 100).toFixed(1)}%
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
            {exceededSupervisors.length > 0 && (
              <span className="inline-flex items-center gap-1.5 font-semibold text-rose-600 dark:text-rose-400">
                <AlertTriangle className="w-3.5 h-3.5" />
                {exceededSupervisors.length} em alerta
              </span>
            )}
            <span className="text-slate-500 dark:text-slate-400">
              {supervisorsList.length} supervisão(ões)
            </span>
          </div>
        </div>

        {sortedSupervisors.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Nenhum supervisor ou colaborador cadastrado nesta operação ainda. Cadastre equipes na aba <strong>Operações</strong> para visualizar os indicadores por supervisão.
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-stretch">
            {sortedSupervisors.map((sup, idx) => {
            const isBest = idx === 0 && sup.totalOperadores > 0;
            const withinMeta = sup.absPercent <= targetWfmAbs;
            const isWarning =
              sup.totalOperadores > 0 && withinMeta && sup.absPercent >= targetWfmAbs * 0.85;
            const isExceeded = sup.totalOperadores > 0 && !withinMeta;
            const diffPp = (sup.absPercent - targetWfmAbs) * 100;
            const barPct = Math.min(100, (sup.absPercent / (targetWfmAbs * 2)) * 100);
            return (
              <div
                key={sup.supervisor}
                className={`h-full rounded-xl p-5 border border-t-[3px] flex flex-col justify-between hover-lift ${
                  isExceeded
                    ? 'bg-rose-50/60 dark:bg-rose-950/20 border-rose-200 dark:border-rose-800/70 border-t-rose-500'
                    : isWarning
                    ? 'bg-amber-50/50 dark:bg-amber-950/15 border-amber-200 dark:border-amber-800/60 border-t-amber-500'
                    : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 border-t-emerald-500'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      #{idx + 1} · {sup.totalOperadores} colaboradores
                    </span>
                    {isExceeded ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Alerta
                      </span>
                    ) : isBest ? (
                      <span className="font-semibold text-[#006772] dark:text-[#2dd4bf]">
                        Menor ABS
                      </span>
                    ) : null}
                  </div>

                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1.5 truncate">
                    {sup.supervisor}
                  </h3>

                  <div className="mt-4 flex items-baseline justify-between gap-2">
                    <span
                      className={`text-2xl font-bold font-mono tabular-nums ${
                        isExceeded
                          ? 'text-rose-700 dark:text-rose-400'
                          : isWarning
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {formatPercent(sup.absPercent)}
                    </span>
                    <span
                      className={`text-xs font-semibold font-mono tabular-nums ${
                        isExceeded
                          ? 'text-rose-600 dark:text-rose-400'
                          : isWarning
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {isExceeded
                        ? `Excedido (+${diffPp.toFixed(2)} p.p.)`
                        : isWarning
                        ? `Atenção (${diffPp.toFixed(2)} p.p.)`
                        : `Dentro (${diffPp.toFixed(2)} p.p.)`}
                    </span>
                  </div>

                  <div className="mt-2 h-1.5 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                    <div
                      style={{ width: `${barPct}%` }}
                      className={`h-full rounded-full transition-all duration-300 ${
                        isExceeded
                          ? 'bg-rose-500'
                          : isWarning
                          ? 'bg-amber-500'
                          : 'bg-emerald-500 dark:bg-[#2dd4bf]'
                      }`}
                    />
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-200/80 dark:border-slate-700/80 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Min. Perdidos</span>
                    <span className="font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400">
                      {sup.minutosPerdidos.toLocaleString('pt-BR')} min
                    </span>
                    <span className="text-[11px] text-slate-400 font-mono tabular-nums block">
                      ≈ {formatMinutesToHours(sup.minutosPerdidos)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-slate-500 dark:text-slate-400 block">Min. Escalados</span>
                    <span className="font-bold font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {sup.minutosEscalados.toLocaleString('pt-BR')} min
                    </span>
                    <span className="text-[11px] text-slate-400 font-mono tabular-nums block">
                      ≈ {formatMinutesToHours(sup.minutosEscalados)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
          </div>
        )}
      </section>

      {/* Third Row: Balanced Daily Loss Curve (2 Cols) + Top 5 Outliers (1 Col) */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
        {/* Daily Loss Curve */}
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200/70 dark:border-slate-800">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Curva Diária de Minutos Perdidos
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {periodSummaryLabel
                  ? `${periodSummaryLabel} · ${displayedSlots.length} dias no recorte`
                  : `${monthLabel} · Dias 1 a ${totalDays}`}{' '}
                · Passe o cursor para detalhes
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-rose-500" /> &gt; {resolvedOperation.jornadaPadraoMin || 370}m</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-amber-500" /> ≤ {resolvedOperation.jornadaPadraoMin || 370}m</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-teal-300 dark:bg-teal-900" /> 0m</span>
            </div>
          </div>

          <div className="mt-6 flex items-end justify-between gap-0.5 sm:gap-1 h-48 pt-6 px-1">
            {dailyLossCurve.days.map((item, idx) => {
              const baseJornada = resolvedOperation.jornadaPadraoMin || 370;
              const heightPercent = Math.max(
                4,
                Math.round((item.minutosPerdidos / dailyLossCurve.maxLoss) * 100)
              );
              const hasLoss = item.minutosPerdidos > 0;
              const showLabel =
                dailyLossCurve.days.length <= 32 ||
                idx === 0 ||
                idx === dailyLossCurve.days.length - 1 ||
                idx % Math.ceil(dailyLossCurve.days.length / 22) === 0;

              return (
                <div
                  key={item.key}
                  className="flex-1 flex flex-col items-center gap-1.5 group relative h-full justify-end min-w-0"
                >
                  <div className="opacity-0 group-hover:opacity-100 pointer-events-none absolute bottom-full mb-2 bg-slate-900 text-white text-[10px] font-mono py-1 px-2 rounded whitespace-nowrap z-30 shadow-md transition-opacity">
                    {item.fullLabel} ({item.weekday}): {item.minutosPerdidos} min ({item.ocorrencias} ocorr.)
                  </div>

                  <div
                    style={{ height: `${heightPercent}%` }}
                    className={`w-full max-w-[14px] rounded-t transition-colors animate-bar-up ${
                      hasLoss
                        ? item.minutosPerdidos > baseJornada
                          ? 'bg-rose-500 hover:bg-rose-600'
                          : 'bg-amber-500 hover:bg-amber-600'
                        : 'bg-teal-200 dark:bg-teal-900/60'
                    }`}
                  />

                  <span
                    className={`text-[8px] sm:text-[9px] font-mono tabular-nums whitespace-nowrap ${
                      !showLabel
                        ? 'opacity-0 select-none'
                        : item.isWeekend
                        ? 'text-amber-600 dark:text-amber-400 font-bold'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {isCrossMonth ? item.shortLabel : item.dia}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>Números em laranja indicam Sábado e Domingo</span>
            <span className="font-mono tabular-nums">Pico diário: {dailyLossCurve.maxLoss > 1 ? `${dailyLossCurve.maxLoss} min` : '0 min'}</span>
          </div>
        </div>

        {/* Top 5 Critical ABS Outliers */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-200/70 dark:border-slate-800">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  Top 5 Maior Impacto
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Colaboradores com maior ABS no recorte
                </p>
              </div>
              <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
            </div>

            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {topAbsOperators.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  Nenhum operador com faltas ou atrasos registrados neste período.
                </div>
              ) : (
                topAbsOperators.map((op, idx) => (
                  <div
                    key={op.id}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono tabular-nums text-slate-400 w-5 shrink-0">
                          0{idx + 1}
                        </span>
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate block">
                          {op.nome}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate block pl-7 font-mono tabular-nums">
                        {op.supervisor.split(' ')[0]} · {op.stats.minutosPerdidos} min perdidos
                      </span>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="text-xs font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 block">
                        {formatPercent(op.stats.absMensal)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelectOperatorForAudit(op.id)}
                        className="text-[11px] text-[#006772] dark:text-[#2dd4bf] hover:underline font-semibold cursor-pointer"
                      >
                        Auditar →
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between flex-wrap gap-2 font-mono tabular-nums">
            <span>Faltas: {summary.totalFaltas}d</span>
            <span>Atest.: {summary.totalAtestados}d</span>
            <span>Decl. ABS: {summary.totalDiasAbono}d</span>
            <span>BH/Aniv.: {summary.totalDiasAbonoLegal + summary.totalBancoHorasIntegral + summary.totalFolgaAniversario}d</span>
            <span>Feriado: {summary.totalAbonoFeriado}d</span>
            <span>Afast.: {summary.totalAfastamentos}d</span>
          </div>
        </div>
      </section>

      {/* Historical Evolution Chart (3M / 6M by Operation or Supervisor) */}
      {monthlyDataByMonth && (
        <AbsTrendChart
          title={
            trendSupervisorFilter === 'todos'
              ? `Evolução Histórica de ABS · ${resolvedOperation.nome}`
              : `Evolução Histórica · Supervisão ${trendSupervisorFilter}`
          }
          subtitle="Comparativo mês a mês para identificar tendência de melhora ou reincidência de desvios"
          points3M={trendPoints3M}
          points6M={trendPoints6M}
          metaAbs={targetWfmAbs}
          metaAbsByMonth={resolvedOperation.monthlyMetas}
          selectedMonthKey={selectedMonthKey}
          onSelectMonthKey={onSelectMonthKey}
          headerRight={
            supervisorsList.length > 0 ? (
              <select
                value={trendSupervisorFilter}
                onChange={(e) => setTrendSupervisorFilter(e.target.value)}
                aria-label="Filtrar evolução histórica por supervisão"
                className="h-8 px-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 font-medium cursor-pointer"
              >
                <option value="todos">Toda a Operação ({operators.length})</option>
                {supervisorsList.map((sup) => (
                  <option key={sup} value={sup}>
                    Sup: {sup}
                  </option>
                ))}
              </select>
            ) : null
          }
        />
      )}

      <ExcelStyleConfigModal
        isOpen={isStyleModalOpen}
        onClose={() => setIsStyleModalOpen(false)}
        styleConfig={excelStyle}
        onStyleChange={handleExcelStyleChange}
        title={`Personalizar Estilo XLSX · ${resolvedOperation.nome}`}
        onExportNow={() => {
          void exportOperationExcelReport({
            operation: resolvedOperation,
            operators,
            monthlyData,
            selectedMonthKey,
            periodSummaryLabel,
            periodSlots: selectedPeriod ? displayedSlots : undefined,
            styleConfig: excelStyle
          });
        }}
      />
    </div>
  );
};
