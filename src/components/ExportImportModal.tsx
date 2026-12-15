import React, { useEffect, useState, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import {
  Operation,
  Operator,
  OperatorMonthlyData,
  OperatorHistoryEvent,
  TransferRequest,
  PeriodFilterSelection,
  DayRecord,
  StatusType,
  OperatorPausasSchedule,
  BreakWindow,
  DelayFollowUpRecord
} from '../types/abs';
import { calculateOperatorStats } from '../utils/calculations';
import { expandPeriodSlots, formatMonthLabel, getSlotKey, isCrossMonthPeriod } from '../utils/calendar';
import {
  ExcelExportStyleConfig,
  exportOperationExcelReport,
  loadExcelStyleConfig,
  saveExcelStyleConfig
} from '../utils/reports';
import { ExcelStyleConfigPanel } from './ExcelStyleConfigPanel';
import { formatPeriodSummary } from './PeriodCalendarPopover';
import {
  X,
  Download,
  Upload,
  Copy,
  Check,
  FileSpreadsheet,
  Palette,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  AlertCircle,
  FileJson,
  RefreshCw,
  UserCheck,
  ClipboardList
} from 'lucide-react';

export interface FullBackupPayload {
  version: 2;
  app?: string;
  exportedAt: string;
  selectedOperationId?: string;
  selectedMonthKey?: string;
  operations: Operation[];
  operators: Operator[];
  monthlyDataByMonth: Record<string, Record<string, OperatorMonthlyData>>;
  operatorHistory?: Record<string, OperatorHistoryEvent[]>;
  transferRequests?: TransferRequest[];
  delayFollowUps?: DelayFollowUpRecord[];
}

export interface SupervisorBackupPayload {
  kind: 'supervisor-v2';
  version: 2;
  app?: string;
  exportedAt: string;
  operationId: string;
  operationName: string;
  supervisorName: string;
  selectedMonthKey?: string;
  operators: Operator[];
  monthlyDataByMonth: Record<string, Record<string, OperatorMonthlyData>>;
  operatorHistory?: Record<string, OperatorHistoryEvent[]>;
  transferRequests?: TransferRequest[];
  delayFollowUps?: DelayFollowUpRecord[];
}

export interface SheetImportResult {
  operatorUpdates: Array<{
    operatorId: string;
    supervisor?: string;
    entrada?: string;
    saida?: string;
    jornadaMin?: number;
    pausas?: OperatorPausasSchedule;
  }>;
  dayUpdatesByMonth: Record<string, Record<string, DayRecord[]>>;
  matchedOperatorsCount: number;
  updatedDaysCount: number;
  updatedPausasCount: number;
}

type ParsedBackupPreview =
  | {
      kind: 'full-v2';
      fileName: string;
      exportedAt?: string;
      operationsCount: number;
      operatorsCount: number;
      monthsCount: number;
      historyEventsCount: number;
      transfersCount: number;
      delayFollowUpsCount: number;
      payload: FullBackupPayload;
    }
  | {
      kind: 'supervisor-v2';
      fileName: string;
      exportedAt?: string;
      supervisorName: string;
      operationName: string;
      operatorsCount: number;
      monthsCount: number;
      historyEventsCount: number;
      transfersCount: number;
      delayFollowUpsCount: number;
      payload: SupervisorBackupPayload;
    }
  | {
      kind: 'legacy-v1';
      fileName: string;
      exportedAt?: string;
      operatorsCount: number;
      historyEventsCount: number;
      transfersCount: number;
      operators: Operator[];
      monthlyData: Record<string, OperatorMonthlyData>;
      operatorHistory?: Record<string, OperatorHistoryEvent[]>;
      transferRequests?: TransferRequest[];
    }
  | {
      kind: 'sheet';
      fileName: string;
      sourceFormat: 'CSV' | 'XLSX';
      matchedOperatorsCount: number;
      updatedDaysCount: number;
      updatedPausasCount: number;
      monthsAffected: string[];
      sheetResult: SheetImportResult;
    };

interface ExportImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'export' | 'import';
  operation?: Operation;
  operators: Operator[];
  monthlyData: Record<string, OperatorMonthlyData>;
  allOperations?: Operation[];
  allOperators?: Operator[];
  monthlyDataByMonth?: Record<string, Record<string, OperatorMonthlyData>>;
  selectedOperationId?: string;
  activeSupervisorView?: string;
  onImportData?: (
    operators: Operator[],
    monthlyData: Record<string, OperatorMonthlyData>,
    operatorHistory?: Record<string, OperatorHistoryEvent[]>,
    transferRequests?: TransferRequest[]
  ) => void;
  onRestoreFullBackup?: (payload: FullBackupPayload) => void;
  onRestoreSupervisorBackup?: (payload: SupervisorBackupPayload) => void;
  onImportSheetUpdates?: (updates: SheetImportResult) => void;
  selectedMonthKey: string;
  selectedPeriod?: PeriodFilterSelection | null;
  operatorHistory?: Record<string, OperatorHistoryEvent[]>;
  transferRequests?: TransferRequest[];
  delayFollowUps?: DelayFollowUpRecord[];
}

function normalizeNameForMatch(name: string): string {
  return (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function parseBreakWindowText(raw: unknown): BreakWindow | undefined {
  const str = String(raw || '').trim();
  if (!str || str === '—' || str === '-') return undefined;
  const match = str.match(/(\d{1,2}:\d{2})\s*[-–a]\s*(\d{1,2}:\d{2})/i);
  if (!match) return undefined;
  const pad = (t: string) => {
    const [h, m] = t.split(':');
    return `${h.padStart(2, '0')}:${m.padStart(2, '0')}`;
  };
  return { inicio: pad(match[1]), fim: pad(match[2]) };
}

function parseMatrixStatusCode(rawVal: unknown, dia: number, sourceMonthKey: string): DayRecord | null {
  const str = String(rawVal ?? '').trim();
  if (!str || str === '—' || str === '-') return null;
  const upper = str.toUpperCase();

  if (upper === 'OK' || upper === 'DIA OK') {
    return { dia, status: 'dia ok', atraso: 0, sourceMonthKey };
  }
  if (upper === 'DSR' || upper === 'FOLGA') {
    return { dia, status: 'folga', atraso: 0, sourceMonthKey };
  }
  if (upper === 'FALTA') {
    return { dia, status: 'falta', atraso: 0, sourceMonthKey };
  }
  if (upper === 'ATEST' || upper === 'ATESTADO') {
    return { dia, status: 'atestado', atraso: 0, sourceMonthKey };
  }
  if (upper === 'SUSP' || upper === 'SUSPENSAO' || upper === 'SUSPENSÃO') {
    return { dia, status: 'suspensão', atraso: 0, sourceMonthKey };
  }
  if (upper === 'BH' || upper === 'BANCO_HORAS_INTEGRAL') {
    return { dia, status: 'banco_horas_integral', atraso: 0, sourceMonthKey };
  }
  if (upper === 'ANIV' || upper === 'FOLGA_ANIVERSARIO') {
    return { dia, status: 'folga_aniversario', atraso: 0, sourceMonthKey };
  }
  if (upper === 'FR' || upper === 'FERIADO' || upper === 'ABONO_FERIADO' || upper === 'ABONO FERIADO') {
    return { dia, status: 'abono_feriado', atraso: 0, sourceMonthKey };
  }
  if (upper === 'AFAST' || upper === 'AFASTAMENTO') {
    return { dia, status: 'afastamento', atraso: 0, sourceMonthKey };
  }

  const atrMatch = upper.match(/^ATR\s*(\d+)/);
  if (atrMatch) {
    return {
      dia,
      status: 'dia ok/atraso',
      atraso: Math.max(0, parseInt(atrMatch[1], 10) || 0),
      sourceMonthKey
    };
  }

  const declMatch = upper.match(/^DECL\s*(\d+)/);
  if (declMatch) {
    return {
      dia,
      status: 'abono',
      atraso: 0,
      abonoMin: Math.max(0, parseInt(declMatch[1], 10) || 0),
      sourceMonthKey
    };
  }

  const alMatch = upper.match(/^AL\s*(\d+)/);
  if (alMatch) {
    return {
      dia,
      status: 'abono_legal',
      atraso: 0,
      abonoMin: Math.max(0, parseInt(alMatch[1], 10) || 0),
      sourceMonthKey
    };
  }

  return null;
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

const VALID_STATUSES = new Set<StatusType>([
  'dia ok',
  'dia ok/atraso',
  'abono',
  'abono_legal',
  'banco_horas_integral',
  'folga_aniversario',
  'abono_feriado',
  'afastamento',
  'atestado',
  'falta',
  'folga',
  'suspensão'
]);

export const ExportImportModal: React.FC<ExportImportModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'export',
  operation,
  operators,
  monthlyData,
  allOperations,
  allOperators,
  monthlyDataByMonth,
  selectedOperationId,
  activeSupervisorView = 'gestor',
  onImportData,
  onRestoreFullBackup,
  onRestoreSupervisorBackup,
  onImportSheetUpdates,
  selectedMonthKey,
  selectedPeriod = null,
  operatorHistory,
  transferRequests,
  delayFollowUps
}) => {
  const monthLabel = formatMonthLabel(selectedMonthKey);
  const displayedSlots = useMemo(
    () => expandPeriodSlots(selectedMonthKey, selectedPeriod),
    [selectedMonthKey, selectedPeriod]
  );
  const isCrossMonth = isCrossMonthPeriod(selectedPeriod);
  const periodSummaryLabel = useMemo(
    () => (selectedPeriod ? formatPeriodSummary(selectedPeriod, selectedMonthKey) : undefined),
    [selectedPeriod, selectedMonthKey]
  );

  const availableSupervisors = useMemo(() => {
    const set = new Set<string>(operation?.supervisores || []);
    operators.forEach(op => {
      if (op.supervisor) set.add(op.supervisor);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [operation, operators]);

  const supervisorCounts = useMemo(() => {
    const map: Record<string, number> = {};
    operators.forEach(op => {
      const key = op.supervisor.toLowerCase().trim();
      map[key] = (map[key] || 0) + 1;
    });
    return map;
  }, [operators]);

  const [activeModalTab, setActiveModalTab] = useState<'export' | 'import'>(initialTab);
  const [selectedExportSupervisor, setSelectedExportSupervisor] = useState<string>('todos');
  const [copiedType, setCopiedType] = useState<string | null>(null);
  const [excelStyle, setExcelStyle] = useState<ExcelExportStyleConfig>(() => loadExcelStyleConfig());
  const [showStylePicker, setShowStylePicker] = useState(false);

  // Import / Restore states
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [parsedPreview, setParsedPreview] = useState<ParsedBackupPreview | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [isParsingFile, setIsParsingFile] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setExcelStyle(loadExcelStyleConfig());
      setActiveModalTab(initialTab);
      setParsedPreview(null);
      setImportError(null);
      if (activeSupervisorView && activeSupervisorView !== 'gestor') {
        const matched = availableSupervisors.find(
          s => s.toLowerCase().trim() === activeSupervisorView.toLowerCase().trim()
        );
        setSelectedExportSupervisor(matched || 'todos');
      } else {
        setSelectedExportSupervisor('todos');
      }
    }
  }, [isOpen, initialTab, activeSupervisorView, availableSupervisors]);

  const handleExcelStyleChange = (next: ExcelExportStyleConfig) => {
    setExcelStyle(next);
    saveExcelStyleConfig(next);
  };

  const exportOperators = useMemo(() => {
    if (selectedExportSupervisor === 'todos') return operators;
    const supLower = selectedExportSupervisor.toLowerCase().trim();
    return operators.filter(op => op.supervisor.toLowerCase().trim() === supLower);
  }, [operators, selectedExportSupervisor]);

  const scopedCounts = useMemo(() => {
    const opIds = new Set(exportOperators.map(o => o.id));
    const supLower = selectedExportSupervisor.toLowerCase().trim();
    const isAll = selectedExportSupervisor === 'todos';

    let historyCount = 0;
    Object.entries(operatorHistory || {}).forEach(([opId, evs]) => {
      if (!opIds.has(opId)) return;
      if (Array.isArray(evs)) historyCount += evs.length;
    });

    const followUpsCount = (delayFollowUps || []).filter(rec => {
      if (operation && rec.operacaoId !== operation.id) return false;
      if (isAll) return true;
      return opIds.has(rec.operatorId) || rec.supervisor.toLowerCase().trim() === supLower;
    }).length;

    const transfersCount = (transferRequests || []).filter(t => {
      if (operation && t.operacaoId !== operation.id) return false;
      if (isAll) return true;
      return (
        opIds.has(t.operatorId) ||
        t.fromSupervisor.toLowerCase().trim() === supLower ||
        t.toSupervisor.toLowerCase().trim() === supLower
      );
    }).length;

    return { historyCount, followUpsCount, transfersCount };
  }, [exportOperators, selectedExportSupervisor, operatorHistory, delayFollowUps, transferRequests, operation]);

  if (!isOpen) return null;

  const fullOperationsList =
    allOperations && allOperations.length > 0 ? allOperations : operation ? [operation] : [];
  const fullOperatorsList =
    allOperators && allOperators.length > 0 ? allOperators : operators;
  const fullMonthlyDataMap =
    monthlyDataByMonth && Object.keys(monthlyDataByMonth).length > 0
      ? monthlyDataByMonth
      : { [selectedMonthKey]: monthlyData };

  const supSlug =
    selectedExportSupervisor !== 'todos'
      ? `_SUP_${selectedExportSupervisor
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-zA-Z0-9]+/g, '_')
          .replace(/^_|_$/g, '')
          .toUpperCase()}`
      : '';

  // Generate CSV for Tab 1: OPERADORES
  const generateOperadoresCsv = () => {
    const headers = [
      'OPERADOR',
      'SUPERVISOR',
      'HORÁRIO ENTRADA',
      'HORÁRIO SAÍDA',
      'JORNADA (MIN)',
      'MIN. PERDIDOS',
      'MIN. ESCALADOS',
      'ABS MENSAL'
    ];
    const rows = exportOperators.map(op => {
      const data = monthlyData[op.id] || { operatorId: op.id, dias: [] };
      const stats = calculateOperatorStats(data.dias, op.jornadaMin, Boolean(operation?.contabilizarAbsPausa));
      return [
        `"${op.nome}"`,
        `"${op.supervisor}"`,
        `"${op.entrada}"`,
        `"${op.saida}"`,
        op.jornadaMin,
        stats.minutosPerdidos,
        stats.minutosEscalados,
        `"${(stats.absMensal * 100).toFixed(2)}%"`
      ].join(';');
    });
    return [headers.join(';'), ...rows].join('\n');
  };

  // Generate CSV for Tab 3: BASE_APONTAMENTOS (+ Ajuste / Motivo / Observação)
  const generateBaseApontamentosCsv = () => {
    const headers = ['OPERADOR', 'SUPERVISOR', 'MINUTOS_PERDIDOS', 'MINUTOS_ESCALADOS', 'MINUTOS_ABONADOS'];
    displayedSlots.forEach(slot => {
      const colPrefix = isCrossMonth ? slot.shortLabel : `D${slot.dia}`;
      headers.push(`${colPrefix}_STATUS`);
      headers.push(`${colPrefix}_ATRASO_OU_ABONO`);
      headers.push(`${colPrefix}_MOTIVO_OBS`);
    });

    const rows = exportOperators.map(op => {
      const opData = monthlyData[op.id] || { operatorId: op.id, dias: [] };
      const stats = calculateOperatorStats(opData.dias, op.jornadaMin, Boolean(operation?.contabilizarAbsPausa));
      const recordMap = new Map(
        opData.dias.map(item => [getSlotKey(item.sourceMonthKey || selectedMonthKey, item.dia), item])
      );
      const rowVals: (string | number)[] = [
        `"${op.nome}"`,
        `"${op.supervisor}"`,
        stats.minutosPerdidos,
        stats.minutosEscalados,
        stats.minutosAbonados
      ];
      displayedSlots.forEach(slot => {
        const record = recordMap.get(slot.key);
        rowVals.push(`"${record ? record.status : 'dia ok'}"`);
        rowVals.push(
          record
            ? record.status === 'abono' || record.status === 'abono_legal'
              ? record.abonoMin || 0
              : record.atraso
            : 0
        );
        const safeObs = (record?.motivoObservacao || '').replace(/"/g, '""');
        rowVals.push(`"${safeObs}"`);
      });
      return rowVals.join(';');
    });

    return [headers.join(';'), ...rows].join('\n');
  };

  // Generate CSV for Medidas Aplicadas, Acompanhamentos & Alterações
  const generateMedidasAlteracoesCsv = () => {
    const headers = [
      'ORIGEM',
      'DATA',
      'OPERADOR',
      'SUPERVISOR',
      'TIPO / MEDIDA APLICADA',
      'MOTIVO / SITUAÇÃO',
      'DESCRIÇÃO / OBSERVAÇÃO',
      'DIAS / MINUTOS',
      'RESPONSÁVEL',
      'ANEXOS'
    ];
    const lines: string[] = [headers.join(';')];
    const clean = (v?: string | number | null) =>
      `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;

    const opById = new Map(operators.map(o => [o.id, o]));
    const scopedOpIds = new Set(exportOperators.map(o => o.id));
    const supLower = selectedExportSupervisor.toLowerCase().trim();
    const isAll = selectedExportSupervisor === 'todos';

    // 1. Medidas & Histórico do operador
    Object.entries(operatorHistory || {}).forEach(([opId, events]) => {
      if (!scopedOpIds.has(opId) || !Array.isArray(events)) return;
      const op = opById.get(opId);
      events.forEach(ev => {
        const tipo =
          ev.category === 'pedagogico'
            ? ev.measureType || 'medida'
            : ev.category === 'horario'
            ? `horario (${ev.fromSchedule || ''} -> ${ev.toSchedule || ''})`
            : `transferencia (${ev.fromSupervisor || ''} -> ${ev.toSupervisor || ''})`;
        const anexos = (ev.attachments || []).map(a => a.name).join(', ');
        lines.push(
          [
            clean(ev.category),
            clean(new Date(ev.dateTime).toLocaleString('pt-BR')),
            clean(op?.nome || ev.operatorId),
            clean(op?.supervisor || selectedExportSupervisor),
            clean(tipo),
            clean(ev.reason),
            clean(ev.description),
            clean(ev.suspensionDays ? `${ev.suspensionDays}d` : ''),
            clean(ev.appliedBy),
            clean(anexos)
          ].join(';')
        );
      });
    });

    // 2. Acompanhamentos de Atrasos
    (delayFollowUps || []).forEach(rec => {
      if (operation && rec.operacaoId !== operation.id) return;
      if (!isAll && !scopedOpIds.has(rec.operatorId) && rec.supervisor.toLowerCase().trim() !== supLower) {
        return;
      }
      const anexos = (rec.attachments || []).map(a => a.name).join(', ');
      lines.push(
        [
          clean('acompanhamento_atraso'),
          clean(rec.occurrenceDate),
          clean(rec.operatorName),
          clean(rec.supervisor),
          clean(rec.actionType),
          clean(`${rec.justificationStatus} · ${rec.delayReason}`),
          clean([rec.feedbackSummary, rec.supervisorNotes].filter(Boolean).join(' | ')),
          clean(`${rec.delayMinutes}m atraso${rec.suspensionDays ? ` · ${rec.suspensionDays}d susp.` : ''}`),
          clean(rec.supervisor),
          clean(anexos)
        ].join(';')
      );
    });

    // 3. Apontamentos modificados no período (faltas, atrasos, abonos, pausas, observações)
    exportOperators.forEach(op => {
      const data = monthlyData[op.id] || { operatorId: op.id, dias: [] };
      const recordMap = new Map(
        data.dias.map(item => [getSlotKey(item.sourceMonthKey || selectedMonthKey, item.dia), item])
      );
      displayedSlots.forEach(slot => {
        const rec = recordMap.get(slot.key);
        if (!rec) return;
        const obs = (rec.motivoObservacao || '').trim();
        const hasBreak = Boolean(
          (rec.pausas?.descanso1 && rec.pausas.descanso1.status !== 'pendente') ||
            (rec.pausas?.lanche && rec.pausas.lanche.status !== 'pendente') ||
            (rec.pausas?.descanso2 && rec.pausas.descanso2.status !== 'pendente')
        );
        if (rec.status === 'dia ok' && rec.atraso === 0 && !rec.abonoMin && !obs && !hasBreak) {
          return;
        }
        const minsInfo =
          rec.status === 'dia ok/atraso'
            ? `${rec.atraso}m atraso`
            : rec.abonoMin
            ? `${rec.abonoMin}m abono/BH`
            : '';
        lines.push(
          [
            clean('apontamento_diario'),
            clean(slot.fullLabel),
            clean(op.nome),
            clean(op.supervisor),
            clean(rec.status),
            clean(obs || 'Apontamento registrado'),
            clean(
              hasBreak
                ? `Pausas: D1=${rec.pausas?.descanso1?.status || 'pend.'}, L=${rec.pausas?.lanche?.status || 'pend.'}, D2=${rec.pausas?.descanso2?.status || 'pend.'}`
                : ''
            ),
            clean(minsInfo),
            clean(op.supervisor),
            clean('')
          ].join(';')
        );
      });
    });

    return lines.join('\n');
  };

  // Download CSV trigger
  const handleDownloadCsv = (content: string, filename: string) => {
    const blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Copy to clipboard for instant pasting into Google Sheets / Excel
  const handleCopyToClipboard = (content: string, type: string) => {
    const tsv = content.replace(/;/g, '\t').replace(/"/g, '');
    navigator.clipboard.writeText(tsv).then(() => {
      setCopiedType(type);
      setTimeout(() => setCopiedType(null), 2500);
    });
  };

  // Full System Backup JSON (v2)
  const handleDownloadJsonBackup = () => {
    const payload: FullBackupPayload = {
      version: 2,
      app: 'jsd-wfm-abs',
      exportedAt: new Date().toISOString(),
      selectedOperationId: selectedOperationId || operation?.id,
      selectedMonthKey,
      operations: fullOperationsList,
      operators: fullOperatorsList,
      monthlyDataByMonth: fullMonthlyDataMap,
      operatorHistory: operatorHistory || {},
      transferRequests: transferRequests || [],
      delayFollowUps: delayFollowUps || []
    };
    const jsonStr = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `backup_completo_wfm_${new Date().toISOString().slice(0, 10)}.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Supervisor Scoped Backup JSON (supervisor-v2)
  const handleDownloadSupervisorJsonBackup = () => {
    if (selectedExportSupervisor === 'todos') return;
    const opIds = new Set(exportOperators.map(o => o.id));
    const supLower = selectedExportSupervisor.toLowerCase().trim();

    const scopedMonthlyByMonth: Record<string, Record<string, OperatorMonthlyData>> = {};
    Object.entries(fullMonthlyDataMap).forEach(([mKey, monthMap]) => {
      const filteredMap: Record<string, OperatorMonthlyData> = {};
      Object.entries(monthMap || {}).forEach(([opId, opData]) => {
        if (opIds.has(opId)) filteredMap[opId] = opData;
      });
      if (Object.keys(filteredMap).length > 0) {
        scopedMonthlyByMonth[mKey] = filteredMap;
      }
    });

    const scopedHistory: Record<string, OperatorHistoryEvent[]> = {};
    Object.entries(operatorHistory || {}).forEach(([opId, evs]) => {
      if (opIds.has(opId) && Array.isArray(evs)) {
        scopedHistory[opId] = evs;
      }
    });

    const scopedFollowUps = (delayFollowUps || []).filter(rec => {
      if (operation && rec.operacaoId !== operation.id) return false;
      return opIds.has(rec.operatorId) || rec.supervisor.toLowerCase().trim() === supLower;
    });

    const scopedTransfers = (transferRequests || []).filter(t => {
      if (operation && t.operacaoId !== operation.id) return false;
      return (
        opIds.has(t.operatorId) ||
        t.fromSupervisor.toLowerCase().trim() === supLower ||
        t.toSupervisor.toLowerCase().trim() === supLower
      );
    });

    const payload: SupervisorBackupPayload = {
      kind: 'supervisor-v2',
      version: 2,
      app: 'jsd-wfm-abs',
      exportedAt: new Date().toISOString(),
      operationId: operation?.id || selectedOperationId || 'caern',
      operationName: operation?.nome || 'Operação',
      supervisorName: selectedExportSupervisor,
      selectedMonthKey,
      operators: exportOperators,
      monthlyDataByMonth: scopedMonthlyByMonth,
      operatorHistory: scopedHistory,
      transferRequests: scopedTransfers,
      delayFollowUps: scopedFollowUps
    };
    const jsonStr = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `backup_supervisor${supSlug}_${new Date().toISOString().slice(0, 10)}.json`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const findTargetOperator = (rawName: string): Operator | undefined => {
    const norm = normalizeNameForMatch(rawName);
    if (!norm) return undefined;
    // Prefer active operation first, then search across all operations
    return (
      operators.find(o => normalizeNameForMatch(o.nome) === norm) ||
      fullOperatorsList.find(o => normalizeNameForMatch(o.nome) === norm)
    );
  };

  const resolveSlotInfo = (colLabel: string): { dia: number; monthKey: string } | null => {
    const clean = colLabel.trim();
    const dMatch = clean.match(/^D0?(\d{1,2})$/i);
    if (dMatch) {
      const dia = parseInt(dMatch[1], 10);
      if (dia >= 1 && dia <= 31) {
        return { dia, monthKey: selectedMonthKey };
      }
    }
    const shortMatch = clean.match(/^(\d{2})\/(\d{2})$/);
    if (shortMatch) {
      const matchingSlot = displayedSlots.find(s => s.shortLabel === clean);
      if (matchingSlot) {
        return { dia: matchingSlot.dia, monthKey: matchingSlot.monthKey };
      }
      const dia = parseInt(shortMatch[1], 10);
      const monthNum = parseInt(shortMatch[2], 10);
      const yearPrefix = selectedMonthKey.slice(0, 4);
      if (dia >= 1 && dia <= 31 && monthNum >= 1 && monthNum <= 12) {
        return { dia, monthKey: `${yearPrefix}-${String(monthNum).padStart(2, '0')}` };
      }
    }
    return null;
  };

  const handleFileSelected = async (file: File) => {
    setImportError(null);
    setParsedPreview(null);
    setIsParsingFile(true);

    try {
      const lowerName = file.name.toLowerCase();

      if (lowerName.endsWith('.json')) {
        const text = await file.text();
        const parsed = JSON.parse(text);

        if (
          parsed &&
          typeof parsed === 'object' &&
          parsed.kind === 'supervisor-v2' &&
          Array.isArray(parsed.operators) &&
          parsed.monthlyDataByMonth &&
          typeof parsed.monthlyDataByMonth === 'object'
        ) {
          const supPayload: SupervisorBackupPayload = {
            kind: 'supervisor-v2',
            version: 2,
            app: parsed.app,
            exportedAt: parsed.exportedAt || new Date().toISOString(),
            operationId: parsed.operationId || operation?.id || 'caern',
            operationName: parsed.operationName || operation?.nome || 'Operação',
            supervisorName: parsed.supervisorName || 'Supervisor',
            selectedMonthKey: parsed.selectedMonthKey,
            operators: parsed.operators,
            monthlyDataByMonth: parsed.monthlyDataByMonth,
            operatorHistory: parsed.operatorHistory || {},
            transferRequests: Array.isArray(parsed.transferRequests) ? parsed.transferRequests : [],
            delayFollowUps: Array.isArray(parsed.delayFollowUps) ? parsed.delayFollowUps : []
          };
          const histCount = Object.values(supPayload.operatorHistory || {}).reduce(
            (sum, list) => sum + (Array.isArray(list) ? list.length : 0),
            0
          );
          setParsedPreview({
            kind: 'supervisor-v2',
            fileName: file.name,
            exportedAt: supPayload.exportedAt,
            supervisorName: supPayload.supervisorName,
            operationName: supPayload.operationName,
            operatorsCount: supPayload.operators.length,
            monthsCount: Object.keys(supPayload.monthlyDataByMonth).length,
            historyEventsCount: histCount,
            transfersCount: (supPayload.transferRequests || []).length,
            delayFollowUpsCount: (supPayload.delayFollowUps || []).length,
            payload: supPayload
          });
          return;
        }

        if (
          parsed &&
          typeof parsed === 'object' &&
          Array.isArray(parsed.operations) &&
          Array.isArray(parsed.operators) &&
          parsed.monthlyDataByMonth &&
          typeof parsed.monthlyDataByMonth === 'object'
        ) {
          const v2Payload: FullBackupPayload = {
            version: 2,
            app: parsed.app,
            exportedAt: parsed.exportedAt || new Date().toISOString(),
            selectedOperationId: parsed.selectedOperationId,
            selectedMonthKey: parsed.selectedMonthKey,
            operations: parsed.operations,
            operators: parsed.operators,
            monthlyDataByMonth: parsed.monthlyDataByMonth,
            operatorHistory: parsed.operatorHistory || {},
            transferRequests: Array.isArray(parsed.transferRequests) ? parsed.transferRequests : [],
            delayFollowUps: Array.isArray(parsed.delayFollowUps) ? parsed.delayFollowUps : []
          };
          const histCount = Object.values(v2Payload.operatorHistory || {}).reduce(
            (sum, list) => sum + (Array.isArray(list) ? list.length : 0),
            0
          );
          setParsedPreview({
            kind: 'full-v2',
            fileName: file.name,
            exportedAt: v2Payload.exportedAt,
            operationsCount: v2Payload.operations.length,
            operatorsCount: v2Payload.operators.length,
            monthsCount: Object.keys(v2Payload.monthlyDataByMonth).length,
            historyEventsCount: histCount,
            transfersCount: (v2Payload.transferRequests || []).length,
            delayFollowUpsCount: (v2Payload.delayFollowUps || []).length,
            payload: v2Payload
          });
          return;
        }

        if (
          parsed &&
          typeof parsed === 'object' &&
          Array.isArray(parsed.operators) &&
          parsed.monthlyData &&
          typeof parsed.monthlyData === 'object'
        ) {
          const histObj: Record<string, OperatorHistoryEvent[]> = parsed.operatorHistory || {};
          const histCount = Object.values(histObj).reduce(
            (sum, list) => sum + (Array.isArray(list) ? list.length : 0),
            0
          );
          const transfersArr: TransferRequest[] = Array.isArray(parsed.transferRequests)
            ? parsed.transferRequests
            : [];
          setParsedPreview({
            kind: 'legacy-v1',
            fileName: file.name,
            exportedAt: parsed.exportedAt,
            operatorsCount: parsed.operators.length,
            historyEventsCount: histCount,
            transfersCount: transfersArr.length,
            operators: parsed.operators,
            monthlyData: parsed.monthlyData,
            operatorHistory: histObj,
            transferRequests: transfersArr
          });
          return;
        }

        setImportError(
          'Arquivo JSON inválido. Use um backup JSON gerado pelo botão "Baixar JSON Completo" deste sistema.'
        );
        return;
      }

      if (lowerName.endsWith('.csv')) {
        const rawText = (await file.text()).replace(/^\uFEFF/, '');
        const lines = rawText.split(/\r?\n/).filter(l => l.trim().length > 0);
        if (lines.length < 2) {
          setImportError('O arquivo CSV está vazio ou não possui linhas de dados.');
          return;
        }

        const delimiter = lines[0].includes(';') ? ';' : lines[0].includes('\t') ? '\t' : ',';
        const headers = parseCsvLine(lines[0], delimiter).map(h => h.toUpperCase().trim());
        const opColIdx = headers.findIndex(h => h === 'OPERADOR' || h === 'COLABORADOR' || h === 'NOME');

        if (opColIdx === -1) {
          setImportError('Coluna "OPERADOR" não encontrada no arquivo CSV.');
          return;
        }

        const dayUpdatesByMonth: Record<string, Record<string, DayRecord[]>> = {};
        const operatorUpdates: SheetImportResult['operatorUpdates'] = [];
        const matchedOps = new Set<string>();
        let updatedDaysCount = 0;

        // Detect BASE_APONTAMENTOS columns: <prefix>_STATUS, <prefix>_ATRASO_OU_ABONO and optional <prefix>_MOTIVO_OBS
        const statusCols: Array<{
          statusIdx: number;
          valIdx: number;
          obsIdx: number;
          dia: number;
          monthKey: string;
        }> = [];
        headers.forEach((h, idx) => {
          if (h.endsWith('_STATUS')) {
            const prefix = h.slice(0, -'_STATUS'.length);
            const slot = resolveSlotInfo(prefix);
            if (slot) {
              const valIdx = headers.findIndex(
                (hh, j) => j > idx && hh.startsWith(`${prefix}_`) && hh.includes('ATRASO')
              );
              const obsIdx = headers.findIndex(
                (hh, j) => j > idx && hh === `${prefix}_MOTIVO_OBS`
              );
              statusCols.push({ statusIdx: idx, valIdx, obsIdx, dia: slot.dia, monthKey: slot.monthKey });
            }
          }
        });

        const supIdx = headers.findIndex(h => h === 'SUPERVISOR');
        const entIdx = headers.findIndex(h => h.includes('ENTRADA'));
        const saiIdx = headers.findIndex(h => h.includes('SAÍDA') || h.includes('SAIDA'));
        const jorIdx = headers.findIndex(h => h.includes('JORNADA'));

        for (let r = 1; r < lines.length; r++) {
          const cols = parseCsvLine(lines[r], delimiter);
          const op = findTargetOperator(cols[opColIdx] || '');
          if (!op) continue;
          matchedOps.add(op.id);

          if (statusCols.length > 0) {
            statusCols.forEach(({ statusIdx, valIdx, obsIdx, dia, monthKey }) => {
              const rawStatus = (cols[statusIdx] || '').toLowerCase().trim() as StatusType;
              if (!VALID_STATUSES.has(rawStatus)) return;
              const numVal = valIdx >= 0 ? Math.max(0, parseInt(cols[valIdx] || '0', 10) || 0) : 0;
              const obsText = obsIdx >= 0 ? (cols[obsIdx] || '').trim() : '';
              const rec: DayRecord = {
                dia,
                status: rawStatus,
                atraso: rawStatus === 'dia ok/atraso' ? numVal : 0,
                ...(rawStatus === 'abono' || rawStatus === 'abono_legal' ? { abonoMin: numVal } : {}),
                ...(obsText ? { motivoObservacao: obsText } : {}),
                sourceMonthKey: monthKey
              };
              if (!dayUpdatesByMonth[monthKey]) dayUpdatesByMonth[monthKey] = {};
              if (!dayUpdatesByMonth[monthKey][op.id]) dayUpdatesByMonth[monthKey][op.id] = [];
              dayUpdatesByMonth[monthKey][op.id].push(rec);
              updatedDaysCount++;
            });
          } else if (supIdx !== -1 || entIdx !== -1 || saiIdx !== -1 || jorIdx !== -1) {
            const jornadaParsed = jorIdx >= 0 ? parseInt(cols[jorIdx] || '', 10) : NaN;
            operatorUpdates.push({
              operatorId: op.id,
              ...(supIdx >= 0 && cols[supIdx] ? { supervisor: cols[supIdx].toUpperCase() } : {}),
              ...(entIdx >= 0 && cols[entIdx] ? { entrada: cols[entIdx] } : {}),
              ...(saiIdx >= 0 && cols[saiIdx] ? { saida: cols[saiIdx] } : {}),
              ...(!isNaN(jornadaParsed) && jornadaParsed > 0 ? { jornadaMin: jornadaParsed } : {})
            });
          }
        }

        if (matchedOps.size === 0) {
          setImportError('Nenhum colaborador do arquivo CSV corresponde aos operadores cadastrados.');
          return;
        }

        setParsedPreview({
          kind: 'sheet',
          fileName: file.name,
          sourceFormat: 'CSV',
          matchedOperatorsCount: matchedOps.size,
          updatedDaysCount,
          updatedPausasCount: 0,
          monthsAffected: Object.keys(dayUpdatesByMonth),
          sheetResult: {
            operatorUpdates,
            dayUpdatesByMonth,
            matchedOperatorsCount: matchedOps.size,
            updatedDaysCount,
            updatedPausasCount: 0
          }
        });
        return;
      }

      if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: 'array' });

        const dayUpdatesByMonth: Record<string, Record<string, DayRecord[]>> = {};
        const operatorUpdateMap = new Map<
          string,
          SheetImportResult['operatorUpdates'][number]
        >();
        const matchedOps = new Set<string>();
        let updatedDaysCount = 0;
        let updatedPausasCount = 0;

        // 1) Parse "Base Matriz" sheet
        const matrixSheetName = workbook.SheetNames.find(n =>
          normalizeNameForMatch(n).includes('BASE MATRIZ')
        );
        if (matrixSheetName) {
          const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[matrixSheetName], {
            header: 1,
            defval: ''
          });
          const headerRowIdx = rows.findIndex(
            row =>
              Array.isArray(row) &&
              row.some(cell => normalizeNameForMatch(String(cell)) === 'OPERADOR')
          );
          if (headerRowIdx >= 0) {
            const headerRow = rows[headerRowIdx].map(c => String(c || '').trim());
            const opIdx = headerRow.findIndex(h => normalizeNameForMatch(h) === 'OPERADOR');
            const dayCols: Array<{ colIdx: number; dia: number; monthKey: string }> = [];
            headerRow.forEach((h, idx) => {
              const slot = resolveSlotInfo(h);
              if (slot) {
                dayCols.push({ colIdx: idx, dia: slot.dia, monthKey: slot.monthKey });
              }
            });

            for (let r = headerRowIdx + 1; r < rows.length; r++) {
              const row = rows[r];
              if (!Array.isArray(row)) continue;
              const op = findTargetOperator(String(row[opIdx] || ''));
              if (!op) continue;
              matchedOps.add(op.id);

              dayCols.forEach(({ colIdx, dia, monthKey }) => {
                const rec = parseMatrixStatusCode(row[colIdx], dia, monthKey);
                if (!rec) return;
                if (!dayUpdatesByMonth[monthKey]) dayUpdatesByMonth[monthKey] = {};
                if (!dayUpdatesByMonth[monthKey][op.id]) dayUpdatesByMonth[monthKey][op.id] = [];
                dayUpdatesByMonth[monthKey][op.id].push(rec);
                updatedDaysCount++;
              });
            }
          }
        }

        // 2) Parse "Colaboradores" sheet
        const colabSheetName = workbook.SheetNames.find(n =>
          normalizeNameForMatch(n).includes('COLABORADORES')
        );
        if (colabSheetName) {
          const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[colabSheetName], {
            header: 1,
            defval: ''
          });
          const headerRowIdx = rows.findIndex(
            row =>
              Array.isArray(row) &&
              row.some(cell => normalizeNameForMatch(String(cell)) === 'OPERADOR')
          );
          if (headerRowIdx >= 0) {
            const headers = rows[headerRowIdx].map(c => normalizeNameForMatch(String(c || '')));
            const opIdx = headers.indexOf('OPERADOR');
            const supIdx = headers.indexOf('SUPERVISOR');
            const entIdx = headers.indexOf('ENTRADA');
            const saiIdx = headers.indexOf('SAIDA');
            const jorIdx = headers.findIndex(h => h.includes('JORNADA'));

            for (let r = headerRowIdx + 1; r < rows.length; r++) {
              const row = rows[r];
              if (!Array.isArray(row)) continue;
              const op = findTargetOperator(String(row[opIdx] || ''));
              if (!op) continue;
              matchedOps.add(op.id);
              const existing = operatorUpdateMap.get(op.id) || { operatorId: op.id };
              if (supIdx >= 0 && String(row[supIdx] || '').trim()) {
                existing.supervisor = String(row[supIdx]).trim().toUpperCase();
              }
              if (entIdx >= 0 && String(row[entIdx] || '').trim()) {
                existing.entrada = String(row[entIdx]).trim();
              }
              if (saiIdx >= 0 && String(row[saiIdx] || '').trim()) {
                existing.saida = String(row[saiIdx]).trim();
              }
              if (jorIdx >= 0) {
                const j = parseInt(String(row[jorIdx] || ''), 10);
                if (!isNaN(j) && j > 0) existing.jornadaMin = j;
              }
              operatorUpdateMap.set(op.id, existing);
            }
          }
        }

        // 3) Parse "Pausas NR-17" sheet
        const pausasSheetName = workbook.SheetNames.find(n =>
          normalizeNameForMatch(n).includes('PAUSAS')
        );
        if (pausasSheetName) {
          const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[pausasSheetName], {
            header: 1,
            defval: ''
          });
          const headerRowIdx = rows.findIndex(
            row =>
              Array.isArray(row) &&
              row.some(cell => {
                const norm = normalizeNameForMatch(String(cell));
                return norm === 'COLABORADOR' || norm === 'OPERADOR';
              })
          );
          if (headerRowIdx >= 0) {
            const headers = rows[headerRowIdx].map(c => normalizeNameForMatch(String(c || '')));
            const opIdx = headers.findIndex(h => h === 'COLABORADOR' || h === 'OPERADOR');
            const d1Idx = headers.findIndex(h => h.includes('DESCANSO 1'));
            const lanIdx = headers.findIndex(h => h.includes('LANCHE'));
            const d2Idx = headers.findIndex(h => h.includes('DESCANSO 2'));

            for (let r = headerRowIdx + 1; r < rows.length; r++) {
              const row = rows[r];
              if (!Array.isArray(row)) continue;
              const op = findTargetOperator(String(row[opIdx] || ''));
              if (!op) continue;
              matchedOps.add(op.id);

              const d1 = d1Idx >= 0 ? parseBreakWindowText(row[d1Idx]) : undefined;
              const lan = lanIdx >= 0 ? parseBreakWindowText(row[lanIdx]) : undefined;
              const d2 = d2Idx >= 0 ? parseBreakWindowText(row[d2Idx]) : undefined;

              if (d1 || lan || d2) {
                const existing = operatorUpdateMap.get(op.id) || { operatorId: op.id };
                existing.pausas = {
                  ...(op.pausas || {}),
                  ...(d1 ? { descanso1: d1 } : {}),
                  ...(lan ? { lanche: lan } : {}),
                  ...(d2 ? { descanso2: d2 } : {})
                };
                operatorUpdateMap.set(op.id, existing);
                updatedPausasCount++;
              }
            }
          }
        }

        if (matchedOps.size === 0) {
          setImportError(
            'Não encontramos dados compatíveis nas abas "Base Matriz", "Colaboradores" ou "Pausas NR-17" desta planilha.'
          );
          return;
        }

        const operatorUpdates = Array.from(operatorUpdateMap.values());
        setParsedPreview({
          kind: 'sheet',
          fileName: file.name,
          sourceFormat: 'XLSX',
          matchedOperatorsCount: matchedOps.size,
          updatedDaysCount,
          updatedPausasCount,
          monthsAffected: Object.keys(dayUpdatesByMonth),
          sheetResult: {
            operatorUpdates,
            dayUpdatesByMonth,
            matchedOperatorsCount: matchedOps.size,
            updatedDaysCount,
            updatedPausasCount
          }
        });
        return;
      }

      setImportError('Formato não suportado. Selecione um arquivo .json, .xlsx ou .csv exportado pelo sistema.');
    } catch (err) {
      console.error('Erro ao ler arquivo exportado:', err);
      setImportError('Não foi possível ler o arquivo selecionado. Verifique se o arquivo não está corrompido.');
    } finally {
      setIsParsingFile(false);
    }
  };

  const handleConfirmApplyImport = () => {
    if (!parsedPreview) return;

    if (parsedPreview.kind === 'full-v2' && onRestoreFullBackup) {
      onRestoreFullBackup(parsedPreview.payload);
      onClose();
      return;
    }

    if (parsedPreview.kind === 'supervisor-v2' && onRestoreSupervisorBackup) {
      onRestoreSupervisorBackup(parsedPreview.payload);
      onClose();
      return;
    }

    if (parsedPreview.kind === 'legacy-v1' && onImportData) {
      onImportData(
        parsedPreview.operators,
        parsedPreview.monthlyData,
        parsedPreview.operatorHistory,
        parsedPreview.transferRequests
      );
      onClose();
      return;
    }

    if (parsedPreview.kind === 'sheet' && onImportSheetUpdates) {
      onImportSheetUpdates(parsedPreview.sheetResult);
      onClose();
    }
  };

  const totalMonthsStored = Object.keys(fullMonthlyDataMap).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-backdrop-in">
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden animate-scale-in">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-[#006772] dark:text-[#2dd4bf]" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Exportar e Carregar Dados WFM
              </h3>
              <p className="text-xs text-slate-500">
                Exporte relatórios ou carregue seus dados salvos anteriormente para manter suas atualizações.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Tabs */}
        <div className="px-6 pt-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveModalTab('export')}
            className={`px-4 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeModalTab === 'export'
                ? 'border-[#006772] dark:border-[#2dd4bf] text-[#006772] dark:text-[#2dd4bf]'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar Dados</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveModalTab('import')}
            className={`px-4 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeModalTab === 'import'
                ? 'border-[#006772] dark:border-[#2dd4bf] text-[#006772] dark:text-[#2dd4bf]'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Carregar Dados Exportados</span>
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto">
          {activeModalTab === 'export' ? (
            <div className="space-y-4">
              {/* Filtro por Supervisor para Extração */}
              <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-[#006772] dark:text-[#2dd4bf] shrink-0" />
                  <div>
                    <label
                      htmlFor="export-supervisor-filter"
                      className="text-xs font-bold text-slate-900 dark:text-slate-100 block"
                    >
                      Filtrar Extração por Supervisor
                    </label>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {exportOperators.length} colaborador(es) · {scopedCounts.historyCount} medida(s)/histórico · {scopedCounts.followUpsCount} acomp. atrasos
                    </span>
                  </div>
                </div>
                <select
                  id="export-supervisor-filter"
                  value={selectedExportSupervisor}
                  onChange={(e) => setSelectedExportSupervisor(e.target.value)}
                  className="h-9 px-3 text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-[#006772]/30 cursor-pointer sm:min-w-[260px]"
                >
                  <option value="todos">
                    Todos os Supervisores — Operação Completa ({operators.length})
                  </option>
                  {availableSupervisors.map(sup => (
                    <option key={sup} value={sup}>
                      Sup: {sup} ({supervisorCounts[sup.toLowerCase().trim()] || 0})
                    </option>
                  ))}
                </select>
              </div>

              {/* Card 0: Relatório Gerencial XLSX Completo */}
              <div className="bg-teal-50/60 dark:bg-teal-950/30 p-4 rounded-xl border border-teal-200 dark:border-teal-800/70 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Relatório Completo XLSX · {selectedExportSupervisor === 'todos' ? (operation?.nome || 'Operação') : `Sup: ${selectedExportSupervisor}`} ({periodSummaryLabel || monthLabel})
                    </h4>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                      Extração integral em abas: Resumo, Colaboradores, Base Matriz, Apontamentos Detalhados (com Motivo/Obs.), Pausas NR-17, Medidas Aplicadas, Acomp. Atrasos e Transferências.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowStylePicker((prev) => !prev)}
                      className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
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
                      <span>Estilo</span>
                      {showStylePicker ? (
                        <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const resolvedOp: Operation = operation || {
                          id: 'caern',
                          nome: 'Operação JSD',
                          cliente: 'JSD Telecom',
                          logoUrl: '/assets/aistudio/image_def6497f.png',
                          metaAbs: 0.03,
                          jornadaPadraoMin: 370,
                          supervisores: []
                        };
                        void exportOperationExcelReport({
                          operation: resolvedOp,
                          operators,
                          monthlyData,
                          selectedMonthKey,
                          periodSummaryLabel,
                          periodSlots: selectedPeriod ? displayedSlots : undefined,
                          styleConfig: excelStyle,
                          supervisorFilter: selectedExportSupervisor !== 'todos' ? selectedExportSupervisor : undefined,
                          operatorHistory,
                          delayFollowUps,
                          transferRequests
                        });
                      }}
                      className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#005059] hover:bg-[#003e45] rounded-lg transition-colors shadow-2xs cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-[#f0ad35]" />
                      <span>Baixar XLSX Completo</span>
                    </button>
                  </div>
                </div>

                {showStylePicker && (
                  <div className="pt-3 border-t border-teal-200/70 dark:border-teal-800/60 animate-fade-in">
                    <ExcelStyleConfigPanel
                      value={excelStyle}
                      onChange={handleExcelStyleChange}
                      compact
                    />
                  </div>
                )}
              </div>

              {/* Card 1: OPERADORES */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Aba 1: OPERADORES ({exportOperators.length} Colaboradores · {monthLabel})
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Nome, Supervisor, Horários, Minutos Perdidos, Escalados e ABS Mensal.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopyToClipboard(generateOperadoresCsv(), 'operadores')}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    {copiedType === 'operadores' ? <Check className="w-3.5 h-3.5 text-[#006772]" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
                    <span>{copiedType === 'operadores' ? 'Copiado!' : 'Copiar p/ Sheets'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadCsv(generateOperadoresCsv(), `OPERADORES_ABS_WFM${supSlug}_${selectedMonthKey}.csv`)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#006772] hover:bg-[#005059] rounded-lg transition-colors shadow-2xs cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>CSV</span>
                  </button>
                </div>
              </div>

              {/* Card 2: BASE_APONTAMENTOS */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Aba 3: BASE_APONTAMENTOS & MOTIVOS (Matriz {displayedSlots.length} Dias · {periodSummaryLabel || monthLabel})
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Histórico diário com status, atrasos/abonos e Motivo/Obs. dos {exportOperators.length} colaboradores ({isCrossMonth ? `${displayedSlots[0]?.shortLabel} a ${displayedSlots[displayedSlots.length - 1]?.shortLabel}` : `D1 a D${displayedSlots.length}`}).
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopyToClipboard(generateBaseApontamentosCsv(), 'base')}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    {copiedType === 'base' ? <Check className="w-3.5 h-3.5 text-[#006772]" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
                    <span>{copiedType === 'base' ? 'Copiado!' : 'Copiar p/ Sheets'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadCsv(generateBaseApontamentosCsv(), `BASE_APONTAMENTOS_WFM${supSlug}_${selectedMonthKey}.csv`)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#006772] hover:bg-[#005059] rounded-lg transition-colors shadow-2xs cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>CSV</span>
                  </button>
                </div>
              </div>

              {/* Card 3: Medidas Aplicadas, Acompanhamentos & Alterações */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-1.5">
                    <ClipboardList className="w-4 h-4 text-[#006772] dark:text-[#2dd4bf]" />
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Medidas Aplicadas, Acompanhamentos & Alterações ({exportOperators.length} Colab.)
                    </h4>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Feedbacks, advertências, suspensões, mudanças de horário, transferências, acomp. de atrasos e apontamentos alterados.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopyToClipboard(generateMedidasAlteracoesCsv(), 'medidas')}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    {copiedType === 'medidas' ? <Check className="w-3.5 h-3.5 text-[#006772]" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
                    <span>{copiedType === 'medidas' ? 'Copiado!' : 'Copiar p/ Sheets'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadCsv(generateMedidasAlteracoesCsv(), `MEDIDAS_E_ALTERACOES_WFM${supSlug}_${selectedMonthKey}.csv`)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#006772] hover:bg-[#005059] rounded-lg transition-colors shadow-2xs cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>CSV</span>
                  </button>
                </div>
              </div>

              {/* Card 4: Backup Completo / Supervisor JSON */}
              <div className="bg-amber-50/60 dark:bg-amber-950/20 p-4 rounded-xl border border-amber-200 dark:border-amber-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-1.5">
                    <FileJson className="w-4 h-4 text-[#d89627]" />
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Backup do Sistema para Restauração (JSON)
                    </h4>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    Salva 100% dos dados com anexos ({fullOperationsList.length} operação(ões), {fullOperatorsList.length} colaboradores, {totalMonthsStored} competência(s), medidas e documentos) para recarregar sem perdas.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                  {selectedExportSupervisor !== 'todos' && (
                    <button
                      type="button"
                      onClick={handleDownloadSupervisorJsonBackup}
                      className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#92400E] dark:text-amber-200 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 hover:bg-amber-100/70 dark:hover:bg-amber-950/60 rounded-lg transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>JSON do Supervisor</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleDownloadJsonBackup}
                    className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#d89627] hover:bg-[#b87b18] rounded-lg transition-colors shadow-2xs cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Baixar JSON Completo</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleFileSelected(file);
                }}
                className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
                  isDragging
                    ? 'border-[#006772] bg-teal-50/70 dark:bg-teal-950/30'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.xlsx,.xls,.csv"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleFileSelected(file);
                    e.target.value = '';
                  }}
                  className="hidden"
                />

                <div className="w-11 h-11 rounded-xl bg-[#006772]/10 dark:bg-[#2dd4bf]/10 text-[#006772] dark:text-[#2dd4bf] flex items-center justify-center mx-auto mb-3">
                  {isParsingFile ? (
                    <RefreshCw className="w-5 h-5 animate-spin" />
                  ) : (
                    <Upload className="w-5 h-5" />
                  )}
                </div>

                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Selecione ou arraste seu arquivo exportado
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                  Aceita <strong>Backup Completo (.json)</strong> para restauração integral de todas as operações e meses, ou planilhas <strong>(.xlsx / .csv)</strong> exportadas por este sistema.
                </p>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#006772] hover:bg-[#005059] rounded-lg transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Escolher Arquivo Exportado</span>
                </button>
              </div>

              {/* Error banner */}
              {importError && (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{importError}</span>
                </div>
              )}

              {/* Preview summary card */}
              {parsedPreview && (
                <div className="p-4 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 space-y-3 animate-fade-in">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-5 h-5 text-[#006772] dark:text-[#2dd4bf] shrink-0 mt-0.5" />
                      <div>
                        <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          Arquivo pronto para carregamento
                        </h4>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          {parsedPreview.fileName}
                        </p>
                      </div>
                    </div>
                    <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-teal-200 dark:border-teal-700 text-[#006772] dark:text-[#2dd4bf]">
                      {parsedPreview.kind === 'full-v2'
                        ? 'Backup Completo JSON'
                        : parsedPreview.kind === 'supervisor-v2'
                        ? `Backup Supervisor · ${parsedPreview.supervisorName}`
                        : parsedPreview.kind === 'legacy-v1'
                        ? 'Backup JSON'
                        : `Planilha ${parsedPreview.sourceFormat}`}
                    </span>
                  </div>

                  {parsedPreview.kind === 'full-v2' && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-teal-100 dark:border-teal-900">
                        <span className="text-slate-500 block">Operações</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {parsedPreview.operationsCount}
                        </span>
                      </div>
                      <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-teal-100 dark:border-teal-900">
                        <span className="text-slate-500 block">Colaboradores</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {parsedPreview.operatorsCount}
                        </span>
                      </div>
                      <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-teal-100 dark:border-teal-900">
                        <span className="text-slate-500 block">Meses Salvos</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {parsedPreview.monthsCount}
                        </span>
                      </div>
                      <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-teal-100 dark:border-teal-900">
                        <span className="text-slate-500 block">Históricos / Acomp.</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {parsedPreview.historyEventsCount + parsedPreview.transfersCount + parsedPreview.delayFollowUpsCount}
                        </span>
                      </div>
                    </div>
                  )}

                  {parsedPreview.kind === 'supervisor-v2' && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-teal-100 dark:border-teal-900">
                        <span className="text-slate-500 block">Operação</span>
                        <span className="font-bold text-slate-900 dark:text-slate-100 truncate block">
                          {parsedPreview.operationName}
                        </span>
                      </div>
                      <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-teal-100 dark:border-teal-900">
                        <span className="text-slate-500 block">Colaboradores</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {parsedPreview.operatorsCount}
                        </span>
                      </div>
                      <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-teal-100 dark:border-teal-900">
                        <span className="text-slate-500 block">Meses Salvos</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {parsedPreview.monthsCount}
                        </span>
                      </div>
                      <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-teal-100 dark:border-teal-900">
                        <span className="text-slate-500 block">Medidas / Acomp.</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {parsedPreview.historyEventsCount + parsedPreview.transfersCount + parsedPreview.delayFollowUpsCount}
                        </span>
                      </div>
                    </div>
                  )}

                  {parsedPreview.kind === 'legacy-v1' && (
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-teal-100 dark:border-teal-900">
                        <span className="text-slate-500 block">Colaboradores</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {parsedPreview.operatorsCount}
                        </span>
                      </div>
                      <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-teal-100 dark:border-teal-900">
                        <span className="text-slate-500 block">Competência Alvo</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {selectedMonthKey}
                        </span>
                      </div>
                      <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-teal-100 dark:border-teal-900">
                        <span className="text-slate-500 block">Históricos / Transf.</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {parsedPreview.historyEventsCount + parsedPreview.transfersCount}
                        </span>
                      </div>
                    </div>
                  )}

                  {parsedPreview.kind === 'sheet' && (
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-teal-100 dark:border-teal-900">
                        <span className="text-slate-500 block">Colab. Identificados</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {parsedPreview.matchedOperatorsCount}
                        </span>
                      </div>
                      <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-teal-100 dark:border-teal-900">
                        <span className="text-slate-500 block">Dias Atualizados</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {parsedPreview.updatedDaysCount}
                        </span>
                      </div>
                      <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-teal-100 dark:border-teal-900">
                        <span className="text-slate-500 block">Pausas NR-17</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {parsedPreview.updatedPausasCount}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setParsedPreview(null)}
                      className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmApplyImport}
                      className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#006772] hover:bg-[#005059] rounded-lg shadow-2xs cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Carregar e Aplicar Dados</span>
                    </button>
                  </div>
                </div>
              )}

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Dica: Sempre que for atualizar ou trocar de navegador/computador, gere antes um <strong>Backup Completo (JSON)</strong> na aba <strong>Exportar Dados</strong>. Ao carregá-lo aqui, suas alterações de ABS, pausas, transferências e operações voltam exatamente como estavam.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
