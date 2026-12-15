import React, { useMemo, useRef, useState } from 'react';
import { DayRecord, Operator, StatusType } from '../types/abs';
import {
  PontomaisDayRow,
  PontomaisOperatorReport,
  PontomaisParseResult,
  buildMergedDayRecord,
  parsePontomaisPdfFile
} from '../utils/pontomaisPdf';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  FileUp,
  Loader2,
  Upload,
  Users,
  X
} from 'lucide-react';

export interface PontomaisApplyOperatorPatch {
  operatorId: string;
  rows: PontomaisDayRow[];
}

interface PontomaisImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  operationName: string;
  operators: Operator[];
  targetSupervisor?: string;
  onApplyImport: (params: {
    patches: PontomaisApplyOperatorPatch[];
    includeBreaks: boolean;
    periodoInicio?: string;
    periodoFim?: string;
    supervisorFiltro?: string;
  }) => void;
}

const STATUS_BADGE_MAP: Record<StatusType, { label: string; cls: string }> = {
  'dia ok': {
    label: 'Dia OK',
    cls: 'bg-teal-50 text-[#006772] dark:bg-teal-950/50 dark:text-teal-300 border-teal-200 dark:border-teal-800'
  },
  'dia ok/atraso': {
    label: 'Atraso',
    cls: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 border-amber-200 dark:border-amber-800'
  },
  abono: {
    label: 'Declaração',
    cls: 'bg-orange-50 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300 border-orange-200 dark:border-orange-800'
  },
  abono_legal: {
    label: 'Abono Legal',
    cls: 'bg-cyan-50 text-cyan-800 dark:bg-cyan-950/50 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800'
  },
  banco_horas_integral: {
    label: 'BH Integral',
    cls: 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
  },
  folga_aniversario: {
    label: 'Aniversário',
    cls: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
  },
  afastamento: {
    label: 'Afastamento',
    cls: 'bg-violet-50 text-violet-800 dark:bg-violet-950/50 dark:text-violet-300 border-violet-200 dark:border-violet-800'
  },
  atestado: {
    label: 'Atestado',
    cls: 'bg-blue-50 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300 border-blue-200 dark:border-blue-800'
  },
  falta: {
    label: 'Falta',
    cls: 'bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300 border-rose-200 dark:border-rose-800'
  },
  folga: {
    label: 'Folga',
    cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700'
  },
  suspensão: {
    label: 'Suspensão',
    cls: 'bg-purple-50 text-purple-800 dark:bg-purple-950/50 dark:text-purple-300 border-purple-200 dark:border-purple-800'
  }
};

export const PontomaisImportModal: React.FC<PontomaisImportModalProps> = ({
  isOpen,
  onClose,
  operationName,
  operators,
  targetSupervisor,
  onApplyImport
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [currentFile, setCurrentFile] = useState<File | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parseResult, setParseResult] = useState<PontomaisParseResult | null>(null);
  const [manualMatchOverrides, setManualMatchOverrides] = useState<Record<string, string>>({});
  const [excludedReports, setExcludedReports] = useState<Record<string, boolean>>({});
  const [expandedReportKeys, setExpandedReportKeys] = useState<Record<string, boolean>>({});
  const [importBreaks, setImportBreaks] = useState(true);
  const [compensateEntryDelay, setCompensateEntryDelay] = useState(false);

  const sortedOperators = useMemo(() => {
    return [...operators].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [operators]);

  const operatorMap = useMemo(() => {
    return new Map(operators.map((op) => [op.id, op]));
  }, [operators]);

  const runParseFile = async (file: File, nextCompensateDelay: boolean) => {
    setIsParsing(true);
    setParseError(null);
    try {
      const result = await parsePontomaisPdfFile(file, operators, {
        targetSupervisor,
        compensateEntryDelayWhenMotivoAtraso: nextCompensateDelay,
        importBreaks: true
      });
      if (result.reports.length === 0) {
        setParseError(
          'Nenhum colaborador ou tabela de jornada do PontoMais foi identificado neste PDF. Verifique se o arquivo é o relatório "Jornada" exportado pelo PontoMais.'
        );
        setParseResult(null);
      } else {
        setParseResult(result);
      }
    } catch (err) {
      console.error('Erro ao ler PDF PontoMais:', err);
      setParseError(
        'Não foi possível processar o arquivo PDF. Certifique-se de que o arquivo é um relatório válido do PontoMais.'
      );
      setParseResult(null);
    } finally {
      setIsParsing(false);
    }
  };

  const handleSelectFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setParseError('Selecione um arquivo no formato PDF (.pdf) exportado do PontoMais.');
      return;
    }
    setCurrentFile(file);
    setManualMatchOverrides({});
    setExcludedReports({});
    setExpandedReportKeys({});
    void runParseFile(file, compensateEntryDelay);
  };

  const handleToggleCompensateDelay = (checked: boolean) => {
    setCompensateEntryDelay(checked);
    if (currentFile) {
      void runParseFile(currentFile, checked);
    }
  };

  const getEffectiveOperatorId = (rep: PontomaisOperatorReport): string | null => {
    if (rep.colaboradorPdf in manualMatchOverrides) {
      return manualMatchOverrides[rep.colaboradorPdf] || null;
    }
    return rep.matchedOperatorId;
  };

  const summaryStats = useMemo(() => {
    if (!parseResult) {
      return {
        totalReports: 0,
        matchedCount: 0,
        selectedCount: 0,
        totalRows: 0,
        atrasos: 0,
        atrasoMin: 0,
        faltas: 0,
        atestados: 0,
        suspensoesAfast: 0,
        abonos: 0,
        breaksMapped: 0,
        breaksExceeded: 0,
        motivosCount: 0,
        compensatedEntryDelays: 0
      };
    }

    let matchedCount = 0;
    let selectedCount = 0;
    let totalRows = 0;
    let atrasos = 0;
    let atrasoMin = 0;
    let faltas = 0;
    let atestados = 0;
    let suspensoesAfast = 0;
    let abonos = 0;
    let breaksMapped = 0;
    let breaksExceeded = 0;
    let motivosCount = 0;
    let compensatedEntryDelays = 0;

    parseResult.reports.forEach((rep) => {
      const opId = getEffectiveOperatorId(rep);
      const isExcluded = Boolean(excludedReports[rep.colaboradorPdf]);
      if (opId) matchedCount++;
      if (!opId || isExcluded) return;
      selectedCount++;

      rep.rows.forEach((r) => {
        totalRows++;
        if (r.status === 'dia ok/atraso') {
          atrasos++;
          atrasoMin += r.atraso;
        } else if (r.status === 'falta') {
          faltas++;
        } else if (r.status === 'atestado') {
          atestados++;
        } else if (r.status === 'suspensão' || r.status === 'afastamento') {
          suspensoesAfast++;
        } else if (r.status === 'abono' || r.status === 'abono_legal' || r.status === 'banco_horas_integral') {
          abonos++;
        }
        if (r.isEntryDelayCompensated) compensatedEntryDelays++;
        if (r.motivoObservacao.trim()) motivosCount++;
        if (r.pausas) {
          const list = [r.pausas.descanso1, r.pausas.lanche, r.pausas.descanso2];
          list.forEach((b) => {
            if (!b) return;
            breaksMapped++;
            if (b.status === 'excedida') breaksExceeded++;
          });
        }
      });
    });

    return {
      totalReports: parseResult.reports.length,
      matchedCount,
      selectedCount,
      totalRows,
      atrasos,
      atrasoMin,
      faltas,
      atestados,
      suspensoesAfast,
      abonos,
      breaksMapped,
      breaksExceeded,
      motivosCount,
      compensatedEntryDelays
    };
  }, [parseResult, manualMatchOverrides, excludedReports]);

  const handleConfirmApply = () => {
    if (!parseResult) return;
    const patches: PontomaisApplyOperatorPatch[] = [];
    parseResult.reports.forEach((rep) => {
      if (excludedReports[rep.colaboradorPdf]) return;
      const opId = getEffectiveOperatorId(rep);
      if (!opId || rep.rows.length === 0) return;
      patches.push({
        operatorId: opId,
        rows: rep.rows
      });
    });

    if (patches.length === 0) return;

    onApplyImport({
      patches,
      includeBreaks: importBreaks,
      periodoInicio: parseResult.periodoInicio,
      periodoFim: parseResult.periodoFim,
      supervisorFiltro: parseResult.supervisorFiltro
    });
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-4 animate-backdrop-in">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden animate-scale-in">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center shrink-0">
              <FileUp className="w-5 h-5 text-[#006772] dark:text-[#2dd4bf]" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                Importar Relatório PontoMais (PDF · Jornada)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {operationName}
                {targetSupervisor ? ` · Equipe ${targetSupervisor}` : ''} · Preenche status, atrasos, pausas (10/20/10) e Motivo/Observação
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Upload / Dropzone */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleSelectFile(e.dataTransfer.files?.[0]);
            }}
            className="rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/30 p-5 flex flex-col sm:flex-row items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                {isParsing ? (
                  <Loader2 className="w-5 h-5 text-[#006772] animate-spin" />
                ) : (
                  <FileText className="w-5 h-5 text-[#006772] dark:text-[#2dd4bf]" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                  {currentFile
                    ? currentFile.name
                    : 'Selecione ou arraste o PDF de Jornada exportado do PontoMais'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Mapeamento automático: 1ª Saída→2ª Ent. (Descanso 1 · 10m) · 2ª Saída→3ª Ent. (Lanche · 20m) · 3ª Saída→4ª Ent. (Descanso 2 · 10m)
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                onChange={(e) => {
                  handleSelectFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                disabled={isParsing}
                onClick={() => fileInputRef.current?.click()}
                className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#006772] hover:bg-[#005059] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{currentFile ? 'Trocar PDF' : 'Selecionar PDF'}</span>
              </button>
            </div>
          </div>

          {parseError && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{parseError}</span>
            </div>
          )}

          {parseResult && (
            <>
              {/* Options */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-200 font-medium">
                  <input
                    type="checkbox"
                    checked={importBreaks}
                    onChange={(e) => setImportBreaks(e.target.checked)}
                    className="rounded border-slate-300 text-[#006772] focus:ring-[#006772]"
                  />
                  <span>Registrar automaticamente Pausas NR-17 (Descanso 1, Lanche, Descanso 2)</span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-200 font-medium">
                  <input
                    type="checkbox"
                    checked={compensateEntryDelay}
                    onChange={(e) => handleToggleCompensateDelay(e.target.checked)}
                    className="rounded border-slate-300 text-[#006772] focus:ring-[#006772]"
                  />
                  <span>
                    Contabilizar atrasos de entrada compensados na saída (Motivo = ATRASO)
                  </span>
                </label>
              </div>

              {/* 4-Column Summary Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-slate-200 dark:border-slate-800 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="p-3.5">
                  <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                    Colaboradores no PDF
                  </span>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    {summaryStats.selectedCount} / {summaryStats.totalReports}
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate block">
                    {parseResult.supervisorFiltro
                      ? `Equipe ${parseResult.supervisorFiltro}`
                      : `${parseResult.totalPages} página(s)`}
                  </span>
                </div>

                <div className="p-3.5">
                  <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                    Período e Registros
                  </span>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    {summaryStats.totalRows} dias
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate block">
                    {parseResult.periodoInicio && parseResult.periodoFim
                      ? `${parseResult.periodoInicio} até ${parseResult.periodoFim}`
                      : 'Datas extraídas do PDF'}
                  </span>
                </div>

                <div className="p-3.5">
                  <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                    Ocorrências e Ajustes
                  </span>
                  <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                    {summaryStats.atrasos} atrasos ({summaryStats.atrasoMin}m) · {summaryStats.faltas} faltas
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    {summaryStats.atestados} atest. · {summaryStats.suspensoesAfast} susp./afast. · {summaryStats.motivosCount} motivos
                  </span>
                </div>

                <div className="p-3.5">
                  <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                    Pausas NR-17 Mapeadas
                  </span>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#006772] dark:text-[#2dd4bf] mt-0.5">
                    {importBreaks ? `${summaryStats.breaksMapped} pausas` : 'Desativado'}
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    {importBreaks
                      ? `${summaryStats.breaksExceeded} acima do padrão (10/20/10)`
                      : 'Somente status, atrasos e motivos'}
                  </span>
                </div>
              </div>

              {/* Per-Operator Preview List */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-[#006772] dark:text-[#2dd4bf]" />
                    <span>Conferência por Colaborador ({parseResult.reports.length})</span>
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Apenas os dias presentes no PDF serão atualizados
                  </span>
                </div>

                <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
                  {parseResult.reports.map((rep) => {
                    const effectiveOpId = getEffectiveOperatorId(rep);
                    const matchedOp = effectiveOpId ? operatorMap.get(effectiveOpId) : undefined;
                    const isExcluded = Boolean(excludedReports[rep.colaboradorPdf]);
                    const isExpanded = Boolean(expandedReportKeys[rep.colaboradorPdf]);

                    const nonOkCount = rep.rows.filter(
                      (r) => r.status !== 'dia ok' && r.status !== 'folga'
                    ).length;
                    const delayTotal = rep.rows.reduce((acc, r) => acc + r.atraso, 0);
                    const exceededBreaksCount = rep.rows.reduce((acc, r) => {
                      if (!r.pausas) return acc;
                      return (
                        acc +
                        [r.pausas.descanso1, r.pausas.lanche, r.pausas.descanso2].filter(
                          (b) => b?.status === 'excedida'
                        ).length
                      );
                    }, 0);

                    return (
                      <div key={rep.colaboradorPdf} className="bg-white dark:bg-slate-900">
                        <div className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={!isExcluded && Boolean(effectiveOpId)}
                              disabled={!effectiveOpId}
                              onChange={(e) =>
                                setExcludedReports((prev) => ({
                                  ...prev,
                                  [rep.colaboradorPdf]: !e.target.checked
                                }))
                              }
                              className="mt-1 rounded border-slate-300 text-[#006772] focus:ring-[#006772] cursor-pointer"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                  {rep.colaboradorPdf}
                                </span>
                                <span className="text-[10px] font-mono text-slate-400">
                                  Pág. {rep.pageNumbers.join(', ')} · {rep.rows.length}d
                                </span>
                                {nonOkCount > 0 && (
                                  <span className="text-[11px] font-mono font-semibold text-amber-700 dark:text-amber-300">
                                    · {nonOkCount} ocorr. ({delayTotal}m atraso)
                                  </span>
                                )}
                                {importBreaks && exceededBreaksCount > 0 && (
                                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                    · {exceededBreaksCount} pausa(s) exced.
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                {matchedOp
                                  ? `Vínculo: ${matchedOp.nome} (${matchedOp.supervisor}) · ${rep.matchReason}`
                                  : 'Nenhum colaborador vinculado — selecione manualmente ao lado'}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <select
                              value={effectiveOpId || ''}
                              onChange={(e) =>
                                setManualMatchOverrides((prev) => ({
                                  ...prev,
                                  [rep.colaboradorPdf]: e.target.value
                                }))
                              }
                              className={`h-8 max-w-[250px] px-2 text-xs rounded-lg border cursor-pointer ${
                                effectiveOpId
                                  ? 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                                  : 'bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 font-semibold'
                              }`}
                            >
                              <option value="">-- Ignorar / Não vincular --</option>
                              {sortedOperators.map((op) => (
                                <option key={op.id} value={op.id}>
                                  {op.nome} ({op.supervisor.split(' ')[0]})
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              onClick={() =>
                                setExpandedReportKeys((prev) => ({
                                  ...prev,
                                  [rep.colaboradorPdf]: !prev[rep.colaboradorPdf]
                                }))
                              }
                              className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                            >
                              <span>{isExpanded ? 'Ocultar' : 'Detalhes'}</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="px-4 pb-3 pt-1 bg-slate-50/70 dark:bg-slate-800/30 border-t border-slate-100 dark:border-slate-800 overflow-x-auto">
                            <table className="w-full text-left text-[11px] border-collapse">
                              <thead>
                                <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                                  <th className="py-1.5 pr-3 font-semibold">Dia</th>
                                  <th className="py-1.5 px-2 font-semibold">Status</th>
                                  <th className="py-1.5 px-2 font-semibold text-right">Atraso / Abono</th>
                                  <th className="py-1.5 px-2 font-semibold text-center">Pausas (D1 / L / D2)</th>
                                  <th className="py-1.5 pl-2 font-semibold">Motivo / Observação</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                                {rep.rows.map((r) => {
                                  const badge = STATUS_BADGE_MAP[r.status];
                                  const d1 = r.pausas?.descanso1;
                                  const l = r.pausas?.lanche;
                                  const d2 = r.pausas?.descanso2;
                                  const formatP = (entry?: { duracaoMin?: number; status: string }) => {
                                    if (!entry) return '—';
                                    return `${entry.duracaoMin ?? 0}m${entry.status === 'excedida' ? '!' : ''}`;
                                  };

                                  return (
                                    <tr key={r.dateIso}>
                                      <td className="py-1.5 pr-3 font-mono whitespace-nowrap text-slate-700 dark:text-slate-300">
                                        {r.dateLabel.slice(0, 5)} ({r.weekdayPdf})
                                      </td>
                                      <td className="py-1.5 px-2 whitespace-nowrap">
                                        <span
                                          className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-semibold ${badge.cls}`}
                                        >
                                          {badge.label}
                                        </span>
                                      </td>
                                      <td className="py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                                        {r.atraso > 0
                                          ? `${r.atraso}m atraso`
                                          : r.abonoMin !== undefined
                                          ? `${r.abonoMin}m ${r.status === 'abono_legal' ? 'BH' : 'falt.'}`
                                          : '—'}
                                      </td>
                                      <td className="py-1.5 px-2 text-center font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                                        {r.pausas ? (
                                          <span>
                                            {formatP(d1)} · {formatP(l)} · {formatP(d2)}
                                          </span>
                                        ) : (
                                          '—'
                                        )}
                                      </td>
                                      <td className="py-1.5 pl-2 text-slate-600 dark:text-slate-300 max-w-[300px] truncate" title={r.motivoObservacao}>
                                        {r.motivoObservacao || '—'}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#006772] dark:text-[#2dd4bf] shrink-0" />
            <span>
              Os pontos individuais não são exibidos; apenas pausas (10/20/10), status, atrasos e Motivo/Observação.
            </span>
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={!parseResult || summaryStats.selectedCount === 0 || isParsing}
              onClick={handleConfirmApply}
              className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#006772] hover:bg-[#005059] disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                Aplicar Apontamentos ({summaryStats.selectedCount} colab. · {summaryStats.totalRows}d)
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
