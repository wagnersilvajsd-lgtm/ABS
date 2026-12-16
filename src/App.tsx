import React, { useState, useEffect, useMemo } from 'react';
import {
  Operator,
  OperatorMonthlyData,
  DayRecord,
  StatusType,
  Operation,
  OperatorHistoryEvent,
  TransferRequest,
  PeriodFilterSelection,
  OperatorPausasSchedule,
  DelayFollowUpRecord,
  DelayJustificationStatus
} from './types/abs';
import {
  loadStoredOperations,
  saveStoredOperations,
  loadStoredSelectedOperationId,
  saveStoredSelectedOperationId,
  loadStoredSelectedMonthKey,
  saveStoredSelectedMonthKey,
  loadStoredOperators,
  saveStoredOperators,
  loadStoredMonthlyDataByMonth,
  saveStoredMonthlyDataByMonth,
  loadStoredSelectedOperatorId,
  saveStoredSelectedOperatorId,
  loadStoredOperatorHistory,
  saveStoredOperatorHistory,
  loadStoredTransfers,
  saveStoredTransfers,
  loadStoredActiveSupervisorView,
  saveStoredActiveSupervisorView,
  loadStoredDelayFollowUps,
  saveStoredDelayFollowUps,
  markAllMigrationsComplete,
  resetToDefaults
} from './utils/storage';
import {
  expandPeriodSlots,
  generateMonthDays,
  generateMonthDatasetForOperators,
  normalizeOperatorMonthlyDays,
  parseMonthKey,
  WeekendFolgaMode
} from './utils/calendar';
import { calculateOperationSummary, getOperationMetaForMonth } from './utils/calculations';
import { Navbar } from './components/Navbar';
import { HomeOperationsPortal } from './components/HomeOperationsPortal';
import { OperacoesView } from './components/OperacoesView';
import { AbsOperatorView } from './components/AbsOperatorView';
import { OperatorsListView } from './components/OperatorsListView';
import { BaseApontamentosView } from './components/BaseApontamentosView';
import { PausasView } from './components/PausasView';
import { DelayFollowUpView } from './components/DelayFollowUpView';
import { WfmDashboardView } from './components/WfmDashboardView';
import {
  ExportImportModal,
  FullBackupPayload,
  SupervisorBackupPayload,
  SheetImportResult
} from './components/ExportImportModal';
import { OfflineIndicator } from './components/PWAInstallButton';
import { AddOperatorModal } from './components/AddOperatorModal';
import { OperatorProfileModal } from './components/OperatorProfileModal';
import { TransferOperatorModal } from './components/TransferOperatorModal';
import { TransferInboxModal } from './components/TransferInboxModal';
import { ConfirmDeleteModal } from './components/ConfirmDeleteModal';
import { EditOperatorModal } from './components/EditOperatorModal';
import { EditSupervisorModal } from './components/EditSupervisorModal';
import { BulkImportOperatorsModal } from './components/BulkImportOperatorsModal';
import {
  PontomaisImportModal,
  PontomaisApplyOperatorPatch,
  PontomaisNewOperatorSpec,
  PontomaisSupervisorUpdate
} from './components/PontomaisImportModal';
import { buildMergedDayRecord } from './utils/pontomaisPdf';
import { formatPeriodSummary } from './components/PeriodCalendarPopover';
import { BellRing, CheckCircle2, X, RotateCcw, CalendarRange, Eraser } from 'lucide-react';

export default function App() {
  // Theme state
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return (
        localStorage.getItem('abs_theme_dark') === 'true' ||
        window.matchMedia('(prefers-color-scheme: dark)').matches
      );
    }
    return false;
  });

  // Sync dark class on root html
  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('abs_theme_dark', 'true');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('abs_theme_dark', 'false');
    }
  }, [isDark]);

  // Landing portal vs entered operation workspace
  const [hasEnteredOperation, setHasEnteredOperation] = useState(false);

  // Active navigation tab (including Operações JSD Telecom)
  const [activeTab, setActiveTab] = useState<
    | 'operacoes'
    | 'abs-operador'
    | 'operadores'
    | 'base-apontamentos'
    | 'pausas'
    | 'acompanhamento-atrasos'
    | 'painel-wfm'
  >('operacoes');

  // Operations state
  const [operations, setOperations] = useState<Operation[]>(() => loadStoredOperations());
  const [selectedOperationId, setSelectedOperationId] = useState<string>(() =>
    loadStoredSelectedOperationId()
  );

  // Active Month/Year Key (2025-01 through 2030-12) and optional Period Filter (single or cross-month)
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(() =>
    loadStoredSelectedMonthKey()
  );
  const [selectedPeriod, setSelectedPeriod] = useState<PeriodFilterSelection | null>(null);
  const [periodOpenTrigger, setPeriodOpenTrigger] = useState(0);

  // Core application data (Operators & multi-month records up to 2030)
  const [operators, setOperators] = useState<Operator[]>(() => loadStoredOperators());
  const [monthlyDataByMonth, setMonthlyDataByMonth] = useState<
    Record<string, Record<string, OperatorMonthlyData>>
  >(() => loadStoredMonthlyDataByMonth(operators));
  const [selectedOperatorId, setSelectedOperatorId] = useState<string>(() =>
    loadStoredSelectedOperatorId()
  );

  // Operator Profile History & Supervisor Transfers
  const [operatorHistory, setOperatorHistory] = useState<Record<string, OperatorHistoryEvent[]>>(
    () => loadStoredOperatorHistory()
  );
  const [transferRequests, setTransferRequests] = useState<TransferRequest[]>(() =>
    loadStoredTransfers()
  );
  const [activeSupervisorView, setActiveSupervisorView] = useState<string>(() =>
    loadStoredActiveSupervisorView()
  );
  const [delayFollowUps, setDelayFollowUps] = useState<DelayFollowUpRecord[]>(() =>
    loadStoredDelayFollowUps()
  );

  // Modal & Toast states
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportModalTab, setExportModalTab] = useState<'export' | 'import'>('export');
  const [isAddOperatorModalOpen, setIsAddOperatorModalOpen] = useState(false);
  const [isBulkImportModalOpen, setIsBulkImportModalOpen] = useState(false);
  const [isMatrixWide, setIsMatrixWide] = useState(false);
  const [profileOperatorId, setProfileOperatorId] = useState<string | null>(null);
  const [transferOperator, setTransferOperator] = useState<Operator | null>(null);
  const [deleteOperator, setDeleteOperator] = useState<Operator | null>(null);
  const [editOperator, setEditOperator] = useState<Operator | null>(null);
  const [editSupervisorTarget, setEditSupervisorTarget] = useState<{
    name: string;
    linkedCount: number;
  } | null>(null);
  const [isTransferInboxOpen, setIsTransferInboxOpen] = useState(false);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [isClearMonthAbsConfirmOpen, setIsClearMonthAbsConfirmOpen] = useState(false);
  const [isPontomaisModalOpen, setIsPontomaisModalOpen] = useState(false);
  const [pontomaisTargetSup, setPontomaisTargetSup] = useState<string | undefined>(undefined);
  const [actionToast, setActionToast] = useState<{
    message: string;
    targetSupervisor?: string;
  } | null>(null);

  const openPontomaisModal = (supervisor?: string) => {
    setPontomaisTargetSup(supervisor);
    setIsPontomaisModalOpen(true);
  };

  const showActionToast = (message: string, targetSupervisor?: string) => {
    setActionToast({ message, targetSupervisor });
  };

  useEffect(() => {
    if (!actionToast) return;
    const timer = setTimeout(() => setActionToast(null), 7000);
    return () => clearTimeout(timer);
  }, [actionToast]);

  // Derived monthlyData for the currently selected month, guaranteed normalized to exact daysInMonth (28/29/30/31)
  const monthlyData = useMemo(() => {
    const { year, month } = parseMonthKey(selectedMonthKey);
    const rawMonth = monthlyDataByMonth[selectedMonthKey] || {};
    const resolved: Record<string, OperatorMonthlyData> = {};

    operators.forEach((op, idx) => {
      resolved[op.id] = normalizeOperatorMonthlyDays(rawMonth[op.id], op.id, year, month, idx);
    });

    return resolved;
  }, [monthlyDataByMonth, selectedMonthKey, operators]);

  // Expanded date slots for active single-month or cross-month period
  const periodSlots = useMemo(
    () => expandPeriodSlots(selectedMonthKey, selectedPeriod),
    [selectedMonthKey, selectedPeriod]
  );

  // Period-filtered view of monthlyData (preserves full monthlyDataByMonth in storage)
  const filteredMonthlyData = useMemo(() => {
    if (!selectedPeriod) {
      return monthlyData;
    }

    if (selectedPeriod.mode === 'single-month') {
      const daysList = selectedPeriod.days || [];
      if (daysList.length === 0) return monthlyData;
      const daySet = new Set(daysList);
      const resolved: Record<string, OperatorMonthlyData> = {};
      Object.keys(monthlyData).forEach(opId => {
        const full = monthlyData[opId];
        resolved[opId] = {
          operatorId: opId,
          dias: full.dias
            .filter(d => daySet.has(d.dia))
            .map(d => ({ ...d, sourceMonthKey: selectedMonthKey }))
        };
      });
      return resolved;
    }

    // Cross-month merge mode
    if (periodSlots.length === 0) {
      return monthlyData;
    }

    const distinctMonths = Array.from(new Set(periodSlots.map(s => s.monthKey)));
    const monthLookup: Record<string, Record<string, Map<number, DayRecord>>> = {};

    distinctMonths.forEach(mKey => {
      const { year, month } = parseMonthKey(mKey);
      const rawMonth = monthlyDataByMonth[mKey] || {};
      monthLookup[mKey] = {};
      operators.forEach((op, idx) => {
        const normalized = normalizeOperatorMonthlyDays(rawMonth[op.id], op.id, year, month, idx);
        const byDia = new Map<number, DayRecord>();
        normalized.dias.forEach(rec => byDia.set(rec.dia, rec));
        monthLookup[mKey][op.id] = byDia;
      });
    });

    const resolved: Record<string, OperatorMonthlyData> = {};
    operators.forEach(op => {
      const mergedDias: DayRecord[] = periodSlots.map(slot => {
        const rec = monthLookup[slot.monthKey]?.[op.id]?.get(slot.dia);
        return {
          dia: slot.dia,
          status: rec ? rec.status : ('dia ok' as StatusType),
          atraso: rec ? rec.atraso : 0,
          abonoMin: rec?.abonoMin,
          sourceMonthKey: slot.monthKey,
          ...(rec?.pausas ? { pausas: rec.pausas } : {}),
          ...(rec?.motivoObservacao ? { motivoObservacao: rec.motivoObservacao } : {})
        };
      });
      resolved[op.id] = {
        operatorId: op.id,
        dias: mergedDias
      };
    });

    return resolved;
  }, [selectedPeriod, monthlyData, periodSlots, monthlyDataByMonth, operators, selectedMonthKey]);

  // Switch active Month/Year and lazily persist initial calendar dataset if first visit to that month
  const handleSelectMonthKey = (newMonthKey: string) => {
    setSelectedMonthKey(newMonthKey);
    setSelectedPeriod(null);
    saveStoredSelectedMonthKey(newMonthKey);

    if (!monthlyDataByMonth[newMonthKey]) {
      const { year, month } = parseMonthKey(newMonthKey);
      const generated = generateMonthDatasetForOperators(operators, year, month, false);
      setMonthlyDataByMonth(prev => {
        const updated = {
          ...prev,
          [newMonthKey]: generated
        };
        saveStoredMonthlyDataByMonth(updated);
        return updated;
      });
    }
  };

  // Active operation entity
  const activeOperation = useMemo(() => {
    return operations.find(o => o.id === selectedOperationId) || operations[0];
  }, [operations, selectedOperationId]);

  // Operators scoped to the currently selected operation
  const activeOperationOperators = useMemo(() => {
    const activeId = activeOperation?.id || 'caern';
    return operators.filter(op => (op.operacaoId || 'caern') === activeId);
  }, [operators, activeOperation]);

  // Dynamic unique supervisors list for the active operation
  const currentSupervisors = useMemo(() => {
    const set = new Set<string>();
    if (activeOperation?.supervisores) {
      activeOperation.supervisores.forEach(s => set.add(s));
    }
    activeOperationOperators.forEach(op => {
      if (op.supervisor) set.add(op.supervisor);
    });
    return Array.from(set);
  }, [activeOperation, activeOperationOperators]);

  // History event counts per operator
  const operatorHistoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    Object.keys(operatorHistory).forEach(opId => {
      counts[opId] = (operatorHistory[opId] || []).length;
    });
    return counts;
  }, [operatorHistory]);

  // Pending transfers filtered by active supervisor view (or all pending if gestor)
  const visiblePendingTransfers = useMemo(() => {
    const pending = transferRequests.filter(t => t.status === 'pendente');
    if (activeSupervisorView === 'gestor') {
      return pending;
    }
    return pending.filter(
      t => t.toSupervisor.toLowerCase().trim() === activeSupervisorView.toLowerCase().trim()
    );
  }, [transferRequests, activeSupervisorView]);

  // Auto-open informative pop-up when the receiving supervisor enters their session view
  useEffect(() => {
    if (activeSupervisorView !== 'gestor') {
      const incoming = transferRequests.filter(
        t =>
          t.status === 'pendente' &&
          t.toSupervisor.toLowerCase().trim() === activeSupervisorView.toLowerCase().trim()
      );
      if (incoming.length > 0) {
        setIsTransferInboxOpen(true);
      }
    }
  }, [activeSupervisorView, transferRequests]);

  const handleChangeSupervisorView = (sup: string) => {
    setActiveSupervisorView(sup);
    saveStoredActiveSupervisorView(sup);
    if (sup !== 'gestor') {
      const supLower = sup.toLowerCase().trim();
      const matchingOps = activeOperationOperators.filter(
        op => op.supervisor.toLowerCase().trim() === supLower
      );
      if (
        matchingOps.length > 0 &&
        !matchingOps.some(op => op.id === selectedOperatorId)
      ) {
        handleSelectOperator(matchingOps[0].id);
      }
    }
  };

  // Profile operator object
  const profileOperator = useMemo(() => {
    if (!profileOperatorId) return null;
    return operators.find(o => o.id === profileOperatorId) || null;
  }, [profileOperatorId, operators]);

  // Handler to add a new operator assigned to a supervisor
  const handleAddOperator = (newOperator: Operator, newMonthlyData: OperatorMonthlyData) => {
    const targetOpId = newOperator.operacaoId || activeOperation?.id || 'caern';
    const supName = newOperator.supervisor.trim().toUpperCase();

    if (supName) {
      setOperations(prev => {
        let changed = false;
        const updated = prev.map(op => {
          if (op.id !== targetOpId) return op;
          const list = op.supervisores ? [...op.supervisores] : [];
          if (!list.some(s => s.toLowerCase().trim() === supName.toLowerCase())) {
            list.push(supName);
            changed = true;
            return { ...op, supervisores: list };
          }
          return op;
        });
        if (changed) {
          saveStoredOperations(updated);
        }
        return changed ? updated : prev;
      });
    }

    setOperators(prev => {
      const updated = [...prev, newOperator];
      saveStoredOperators(updated);
      return updated;
    });
    setMonthlyDataByMonth(prev => {
      const monthMap = prev[selectedMonthKey] ? { ...prev[selectedMonthKey] } : { ...monthlyData };
      monthMap[newOperator.id] = newMonthlyData;
      const updated = {
        ...prev,
        [selectedMonthKey]: monthMap
      };
      saveStoredMonthlyDataByMonth(updated);
      return updated;
    });
    setSelectedOperatorId(newOperator.id);
    saveStoredSelectedOperatorId(newOperator.id);
  };

  // Handler to bulk-import multiple operators and automatically register new supervisors
  const handleBulkAddOperators = (
    newOperators: Operator[],
    newMonthlyDataMap: Record<string, OperatorMonthlyData>
  ) => {
    if (newOperators.length === 0) return;
    const targetOpId = newOperators[0].operacaoId || activeOperation?.id || 'caern';

    const importedSups = Array.from(
      new Set(
        newOperators
          .map(op => op.supervisor.trim().toUpperCase())
          .filter(Boolean)
      )
    );

    if (importedSups.length > 0) {
      setOperations(prev => {
        let changed = false;
        const updated = prev.map(op => {
          if (op.id !== targetOpId) return op;
          const list = op.supervisores ? [...op.supervisores] : [];
          importedSups.forEach(supName => {
            if (!list.some(s => s.toLowerCase().trim() === supName.toLowerCase())) {
              list.push(supName);
              changed = true;
            }
          });
          return changed ? { ...op, supervisores: list } : op;
        });
        if (changed) {
          saveStoredOperations(updated);
        }
        return changed ? updated : prev;
      });
    }

    setOperators(prev => {
      const updated = [...prev, ...newOperators];
      saveStoredOperators(updated);
      return updated;
    });

    setMonthlyDataByMonth(prev => {
      const monthMap = prev[selectedMonthKey] ? { ...prev[selectedMonthKey] } : { ...monthlyData };
      Object.assign(monthMap, newMonthlyDataMap);
      const updated = {
        ...prev,
        [selectedMonthKey]: monthMap
      };
      saveStoredMonthlyDataByMonth(updated);
      return updated;
    });

    if (!selectedOperatorId && newOperators[0]) {
      setSelectedOperatorId(newOperators[0].id);
      saveStoredSelectedOperatorId(newOperators[0].id);
    }

    showActionToast(
      `${newOperators.length} colaborador(es) importado(s) para ${activeOperation?.nome || 'a operação'}!`
    );
  };

  // Delete operator permanently (operators list, monthly data, history, pending transfers)
  const handleConfirmDeleteOperator = (operatorId: string) => {
    const deletedOp = operators.find(o => o.id === operatorId);

    const remainingOperators = operators.filter(o => o.id !== operatorId);
    setOperators(remainingOperators);
    saveStoredOperators(remainingOperators);

    setMonthlyDataByMonth(prev => {
      const next: Record<string, Record<string, OperatorMonthlyData>> = {};
      Object.keys(prev).forEach(mKey => {
        const monthClone = { ...prev[mKey] };
        delete monthClone[operatorId];
        next[mKey] = monthClone;
      });
      saveStoredMonthlyDataByMonth(next);
      return next;
    });

    setOperatorHistory(prev => {
      const next = { ...prev };
      delete next[operatorId];
      saveStoredOperatorHistory(next);
      return next;
    });

    setTransferRequests(prev => {
      const next = prev.filter(t => t.operatorId !== operatorId);
      saveStoredTransfers(next);
      return next;
    });

    setDelayFollowUps(prev => {
      const next = prev.filter(f => f.operatorId !== operatorId);
      saveStoredDelayFollowUps(next);
      return next;
    });

    if (profileOperatorId === operatorId) {
      setProfileOperatorId(null);
    }

    if (selectedOperatorId === operatorId) {
      const activeId = activeOperation?.id || 'caern';
      const fallback = remainingOperators.find(o => (o.operacaoId || 'caern') === activeId) || remainingOperators[0];
      const nextId = fallback?.id || '';
      setSelectedOperatorId(nextId);
      saveStoredSelectedOperatorId(nextId);
    }

    if (deletedOp) {
      showActionToast(`Operador ${deletedOp.nome} excluído da operação.`);
    }
  };

  // Edit operator name, contract schedule & scheduled breaks
  const handleSaveEditedOperator = (updated: {
    id: string;
    nome: string;
    entrada: string;
    saida: string;
    jornadaMin: number;
    pausas?: OperatorPausasSchedule;
  }) => {
    setOperators(prev => {
      const next = prev.map(op =>
        op.id === updated.id
          ? {
              ...op,
              nome: updated.nome,
              entrada: updated.entrada,
              saida: updated.saida,
              jornadaMin: updated.jornadaMin,
              ...(updated.pausas !== undefined ? { pausas: updated.pausas } : {})
            }
          : op
      );
      saveStoredOperators(next);
      return next;
    });

    setTransferRequests(prev => {
      const next = prev.map(t =>
        t.operatorId === updated.id ? { ...t, operatorName: updated.nome } : t
      );
      saveStoredTransfers(next);
      return next;
    });

    showActionToast(`Cadastro de ${updated.nome} atualizado com sucesso.`);
  };

  // Update scheduled NR-17 breaks (Descanso 1 10m, Lanche 20m, Descanso 2 10m) directly for an operator
  const handleUpdateOperatorPausas = (operatorId: string, pausas: OperatorPausasSchedule) => {
    setOperators(prev => {
      const next = prev.map(op =>
        op.id === operatorId
          ? {
              ...op,
              pausas
            }
          : op
      );
      saveStoredOperators(next);
      return next;
    });
  };

  // Rename supervisor across active operation, linked operators, pending transfers, and active view
  const handleRenameSupervisor = (oldName: string, newName: string) => {
    const oldLower = oldName.toLowerCase().trim();
    if (!newName.trim() || oldLower === newName.toLowerCase().trim()) return;

    const activeId = activeOperation?.id || 'caern';

    setOperations(prev => {
      const next = prev.map(op => {
        if (op.id !== activeId) return op;
        const currentList = op.supervisores || [];
        const updatedList = Array.from(
          new Set(
            currentList.map(s => (s.toLowerCase().trim() === oldLower ? newName : s))
          )
        );
        if (!updatedList.some(s => s.toLowerCase().trim() === newName.toLowerCase().trim())) {
          updatedList.push(newName);
        }
        return { ...op, supervisores: updatedList };
      });
      saveStoredOperations(next);
      return next;
    });

    setOperators(prev => {
      const next = prev.map(op => {
        if ((op.operacaoId || 'caern') === activeId && op.supervisor.toLowerCase().trim() === oldLower) {
          return { ...op, supervisor: newName };
        }
        return op;
      });
      saveStoredOperators(next);
      return next;
    });

    setTransferRequests(prev => {
      const next = prev.map(t => {
        if (t.operacaoId !== activeId) return t;
        return {
          ...t,
          fromSupervisor: t.fromSupervisor.toLowerCase().trim() === oldLower ? newName : t.fromSupervisor,
          toSupervisor: t.toSupervisor.toLowerCase().trim() === oldLower ? newName : t.toSupervisor
        };
      });
      saveStoredTransfers(next);
      return next;
    });

    setDelayFollowUps(prev => {
      const next = prev.map(f => {
        if (f.operacaoId === activeId && f.supervisor.toLowerCase().trim() === oldLower) {
          return { ...f, supervisor: newName };
        }
        return f;
      });
      saveStoredDelayFollowUps(next);
      return next;
    });

    if (activeSupervisorView.toLowerCase().trim() === oldLower) {
      setActiveSupervisorView(newName);
      saveStoredActiveSupervisorView(newName);
    }

    showActionToast(`Supervisor renomeado de ${oldName} para ${newName}.`);
  };

  // Pedagogical & History events handlers
  const handleAddHistoryEvent = (eventData: Omit<OperatorHistoryEvent, 'id'>) => {
    const newEvent: OperatorHistoryEvent = {
      ...eventData,
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    };
    setOperatorHistory(prev => {
      const list = prev[eventData.operatorId] ? [...prev[eventData.operatorId]] : [];
      list.unshift(newEvent);
      const next = {
        ...prev,
        [eventData.operatorId]: list
      };
      saveStoredOperatorHistory(next);
      return next;
    });
    showActionToast('Registro salvo no histórico do perfil do colaborador.');
  };

  const handleDeleteHistoryEvent = (operatorId: string, eventId: string) => {
    setOperatorHistory(prev => {
      const list = (prev[operatorId] || []).filter(ev => ev.id !== eventId);
      const next = {
        ...prev,
        [operatorId]: list
      };
      saveStoredOperatorHistory(next);
      return next;
    });
  };

  // Delay follow-up handlers (automatically synced with operator's tab & profile history)
  const handleAddDelayFollowUp = (
    payload: Omit<DelayFollowUpRecord, 'id' | 'createdAt' | 'updatedAt' | 'historyEventId'>
  ) => {
    const nowIso = new Date().toISOString();
    const followUpId = `fu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let historyEventId: string | undefined;

    if (payload.actionType !== 'acompanhamento') {
      historyEventId = `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const [y, m, d] = payload.occurrenceDate.split('-');
      const brDate = y && m && d ? `${d}/${m}/${y}` : payload.occurrenceDate;
      const descParts = [
        `Acompanhamento de atraso em ${brDate} (${payload.delayMinutes} min · ${payload.delayReason}).`
      ];
      if (payload.feedbackSummary?.trim()) {
        descParts.push(payload.feedbackSummary.trim());
      } else if (payload.supervisorNotes?.trim()) {
        descParts.push(payload.supervisorNotes.trim());
      }

      const newEvent: OperatorHistoryEvent = {
        id: historyEventId,
        operatorId: payload.operatorId,
        category: 'pedagogico',
        measureType: payload.actionType,
        reason: `Acompanhamento de Atraso (${payload.delayReason})`,
        description: descParts.join(' '),
        appliedBy: payload.supervisor,
        dateTime: nowIso,
        ...(payload.actionType === 'suspensao' && payload.suspensionDays
          ? { suspensionDays: payload.suspensionDays }
          : {}),
        ...(payload.attachments && payload.attachments.length > 0
          ? { attachments: payload.attachments }
          : {}),
        delayFollowUpId: followUpId
      };

      setOperatorHistory(prev => {
        const list = prev[payload.operatorId] ? [...prev[payload.operatorId]] : [];
        list.unshift(newEvent);
        const next = {
          ...prev,
          [payload.operatorId]: list
        };
        saveStoredOperatorHistory(next);
        return next;
      });
    }

    const newRecord: DelayFollowUpRecord = {
      ...payload,
      id: followUpId,
      historyEventId,
      createdAt: nowIso,
      updatedAt: nowIso
    };

    setDelayFollowUps(prev => {
      const next = [newRecord, ...prev];
      saveStoredDelayFollowUps(next);
      return next;
    });

    showActionToast(
      `Acompanhamento de ${payload.operatorName} salvo na aba do operador!`
    );
  };

  const handleUpdateDelayJustificationStatus = (
    id: string,
    justificationStatus: DelayJustificationStatus
  ) => {
    const nowIso = new Date().toISOString();
    setDelayFollowUps(prev => {
      const next = prev.map(rec =>
        rec.id === id ? { ...rec, justificationStatus, updatedAt: nowIso } : rec
      );
      saveStoredDelayFollowUps(next);
      return next;
    });
  };

  const handleDeleteDelayFollowUp = (id: string) => {
    const target = delayFollowUps.find(f => f.id === id);
    setDelayFollowUps(prev => {
      const next = prev.filter(f => f.id !== id);
      saveStoredDelayFollowUps(next);
      return next;
    });

    if (target?.historyEventId) {
      handleDeleteHistoryEvent(target.operatorId, target.historyEventId);
    }

    showActionToast('Registro de acompanhamento removido.');
  };

  // Transfer submission handler (supervisor -> supervisor with schedule & timestamp)
  const handleSubmitTransfer = (payload: {
    operator: Operator;
    toSupervisor: string;
    toEntrada: string;
    toSaida: string;
    toJornadaMin: number;
    reason: string;
  }) => {
    const { operator: op, toSupervisor, toEntrada, toSaida, toJornadaMin, reason } = payload;
    const nowIso = new Date().toISOString();

    const newTransfer: TransferRequest = {
      id: `transf-${Date.now()}`,
      operatorId: op.id,
      operatorName: op.nome,
      operacaoId: op.operacaoId || activeOperation?.id || 'caern',
      fromSupervisor: op.supervisor,
      toSupervisor,
      fromEntrada: op.entrada,
      fromSaida: op.saida,
      fromJornadaMin: op.jornadaMin,
      toEntrada,
      toSaida,
      toJornadaMin,
      requestedAt: nowIso,
      requestedBy: activeSupervisorView === 'gestor' ? op.supervisor : activeSupervisorView,
      reason,
      status: 'pendente'
    };

    setTransferRequests(prev => {
      const next = [newTransfer, ...prev];
      saveStoredTransfers(next);
      return next;
    });

    // Log request in operator's profile history
    handleAddHistoryEvent({
      operatorId: op.id,
      category: 'transferencia',
      reason: 'Solicitação de Transferência entre Supervisores',
      description: `Transferência solicitada de ${op.supervisor} para ${toSupervisor}. Motivo: ${reason}`,
      appliedBy: activeSupervisorView === 'gestor' ? op.supervisor : activeSupervisorView,
      dateTime: nowIso,
      fromSupervisor: op.supervisor,
      toSupervisor,
      fromSchedule: `${op.entrada} - ${op.saida}`,
      toSchedule: `${toEntrada} - ${toSaida}`,
      transferStatus: 'pendente'
    });

    showActionToast(
      `Transferência de ${op.nome} enviada para ${toSupervisor}!`,
      toSupervisor
    );
  };

  // Accept incoming transfer
  const handleAcceptTransfer = (transferId: string, responseNote: string) => {
    const req = transferRequests.find(t => t.id === transferId);
    if (!req) return;

    const nowIso = new Date().toISOString();

    // Update transfer status
    setTransferRequests(prev => {
      const next = prev.map(t =>
        t.id === transferId
          ? {
              ...t,
              status: 'aceita' as const,
              respondedAt: nowIso,
              responseNote
            }
          : t
      );
      saveStoredTransfers(next);
      return next;
    });

    // Update operator supervisor & schedule
    setOperators(prev => {
      const next = prev.map(op =>
        op.id === req.operatorId
          ? {
              ...op,
              supervisor: req.toSupervisor,
              entrada: req.toEntrada,
              saida: req.toSaida,
              jornadaMin: req.toJornadaMin
            }
          : op
      );
      saveStoredOperators(next);
      return next;
    });

    // Ensure destination supervisor is registered in the operation's supervisors list
    setOperations(prev => {
      const next = prev.map(o => {
        if (o.id === req.operacaoId) {
          const sups = o.supervisores ? [...o.supervisores] : [];
          if (!sups.some(s => s.toLowerCase() === req.toSupervisor.toLowerCase())) {
            sups.push(req.toSupervisor);
          }
          return { ...o, supervisores: sups };
        }
        return o;
      });
      saveStoredOperations(next);
      return next;
    });

    // Record acceptance in operator history
    handleAddHistoryEvent({
      operatorId: req.operatorId,
      category: 'transferencia',
      reason: 'Transferência Aceita pelo Supervisor Destino',
      description: `Transferência aceita por ${req.toSupervisor}.${responseNote ? ` Observação: ${responseNote}` : ''}`,
      appliedBy: req.toSupervisor,
      dateTime: nowIso,
      fromSupervisor: req.fromSupervisor,
      toSupervisor: req.toSupervisor,
      fromSchedule: `${req.fromEntrada} - ${req.fromSaida}`,
      toSchedule: `${req.toEntrada} - ${req.toSaida}`,
      transferStatus: 'aceita'
    });

    showActionToast(`Transferência de ${req.operatorName} aceita! Novo supervisor: ${req.toSupervisor}.`);
  };

  // Reject incoming transfer
  const handleRejectTransfer = (transferId: string, responseNote: string) => {
    const req = transferRequests.find(t => t.id === transferId);
    if (!req) return;

    const nowIso = new Date().toISOString();

    setTransferRequests(prev => {
      const next = prev.map(t =>
        t.id === transferId
          ? {
              ...t,
              status: 'recusada' as const,
              respondedAt: nowIso,
              responseNote
            }
          : t
      );
      saveStoredTransfers(next);
      return next;
    });

    // Record rejection in operator history
    handleAddHistoryEvent({
      operatorId: req.operatorId,
      category: 'transferencia',
      reason: 'Transferência Recusada pelo Supervisor Destino',
      description: `Transferência para ${req.toSupervisor} foi recusada. Colaborador mantido com ${req.fromSupervisor}.${responseNote ? ` Motivo da recusa: ${responseNote}` : ''}`,
      appliedBy: req.toSupervisor,
      dateTime: nowIso,
      fromSupervisor: req.fromSupervisor,
      toSupervisor: req.toSupervisor,
      fromSchedule: `${req.fromEntrada} - ${req.fromSaida}`,
      toSchedule: `${req.toEntrada} - ${req.toSaida}`,
      transferStatus: 'recusada'
    });

    showActionToast(`Transferência de ${req.operatorName} foi recusada.`);
  };

  // Select an operator and persist choice
  const handleSelectOperator = (id: string) => {
    setSelectedOperatorId(id);
    saveStoredSelectedOperatorId(id);
  };

  // Jump from another tab directly to audit an operator
  const handleSelectOperatorForAudit = (id: string) => {
    handleSelectOperator(id);
    const targetOp = operators.find(op => op.id === id);
    if (
      targetOp &&
      activeSupervisorView !== 'gestor' &&
      targetOp.supervisor.toLowerCase().trim() !== activeSupervisorView.toLowerCase().trim()
    ) {
      setActiveSupervisorView(targetOp.supervisor);
      saveStoredActiveSupervisorView(targetOp.supervisor);
    }
    setActiveTab('abs-operador');
  };

  // Update days for an operator (routes edits cleanly to each record's sourceMonthKey when cross-month filter is active)
  const handleUpdateDays = (operatorId: string, dias: DayRecord[]) => {
    setMonthlyDataByMonth(prev => {
      const updatesByMonth = new Map<string, DayRecord[]>();
      dias.forEach(d => {
        const mKey = d.sourceMonthKey || selectedMonthKey;
        const cleanRecord: DayRecord = {
          dia: d.dia,
          status: d.status,
          atraso: d.atraso,
          ...(d.abonoMin !== undefined ? { abonoMin: d.abonoMin } : {}),
          ...(d.pausas ? { pausas: d.pausas } : {}),
          ...(d.motivoObservacao ? { motivoObservacao: d.motivoObservacao } : {})
        };
        const arr = updatesByMonth.get(mKey) || [];
        arr.push(cleanRecord);
        updatesByMonth.set(mKey, arr);
      });

      if (updatesByMonth.size === 0) return prev;

      const updated = { ...prev };
      updatesByMonth.forEach((monthUpdates, mKey) => {
        const { year, month } = parseMonthKey(mKey);
        const rawMonth = prev[mKey] ? { ...prev[mKey] } : {};
        const opIdx = operators.findIndex(o => o.id === operatorId);
        const normalizedExisting = normalizeOperatorMonthlyDays(
          rawMonth[operatorId],
          operatorId,
          year,
          month,
          opIdx >= 0 ? opIdx : 0
        );

        const existingFullDias = normalizedExisting.dias;
        const updatedByDia = new Map(monthUpdates.map(d => [d.dia, d]));
        const finalDias = existingFullDias.map(d => updatedByDia.get(d.dia) || d);

        rawMonth[operatorId] = {
          operatorId,
          dias: finalDias
        };
        updated[mKey] = rawMonth;
      });

      saveStoredMonthlyDataByMonth(updated);
      return updated;
    });
  };

  // Explicit save action
  const handleSaveCurrent = () => {
    const nextByMonth = {
      ...monthlyDataByMonth,
      [selectedMonthKey]: monthlyData
    };
    setMonthlyDataByMonth(nextByMonth);
    saveStoredMonthlyDataByMonth(nextByMonth);
    saveStoredOperators(operators);
  };

  // Reset current operator's visible month/period (clears absences and delays while preserving folgas)
  const handleResetOperatorMonth = (operatorId: string) => {
    const op = operators.find(o => o.id === operatorId);
    if (!op) return;

    const sourceData =
      (selectedPeriod ? filteredMonthlyData[operatorId] : monthlyData[operatorId]) || {
        operatorId,
        dias: []
      };
    const dias: DayRecord[] = sourceData.dias.map(d => ({
      ...d,
      status: d.status === 'folga' ? ('folga' as StatusType) : ('dia ok' as StatusType),
      atraso: 0,
      abonoMin: undefined,
      pausas: undefined,
      motivoObservacao: undefined
    }));

    handleUpdateDays(operatorId, dias);
  };

  // Clear all ABS deviations across all operators in the active operation for selectedMonthKey (preserving folga DSR schedules)
  const handleClearAllAbsForMonth = () => {
    const activeOpIds = new Set(activeOperationOperators.map(o => o.id));
    setMonthlyDataByMonth(prev => {
      const currentMonthMap = prev[selectedMonthKey] ? { ...prev[selectedMonthKey] } : { ...monthlyData };
      activeOperationOperators.forEach(op => {
        if (!activeOpIds.has(op.id)) return;
        const sourceDias = currentMonthMap[op.id]?.dias || monthlyData[op.id]?.dias || [];
        currentMonthMap[op.id] = {
          operatorId: op.id,
          dias: sourceDias.map(d => ({
            ...d,
            status: d.status === 'folga' ? ('folga' as StatusType) : ('dia ok' as StatusType),
            atraso: 0,
            abonoMin: undefined,
            motivoObservacao: undefined
          }))
        };
      });
      const updated = {
        ...prev,
        [selectedMonthKey]: currentMonthMap
      };
      saveStoredMonthlyDataByMonth(updated);
      return updated;
    });
    setIsClearMonthAbsConfirmOpen(false);
    setIsResetConfirmOpen(false);
    showActionToast(`Todos os apontamentos de ABS de ${selectedMonthKey} foram zerados (0.00%). Pronto para preenchimento!`);
  };

  // Reapply 6x1 weekend folga schedule using exact real calendar dates for selectedMonthKey
  const handleApply6x1Schedule = (operatorId: string, mode: WeekendFolgaMode = 'auto') => {
    const opIdx = operators.findIndex(o => o.id === operatorId);
    if (opIdx === -1) return;

    const { year, month } = parseMonthKey(selectedMonthKey);
    const existingByDia = new Map((monthlyData[operatorId]?.dias || []).map(d => [d.dia, d]));
    const dias = generateMonthDays(year, month, opIdx, mode).map(d => {
      const prev = existingByDia.get(d.dia);
      return {
        ...d,
        ...(prev?.pausas && d.status !== 'folga' ? { pausas: prev.pausas } : {}),
        ...(prev?.motivoObservacao ? { motivoObservacao: prev.motivoObservacao } : {})
      };
    });
    handleUpdateDays(operatorId, dias);
  };

  // Operation management handlers
  const handleSelectOperation = (id: string) => {
    setSelectedOperationId(id);
    saveStoredSelectedOperationId(id);
    const opList = operators.filter(op => (op.operacaoId || 'caern') === id);
    const targetOp = operations.find(o => o.id === id);
    let nextView = activeSupervisorView;
    if (activeSupervisorView !== 'gestor') {
      const viewLower = activeSupervisorView.toLowerCase().trim();
      const existsInTarget =
        opList.some(op => op.supervisor.toLowerCase().trim() === viewLower) ||
        (targetOp?.supervisores || []).some(s => s.toLowerCase().trim() === viewLower);
      if (!existsInTarget) {
        nextView = 'gestor';
        setActiveSupervisorView('gestor');
        saveStoredActiveSupervisorView('gestor');
      }
    }
    const matchingFirst =
      nextView !== 'gestor'
        ? opList.find(op => op.supervisor.toLowerCase().trim() === nextView.toLowerCase().trim())
        : opList[0];
    const nextOpId = (matchingFirst || opList[0])?.id || '';
    setSelectedOperatorId(nextOpId);
    saveStoredSelectedOperatorId(nextOpId);
  };

  // Enter operation from the initial selection page into its full workspace
  const handleEnterOperation = (id: string) => {
    handleSelectOperation(id);
    setActiveTab('operacoes');
    setHasEnteredOperation(true);
  };

  const handleAddOperation = (opData: Omit<Operation, 'id'>) => {
    const newOp: Operation = {
      ...opData,
      id: `op-${Date.now()}`
    };
    setOperations(prev => {
      const updated = [...prev, newOp];
      saveStoredOperations(updated);
      return updated;
    });
    setSelectedOperationId(newOp.id);
    saveStoredSelectedOperationId(newOp.id);
    setSelectedOperatorId('');
    saveStoredSelectedOperatorId('');
    if (!hasEnteredOperation) {
      setActiveTab('operacoes');
      setHasEnteredOperation(true);
    }
  };

  const handleUpdateOperation = (updatedOp: Operation) => {
    setOperations(prev => {
      const updated = prev.map(o => (o.id === updatedOp.id ? updatedOp : o));
      saveStoredOperations(updated);
      return updated;
    });
    showActionToast(`Operação ${updatedOp.nome} atualizada com sucesso.`);
  };

  const handleDeleteOperation = (operationId: string) => {
    if (operations.length <= 1) return;
    const targetOp = operations.find(o => o.id === operationId);
    const remainingOps = operations.filter(o => o.id !== operationId);

    setOperations(remainingOps);
    saveStoredOperations(remainingOps);

    // Collect operator IDs linked to deleted operation
    const removedOperatorIds = new Set(
      operators
        .filter(op => (op.operacaoId || 'caern') === operationId)
        .map(op => op.id)
    );

    const remainingOperators = operators.filter(op => !removedOperatorIds.has(op.id));
    setOperators(remainingOperators);
    saveStoredOperators(remainingOperators);

    if (removedOperatorIds.size > 0) {
      setMonthlyDataByMonth(prev => {
        const next: Record<string, Record<string, OperatorMonthlyData>> = {};
        Object.keys(prev).forEach(mKey => {
          const monthClone = { ...prev[mKey] };
          removedOperatorIds.forEach(opId => delete monthClone[opId]);
          next[mKey] = monthClone;
        });
        saveStoredMonthlyDataByMonth(next);
        return next;
      });

      setOperatorHistory(prev => {
        const next = { ...prev };
        removedOperatorIds.forEach(opId => delete next[opId]);
        saveStoredOperatorHistory(next);
        return next;
      });
    }

    setTransferRequests(prev => {
      const next = prev.filter(
        t => t.operacaoId !== operationId && !removedOperatorIds.has(t.operatorId)
      );
      saveStoredTransfers(next);
      return next;
    });

    setDelayFollowUps(prev => {
      const next = prev.filter(
        f => f.operacaoId !== operationId && !removedOperatorIds.has(f.operatorId)
      );
      saveStoredDelayFollowUps(next);
      return next;
    });

    const nextActiveOpId = remainingOps[0]?.id || '';
    setSelectedOperationId(nextActiveOpId);
    saveStoredSelectedOperationId(nextActiveOpId);

    const nextFirstOp = remainingOperators.find(
      op => (op.operacaoId || 'caern') === nextActiveOpId
    );
    const nextOpId = nextFirstOp?.id || '';
    setSelectedOperatorId(nextOpId);
    saveStoredSelectedOperatorId(nextOpId);

    if (profileOperatorId && removedOperatorIds.has(profileOperatorId)) {
      setProfileOperatorId(null);
    }

    if (targetOp) {
      showActionToast(`Operação ${targetOp.nome} excluída com sucesso.`);
    }
  };

  const handleAddSupervisorToOperation = (operationId: string, supervisorName: string) => {
    setOperations(prev => {
      const updated = prev.map(o => {
        if (o.id === operationId) {
          const list = o.supervisores ? [...o.supervisores] : [];
          if (!list.includes(supervisorName)) {
            list.push(supervisorName);
          }
          return { ...o, supervisores: list };
        }
        return o;
      });
      saveStoredOperations(updated);
      return updated;
    });
  };

  const handleAddOperatorToOperation = (opData: Omit<Operator, 'id'>) => {
    const newId = `op-${Date.now()}`;
    const newOperator: Operator = {
      ...opData,
      id: newId
    };
    const { year, month } = parseMonthKey(selectedMonthKey);
    const newDias = generateMonthDays(year, month, operators.length, 'auto');
    handleAddOperator(newOperator, { operatorId: newId, dias: newDias });
  };

  const openExportModal = (tab: 'export' | 'import' = 'export') => {
    setExportModalTab(tab);
    setIsExportModalOpen(true);
  };

  // Restore factory initial dataset
  const handleConfirmResetDefaults = () => {
    const reset = resetToDefaults();
    setOperations(reset.operations);
    setOperators(reset.operators);
    setSelectedMonthKey(reset.selectedMonthKey);
    setMonthlyDataByMonth(reset.monthlyDataByMonth);
    setOperatorHistory(reset.operatorHistory);
    setTransferRequests(reset.transfers);
    setDelayFollowUps([]);
    setActiveSupervisorView('gestor');
    setSelectedOperationId(reset.operations[0].id);
    setSelectedOperatorId(reset.operators[0].id);
    setIsResetConfirmOpen(false);
    showActionToast('Base restaurada para os dados padrão das operações.');
  };

  // Handle legacy single-month JSON import
  const handleImportData = (
    newOperators: Operator[],
    newMonthlyData: Record<string, OperatorMonthlyData>,
    importedHistory?: Record<string, OperatorHistoryEvent[]>,
    importedTransfers?: TransferRequest[]
  ) => {
    setOperators(newOperators);
    saveStoredOperators(newOperators);
    setMonthlyDataByMonth(prev => {
      const updated = {
        ...prev,
        [selectedMonthKey]: newMonthlyData
      };
      saveStoredMonthlyDataByMonth(updated);
      return updated;
    });
    if (importedHistory) {
      setOperatorHistory(importedHistory);
      saveStoredOperatorHistory(importedHistory);
    }
    if (importedTransfers) {
      setTransferRequests(importedTransfers);
      saveStoredTransfers(importedTransfers);
    }
    markAllMigrationsComplete();
    if (newOperators.length > 0) {
      setSelectedOperatorId(newOperators[0].id);
      saveStoredSelectedOperatorId(newOperators[0].id);
    }
    showActionToast(`Dados de ${newOperators.length} colaboradores carregados em ${selectedMonthKey}!`);
  };

  // Handle Full v2 System Backup JSON restore
  const handleRestoreFullBackup = (payload: FullBackupPayload) => {
    const restoredOps = payload.operations.length > 0 ? payload.operations : operations;
    const restoredOperators = payload.operators;
    const restoredMonthlyByMonth = payload.monthlyDataByMonth;
    const restoredHistory = payload.operatorHistory || {};
    const restoredTransfers = payload.transferRequests || [];
    const restoredFollowUps = payload.delayFollowUps || [];

    const nextOpId =
      payload.selectedOperationId && restoredOps.some(o => o.id === payload.selectedOperationId)
        ? payload.selectedOperationId
        : restoredOps[0]?.id || 'caern';

    const nextMonthKey = payload.selectedMonthKey || selectedMonthKey;
    const firstOp =
      restoredOperators.find(op => (op.operacaoId || 'caern') === nextOpId) || restoredOperators[0];

    setOperations(restoredOps);
    saveStoredOperations(restoredOps);

    setOperators(restoredOperators);
    saveStoredOperators(restoredOperators);

    setMonthlyDataByMonth(restoredMonthlyByMonth);
    saveStoredMonthlyDataByMonth(restoredMonthlyByMonth);

    setOperatorHistory(restoredHistory);
    saveStoredOperatorHistory(restoredHistory);

    setTransferRequests(restoredTransfers);
    saveStoredTransfers(restoredTransfers);

    setDelayFollowUps(restoredFollowUps);
    saveStoredDelayFollowUps(restoredFollowUps);

    setSelectedOperationId(nextOpId);
    saveStoredSelectedOperationId(nextOpId);

    setSelectedMonthKey(nextMonthKey);
    saveStoredSelectedMonthKey(nextMonthKey);
    setSelectedPeriod(null);

    if (firstOp) {
      setSelectedOperatorId(firstOp.id);
      saveStoredSelectedOperatorId(firstOp.id);
    }

    markAllMigrationsComplete();
    showActionToast(
      `Backup completo carregado! ${restoredOps.length} operação(ões) e ${restoredOperators.length} colaboradores restaurados.`
    );
  };

  // Handle Supervisor Scoped JSON merge/restore
  const handleRestoreSupervisorBackup = (payload: SupervisorBackupPayload) => {
    const incomingOpIds = new Set(payload.operators.map(o => o.id));

    setOperators(prev => {
      const byId = new Map(prev.map(o => [o.id, o]));
      payload.operators.forEach(op => byId.set(op.id, op));
      const next = Array.from(byId.values());
      saveStoredOperators(next);
      return next;
    });

    setMonthlyDataByMonth(prev => {
      const next = { ...prev };
      Object.entries(payload.monthlyDataByMonth || {}).forEach(([mKey, supMonthMap]) => {
        next[mKey] = {
          ...(next[mKey] || {}),
          ...supMonthMap
        };
      });
      saveStoredMonthlyDataByMonth(next);
      return next;
    });

    if (payload.operatorHistory) {
      setOperatorHistory(prev => {
        const next = { ...prev };
        Object.entries(payload.operatorHistory || {}).forEach(([opId, incomingEvents]) => {
          const existing = next[opId] || [];
          const mergedMap = new Map(existing.map(ev => [ev.id, ev]));
          (incomingEvents || []).forEach(ev => mergedMap.set(ev.id, ev));
          next[opId] = Array.from(mergedMap.values()).sort(
            (a, b) => new Date(b.dateTime).getTime() - new Date(a.dateTime).getTime()
          );
        });
        saveStoredOperatorHistory(next);
        return next;
      });
    }

    if (payload.delayFollowUps && payload.delayFollowUps.length > 0) {
      setDelayFollowUps(prev => {
        const mergedMap = new Map(prev.map(rec => [rec.id, rec]));
        payload.delayFollowUps!.forEach(rec => mergedMap.set(rec.id, rec));
        const next = Array.from(mergedMap.values());
        saveStoredDelayFollowUps(next);
        return next;
      });
    }

    if (payload.transferRequests && payload.transferRequests.length > 0) {
      setTransferRequests(prev => {
        const mergedMap = new Map(prev.map(t => [t.id, t]));
        payload.transferRequests!.forEach(t => mergedMap.set(t.id, t));
        const next = Array.from(mergedMap.values());
        saveStoredTransfers(next);
        return next;
      });
    }

    if (payload.operationId && operations.some(o => o.id === payload.operationId)) {
      setSelectedOperationId(payload.operationId);
      saveStoredSelectedOperationId(payload.operationId);
    }
    if (payload.supervisorName) {
      setActiveSupervisorView(payload.supervisorName);
      saveStoredActiveSupervisorView(payload.supervisorName);
    }
    if (payload.operators.length > 0 && !incomingOpIds.has(selectedOperatorId)) {
      setSelectedOperatorId(payload.operators[0].id);
      saveStoredSelectedOperatorId(payload.operators[0].id);
    }

    showActionToast(
      `Dados da equipe ${payload.supervisorName} (${payload.operators.length} colaboradores) carregados e mesclados!`
    );
  };

  // Handle exported XLSX / CSV sheet updates import
  const handleImportSheetUpdates = (updates: SheetImportResult) => {
    if (updates.operatorUpdates.length > 0) {
      const updateMap = new Map(updates.operatorUpdates.map(u => [u.operatorId, u]));
      setOperators(prev => {
        const next = prev.map(op => {
          const patch = updateMap.get(op.id);
          if (!patch) return op;
          return {
            ...op,
            ...(patch.supervisor ? { supervisor: patch.supervisor } : {}),
            ...(patch.entrada ? { entrada: patch.entrada } : {}),
            ...(patch.saida ? { saida: patch.saida } : {}),
            ...(patch.jornadaMin ? { jornadaMin: patch.jornadaMin } : {}),
            ...(patch.pausas ? { pausas: patch.pausas } : {})
          };
        });
        saveStoredOperators(next);
        return next;
      });
    }

    const monthKeys = Object.keys(updates.dayUpdatesByMonth);
    if (monthKeys.length > 0) {
      setMonthlyDataByMonth(prev => {
        const next = { ...prev };
        monthKeys.forEach(mKey => {
          const { year, month } = parseMonthKey(mKey);
          const rawMonth = next[mKey] ? { ...next[mKey] } : {};
          const opUpdates = updates.dayUpdatesByMonth[mKey] || {};
          Object.keys(opUpdates).forEach(opId => {
            const opIdx = operators.findIndex(o => o.id === opId);
            const normalizedExisting = normalizeOperatorMonthlyDays(
              rawMonth[opId],
              opId,
              year,
              month,
              opIdx >= 0 ? opIdx : 0
            );
            const patchByDia = new Map<number, DayRecord>();
            opUpdates[opId].forEach(rec => {
              const prevRec = normalizedExisting.dias.find(d => d.dia === rec.dia);
              const resolvedObs =
                rec.motivoObservacao !== undefined
                  ? rec.motivoObservacao
                  : prevRec?.motivoObservacao;
              patchByDia.set(rec.dia, {
                dia: rec.dia,
                status: rec.status,
                atraso: rec.atraso,
                ...(rec.abonoMin !== undefined ? { abonoMin: rec.abonoMin } : {}),
                ...(prevRec?.pausas ? { pausas: prevRec.pausas } : {}),
                ...(resolvedObs ? { motivoObservacao: resolvedObs } : {})
              });
            });
            rawMonth[opId] = {
              operatorId: opId,
              dias: normalizedExisting.dias.map(d => patchByDia.get(d.dia) || d)
            };
          });
          next[mKey] = rawMonth;
        });
        saveStoredMonthlyDataByMonth(next);
        return next;
      });
    }

    showActionToast(
      `Dados da planilha carregados: ${updates.matchedOperatorsCount} colaborador(es), ${updates.updatedDaysCount} apontamento(s) restaurado(s).`
    );
  };

  // Handle PontoMais Jornada PDF import (supports single supervisor & Gestor Geral WFM multi-supervisor hierarchy sync)
  const handleApplyPontomaisImport = (params: {
    patches: PontomaisApplyOperatorPatch[];
    includeBreaks: boolean;
    periodoInicio?: string;
    periodoFim?: string;
    supervisorFiltro?: string;
    syncHierarchy?: boolean;
    supervisorUpdates?: PontomaisSupervisorUpdate[];
    newOperatorsToCreate?: PontomaisNewOperatorSpec[];
  }) => {
    const affectedMonths = new Set<string>();
    let totalDaysUpdated = 0;

    // 1. Build new operators requested directly from PDF (unmatched collaborators)
    const createdOperators: Operator[] = [];
    const createdPatches: PontomaisApplyOperatorPatch[] = [];
    const nowStamp = Date.now();
    (params.newOperatorsToCreate || []).forEach((spec, idx) => {
      const newId = `op-pm-${nowStamp}-${idx}`;
      const newOp: Operator = {
        id: newId,
        nome: spec.nome.trim().toUpperCase(),
        supervisor: spec.supervisor.trim().toUpperCase() || 'A DEFINIR',
        entrada: spec.entrada || '08:00:00',
        saida: spec.saida || '14:20:00',
        jornadaMin: spec.jornadaMin || activeOperation?.jornadaPadraoMin || 370,
        offDayOfWeek: 1,
        operacaoId: spec.operacaoId || activeOperation?.id || 'caern'
      };
      createdOperators.push(newOp);
      createdPatches.push({
        operatorId: newId,
        rows: spec.rows
      });
    });

    // 2. Collect supervisor updates & ensure all hierarchy supervisors exist in their operations
    const supUpdateMap = new Map<string, string>();
    const supervisorsByOperation = new Map<string, Set<string>>();
    const registerSupForOp = (opId: string, supName: string) => {
      const clean = supName.trim().toUpperCase();
      if (!clean) return;
      let set = supervisorsByOperation.get(opId);
      if (!set) {
        set = new Set<string>();
        supervisorsByOperation.set(opId, set);
      }
      set.add(clean);
    };

    (params.supervisorUpdates || []).forEach((upd) => {
      const cleanSup = upd.newSupervisor.trim().toUpperCase();
      if (cleanSup) {
        supUpdateMap.set(upd.operatorId, cleanSup);
        registerSupForOp(upd.operacaoId || activeOperation?.id || 'caern', cleanSup);
      }
    });

    createdOperators.forEach((op) => {
      registerSupForOp(op.operacaoId || activeOperation?.id || 'caern', op.supervisor);
    });

    if (supervisorsByOperation.size > 0) {
      setOperations((prev) => {
        let changed = false;
        const next = prev.map((op) => {
          const toAdd = supervisorsByOperation.get(op.id);
          if (!toAdd || toAdd.size === 0) return op;
          const list = op.supervisores ? [...op.supervisores] : [];
          let opChanged = false;
          toAdd.forEach((supName) => {
            if (!list.some((s) => s.toLowerCase().trim() === supName.toLowerCase())) {
              list.push(supName);
              opChanged = true;
              changed = true;
            }
          });
          return opChanged ? { ...op, supervisores: list } : op;
        });
        if (changed) {
          saveStoredOperations(next);
        }
        return changed ? next : prev;
      });
    }

    // 3. Apply operator hierarchy updates (supervisor moves + new operators)
    let updatedOperatorsSnapshot = operators;
    if (supUpdateMap.size > 0 || createdOperators.length > 0) {
      updatedOperatorsSnapshot = [
        ...operators.map((op) => {
          const nextSup = supUpdateMap.get(op.id);
          return nextSup ? { ...op, supervisor: nextSup } : op;
        }),
        ...createdOperators
      ];
      setOperators(updatedOperatorsSnapshot);
      saveStoredOperators(updatedOperatorsSnapshot);
    }

    const opById = new Map(updatedOperatorsSnapshot.map((o) => [o.id, o]));
    const allPatches = [...params.patches, ...createdPatches];

    // 4. Merge attendance, delays, breaks & Motivo/Observação into monthlyDataByMonth
    setMonthlyDataByMonth((prev) => {
      const next = { ...prev };

      allPatches.forEach((patch, patchIdx) => {
        const rowsByMonth = new Map<string, typeof patch.rows>();
        patch.rows.forEach((r) => {
          affectedMonths.add(r.monthKey);
          const list = rowsByMonth.get(r.monthKey) || [];
          list.push(r);
          rowsByMonth.set(r.monthKey, list);
        });

        rowsByMonth.forEach((monthRows, mKey) => {
          const { year, month } = parseMonthKey(mKey);
          const rawMonth = next[mKey] ? { ...next[mKey] } : {};
          const opIdx = updatedOperatorsSnapshot.findIndex((o) => o.id === patch.operatorId);
          const normalizedExisting = normalizeOperatorMonthlyDays(
            rawMonth[patch.operatorId],
            patch.operatorId,
            year,
            month,
            opIdx >= 0 ? opIdx : patchIdx
          );

          const existingByDia = new Map(normalizedExisting.dias.map((d) => [d.dia, d]));
          const updatedByDia = new Map<number, DayRecord>();

          monthRows.forEach((row) => {
            const existing = existingByDia.get(row.dia);
            updatedByDia.set(row.dia, buildMergedDayRecord(existing, row, params.includeBreaks));
            totalDaysUpdated++;
          });

          rawMonth[patch.operatorId] = {
            operatorId: patch.operatorId,
            dias: normalizedExisting.dias.map((d) => updatedByDia.get(d.dia) || d)
          };
          next[mKey] = rawMonth;
        });
      });

      saveStoredMonthlyDataByMonth(next);
      return next;
    });

    const primaryPdfMonth = Array.from(affectedMonths).sort()[0];
    if (primaryPdfMonth && !selectedPeriod && primaryPdfMonth !== selectedMonthKey) {
      setSelectedMonthKey(primaryPdfMonth);
      saveStoredSelectedMonthKey(primaryPdfMonth);
    }

    const firstMatchedId = allPatches[0]?.operatorId;
    if (firstMatchedId) {
      const currentOp = updatedOperatorsSnapshot.find((o) => o.id === selectedOperatorId);
      const isCurrentInPatches = allPatches.some((p) => p.operatorId === selectedOperatorId);
      if (!currentOp || !isCurrentInPatches) {
        setSelectedOperatorId(firstMatchedId);
        saveStoredSelectedOperatorId(firstMatchedId);
      }
    }

    const updatedSupervisors = new Set<string>();
    allPatches.forEach((p) => {
      const op = opById.get(p.operatorId);
      if (op?.supervisor) updatedSupervisors.add(op.supervisor.trim().toUpperCase());
    });

    const extraHierarchyNotes: string[] = [];
    if (supUpdateMap.size > 0) {
      extraHierarchyNotes.push(`${supUpdateMap.size} vínculo(s) de supervisor atualizado(s)`);
    }
    if (createdOperators.length > 0) {
      extraHierarchyNotes.push(`${createdOperators.length} novo(s) colaborador(es) cadastrado(s)`);
    }

    showActionToast(
      `PDF PontoMais importado: ${allPatches.length} colaborador(es) em ${updatedSupervisors.size} supervisor(es) e ${totalDaysUpdated} dia(s) atualizados${
        params.periodoInicio && params.periodoFim
          ? ` (${params.periodoInicio} a ${params.periodoFim})`
          : ''
      }${extraHierarchyNotes.length > 0 ? ` · ${extraHierarchyNotes.join(', ')}` : ''}!`
    );
  };

  // Global operation calculation for the navbar (respecting active period filter)
  const globalSummary = useMemo(() => {
    return calculateOperationSummary(
      activeOperationOperators,
      filteredMonthlyData,
      currentSupervisors,
      Boolean(activeOperation?.contabilizarAbsPausa)
    );
  }, [activeOperationOperators, filteredMonthlyData, currentSupervisors, activeOperation?.contabilizarAbsPausa]);

  const sharedOverlays = (
    <>
      {actionToast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md bg-slate-900 text-white px-4 py-3 rounded-xl shadow-2xl border border-[#006772] flex items-center gap-3 animate-fade-in">
          <CheckCircle2 className="w-4 h-4 text-[#2dd4bf] shrink-0" />
          <div className="flex-1 text-xs">
            <p className="font-semibold">{actionToast.message}</p>
            {actionToast.targetSupervisor && (
              <button
                type="button"
                onClick={() => {
                  const sup = actionToast.targetSupervisor!;
                  setActiveSupervisorView(sup);
                  saveStoredActiveSupervisorView(sup);
                  setIsTransferInboxOpen(true);
                  setActionToast(null);
                }}
                className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#d89627] hover:bg-[#b37718] text-white text-[11px] font-bold cursor-pointer"
              >
                <BellRing className="w-3 h-3" />
                <span>Simular Visão de {actionToast.targetSupervisor} (Abrir Pop-up)</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setActionToast(null)}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <ExportImportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        initialTab={exportModalTab}
        operation={activeOperation}
        operators={activeOperationOperators}
        monthlyData={filteredMonthlyData}
        allOperations={operations}
        allOperators={operators}
        monthlyDataByMonth={monthlyDataByMonth}
        selectedOperationId={selectedOperationId}
        activeSupervisorView={activeSupervisorView}
        onImportData={handleImportData}
        onRestoreFullBackup={handleRestoreFullBackup}
        onRestoreSupervisorBackup={handleRestoreSupervisorBackup}
        onImportSheetUpdates={handleImportSheetUpdates}
        selectedMonthKey={selectedMonthKey}
        selectedPeriod={selectedPeriod}
        operatorHistory={operatorHistory}
        transferRequests={transferRequests}
        delayFollowUps={delayFollowUps}
      />

      <OfflineIndicator />
    </>
  );

  if (!hasEnteredOperation) {
    return (
      <>
        <HomeOperationsPortal
          operations={operations}
          operators={operators}
          monthlyData={filteredMonthlyData}
          selectedMonthKey={selectedMonthKey}
          onSelectMonthKey={handleSelectMonthKey}
          selectedPeriod={selectedPeriod}
          onApplyPeriod={setSelectedPeriod}
          isDark={isDark}
          setIsDark={setIsDark}
          onEnterOperation={handleEnterOperation}
          onAddOperation={handleAddOperation}
          onOpenLoadBackup={() => openExportModal('import')}
        />
        {sharedOverlays}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100/70 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors">
      
      {/* Top Navigation & Global Calendar Bar (2025 - 2030) */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isDark={isDark}
        setIsDark={setIsDark}
        onResetDefaults={() => setIsResetConfirmOpen(true)}
        onOpenExportImport={() => openExportModal('export')}
        absGeral={globalSummary.absGeral}
        activeMetaAbs={getOperationMetaForMonth(activeOperation, selectedMonthKey)}
        activeOperationName={activeOperation?.nome}
        operations={operations}
        selectedOperationId={selectedOperationId}
        onSelectOperation={handleSelectOperation}
        selectedMonthKey={selectedMonthKey}
        onSelectMonthKey={handleSelectMonthKey}
        selectedPeriod={selectedPeriod}
        onApplyPeriod={setSelectedPeriod}
        periodOpenTrigger={periodOpenTrigger}
        supervisorsList={currentSupervisors}
        activeSupervisorView={activeSupervisorView}
        onChangeSupervisorView={handleChangeSupervisorView}
        pendingTransfersCount={visiblePendingTransfers.length}
        onOpenTransferInbox={() => setIsTransferInboxOpen(true)}
        onGoHome={() => setHasEnteredOperation(false)}
      />

      {/* Main Container */}
      <main
        className={`flex-1 w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 transition-[max-width] duration-200 ${
          activeTab === 'base-apontamentos' && isMatrixWide ? 'max-w-[1640px]' : 'max-w-7xl'
        }`}
      >
        {selectedPeriod && periodSlots.length > 0 && (
          <div className="mb-5 px-4 py-2.5 rounded-xl bg-teal-50/80 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 flex flex-wrap items-center justify-between gap-3 text-xs animate-fade-in">
            <div className="flex items-center gap-2 text-[#005059] dark:text-teal-200">
              <CalendarRange className="w-4 h-4 text-[#006772] dark:text-[#2dd4bf] shrink-0" />
              <span>
                {selectedPeriod.mode === 'cross-month' ? 'Período mesclado: ' : 'Período filtrado: '}
                <strong className="font-mono">
                  {formatPeriodSummary(selectedPeriod, selectedMonthKey)}
                </strong>{' '}
                — Índices, gráficos e tabelas exibem apenas o intervalo selecionado.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPeriodOpenTrigger(c => c + 1)}
                className="h-8 px-3 rounded-lg bg-white dark:bg-slate-900 border border-teal-300 dark:border-teal-700 text-[#006772] dark:text-[#2dd4bf] font-semibold hover:bg-teal-100/70 transition-colors cursor-pointer"
              >
                Alterar Período
              </button>
              <button
                type="button"
                onClick={() => setSelectedPeriod(null)}
                className="h-8 px-3 rounded-lg bg-[#006772] text-white font-semibold hover:bg-[#005059] transition-colors cursor-pointer"
              >
                Ver Mês Inteiro
              </button>
            </div>
          </div>
        )}
        
        <div key={activeTab} className="animate-view-enter">
        {activeTab === 'operacoes' && (
          <OperacoesView
            operations={operations}
            selectedOperationId={selectedOperationId}
            selectedMonthKey={selectedMonthKey}
            onSelectOperation={handleSelectOperation}
            onAddOperation={handleAddOperation}
            onUpdateOperation={handleUpdateOperation}
            onDeleteOperation={handleDeleteOperation}
            operators={operators}
            monthlyData={filteredMonthlyData}
            onAddSupervisorToOperation={handleAddSupervisorToOperation}
            onAddOperatorToOperation={handleAddOperatorToOperation}
            onSelectOperatorForAudit={handleSelectOperatorForAudit}
            onOpenProfile={(op) => setProfileOperatorId(op.id)}
            onOpenTransfer={(op) => setTransferOperator(op)}
            onOpenDelete={(op) => setDeleteOperator(op)}
            onOpenEditOperator={(op) => setEditOperator(op)}
            onOpenEditSupervisor={(name, linkedCount) => setEditSupervisorTarget({ name, linkedCount })}
            operatorHistoryCounts={operatorHistoryCounts}
            onOpenBulkImport={() => setIsBulkImportModalOpen(true)}
            onOpenPontomaisImport={openPontomaisModal}
            activeSupervisorView={activeSupervisorView}
          />
        )}
        
        {activeTab === 'abs-operador' && (
          <AbsOperatorView
            operationName={activeOperation?.nome || 'Operação'}
            activeSupervisorView={activeSupervisorView}
            operators={activeOperationOperators}
            currentOperatorId={selectedOperatorId}
            onSelectOperator={handleSelectOperator}
            monthlyData={filteredMonthlyData}
            monthlyDataByMonth={monthlyDataByMonth}
            onSelectMonthKey={handleSelectMonthKey}
            onUpdateDays={handleUpdateDays}
            onUpdateOperatorPausas={handleUpdateOperatorPausas}
            onSave={handleSaveCurrent}
            onResetOperatorMonth={handleResetOperatorMonth}
            onApply6x1Schedule={handleApply6x1Schedule}
            selectedMonthKey={selectedMonthKey}
            selectedPeriod={selectedPeriod}
            onOpenProfile={(op) => setProfileOperatorId(op.id)}
            onOpenTransfer={(op) => setTransferOperator(op)}
            onOpenEditOperator={(op) => setEditOperator(op)}
            onOpenEditSupervisor={(name, linkedCount) => setEditSupervisorTarget({ name, linkedCount })}
            operatorHistoryCount={operatorHistoryCounts[selectedOperatorId] || 0}
            operatorHistoryEvents={operatorHistory[selectedOperatorId] || []}
            delayFollowUps={delayFollowUps.filter(r => r.operatorId === selectedOperatorId)}
            onOpenDelayFollowUpPage={() => setActiveTab('acompanhamento-atrasos')}
            contabilizarAbsPausa={Boolean(activeOperation?.contabilizarAbsPausa)}
            onOpenPontomaisImport={openPontomaisModal}
          />
        )}

        {activeTab === 'operadores' && (
          <OperatorsListView
            operators={activeOperationOperators}
            monthlyData={filteredMonthlyData}
            onSelectOperatorForAudit={handleSelectOperatorForAudit}
            onAddOperator={() => setIsAddOperatorModalOpen(true)}
            onOpenBulkImport={() => setIsBulkImportModalOpen(true)}
            onOpenProfile={(op) => setProfileOperatorId(op.id)}
            onOpenTransfer={(op) => setTransferOperator(op)}
            onOpenDelete={(op) => setDeleteOperator(op)}
            onOpenEditOperator={(op) => setEditOperator(op)}
            onOpenEditSupervisor={(name, linkedCount) => setEditSupervisorTarget({ name, linkedCount })}
            onClearMonthAbs={() => setIsClearMonthAbsConfirmOpen(true)}
            operatorHistoryCounts={operatorHistoryCounts}
            contabilizarAbsPausa={Boolean(activeOperation?.contabilizarAbsPausa)}
            onOpenPontomaisImport={openPontomaisModal}
            activeSupervisorView={activeSupervisorView}
          />
        )}

        {activeTab === 'base-apontamentos' && (
          <BaseApontamentosView
            operators={activeOperationOperators}
            monthlyData={filteredMonthlyData}
            onUpdateDays={handleUpdateDays}
            onSelectOperatorForAudit={handleSelectOperatorForAudit}
            selectedMonthKey={selectedMonthKey}
            selectedPeriod={selectedPeriod}
            onClearMonthAbs={() => setIsClearMonthAbsConfirmOpen(true)}
            isWide={isMatrixWide}
            onToggleWide={() => setIsMatrixWide(w => !w)}
            contabilizarAbsPausa={Boolean(activeOperation?.contabilizarAbsPausa)}
            activeSupervisorView={activeSupervisorView}
            onOpenPontomaisImport={openPontomaisModal}
          />
        )}

        {activeTab === 'pausas' && (
          <PausasView
            operation={activeOperation}
            operators={activeOperationOperators}
            monthlyData={filteredMonthlyData}
            selectedMonthKey={selectedMonthKey}
            selectedPeriod={selectedPeriod}
            activeSupervisorView={activeSupervisorView}
            contabilizarAbsPausa={Boolean(activeOperation?.contabilizarAbsPausa)}
            onUpdateDays={handleUpdateDays}
            onUpdateOperatorPausas={handleUpdateOperatorPausas}
            onSelectOperatorForAudit={handleSelectOperatorForAudit}
            onOpenPontomaisImport={openPontomaisModal}
          />
        )}

        {activeTab === 'acompanhamento-atrasos' && (
          <DelayFollowUpView
            operation={activeOperation}
            operators={activeOperationOperators}
            monthlyData={filteredMonthlyData}
            selectedMonthKey={selectedMonthKey}
            selectedPeriod={selectedPeriod}
            supervisorsList={currentSupervisors}
            activeSupervisorView={activeSupervisorView}
            delayFollowUps={delayFollowUps}
            operatorHistory={operatorHistory}
            onAddDelayFollowUp={handleAddDelayFollowUp}
            onUpdateJustificationStatus={handleUpdateDelayJustificationStatus}
            onDeleteDelayFollowUp={handleDeleteDelayFollowUp}
            onSelectOperatorForAudit={handleSelectOperatorForAudit}
          />
        )}

        {activeTab === 'painel-wfm' && (
          <WfmDashboardView
            operation={activeOperation}
            operators={activeOperationOperators}
            monthlyData={filteredMonthlyData}
            monthlyDataByMonth={monthlyDataByMonth}
            onSelectMonthKey={handleSelectMonthKey}
            onSelectOperatorForAudit={handleSelectOperatorForAudit}
            selectedMonthKey={selectedMonthKey}
            selectedPeriod={selectedPeriod}
            activeSupervisorView={activeSupervisorView}
            onOpenPontomaisImport={openPontomaisModal}
          />
        )}
        </div>

      </main>

      {/* Add Operator Modal */}
      <AddOperatorModal
        isOpen={isAddOperatorModalOpen}
        onClose={() => setIsAddOperatorModalOpen(false)}
        onAddOperator={handleAddOperator}
        existingSupervisors={currentSupervisors}
        activeOperationId={activeOperation?.id}
        selectedMonthKey={selectedMonthKey}
        defaultJornadaMin={activeOperation?.jornadaPadraoMin || 370}
      />

      {/* Bulk Import Operators Modal (Excel / CSV / Paste) */}
      <BulkImportOperatorsModal
        isOpen={isBulkImportModalOpen}
        onClose={() => setIsBulkImportModalOpen(false)}
        operationId={activeOperation?.id || 'caern'}
        operationName={activeOperation?.nome || 'Operação'}
        defaultJornadaMin={activeOperation?.jornadaPadraoMin || 370}
        existingOperators={activeOperationOperators}
        existingSupervisors={currentSupervisors}
        selectedMonthKey={selectedMonthKey}
        onBulkAddOperators={handleBulkAddOperators}
      />

      {/* PontoMais PDF Report Import Modal */}
      <PontomaisImportModal
        isOpen={isPontomaisModalOpen}
        onClose={() => setIsPontomaisModalOpen(false)}
        operationName={activeOperation?.nome || 'Operação'}
        activeOperationId={activeOperation?.id || 'caern'}
        operations={operations}
        operators={activeOperationOperators}
        allOperators={operators}
        targetSupervisor={pontomaisTargetSup}
        isGestorMode={activeSupervisorView === 'gestor' && !pontomaisTargetSup}
        onApplyImport={handleApplyPontomaisImport}
      />

      {/* Operator Profile & Pedagogical Scale Modal */}
      <OperatorProfileModal
        isOpen={Boolean(profileOperator)}
        onClose={() => setProfileOperatorId(null)}
        operator={profileOperator}
        operationName={activeOperation?.nome || 'Operação CAERN'}
        historyEvents={profileOperator ? operatorHistory[profileOperator.id] || [] : []}
        onAddHistoryEvent={handleAddHistoryEvent}
        onDeleteHistoryEvent={handleDeleteHistoryEvent}
        onOpenTransfer={(op) => setTransferOperator(op)}
        onOpenDelete={(op) => setDeleteOperator(op)}
        onOpenEditOperator={(op) => setEditOperator(op)}
      />

      {/* Edit Operator Name & Schedule Modal */}
      <EditOperatorModal
        isOpen={Boolean(editOperator)}
        onClose={() => setEditOperator(null)}
        operator={editOperator}
        onSaveOperator={handleSaveEditedOperator}
      />

      {/* Edit Supervisor Name Modal */}
      <EditSupervisorModal
        isOpen={Boolean(editSupervisorTarget)}
        onClose={() => setEditSupervisorTarget(null)}
        supervisorName={editSupervisorTarget?.name || null}
        linkedOperatorsCount={editSupervisorTarget?.linkedCount || 0}
        onRenameSupervisor={handleRenameSupervisor}
      />

      {/* Supervisor-to-Supervisor Transfer Request Modal */}
      <TransferOperatorModal
        isOpen={Boolean(transferOperator)}
        onClose={() => setTransferOperator(null)}
        operator={transferOperator}
        availableSupervisors={currentSupervisors}
        onSubmitTransfer={handleSubmitTransfer}
      />

      {/* Receiving Supervisor Pop-up (Accept / Reject Transfer) */}
      <TransferInboxModal
        isOpen={isTransferInboxOpen}
        onClose={() => setIsTransferInboxOpen(false)}
        pendingTransfers={visiblePendingTransfers}
        activeSupervisorView={activeSupervisorView}
        onAcceptTransfer={handleAcceptTransfer}
        onRejectTransfer={handleRejectTransfer}
      />

      {/* Delete Operator Confirmation Modal */}
      <ConfirmDeleteModal
        isOpen={Boolean(deleteOperator)}
        onClose={() => setDeleteOperator(null)}
        operator={deleteOperator}
        onConfirmDelete={handleConfirmDeleteOperator}
      />

      {/* Clear Month ABS Confirmation Modal */}
      {isClearMonthAbsConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-4 animate-backdrop-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md shadow-2xl p-6 space-y-4 animate-scale-in">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Eraser className="w-4 h-4 text-[#006772] dark:text-[#2dd4bf]" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Zerar ABS de Todos os Operadores ({selectedMonthKey})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsClearMonthAbsConfirmOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Isso limpará todas as faltas, atrasos, atestados e abonos dos <strong>{activeOperationOperators.length}</strong> operadores de <strong>{activeOperation?.nome}</strong> na competência <strong>{selectedMonthKey}</strong>, deixando todos os dias úteis como <strong>Dia OK (0.00% ABS)</strong> e mantendo as folgas DSR e os cadastros intactos.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsClearMonthAbsConfirmOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleClearAllAbsForMonth}
                className="px-4 py-2 text-xs font-bold text-white bg-[#006772] hover:bg-[#005059] rounded-lg cursor-pointer"
              >
                Zerar ABS do Mês
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Defaults Confirmation Modal */}
      {isResetConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-4 animate-backdrop-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md shadow-2xl p-6 space-y-4 animate-scale-in">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-rose-600" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Limpar ou Restaurar Dados
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsResetConfirmOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Você pode zerar apenas os apontamentos de ABS da competência atual ({selectedMonthKey}) mantendo equipes e históricos, ou restaurar a base inicial completa da Operação CAERN (já zerada em 0.00%).
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsResetConfirmOpen(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleClearAllAbsForMonth}
                className="px-3.5 py-2 text-xs font-bold text-[#006772] dark:text-[#2dd4bf] bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 border border-teal-200 dark:border-teal-800 rounded-lg cursor-pointer"
              >
                Zerar Só o ABS ({selectedMonthKey})
              </button>
              <button
                type="button"
                onClick={handleConfirmResetDefaults}
                className="px-3.5 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
              >
                Restaurar Base Completa
              </button>
            </div>
          </div>
        </div>
      )}

      {sharedOverlays}

      {/* Quiet Corporate Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-slate-900 py-4 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>
            JSD Telecom · Sistema Automatizado de Controle de Absenteísmo (ABS) em Minutos · WFM
          </span>
          <span className="font-mono text-[11px] text-slate-400">
            Calendário Real 2025–2030 · Regra CLT 36h / 370 min diários
          </span>
        </div>
      </footer>

    </div>
  );
}
