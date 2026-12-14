import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DelayFollowUpActionType,
  DelayFollowUpRecord,
  DelayJustificationStatus,
  Operation,
  Operator,
  OperatorAttachment,
  OperatorHistoryEvent,
  OperatorMonthlyData,
  PeriodFilterSelection
} from '../types/abs';
import { formatMonthLabel, parseMonthKey } from '../utils/calendar';
import { formatPeriodSummary } from './PeriodCalendarPopover';
import {
  downloadAttachmentFile,
  formatAttachmentSize,
  isImageAttachment,
  processAttachmentFiles
} from '../utils/attachments';
import {
  exportDelayFollowUpDossierHtml,
  exportDelayFollowUpExcelReport,
  exportDelayFollowUpPdfReport
} from '../utils/followUpReport';
import { AttachmentPreviewModal } from './AttachmentPreviewModal';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileArchive,
  FileSpreadsheet,
  FileText,
  FileWarning,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  UserCheck,
  X
} from 'lucide-react';

interface DelayFollowUpViewProps {
  operation?: Operation;
  operators: Operator[];
  monthlyData: Record<string, OperatorMonthlyData>;
  selectedMonthKey: string;
  selectedPeriod?: PeriodFilterSelection | null;
  supervisorsList: string[];
  activeSupervisorView: string;
  delayFollowUps: DelayFollowUpRecord[];
  operatorHistory: Record<string, OperatorHistoryEvent[]>;
  onAddDelayFollowUp: (
    payload: Omit<DelayFollowUpRecord, 'id' | 'createdAt' | 'updatedAt' | 'historyEventId'>
  ) => void;
  onUpdateJustificationStatus: (
    id: string,
    status: DelayJustificationStatus
  ) => void;
  onDeleteDelayFollowUp: (id: string) => void;
  onSelectOperatorForAudit: (operatorId: string) => void;
}

const DELAY_REASON_OPTIONS = [
  'Transporte / Trânsito',
  'Questão Pessoal / Familiar',
  'Saúde / Consulta Médica',
  'Conexão / Equipamento',
  'Esquecimento / Desorganização',
  'Atraso no Retorno de Pausa',
  'Outro Motivo'
];

const ACTION_OPTIONS: Array<{
  value: DelayFollowUpActionType;
  label: string;
  shortLabel: string;
  badgeCls: string;
}> = [
  {
    value: 'acompanhamento',
    label: 'Somente Acompanhamento de Atraso',
    shortLabel: 'Acompanhamento',
    badgeCls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700'
  },
  {
    value: 'feedback',
    label: 'Registrar Feedback / Alinhamento',
    shortLabel: 'Feedback',
    badgeCls: 'bg-teal-50 text-[#006772] dark:bg-teal-950/60 dark:text-teal-300 border-teal-200 dark:border-teal-800'
  },
  {
    value: 'advertencia_verbal',
    label: 'Aplicar Advertência Verbal',
    shortLabel: 'Adv. Verbal',
    badgeCls: 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800'
  },
  {
    value: 'advertencia_escrita',
    label: 'Aplicar Advertência Escrita',
    shortLabel: 'Adv. Escrita',
    badgeCls: 'bg-orange-50 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300 border-orange-200 dark:border-orange-800'
  },
  {
    value: 'suspensao',
    label: 'Aplicar Suspensão Disciplinar',
    shortLabel: 'Suspensão',
    badgeCls: 'bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800'
  }
];

function formatDateBr(dateStr: string): string {
  if (!dateStr) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split('-');
    return `${d}/${m}/${y}`;
  }
  return dateStr;
}

export const DelayFollowUpView: React.FC<DelayFollowUpViewProps> = ({
  operation,
  operators,
  monthlyData,
  selectedMonthKey,
  selectedPeriod = null,
  supervisorsList,
  activeSupervisorView,
  delayFollowUps,
  operatorHistory,
  onAddDelayFollowUp,
  onUpdateJustificationStatus,
  onDeleteDelayFollowUp,
  onSelectOperatorForAudit
}) => {
  const monthLabel = formatMonthLabel(selectedMonthKey);
  const periodLabel = useMemo(
    () => (selectedPeriod ? formatPeriodSummary(selectedPeriod, selectedMonthKey) : monthLabel),
    [selectedPeriod, selectedMonthKey, monthLabel]
  );

  const uniqueSupervisors = useMemo(() => {
    const set = new Set<string>(supervisorsList);
    operators.forEach((o) => {
      if (o.supervisor) set.add(o.supervisor);
    });
    return Array.from(set).sort();
  }, [supervisorsList, operators]);

  const [selectedSupervisor, setSelectedSupervisor] = useState<string>(() => {
    if (activeSupervisorView && activeSupervisorView !== 'gestor') {
      return activeSupervisorView;
    }
    return uniqueSupervisors[0] || 'TODOS';
  });

  // Keep in sync when user changes supervisor view in Navbar or switches operation
  useEffect(() => {
    if (activeSupervisorView && activeSupervisorView !== 'gestor') {
      setSelectedSupervisor(activeSupervisorView);
    } else if (
      selectedSupervisor !== 'TODOS' &&
      !uniqueSupervisors.some((s) => s.toLowerCase() === selectedSupervisor.toLowerCase())
    ) {
      setSelectedSupervisor(uniqueSupervisors[0] || 'TODOS');
    }
  }, [activeSupervisorView, uniqueSupervisors, selectedSupervisor]);

  const supervisorOperators = useMemo(() => {
    if (selectedSupervisor === 'TODOS') return operators;
    return operators.filter(
      (op) => op.supervisor.toLowerCase().trim() === selectedSupervisor.toLowerCase().trim()
    );
  }, [operators, selectedSupervisor]);

  // Form states
  const defaultOccurrenceDate = useMemo(() => {
    const { year, month } = parseMonthKey(selectedMonthKey);
    const now = new Date();
    const day =
      now.getFullYear() === year && now.getMonth() + 1 === month ? now.getDate() : 1;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }, [selectedMonthKey]);

  const [formOperatorId, setFormOperatorId] = useState<string>('');
  const [occurrenceDate, setOccurrenceDate] = useState<string>(defaultOccurrenceDate);
  const [delayMinutes, setDelayMinutes] = useState<number>(15);
  const [delayReason, setDelayReason] = useState<string>(DELAY_REASON_OPTIONS[0]);
  const [customReason, setCustomReason] = useState<string>('');
  const [justificationStatus, setJustificationStatus] =
    useState<DelayJustificationStatus>('em_analise');
  const [supervisorNotes, setSupervisorNotes] = useState<string>('');
  const [actionType, setActionType] = useState<DelayFollowUpActionType>('acompanhamento');
  const [feedbackSummary, setFeedbackSummary] = useState<string>('');
  const [suspensionDays, setSuspensionDays] = useState<number>(1);
  const [attachments, setAttachments] = useState<OperatorAttachment[]>([]);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // List filter states
  const [listSearch, setListSearch] = useState('');
  const [listActionFilter, setListActionFilter] = useState<'todos' | DelayFollowUpActionType>('todos');
  const [previewAttachment, setPreviewAttachment] = useState<OperatorAttachment | null>(null);

  // Keep form operator valid when supervisor changes
  useEffect(() => {
    if (supervisorOperators.length === 0) {
      setFormOperatorId('');
      return;
    }
    if (!supervisorOperators.some((o) => o.id === formOperatorId)) {
      setFormOperatorId(supervisorOperators[0].id);
    }
  }, [supervisorOperators, formOperatorId]);

  useEffect(() => {
    setOccurrenceDate(defaultOccurrenceDate);
  }, [defaultOccurrenceDate]);

  // Auto-detect actual delays from monthlyData for the selected supervisor's team
  const detectedDelays = useMemo(() => {
    const list: Array<{
      operator: Operator;
      dateStr: string;
      dia: number;
      monthKey: string;
      atrasoMin: number;
      hasFollowUp: boolean;
    }> = [];

    supervisorOperators.forEach((op) => {
      const data = monthlyData[op.id];
      if (!data) return;
      data.dias.forEach((d) => {
        if (d.status === 'dia ok/atraso' && d.atraso > 0) {
          const mKey = d.sourceMonthKey || selectedMonthKey;
          const dateStr = `${mKey}-${String(d.dia).padStart(2, '0')}`;
          const hasFollowUp = delayFollowUps.some(
            (rec) => rec.operatorId === op.id && rec.occurrenceDate === dateStr
          );
          list.push({
            operator: op,
            dateStr,
            dia: d.dia,
            monthKey: mKey,
            atrasoMin: d.atraso,
            hasFollowUp
          });
        }
      });
    });

    return list.sort((a, b) => b.dateStr.localeCompare(a.dateStr));
  }, [supervisorOperators, monthlyData, selectedMonthKey, delayFollowUps]);

  const activeOpId = operation?.id || 'caern';

  // Saved follow-ups scoped to active operation + selected supervisor
  const scopedFollowUps = useMemo(() => {
    const opIds = new Set(operators.map((o) => o.id));
    return delayFollowUps
      .filter((rec) => {
        const belongsToOp = rec.operacaoId === activeOpId || opIds.has(rec.operatorId);
        if (!belongsToOp) return false;
        if (selectedSupervisor === 'TODOS') return true;
        return rec.supervisor.toLowerCase().trim() === selectedSupervisor.toLowerCase().trim();
      })
      .sort((a, b) => b.occurrenceDate.localeCompare(a.occurrenceDate) || b.createdAt.localeCompare(a.createdAt));
  }, [delayFollowUps, activeOpId, operators, selectedSupervisor]);

  const filteredFollowUps = useMemo(() => {
    return scopedFollowUps.filter((rec) => {
      if (listActionFilter !== 'todos' && rec.actionType !== listActionFilter) return false;
      if (listSearch.trim()) {
        const q = listSearch.toLowerCase();
        return (
          rec.operatorName.toLowerCase().includes(q) ||
          rec.delayReason.toLowerCase().includes(q) ||
          rec.supervisorNotes.toLowerCase().includes(q) ||
          (rec.feedbackSummary || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [scopedFollowUps, listActionFilter, listSearch]);

  // Collect pedagogical history events for the scoped team (for full report export)
  const scopedHistoryEvents = useMemo(() => {
    const supOpIds = new Set(supervisorOperators.map((o) => o.id));
    const events: OperatorHistoryEvent[] = [];
    supOpIds.forEach((opId) => {
      (operatorHistory[opId] || []).forEach((ev) => {
        events.push(ev);
      });
    });
    return events;
  }, [supervisorOperators, operatorHistory]);

  // Metrics for summary strip
  const metrics = useMemo(() => {
    const detectedTotalMin = detectedDelays.reduce((sum, d) => sum + d.atrasoMin, 0);
    const feedbackAndMeasures = scopedFollowUps.filter((r) => r.actionType !== 'acompanhamento').length;
    const attachmentsFromFollowUps = scopedFollowUps.reduce(
      (sum, r) => sum + (r.attachments?.length || 0),
      0
    );
    const standaloneDocs = scopedHistoryEvents
      .filter((e) => !e.delayFollowUpId)
      .reduce((sum, e) => sum + (e.attachments?.length || 0), 0);

    return {
      teamCount: supervisorOperators.length,
      detectedCount: detectedDelays.length,
      detectedTotalMin,
      followUpsCount: scopedFollowUps.length,
      feedbackAndMeasures,
      totalDocuments: attachmentsFromFollowUps + standaloneDocs
    };
  }, [supervisorOperators.length, detectedDelays, scopedFollowUps, scopedHistoryEvents]);

  const handleAttachFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadErrors([]);
    const res = await processAttachmentFiles(fileList);
    if (res.errors.length > 0) {
      setUploadErrors(res.errors);
    }
    if (res.attachments.length > 0) {
      setAttachments((prev) => [...prev, ...res.attachments]);
    }
  };

  const handlePrefillFromDetectedDelay = (item: {
    operator: Operator;
    dateStr: string;
    atrasoMin: number;
  }) => {
    setFormOperatorId(item.operator.id);
    setOccurrenceDate(item.dateStr);
    setDelayMinutes(item.atrasoMin);
    const formEl = document.getElementById('delay-followup-form');
    if (formEl) {
      formEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetOp = supervisorOperators.find((o) => o.id === formOperatorId);
    if (!targetOp) return;

    const finalReason =
      delayReason === 'Outro Motivo' ? customReason.trim() || 'Outro Motivo' : delayReason;

    onAddDelayFollowUp({
      operatorId: targetOp.id,
      operatorName: targetOp.nome,
      operacaoId: targetOp.operacaoId || activeOpId,
      supervisor: targetOp.supervisor,
      monthKey: occurrenceDate.slice(0, 7) || selectedMonthKey,
      occurrenceDate,
      delayMinutes: Math.max(0, Number(delayMinutes) || 0),
      delayReason: finalReason,
      justificationStatus,
      supervisorNotes:
        supervisorNotes.trim() ||
        `Acompanhamento de atraso (${delayMinutes} min) registrado pela supervisão.`,
      actionType,
      feedbackSummary:
        actionType !== 'acompanhamento' ? feedbackSummary.trim() || undefined : undefined,
      suspensionDays: actionType === 'suspensao' ? Math.max(1, suspensionDays) : undefined,
      attachments: attachments.length > 0 ? attachments : undefined
    });

    setSupervisorNotes('');
    setFeedbackSummary('');
    setCustomReason('');
    setAttachments([]);
    setUploadErrors([]);
    setActionType('acompanhamento');
  };

  const resolvedOpForExport: Operation = operation || {
    id: activeOpId,
    nome: 'Operação JSD',
    cliente: 'JSD Telecom',
    metaAbs: 0.03,
    jornadaPadraoMin: 370,
    supervisores: uniqueSupervisors
  };

  const supervisorDisplayTitle =
    selectedSupervisor === 'TODOS' ? 'Todos os Supervisores' : selectedSupervisor;

  return (
    <div className="space-y-6">
      {/* Header & Report Downloads */}
      <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[#006772] dark:text-[#2dd4bf]">
              <ClipboardCheck className="w-4 h-4" />
              <span>Gestão de Supervisão · {operation?.nome || 'Operação'}</span>
              <span aria-hidden="true">·</span>
              <span>{periodLabel}</span>
            </div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">
              Acompanhamento de Atrasos, Feedbacks e Advertências
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Preencha o acompanhamento por supervisor, aplique feedbacks ou advertências com anexos — tudo fica salvo na aba de cada operador e incluído nos relatórios.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <button
              type="button"
              onClick={() =>
                void exportDelayFollowUpPdfReport({
                  operationName: resolvedOpForExport.nome,
                  supervisorName: supervisorDisplayTitle,
                  monthKey: selectedMonthKey,
                  followUps: filteredFollowUps,
                  historyEvents: scopedHistoryEvents,
                  operators: supervisorOperators
                })
              }
              title="Baixa relatório PDF com a tabela de acompanhamentos e imagens dos documentos anexados"
              className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#006772] hover:bg-[#005059] rounded-lg btn-press cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Baixar PDF (c/ Anexos)</span>
            </button>

            <button
              type="button"
              onClick={() =>
                exportDelayFollowUpDossierHtml({
                  operationName: resolvedOpForExport.nome,
                  supervisorName: supervisorDisplayTitle,
                  monthKey: selectedMonthKey,
                  followUps: filteredFollowUps,
                  historyEvents: scopedHistoryEvents,
                  operators: supervisorOperators
                })
              }
              title="Baixa dossiê completo em arquivo único com todos os PDFs e imagens anexados incorporados"
              className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#005059] hover:bg-[#003e45] rounded-lg btn-press cursor-pointer"
            >
              <FileArchive className="w-3.5 h-3.5 text-[#f0ad35]" />
              <span>Dossiê c/ Documentos</span>
            </button>

            <button
              type="button"
              onClick={() =>
                void exportDelayFollowUpExcelReport({
                  operation: resolvedOpForExport,
                  supervisorName: supervisorDisplayTitle,
                  monthKey: selectedMonthKey,
                  followUps: filteredFollowUps,
                  historyEvents: scopedHistoryEvents,
                  operators: supervisorOperators
                })
              }
              className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg btn-press cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#006772] dark:text-[#2dd4bf]" />
              <span>XLSX</span>
            </button>
          </div>
        </div>

        {/* Dedicated Page Selector per Supervisor */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1 inline-flex items-center gap-1">
            <UserCheck className="w-3.5 h-3.5 text-[#006772] dark:text-[#2dd4bf]" />
            Página do Supervisor:
          </span>
          {uniqueSupervisors.map((sup) => {
            const supCount = operators.filter(
              (o) => o.supervisor.toLowerCase().trim() === sup.toLowerCase().trim()
            ).length;
            const supFollowUps = delayFollowUps.filter(
              (r) =>
                (r.operacaoId === activeOpId || operators.some((o) => o.id === r.operatorId)) &&
                r.supervisor.toLowerCase().trim() === sup.toLowerCase().trim()
            ).length;
            const isSelected = selectedSupervisor.toLowerCase() === sup.toLowerCase();

            return (
              <button
                key={sup}
                type="button"
                onClick={() => setSelectedSupervisor(sup)}
                className={`h-9 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-2 ${
                  isSelected
                    ? 'bg-[#006772] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <span className="truncate max-w-[200px]">{sup}</span>
                <span
                  className={`font-mono text-[11px] ${
                    isSelected ? 'text-teal-100' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {supCount} op · {supFollowUps} reg
                </span>
              </button>
            );
          })}
          {uniqueSupervisors.length > 1 && (
            <button
              type="button"
              onClick={() => setSelectedSupervisor('TODOS')}
              className={`h-9 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                selectedSupervisor === 'TODOS'
                  ? 'bg-[#005059] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              Visão Geral ({operators.length})
            </button>
          )}
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Equipe</span>
            <strong className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {metrics.teamCount} colab.
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60">
            <span className="text-[11px] text-amber-800 dark:text-amber-300 block">
              Atrasos na Escala
            </span>
            <strong className="text-lg font-bold font-mono tabular-nums text-amber-700 dark:text-amber-300">
              {metrics.detectedCount} ({metrics.detectedTotalMin}m)
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              Acompanhamentos
            </span>
            <strong className="text-lg font-bold font-mono tabular-nums text-[#006772] dark:text-[#2dd4bf]">
              {metrics.followUpsCount}
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              Feedbacks / Adv.
            </span>
            <strong className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {metrics.feedbackAndMeasures}
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-teal-50/70 dark:bg-teal-950/20 border border-teal-200 dark:border-teal-800/60">
            <span className="text-[11px] text-[#006772] dark:text-[#2dd4bf] block">
              Documentos Anexos
            </span>
            <strong className="text-lg font-bold font-mono tabular-nums text-[#005059] dark:text-[#2dd4bf]">
              {metrics.totalDocuments}
            </strong>
          </div>
        </div>
      </section>

      {/* Main Grid: Form + Detected Delays & Saved Records */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Fill Delay Follow-up Form */}
        <section
          id="delay-followup-form"
          className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
        >
          <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#006772] dark:text-[#2dd4bf]" />
              <span>Preencher Acompanhamento de Atraso</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Supervisor: <strong className="text-slate-700 dark:text-slate-200">{supervisorDisplayTitle}</strong>
            </p>
          </div>

          {supervisorOperators.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              Nenhum colaborador vinculado a este supervisor.
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Colaborador
                </label>
                <select
                  required
                  value={formOperatorId}
                  onChange={(e) => setFormOperatorId(e.target.value)}
                  className="w-full h-9 px-3 text-xs font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 cursor-pointer"
                >
                  {supervisorOperators.map((op) => (
                    <option key={op.id} value={op.id}>
                      {op.nome} ({op.entrada}–{op.saida})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Data do Atraso
                  </label>
                  <input
                    type="date"
                    required
                    value={occurrenceDate}
                    onChange={(e) => setOccurrenceDate(e.target.value)}
                    className="w-full h-9 px-2.5 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Minutos de Atraso
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="600"
                    required
                    value={delayMinutes}
                    onChange={(e) => setDelayMinutes(parseInt(e.target.value, 10) || 0)}
                    className="w-full h-9 px-2.5 text-xs font-mono font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Motivo Informado
                  </label>
                  <select
                    value={delayReason}
                    onChange={(e) => setDelayReason(e.target.value)}
                    className="w-full h-9 px-2.5 text-xs font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    {DELAY_REASON_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Classificação
                  </label>
                  <select
                    value={justificationStatus}
                    onChange={(e) =>
                      setJustificationStatus(e.target.value as DelayJustificationStatus)
                    }
                    className="w-full h-9 px-2.5 text-xs font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    <option value="em_analise">Em Análise</option>
                    <option value="justificado">Justificado</option>
                    <option value="injustificado">Injustificado</option>
                  </select>
                </div>
              </div>

              {delayReason === 'Outro Motivo' && (
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Descreva o Motivo
                  </label>
                  <input
                    type="text"
                    required
                    value={customReason}
                    onChange={(e) => setCustomReason(e.target.value)}
                    placeholder="Informe o motivo do atraso..."
                    className="w-full h-9 px-3 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Tratativa / Acompanhamento do Supervisor
                </label>
                <textarea
                  rows={2}
                  required
                  value={supervisorNotes}
                  onChange={(e) => setSupervisorNotes(e.target.value)}
                  placeholder="Registre o alinhamento realizado com o colaborador sobre o atraso..."
                  className="w-full p-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>

              {/* Feedback & Advertência Option */}
              <div className="p-3.5 rounded-xl bg-teal-50/50 dark:bg-teal-950/20 border border-teal-200 dark:border-teal-800/60 space-y-3">
                <div>
                  <label className="text-xs font-bold text-[#005059] dark:text-[#2dd4bf] block mb-1">
                    Opção de Feedback / Medida Disciplinar
                  </label>
                  <select
                    value={actionType}
                    onChange={(e) => setActionType(e.target.value as DelayFollowUpActionType)}
                    className="w-full h-9 px-2.5 text-xs font-semibold bg-white dark:bg-slate-900 border border-teal-200 dark:border-teal-800 rounded-lg text-slate-900 dark:text-slate-100 cursor-pointer"
                  >
                    {ACTION_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {actionType !== 'acompanhamento' && (
                  <div className="space-y-2.5">
                    {actionType === 'suspensao' && (
                      <div>
                        <label className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 block mb-1">
                          Dias de Suspensão
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="30"
                          value={suspensionDays}
                          onChange={(e) =>
                            setSuspensionDays(parseInt(e.target.value, 10) || 1)
                          }
                          className="w-28 h-8 px-2.5 text-xs font-mono font-bold bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded-lg text-rose-800 dark:text-rose-200"
                        />
                      </div>
                    )}
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                        Resumo do Feedback / Advertência (salvo na aba do operador)
                      </label>
                      <textarea
                        rows={2}
                        value={feedbackSummary}
                        onChange={(e) => setFeedbackSummary(e.target.value)}
                        placeholder="Descreva os pontos tratados no feedback ou advertência e o compromisso firmado..."
                        className="w-full p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                )}

                {/* Document Attachments (Feedbacks / Advertências) */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1">
                      <Paperclip className="w-3.5 h-3.5 text-[#006772] dark:text-[#2dd4bf]" />
                      Anexar Documentos (Feedbacks / Advertências)
                    </span>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#006772] dark:text-[#2dd4bf] bg-white dark:bg-slate-900 border border-teal-200 dark:border-teal-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 rounded-md cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      <span>Selecionar Arquivos</span>
                    </button>
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*,.pdf,.doc,.docx"
                    onChange={(e) => {
                      void handleAttachFiles(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />

                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Aceita PDF, fotos/prints (PNG, JPG) ou documentos de feedback e advertência assinados.
                  </p>

                  {uploadErrors.length > 0 && (
                    <div className="mt-2 p-2 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-[11px] text-rose-700 dark:text-rose-300 space-y-0.5">
                      {uploadErrors.map((err, i) => (
                        <div key={i}>{err}</div>
                      ))}
                    </div>
                  )}

                  {attachments.length > 0 && (
                    <div className="mt-2 space-y-1.5">
                      {attachments.map((att) => (
                        <div
                          key={att.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {isImageAttachment(att) ? (
                              <img
                                src={att.dataUrl}
                                alt={att.name}
                                className="w-7 h-7 object-cover rounded border border-slate-200 shrink-0"
                              />
                            ) : (
                              <FileText className="w-4 h-4 text-[#006772] dark:text-[#2dd4bf] shrink-0" />
                            )}
                            <div className="min-w-0">
                              <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                                {att.name}
                              </p>
                              <p className="text-[10px] text-slate-400 font-mono">
                                {formatAttachmentSize(att.size)}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => setPreviewAttachment(att)}
                              title="Visualizar anexo"
                              className="p-1 text-slate-500 hover:text-[#006772] cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setAttachments((prev) => prev.filter((x) => x.id !== att.id))
                              }
                              title="Remover anexo"
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <button
                type="submit"
                className="w-full h-10 px-4 flex items-center justify-center gap-2 text-xs font-bold text-white bg-[#006772] hover:bg-[#005059] rounded-lg btn-press cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Salvar Acompanhamento e Vincular ao Operador</span>
              </button>
            </form>
          )}
        </section>

        {/* Right: Detected Delays Radar + Saved Follow-Ups */}
        <div className="lg:col-span-7 space-y-6">
          {/* Detected Delays on Roster */}
          <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#d89627]" />
                  <span>Atrasos Apontados na Escala ({detectedDelays.length})</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Clique em &quot;Preencher&quot; para abrir o acompanhamento já com a data e os minutos do atraso.
                </p>
              </div>
            </div>

            {detectedDelays.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">
                Nenhum atraso apontado na escala para {supervisorDisplayTitle} em {periodLabel}.
              </div>
            ) : (
              <div className="mt-3 max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {detectedDelays.map((item) => (
                  <div
                    key={`${item.operator.id}-${item.dateStr}`}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onSelectOperatorForAudit(item.operator.id)}
                        className="font-semibold text-slate-900 dark:text-slate-100 hover:text-[#006772] dark:hover:text-[#2dd4bf] truncate block text-left cursor-pointer"
                      >
                        {item.operator.nome}
                      </button>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {formatDateBr(item.dateStr)} · {item.atrasoMin} min de atraso
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {item.hasFollowUp ? (
                        <span className="text-[11px] font-semibold text-[#006772] dark:text-[#2dd4bf] inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Acompanhado</span>
                        </span>
                      ) : (
                        <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                          Pendente
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handlePrefillFromDetectedDelay(item)}
                        className="h-7 px-2.5 text-[11px] font-semibold text-[#006772] dark:text-[#2dd4bf] bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 hover:bg-teal-100 rounded-md cursor-pointer"
                      >
                        Preencher
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Saved Follow-Ups List */}
          <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  Acompanhamentos Registrados ({filteredFollowUps.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Todos os registros e documentos ficam salvos também na aba individual de cada operador.
                </p>
              </div>
            </div>

            {/* Filters */}
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={listSearch}
                  onChange={(e) => setListSearch(e.target.value)}
                  placeholder="Filtrar por colaborador, motivo ou feedback..."
                  className="w-full h-9 pl-8 pr-3 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>
              <select
                value={listActionFilter}
                onChange={(e) =>
                  setListActionFilter(e.target.value as 'todos' | DelayFollowUpActionType)
                }
                aria-label="Filtrar por tipo de medida"
                className="h-9 px-2.5 text-xs font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 cursor-pointer"
              >
                <option value="todos">Todas as Ações</option>
                {ACTION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.shortLabel}
                  </option>
                ))}
              </select>
            </div>

            {filteredFollowUps.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                Nenhum acompanhamento preenchido para este supervisor até o momento.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredFollowUps.map((rec) => {
                  const actionMeta =
                    ACTION_OPTIONS.find((a) => a.value === rec.actionType) || ACTION_OPTIONS[0];

                  return (
                    <article
                      key={rec.id}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => onSelectOperatorForAudit(rec.operatorId)}
                              className="text-sm font-bold text-slate-900 dark:text-slate-100 hover:text-[#006772] dark:hover:text-[#2dd4bf] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>{rec.operatorName}</span>
                              <ExternalLink className="w-3 h-3 opacity-60" />
                            </button>
                            <span className="text-xs font-mono font-bold text-amber-700 dark:text-amber-300">
                              {formatDateBr(rec.occurrenceDate)} · {rec.delayMinutes} min
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Motivo: <strong className="text-slate-700 dark:text-slate-300">{rec.delayReason}</strong> · Sup.: {rec.supervisor}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${actionMeta.badgeCls}`}
                          >
                            {rec.actionType === 'feedback' && <MessageSquare className="w-3 h-3" />}
                            {rec.actionType === 'advertencia_verbal' && <AlertTriangle className="w-3 h-3" />}
                            {rec.actionType === 'advertencia_escrita' && <FileWarning className="w-3 h-3" />}
                            {rec.actionType === 'suspensao' && <ShieldAlert className="w-3 h-3" />}
                            <span>{actionMeta.shortLabel}</span>
                          </span>

                          <select
                            value={rec.justificationStatus}
                            onChange={(e) =>
                              onUpdateJustificationStatus(
                                rec.id,
                                e.target.value as DelayJustificationStatus
                              )
                            }
                            aria-label="Atualizar classificação"
                            className="h-7 px-2 text-[11px] font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            <option value="em_analise">Em Análise</option>
                            <option value="justificado">Justificado</option>
                            <option value="injustificado">Injustificado</option>
                          </select>

                          <button
                            type="button"
                            onClick={() => onDeleteDelayFollowUp(rec.id)}
                            title="Excluir acompanhamento"
                            className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                        {rec.supervisorNotes}
                      </p>

                      {rec.feedbackSummary && (
                        <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-teal-200/70 dark:border-teal-800/50 text-xs text-slate-700 dark:text-slate-300">
                          <span className="font-bold text-[#006772] dark:text-[#2dd4bf]">
                            Feedback / Medida Aplicada:{' '}
                          </span>
                          {rec.feedbackSummary}
                        </div>
                      )}

                      {rec.attachments && rec.attachments.length > 0 && (
                        <div className="pt-1 flex flex-wrap gap-2">
                          {rec.attachments.map((att) => (
                            <div
                              key={att.id}
                              className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]"
                            >
                              <Paperclip className="w-3 h-3 text-[#006772] dark:text-[#2dd4bf] shrink-0" />
                              <button
                                type="button"
                                onClick={() => setPreviewAttachment(att)}
                                className="font-semibold text-slate-800 dark:text-slate-200 hover:text-[#006772] dark:hover:text-[#2dd4bf] max-w-[170px] truncate cursor-pointer"
                                title={`Visualizar ${att.name}`}
                              >
                                {att.name}
                              </button>
                              <span className="text-slate-400 font-mono">
                                ({formatAttachmentSize(att.size)})
                              </span>
                              <button
                                type="button"
                                onClick={() => downloadAttachmentFile(att)}
                                title={`Baixar ${att.name}`}
                                className="text-slate-500 hover:text-[#006772] cursor-pointer"
                              >
                                <Download className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      <AttachmentPreviewModal
        attachment={previewAttachment}
        onClose={() => setPreviewAttachment(null)}
      />
    </div>
  );
};
