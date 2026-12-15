import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Operation, Operator, StatusType } from '../types/abs';
import {
  PontomaisDayRow,
  PontomaisOperatorReport,
  PontomaisParseResult,
  parsePontomaisPdfFile
} from '../utils/pontomaisPdf';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  FileUp,
  GitBranch,
  Loader2,
  Upload,
  UserPlus,
  Users,
  X
} from 'lucide-react';

export interface PontomaisApplyOperatorPatch {
  operatorId: string;
  rows: PontomaisDayRow[];
}

export interface PontomaisSupervisorUpdate {
  operatorId: string;
  newSupervisor: string;
  operacaoId: string;
}

export interface PontomaisNewOperatorSpec {
  tempKey: string;
  nome: string;
  supervisor: string;
  operacaoId: string;
  entrada: string;
  saida: string;
  jornadaMin: number;
  rows: PontomaisDayRow[];
}

interface PontomaisImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  operationName: string;
  activeOperationId?: string;
  operations?: Operation[];
  operators: Operator[];
  allOperators?: Operator[];
  targetSupervisor?: string;
  isGestorMode?: boolean;
  onApplyImport: (params: {
    patches: PontomaisApplyOperatorPatch[];
    includeBreaks: boolean;
    periodoInicio?: string;
    periodoFim?: string;
    supervisorFiltro?: string;
    syncHierarchy?: boolean;
    supervisorUpdates?: PontomaisSupervisorUpdate[];
    newOperatorsToCreate?: PontomaisNewOperatorSpec[];
  }) => void;
}

const CREATE_NEW_SENTINEL = '__CREATE_NEW__';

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
  abono_feriado: {
    label: 'Abono Feriado',
    cls: 'bg-sky-50 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300 border-sky-200 dark:border-sky-800'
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
  activeOperationId = 'caern',
  operations = [],
  operators,
  allOperators,
  targetSupervisor,
  isGestorMode = false,
  onApplyImport
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [currentFile, setCurrentFile] = useState<File | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parseResult, setParseResult] = useState<PontomaisParseResult | null>(null);
  const [manualMatchOverrides, setManualMatchOverrides] = useState<Record<string, string>>({});
  const [newOperatorConfigs, setNewOperatorConfigs] = useState<
    Record<string, { supervisor: string; operacaoId: string }>
  >({});
  const [excludedReports, setExcludedReports] = useState<Record<string, boolean>>({});
  const [expandedReportKeys, setExpandedReportKeys] = useState<Record<string, boolean>>({});
  const [importBreaks, setImportBreaks] = useState(true);
  const [compensateEntryDelay, setCompensateEntryDelay] = useState(false);
  const [syncHierarchy, setSyncHierarchy] = useState(true);
  const [scopeMode, setScopeMode] = useState<'operation' | 'all-operations'>('operation');
  const [selectedSupPreviewFilter, setSelectedSupPreviewFilter] = useState<string>('todos');

  const effectiveGestorMode = isGestorMode && !targetSupervisor;
  const hasMultipleOperations = operations.length > 1 && (allOperators?.length || 0) > operators.length;

  useEffect(() => {
    if (!isOpen) return;
    setScopeMode('operation');
    setSelectedSupPreviewFilter('todos');
  }, [isOpen, targetSupervisor]);

  const scopedOperators = useMemo(() => {
    if (effectiveGestorMode && scopeMode === 'all-operations' && allOperators && allOperators.length > 0) {
      return allOperators;
    }
    return operators;
  }, [effectiveGestorMode, scopeMode, allOperators, operators]);

  const sortedOperators = useMemo(() => {
    return [...scopedOperators].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [scopedOperators]);

  const operatorMap = useMemo(() => {
    return new Map(scopedOperators.map((op) => [op.id, op]));
  }, [scopedOperators]);

  const operationMap = useMemo(() => {
    return new Map(operations.map((o) => [o.id, o]));
  }, [operations]);

  const availableSupervisorsList = useMemo(() => {
    const set = new Set<string>();
    const activeOp = operationMap.get(activeOperationId);
    activeOp?.supervisores?.forEach((s) => {
      if (s.trim()) set.add(s.trim().toUpperCase());
    });
    scopedOperators.forEach((op) => {
      if (op.supervisor.trim()) set.add(op.supervisor.trim().toUpperCase());
    });
    parseResult?.detectedSupervisors?.forEach((s) => {
      if (s.trim()) set.add(s.trim().toUpperCase());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [operationMap, activeOperationId, scopedOperators, parseResult]);

  const runParseFile = async (
    file: File,
    nextCompensateDelay: boolean,
    nextScope: 'operation' | 'all-operations' = scopeMode
  ) => {
    setIsParsing(true);
    setParseError(null);
    const targetOps =
      effectiveGestorMode && nextScope === 'all-operations' && allOperators && allOperators.length > 0
        ? allOperators
        : operators;

    try {
      const result = await parsePontomaisPdfFile(file, targetOps, {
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
    setNewOperatorConfigs({});
    setExcludedReports({});
    setExpandedReportKeys({});
    setSelectedSupPreviewFilter('todos');
    void runParseFile(file, compensateEntryDelay, scopeMode);
  };

  const handleToggleCompensateDelay = (checked: boolean) => {
    setCompensateEntryDelay(checked);
    if (currentFile) {
      void runParseFile(currentFile, checked, scopeMode);
    }
  };

  const handleChangeScopeMode = (nextScope: 'operation' | 'all-operations') => {
    setScopeMode(nextScope);
    setManualMatchOverrides({});
    setSelectedSupPreviewFilter('todos');
    if (currentFile) {
      void runParseFile(currentFile, compensateEntryDelay, nextScope);
    }
  };

  const getEffectiveMatchValue = (rep: PontomaisOperatorReport): string => {
    if (rep.colaboradorPdf in manualMatchOverrides) {
      return manualMatchOverrides[rep.colaboradorPdf];
    }
    return rep.matchedOperatorId || '';
  };

  const getDefaultNewOperatorConfig = (rep: PontomaisOperatorReport) => {
    const existing = newOperatorConfigs[rep.colaboradorPdf];
    if (existing) return existing;
    const inferredSup = (
      rep.supervisorPdf ||
      targetSupervisor ||
      availableSupervisorsList[0] ||
      'A DEFINIR'
    )
      .trim()
      .toUpperCase();
    return {
      supervisor: inferredSup,
      operacaoId: activeOperationId
    };
  };

  const resolveEffectiveSupervisorForReport = (rep: PontomaisOperatorReport): string | null => {
    const matchVal = getEffectiveMatchValue(rep);
    if (!matchVal) return null;
    if (matchVal === CREATE_NEW_SENTINEL) {
      return getDefaultNewOperatorConfig(rep).supervisor || 'A DEFINIR';
    }
    const matchedOp = operatorMap.get(matchVal);
    if (!matchedOp) return null;
    if (syncHierarchy && rep.supervisorPdf) {
      return rep.supervisorPdf.trim().toUpperCase();
    }
    return matchedOp.supervisor;
  };

  const handleSelectMatchChange = (rep: PontomaisOperatorReport, value: string) => {
    setManualMatchOverrides((prev) => ({
      ...prev,
      [rep.colaboradorPdf]: value
    }));
    if (value === CREATE_NEW_SENTINEL && !newOperatorConfigs[rep.colaboradorPdf]) {
      setNewOperatorConfigs((prev) => ({
        ...prev,
        [rep.colaboradorPdf]: getDefaultNewOperatorConfig(rep)
      }));
    }
  };

  const handleAutoCreateAllUnmatched = () => {
    if (!parseResult) return;
    const nextOverrides = { ...manualMatchOverrides };
    const nextConfigs = { ...newOperatorConfigs };

    parseResult.reports.forEach((rep) => {
      const currentVal = getEffectiveMatchValue(rep);
      if (!currentVal) {
        nextOverrides[rep.colaboradorPdf] = CREATE_NEW_SENTINEL;
        if (!nextConfigs[rep.colaboradorPdf]) {
          nextConfigs[rep.colaboradorPdf] = getDefaultNewOperatorConfig(rep);
        }
      }
    });

    setManualMatchOverrides(nextOverrides);
    setNewOperatorConfigs(nextConfigs);
  };

  const summaryStats = useMemo(() => {
    if (!parseResult) {
      return {
        totalReports: 0,
        matchedCount: 0,
        newOperatorsCount: 0,
        unmatchedCount: 0,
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
        compensatedEntryDelays: 0,
        hierarchyUpdatesCount: 0
      };
    }

    let matchedCount = 0;
    let newOperatorsCount = 0;
    let unmatchedCount = 0;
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
    let hierarchyUpdatesCount = 0;

    parseResult.reports.forEach((rep) => {
      const matchVal = getEffectiveMatchValue(rep);
      const isCreateNew = matchVal === CREATE_NEW_SENTINEL;
      const isLinked = Boolean(matchVal);
      const isExcluded = Boolean(excludedReports[rep.colaboradorPdf]);

      if (isCreateNew) {
        newOperatorsCount++;
      } else if (matchVal) {
        matchedCount++;
      } else {
        unmatchedCount++;
      }

      if (!isLinked || isExcluded) return;
      selectedCount++;

      if (!isCreateNew && matchVal) {
        const op = operatorMap.get(matchVal);
        if (
          syncHierarchy &&
          op &&
          rep.supervisorPdf &&
          op.supervisor.trim().toUpperCase() !== rep.supervisorPdf.trim().toUpperCase()
        ) {
          hierarchyUpdatesCount++;
        }
      }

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
        } else if (
          r.status === 'abono' ||
          r.status === 'abono_legal' ||
          r.status === 'banco_horas_integral' ||
          r.status === 'abono_feriado'
        ) {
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
      newOperatorsCount,
      unmatchedCount,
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
      compensatedEntryDelays,
      hierarchyUpdatesCount
    };
  }, [parseResult, manualMatchOverrides, excludedReports, newOperatorConfigs, syncHierarchy, operatorMap]);

  const supervisorBreakdown = useMemo(() => {
    if (!parseResult) return [];

    const map = new Map<
      string,
      {
        supervisor: string;
        operatorsCount: number;
        newCount: number;
        hierarchyUpdates: number;
        daysCount: number;
        atrasosCount: number;
        atrasoMin: number;
        faltasCount: number;
        breaksExceededCount: number;
        operationNames: Set<string>;
      }
    >();

    parseResult.reports.forEach((rep) => {
      if (excludedReports[rep.colaboradorPdf]) return;
      const matchVal = getEffectiveMatchValue(rep);
      if (!matchVal) return;

      const supName = (resolveEffectiveSupervisorForReport(rep) || 'SEM SUPERVISOR').trim().toUpperCase();
      const isCreateNew = matchVal === CREATE_NEW_SENTINEL;
      const matchedOp = !isCreateNew ? operatorMap.get(matchVal) : undefined;
      const opId = isCreateNew
        ? getDefaultNewOperatorConfig(rep).operacaoId
        : matchedOp?.operacaoId || activeOperationId;
      const opName = operationMap.get(opId)?.nome || operationName;

      let entry = map.get(supName);
      if (!entry) {
        entry = {
          supervisor: supName,
          operatorsCount: 0,
          newCount: 0,
          hierarchyUpdates: 0,
          daysCount: 0,
          atrasosCount: 0,
          atrasoMin: 0,
          faltasCount: 0,
          breaksExceededCount: 0,
          operationNames: new Set()
        };
        map.set(supName, entry);
      }

      entry.operatorsCount++;
      entry.operationNames.add(opName);
      if (isCreateNew) entry.newCount++;
      if (
        !isCreateNew &&
        matchedOp &&
        syncHierarchy &&
        rep.supervisorPdf &&
        matchedOp.supervisor.trim().toUpperCase() !== rep.supervisorPdf.trim().toUpperCase()
      ) {
        entry.hierarchyUpdates++;
      }

      rep.rows.forEach((r) => {
        entry!.daysCount++;
        if (r.status === 'dia ok/atraso') {
          entry!.atrasosCount++;
          entry!.atrasoMin += r.atraso;
        } else if (r.status === 'falta') {
          entry!.faltasCount++;
        }
        if (r.pausas) {
          [r.pausas.descanso1, r.pausas.lanche, r.pausas.descanso2].forEach((b) => {
            if (b?.status === 'excedida') entry!.breaksExceededCount++;
          });
        }
      });
    });

    return Array.from(map.values()).sort((a, b) =>
      a.supervisor.localeCompare(b.supervisor, 'pt-BR')
    );
  }, [
    parseResult,
    excludedReports,
    manualMatchOverrides,
    newOperatorConfigs,
    syncHierarchy,
    operatorMap,
    operationMap,
    activeOperationId,
    operationName
  ]);

  const displayedReports = useMemo(() => {
    if (!parseResult) return [];
    if (selectedSupPreviewFilter === 'todos') return parseResult.reports;
    const filterUpper = selectedSupPreviewFilter.trim().toUpperCase();
    return parseResult.reports.filter((rep) => {
      const effSup = resolveEffectiveSupervisorForReport(rep);
      return effSup?.trim().toUpperCase() === filterUpper;
    });
  }, [
    parseResult,
    selectedSupPreviewFilter,
    manualMatchOverrides,
    newOperatorConfigs,
    syncHierarchy,
    operatorMap
  ]);

  const handleConfirmApply = () => {
    if (!parseResult) return;
    const patches: PontomaisApplyOperatorPatch[] = [];
    const supervisorUpdates: PontomaisSupervisorUpdate[] = [];
    const newOperatorsToCreate: PontomaisNewOperatorSpec[] = [];

    parseResult.reports.forEach((rep) => {
      if (excludedReports[rep.colaboradorPdf]) return;
      const matchVal = getEffectiveMatchValue(rep);
      if (!matchVal || rep.rows.length === 0) return;

      if (matchVal === CREATE_NEW_SENTINEL) {
        const cfg = getDefaultNewOperatorConfig(rep);
        const targetOp = operationMap.get(cfg.operacaoId);
        newOperatorsToCreate.push({
          tempKey: rep.colaboradorPdf,
          nome: rep.colaboradorPdf.trim().toUpperCase(),
          supervisor: cfg.supervisor.trim().toUpperCase() || 'A DEFINIR',
          operacaoId: cfg.operacaoId || activeOperationId,
          entrada: rep.suggestedEntrada || '08:00:00',
          saida: rep.suggestedSaida || '14:20:00',
          jornadaMin: rep.suggestedJornadaMin || targetOp?.jornadaPadraoMin || 370,
          rows: rep.rows
        });
        return;
      }

      patches.push({
        operatorId: matchVal,
        rows: rep.rows
      });

      if (syncHierarchy && rep.supervisorPdf) {
        const matchedOp = operatorMap.get(matchVal);
        const normalizedPdfSup = rep.supervisorPdf.trim().toUpperCase();
        if (
          matchedOp &&
          normalizedPdfSup &&
          matchedOp.supervisor.trim().toUpperCase() !== normalizedPdfSup
        ) {
          supervisorUpdates.push({
            operatorId: matchedOp.id,
            newSupervisor: normalizedPdfSup,
            operacaoId: matchedOp.operacaoId || activeOperationId
          });
        }
      }
    });

    if (patches.length === 0 && newOperatorsToCreate.length === 0) return;

    onApplyImport({
      patches,
      includeBreaks: importBreaks,
      periodoInicio: parseResult.periodoInicio,
      periodoFim: parseResult.periodoFim,
      supervisorFiltro: parseResult.supervisorFiltro,
      syncHierarchy,
      supervisorUpdates,
      newOperatorsToCreate
    });
    onClose();
  };

  if (!isOpen) return null;

  const totalApplyCount = summaryStats.selectedCount;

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
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  Importar Relatório PontoMais (PDF · Jornada)
                </h3>
                {effectiveGestorMode && (
                  <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-[#006772] text-white">
                    Gestor Geral WFM · Multi-Supervisores
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {effectiveGestorMode
                  ? `${scopeMode === 'all-operations' ? 'Todas as Operações' : operationName} · Atualiza todos os supervisores e operadores da hierarquia em lote`
                  : `${operationName}${targetSupervisor ? ` · Equipe ${targetSupervisor}` : ''} · Preenche status, atrasos, pausas (10/20/10) e Motivo/Observação`}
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
                    : effectiveGestorMode
                    ? 'Selecione ou arraste o PDF consolidado do PontoMais (com todas as equipes e supervisores)'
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

          {/* Gestor Geral Scope Toggle (Active Operation vs All Operations) */}
          {effectiveGestorMode && hasMultipleOperations && (
            <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/25 border border-teal-200 dark:border-teal-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-[#005059] dark:text-teal-200">
                <Building2 className="w-4 h-4 text-[#006772] dark:text-[#2dd4bf] shrink-0" />
                <div>
                  <span className="font-bold">Escopo da Hierarquia Gestor Geral:</span>{' '}
                  <span className="text-slate-600 dark:text-slate-300">
                    Escolha se o PDF contém apenas {operationName} ou colaboradores de todas as operações.
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleChangeScopeMode('operation')}
                  className={`h-8 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    scopeMode === 'operation'
                      ? 'bg-[#006772] text-white border-[#006772]'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {operationName} ({operators.length})
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeScopeMode('all-operations')}
                  className={`h-8 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    scopeMode === 'all-operations'
                      ? 'bg-[#006772] text-white border-[#006772]'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Todas as Operações ({allOperators?.length || 0})
                </button>
              </div>
            </div>
          )}

          {parseError && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{parseError}</span>
            </div>
          )}

          {parseResult && (
            <>
              {/* Options */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 flex flex-col gap-2.5 text-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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

                {(effectiveGestorMode || parseResult.reports.some((r) => Boolean(r.supervisorPdf))) && (
                  <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-200 font-medium">
                      <input
                        type="checkbox"
                        checked={syncHierarchy}
                        onChange={(e) => setSyncHierarchy(e.target.checked)}
                        className="rounded border-slate-300 text-[#006772] focus:ring-[#006772]"
                      />
                      <span>
                        Atualizar hierarquia automaticamente (sincronizar supervisor do PDF no cadastro do operador e registrar novos supervisores)
                      </span>
                    </label>

                    {summaryStats.hierarchyUpdatesCount > 0 && (
                      <span className="text-[11px] font-semibold text-[#006772] dark:text-[#2dd4bf] shrink-0">
                        {summaryStats.hierarchyUpdatesCount} transferência(s) de supervisor detectada(s)
                      </span>
                    )}
                  </div>
                )}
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
                    {supervisorBreakdown.length > 1
                      ? `${supervisorBreakdown.length} supervisores alcançados`
                      : parseResult.supervisorFiltro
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

              {/* Multi-Supervisor Hierarchy Breakdown */}
              {(effectiveGestorMode || supervisorBreakdown.length > 1) && supervisorBreakdown.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5">
                      <GitBranch className="w-4 h-4 text-[#006772] dark:text-[#2dd4bf]" />
                      <span>
                        Atualização Automática na Hierarquia ({supervisorBreakdown.length} supervisor{supervisorBreakdown.length > 1 ? 'es' : ''})
                      </span>
                    </span>
                    {selectedSupPreviewFilter !== 'todos' && (
                      <button
                        type="button"
                        onClick={() => setSelectedSupPreviewFilter('todos')}
                        className="text-[11px] font-semibold text-[#006772] dark:text-[#2dd4bf] hover:underline cursor-pointer self-start sm:self-auto"
                      >
                        Mostrar todos os supervisores ({parseResult.reports.length})
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {supervisorBreakdown.map((sup) => {
                      const isSelected =
                        selectedSupPreviewFilter.toUpperCase() === sup.supervisor.toUpperCase();
                      return (
                        <button
                          key={sup.supervisor}
                          type="button"
                          onClick={() =>
                            setSelectedSupPreviewFilter(isSelected ? 'todos' : sup.supervisor)
                          }
                          className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                            isSelected
                              ? 'border-[#006772] bg-teal-50/80 dark:bg-teal-950/40 dark:border-[#2dd4bf]'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 hover:bg-slate-100/80 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                              {sup.supervisor}
                            </span>
                            <span className="text-[11px] font-mono font-bold text-[#006772] dark:text-[#2dd4bf] shrink-0">
                              {sup.operatorsCount} colab.
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                            <span>
                              {sup.daysCount}d · {sup.atrasosCount} atr. ({sup.atrasoMin}m) · {sup.faltasCount} falt.
                            </span>
                            {sup.breaksExceededCount > 0 && (
                              <span className="text-amber-700 dark:text-amber-300">
                                {sup.breaksExceededCount} p.exc
                              </span>
                            )}
                          </div>
                          {(sup.newCount > 0 || sup.hierarchyUpdates > 0 || sup.operationNames.size > 1 || scopeMode === 'all-operations') && (
                            <div className="mt-1 text-[10px] font-semibold text-teal-700 dark:text-teal-300 truncate">
                              {[
                                scopeMode === 'all-operations'
                                  ? Array.from(sup.operationNames).join(', ')
                                  : '',
                                sup.newCount > 0 ? `+${sup.newCount} novo(s)` : '',
                                sup.hierarchyUpdates > 0 ? `${sup.hierarchyUpdates} vínculo(s) atualizado(s)` : ''
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Unmatched Collaborators Action Strip */}
              {summaryStats.unmatchedCount > 0 && (
                <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                    <span>
                      <strong>{summaryStats.unmatchedCount} colaborador(es)</strong> do PDF ainda não existem no cadastro atual. Você pode vinculá-los manualmente ou cadastrá-los direto na hierarquia do supervisor.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleAutoCreateAllUnmatched}
                    className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#006772] hover:bg-[#005059] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Cadastrar {summaryStats.unmatchedCount} na Hierarquia</span>
                  </button>
                </div>
              )}

              {/* Per-Operator Preview List */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-[#006772] dark:text-[#2dd4bf]" />
                    <span>
                      Conferência por Colaborador ({displayedReports.length}
                      {selectedSupPreviewFilter !== 'todos' ? ` de ${parseResult.reports.length}` : ''})
                    </span>
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Apenas os dias presentes no PDF serão atualizados
                  </span>
                </div>

                <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
                  {displayedReports.map((rep) => {
                    const matchVal = getEffectiveMatchValue(rep);
                    const isCreateNew = matchVal === CREATE_NEW_SENTINEL;
                    const matchedOp = !isCreateNew && matchVal ? operatorMap.get(matchVal) : undefined;
                    const isExcluded = Boolean(excludedReports[rep.colaboradorPdf]);
                    const isExpanded = Boolean(expandedReportKeys[rep.colaboradorPdf]);
                    const newCfg = isCreateNew ? getDefaultNewOperatorConfig(rep) : null;
                    const supWillChange = Boolean(
                      !isCreateNew &&
                        matchedOp &&
                        syncHierarchy &&
                        rep.supervisorPdf &&
                        matchedOp.supervisor.trim().toUpperCase() !==
                          rep.supervisorPdf.trim().toUpperCase()
                    );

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
                              checked={!isExcluded && Boolean(matchVal)}
                              disabled={!matchVal}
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
                                {rep.supervisorPdf && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                    PDF: {rep.supervisorPdf}
                                  </span>
                                )}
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
                                {isCreateNew && newCfg ? (
                                  <span className="text-[#006772] dark:text-[#2dd4bf] font-semibold">
                                    Será cadastrado na equipe de {newCfg.supervisor} ({rep.suggestedEntrada?.slice(0, 5) || '08:00'}–{rep.suggestedSaida?.slice(0, 5) || '14:20'})
                                  </span>
                                ) : matchedOp ? (
                                  <>
                                    <span>
                                      Vínculo: {matchedOp.nome} ({matchedOp.supervisor}
                                      {scopeMode === 'all-operations' && matchedOp.operacaoId
                                        ? ` · ${operationMap.get(matchedOp.operacaoId)?.nome || matchedOp.operacaoId}`
                                        : ''}
                                      ) · {rep.matchReason}
                                    </span>
                                    {supWillChange && (
                                      <span className="ml-1.5 font-semibold text-[#006772] dark:text-[#2dd4bf]">
                                        → Atualizará supervisor para {rep.supervisorPdf?.toUpperCase()}
                                      </span>
                                    )}
                                  </>
                                ) : (
                                  'Nenhum colaborador vinculado — selecione ao lado ou cadastre na hierarquia'
                                )}
                              </p>

                              {isCreateNew && newCfg && (
                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[10px] font-bold uppercase text-slate-500">
                                      Supervisor:
                                    </span>
                                    <input
                                      type="text"
                                      list={`sup-list-${rep.colaboradorPdf}`}
                                      value={newCfg.supervisor}
                                      onChange={(e) =>
                                        setNewOperatorConfigs((prev) => ({
                                          ...prev,
                                          [rep.colaboradorPdf]: {
                                            ...newCfg,
                                            supervisor: e.target.value
                                          }
                                        }))
                                      }
                                      placeholder="Nome do supervisor"
                                      className="h-7 px-2 text-[11px] font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100 w-48"
                                    />
                                    <datalist id={`sup-list-${rep.colaboradorPdf}`}>
                                      {availableSupervisorsList.map((s) => (
                                        <option key={s} value={s} />
                                      ))}
                                    </datalist>
                                  </div>

                                  {operations.length > 1 && (
                                    <select
                                      value={newCfg.operacaoId}
                                      onChange={(e) =>
                                        setNewOperatorConfigs((prev) => ({
                                          ...prev,
                                          [rep.colaboradorPdf]: {
                                            ...newCfg,
                                            operacaoId: e.target.value
                                          }
                                        }))
                                      }
                                      className="h-7 px-2 text-[11px] font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100 cursor-pointer"
                                    >
                                      {operations.map((op) => (
                                        <option key={op.id} value={op.id}>
                                          {op.nome}
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <select
                              value={matchVal}
                              onChange={(e) => handleSelectMatchChange(rep, e.target.value)}
                              className={`h-8 max-w-[260px] px-2 text-xs rounded-lg border cursor-pointer ${
                                isCreateNew
                                  ? 'bg-teal-50 dark:bg-teal-950/40 border-[#006772] dark:border-[#2dd4bf] text-[#006772] dark:text-[#2dd4bf] font-semibold'
                                  : matchVal
                                  ? 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                                  : 'bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 font-semibold'
                              }`}
                            >
                              <option value="">-- Ignorar / Não vincular --</option>
                              <option value={CREATE_NEW_SENTINEL}>
                                + Cadastrar novo colaborador na hierarquia
                              </option>
                              {sortedOperators.map((op) => (
                                <option key={op.id} value={op.id}>
                                  {op.nome} ({op.supervisor.split(' ')[0]}
                                  {scopeMode === 'all-operations' && op.operacaoId
                                    ? ` · ${operationMap.get(op.operacaoId)?.nome || op.operacaoId}`
                                    : ''}
                                  )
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
                                      <td
                                        className="py-1.5 pl-2 text-slate-600 dark:text-slate-300 max-w-[300px] truncate"
                                        title={r.motivoObservacao}
                                      >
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
              disabled={!parseResult || totalApplyCount === 0 || isParsing}
              onClick={handleConfirmApply}
              className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#006772] hover:bg-[#005059] disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                Aplicar Apontamentos ({totalApplyCount} colab. · {supervisorBreakdown.length} sup. · {summaryStats.totalRows}d)
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
