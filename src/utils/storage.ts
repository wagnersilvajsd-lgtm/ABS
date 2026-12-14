import {
  Operator,
  OperatorMonthlyData,
  Operation,
  OperatorHistoryEvent,
  TransferRequest,
  DelayFollowUpRecord
} from '../types/abs';
import {
  INITIAL_OPERATORS,
  INITIAL_OPERATIONS,
  INITIAL_CAERN_OPERATORS,
  INITIAL_CAERN_BATCH2_OPERATORS,
  INITIAL_CAEMA_OPERATORS,
  CAEMA_SUPERVISORES,
  INITIAL_REDE_NASCER_OPERATORS,
  REDE_NASCER_SUPERVISORES
} from '../data/initialData';
import {
  getDefaultMonthKey,
  parseMonthKey,
  generateMonthDatasetForOperators,
  normalizeOperatorMonthlyDays,
  MIN_YEAR,
  MAX_YEAR
} from './calendar';

const OPERATIONS_STORAGE_KEY = 'abs_wfm_operations_v1';
const SELECTED_OPERATION_STORAGE_KEY = 'abs_wfm_selected_operation_v1';
const OPERATORS_STORAGE_KEY = 'abs_wfm_operators_v1';
const MONTHLY_DATA_STORAGE_KEY = 'abs_wfm_monthly_data_v1';
const MONTHLY_DATA_BY_MONTH_KEY = 'abs_wfm_monthly_data_by_month_v2';
const SELECTED_MONTH_STORAGE_KEY = 'abs_wfm_selected_month_v1';
const SELECTED_OPERATOR_STORAGE_KEY = 'abs_wfm_selected_op_v1';
const OPERATOR_HISTORY_STORAGE_KEY = 'abs_wfm_operator_history_v1';
const TRANSFERS_STORAGE_KEY = 'abs_wfm_transfers_v1';
const DELAY_FOLLOWUPS_STORAGE_KEY = 'abs_wfm_delay_followups_v1';
const ACTIVE_SUPERVISOR_VIEW_KEY = 'abs_wfm_active_supervisor_view_v1';
const SAMPLE_CLEANED_FLAG_KEY = 'abs_wfm_clean_start_v1';
const OPS_SEEDED_V4_KEY = 'abs_wfm_ops_seeded_v4';
const OPERATIONS_SES_REMOVED_V5_KEY = 'abs_wfm_ops_ses_removed_v5';
const OPERATORS_SES_REMOVED_V5_KEY = 'abs_wfm_operators_ses_removed_v5';
const CAEMA_SUPERVISORS_SEEDED_V6_KEY = 'abs_wfm_caema_sups_seeded_v6';
const CAEMA_OPERATORS_SEEDED_V6_KEY = 'abs_wfm_caema_ops_seeded_v6';
const REDE_NASCER_SUPERVISORS_SEEDED_V7_KEY = 'abs_wfm_rede_nascer_sups_seeded_v7';
const REDE_NASCER_OPERATORS_SEEDED_V7_KEY = 'abs_wfm_rede_nascer_ops_seeded_v7';
const CAEMA_OPERATORS_BATCH2_SEEDED_V8_KEY = 'abs_wfm_caema_ops_batch2_seeded_v8';
const CAERN_OPERATORS_BATCH2_SEEDED_V9_KEY = 'abs_wfm_caern_ops_batch2_seeded_v9';
const OPS_JORNADA_370_V10_KEY = 'abs_wfm_ops_jornada_370_v10';
const OPERATORS_JORNADA_370_V10_KEY = 'abs_wfm_operators_jornada_370_v10';
const CAERN_SAMARA_TRANSFER_V11_KEY = 'abs_wfm_caern_samara_transfer_v11';
const CAERN_SAMARA_SHIFT_V12_KEY = 'abs_wfm_caern_samara_shift_v12';
const CAERN_ROSTER_SYNC_V13_KEY = 'abs_wfm_caern_roster_v13';
const REDE_NASCER_ABS_PAUSA_V14_KEY = 'abs_wfm_rede_nascer_abs_pausa_v14';

function normalizeOpNameKey(name: string): string {
  return (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

const SAMPLE_SEEDED_OPERATOR_IDS = new Set(['op-1', 'op-6', 'op-16', 'op-31', 'op-35']);

function hasOnlySeededSampleDeviations(monthMap: Record<string, OperatorMonthlyData>): boolean {
  let foundSample = false;
  for (const opId of Object.keys(monthMap)) {
    const record = monthMap[opId];
    if (!record || !Array.isArray(record.dias)) continue;
    for (const d of record.dias) {
      if (d.status !== 'dia ok' && d.status !== 'folga') {
        if (!SAMPLE_SEEDED_OPERATOR_IDS.has(opId)) {
          return false;
        }
        const isKnownSample =
          (opId === 'op-1' && ((d.status === 'dia ok/atraso' && d.atraso === 35) || d.status === 'falta')) ||
          (opId === 'op-6' && d.status === 'atestado') ||
          (opId === 'op-16' && ((d.status === 'dia ok/atraso' && d.atraso === 45) || d.status === 'falta')) ||
          (opId === 'op-31' && d.status === 'dia ok/atraso' && d.atraso === 20) ||
          (opId === 'op-35' && d.status === 'falta');
        if (!isKnownSample) {
          return false;
        }
        foundSample = true;
      }
    }
  }
  return foundSample;
}

function stripDeviationsFromMonthMap(
  monthMap: Record<string, OperatorMonthlyData>
): Record<string, OperatorMonthlyData> {
  const cleaned: Record<string, OperatorMonthlyData> = {};
  Object.keys(monthMap).forEach((opId) => {
    const record = monthMap[opId];
    cleaned[opId] = {
      operatorId: opId,
      dias: (record?.dias || []).map((d) => ({
        ...d,
        status: d.status === 'folga' ? 'folga' : 'dia ok',
        atraso: 0,
        abonoMin: undefined
      }))
    };
  });
  return cleaned;
}

export function loadStoredOperations(): Operation[] {
  try {
    const raw = localStorage.getItem(OPERATIONS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        let list: Operation[] = parsed;
        let changed = false;

        if (localStorage.getItem(OPS_SEEDED_V4_KEY) !== 'true') {
          const existingIds = new Set(list.map((op: Operation) => op.id));
          const additions = INITIAL_OPERATIONS.filter(op => !existingIds.has(op.id));
          if (additions.length > 0) {
            list = [...list, ...additions];
            changed = true;
          }
          localStorage.setItem(OPS_SEEDED_V4_KEY, 'true');
        }

        if (localStorage.getItem(OPERATIONS_SES_REMOVED_V5_KEY) !== 'true') {
          const filtered = list.filter((op: Operation) => op.id !== 'ses');
          if (filtered.length !== list.length) {
            list = filtered.length > 0 ? filtered : INITIAL_OPERATIONS;
            changed = true;
          }
          localStorage.setItem(OPERATIONS_SES_REMOVED_V5_KEY, 'true');
        }

        if (localStorage.getItem(CAEMA_SUPERVISORS_SEEDED_V6_KEY) !== 'true') {
          list = list.map((op: Operation) => {
            if (op.id !== 'caema') return op;
            const existingSups = op.supervisores ? [...op.supervisores] : [];
            const lowerSet = new Set(existingSups.map(s => s.toLowerCase().trim()));
            CAEMA_SUPERVISORES.forEach(sup => {
              if (!lowerSet.has(sup.toLowerCase().trim())) {
                existingSups.push(sup);
                lowerSet.add(sup.toLowerCase().trim());
                changed = true;
              }
            });
            return { ...op, supervisores: existingSups };
          });
          localStorage.setItem(CAEMA_SUPERVISORS_SEEDED_V6_KEY, 'true');
        }

        if (localStorage.getItem(REDE_NASCER_SUPERVISORS_SEEDED_V7_KEY) !== 'true') {
          list = list.map((op: Operation) => {
            if (op.id !== 'rede-nascer') return op;
            const existingSups = op.supervisores ? [...op.supervisores] : [];
            const lowerSet = new Set(existingSups.map(s => s.toLowerCase().trim()));
            REDE_NASCER_SUPERVISORES.forEach(sup => {
              if (!lowerSet.has(sup.toLowerCase().trim())) {
                existingSups.push(sup);
                lowerSet.add(sup.toLowerCase().trim());
                changed = true;
              }
            });
            return { ...op, supervisores: existingSups };
          });
          localStorage.setItem(REDE_NASCER_SUPERVISORS_SEEDED_V7_KEY, 'true');
        }

        if (localStorage.getItem(OPS_JORNADA_370_V10_KEY) !== 'true') {
          list = list.map((op: Operation) => {
            if (!op.jornadaPadraoMin || op.jornadaPadraoMin === 380) {
              changed = true;
              return { ...op, jornadaPadraoMin: 370 };
            }
            return op;
          });
          localStorage.setItem(OPS_JORNADA_370_V10_KEY, 'true');
        }

        if (localStorage.getItem(REDE_NASCER_ABS_PAUSA_V14_KEY) !== 'true') {
          list = list.map((op: Operation) => {
            if (typeof op.contabilizarAbsPausa === 'boolean') return op;
            changed = true;
            return {
              ...op,
              contabilizarAbsPausa: op.id === 'rede-nascer'
            };
          });
          localStorage.setItem(REDE_NASCER_ABS_PAUSA_V14_KEY, 'true');
        }

        if (changed) {
          saveStoredOperations(list);
        }
        return list;
      }
    }
  } catch (e) {
    console.error('Failed to load operations from storage', e);
  }
  localStorage.setItem(OPS_SEEDED_V4_KEY, 'true');
  localStorage.setItem(OPERATIONS_SES_REMOVED_V5_KEY, 'true');
  localStorage.setItem(CAEMA_SUPERVISORS_SEEDED_V6_KEY, 'true');
  localStorage.setItem(REDE_NASCER_SUPERVISORS_SEEDED_V7_KEY, 'true');
  localStorage.setItem(OPS_JORNADA_370_V10_KEY, 'true');
  localStorage.setItem(REDE_NASCER_ABS_PAUSA_V14_KEY, 'true');
  return INITIAL_OPERATIONS;
}

export function saveStoredOperations(operations: Operation[]): void {
  try {
    localStorage.setItem(OPERATIONS_STORAGE_KEY, JSON.stringify(operations));
  } catch (e) {
    console.error('Failed to save operations to storage', e);
  }
}

export function loadStoredSelectedOperationId(): string {
  try {
    const saved = localStorage.getItem(SELECTED_OPERATION_STORAGE_KEY);
    if (saved && saved !== 'ses') return saved;
  } catch (e) {}
  return INITIAL_OPERATIONS[0]?.id || 'caern';
}

export function saveStoredSelectedOperationId(id: string): void {
  try {
    localStorage.setItem(SELECTED_OPERATION_STORAGE_KEY, id);
  } catch (e) {}
}

export function loadStoredSelectedMonthKey(): string {
  try {
    const saved = localStorage.getItem(SELECTED_MONTH_STORAGE_KEY);
    if (saved) {
      const { year, month } = parseMonthKey(saved);
      if (year >= MIN_YEAR && year <= MAX_YEAR && month >= 1 && month <= 12) {
        return saved;
      }
    }
  } catch (e) {}
  return getDefaultMonthKey();
}

export function saveStoredSelectedMonthKey(monthKey: string): void {
  try {
    localStorage.setItem(SELECTED_MONTH_STORAGE_KEY, monthKey);
  } catch (e) {}
}

export function loadStoredOperators(): Operator[] {
  try {
    const raw = localStorage.getItem(OPERATORS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        let normalized: Operator[] = parsed.map((op: Operator) => ({
          ...op,
          operacaoId: op.operacaoId || 'caern'
        }));
        if (localStorage.getItem(OPERATORS_SES_REMOVED_V5_KEY) !== 'true') {
          const filtered = normalized.filter((op: Operator) => op.operacaoId !== 'ses');
          if (filtered.length !== normalized.length) {
            normalized = filtered;
            saveStoredOperators(normalized);
          }
          localStorage.setItem(OPERATORS_SES_REMOVED_V5_KEY, 'true');
        }
        if (localStorage.getItem(CAEMA_OPERATORS_SEEDED_V6_KEY) !== 'true') {
          const existingIdSet = new Set(normalized.map(o => o.id));
          const existingCaemaNames = new Set(
            normalized
              .filter(o => o.operacaoId === 'caema')
              .map(o => o.nome.toLowerCase().trim())
          );
          const additions = INITIAL_CAEMA_OPERATORS.filter(
            op => !existingIdSet.has(op.id) && !existingCaemaNames.has(op.nome.toLowerCase().trim())
          );
          if (additions.length > 0) {
            normalized = [...normalized, ...additions];
            saveStoredOperators(normalized);
          }
          localStorage.setItem(CAEMA_OPERATORS_SEEDED_V6_KEY, 'true');
        }
        if (localStorage.getItem(REDE_NASCER_OPERATORS_SEEDED_V7_KEY) !== 'true') {
          const existingIdSet = new Set(normalized.map(o => o.id));
          const existingRnNames = new Set(
            normalized
              .filter(o => o.operacaoId === 'rede-nascer')
              .map(o => o.nome.toLowerCase().trim())
          );
          const additions = INITIAL_REDE_NASCER_OPERATORS.filter(
            op => !existingIdSet.has(op.id) && !existingRnNames.has(op.nome.toLowerCase().trim())
          );
          if (additions.length > 0) {
            normalized = [...normalized, ...additions];
            saveStoredOperators(normalized);
          }
          localStorage.setItem(REDE_NASCER_OPERATORS_SEEDED_V7_KEY, 'true');
        }
        if (localStorage.getItem(CAEMA_OPERATORS_BATCH2_SEEDED_V8_KEY) !== 'true') {
          const existingIdSet = new Set(normalized.map(o => o.id));
          const existingCaemaNames = new Set(
            normalized
              .filter(o => o.operacaoId === 'caema')
              .map(o => o.nome.toLowerCase().trim())
          );
          const additions = INITIAL_CAEMA_OPERATORS.filter(
            op => !existingIdSet.has(op.id) && !existingCaemaNames.has(op.nome.toLowerCase().trim())
          );
          if (additions.length > 0) {
            normalized = [...normalized, ...additions];
            saveStoredOperators(normalized);
          }
          localStorage.setItem(CAEMA_OPERATORS_BATCH2_SEEDED_V8_KEY, 'true');
        }
        if (localStorage.getItem(CAERN_OPERATORS_BATCH2_SEEDED_V9_KEY) !== 'true') {
          const existingIdSet = new Set(normalized.map(o => o.id));
          const additions = INITIAL_CAERN_BATCH2_OPERATORS.filter(
            op => !existingIdSet.has(op.id)
          );
          if (additions.length > 0) {
            normalized = [...normalized, ...additions];
            saveStoredOperators(normalized);
          }
          localStorage.setItem(CAERN_OPERATORS_BATCH2_SEEDED_V9_KEY, 'true');
        }
        if (localStorage.getItem(OPERATORS_JORNADA_370_V10_KEY) !== 'true') {
          let updatedAny = false;
          normalized = normalized.map((op: Operator) => {
            if (!op.jornadaMin || op.jornadaMin === 380) {
              updatedAny = true;
              return { ...op, jornadaMin: 370 };
            }
            return op;
          });
          if (updatedAny) {
            saveStoredOperators(normalized);
          }
          localStorage.setItem(OPERATORS_JORNADA_370_V10_KEY, 'true');
        }
        if (localStorage.getItem(CAERN_SAMARA_TRANSFER_V11_KEY) !== 'true') {
          let transferred = false;
          normalized = normalized.map((op: Operator) => {
            if (
              (op.operacaoId || 'caern') === 'caern' &&
              op.nome.trim().toUpperCase() === 'SAMARA VITÓRIA RUFINO DOS SANTOS' &&
              op.supervisor !== "MATHEUS D' ALMEIDA MARTINS"
            ) {
              transferred = true;
              return { ...op, supervisor: "MATHEUS D' ALMEIDA MARTINS" };
            }
            return op;
          });
          if (transferred) {
            saveStoredOperators(normalized);
          }
          localStorage.setItem(CAERN_SAMARA_TRANSFER_V11_KEY, 'true');
        }
        if (localStorage.getItem(CAERN_SAMARA_SHIFT_V12_KEY) !== 'true') {
          let shiftUpdated = false;
          normalized = normalized.map((op: Operator) => {
            if (
              (op.operacaoId || 'caern') === 'caern' &&
              op.nome.trim().toUpperCase() === 'SAMARA VITÓRIA RUFINO DOS SANTOS' &&
              (op.entrada !== '18:00:00' || op.saida !== '00:20:00')
            ) {
              shiftUpdated = true;
              return { ...op, entrada: '18:00:00', saida: '00:20:00' };
            }
            return op;
          });
          if (shiftUpdated) {
            saveStoredOperators(normalized);
          }
          localStorage.setItem(CAERN_SAMARA_SHIFT_V12_KEY, 'true');
        }
        if (localStorage.getItem(CAERN_ROSTER_SYNC_V13_KEY) !== 'true') {
          const nonCaernOps = normalized.filter((op: Operator) => (op.operacaoId || 'caern') !== 'caern');
          const oldCaernOps = normalized.filter((op: Operator) => (op.operacaoId || 'caern') === 'caern');
          const usedOldIds = new Set<string>();

          const findExistingCaernMatch = (targetName: string): Operator | undefined => {
            const targetKey = normalizeOpNameKey(targetName);
            const aliasKey = targetKey === 'MARIA EDUARDA DE LIMA NUNES' ? 'MARIA EDUARDA DE LIMA' : '';
            const match = oldCaernOps.find((op) => {
              if (usedOldIds.has(op.id)) return false;
              const k = normalizeOpNameKey(op.nome);
              return k === targetKey || (aliasKey !== '' && k === aliasKey);
            });
            if (match) usedOldIds.add(match.id);
            return match;
          };

          const syncedCaernOps: Operator[] = INITIAL_CAERN_OPERATORS.map((freshOp) => {
            const existing = findExistingCaernMatch(freshOp.nome);
            if (existing) {
              return {
                ...existing,
                nome: freshOp.nome,
                supervisor: freshOp.supervisor,
                entrada: freshOp.entrada,
                saida: freshOp.saida,
                jornadaMin: freshOp.jornadaMin,
                operacaoId: 'caern'
              };
            }
            return freshOp;
          });

          normalized = [...syncedCaernOps, ...nonCaernOps];
          saveStoredOperators(normalized);
          localStorage.setItem(CAERN_ROSTER_SYNC_V13_KEY, 'true');
        }
        return normalized;
      }
    }
  } catch (e) {
    console.error('Failed to load operators from storage', e);
  }
  localStorage.setItem(OPERATORS_SES_REMOVED_V5_KEY, 'true');
  localStorage.setItem(CAEMA_OPERATORS_SEEDED_V6_KEY, 'true');
  localStorage.setItem(REDE_NASCER_OPERATORS_SEEDED_V7_KEY, 'true');
  localStorage.setItem(CAEMA_OPERATORS_BATCH2_SEEDED_V8_KEY, 'true');
  localStorage.setItem(CAERN_OPERATORS_BATCH2_SEEDED_V9_KEY, 'true');
  localStorage.setItem(OPERATORS_JORNADA_370_V10_KEY, 'true');
  localStorage.setItem(CAERN_SAMARA_TRANSFER_V11_KEY, 'true');
  localStorage.setItem(CAERN_SAMARA_SHIFT_V12_KEY, 'true');
  localStorage.setItem(CAERN_ROSTER_SYNC_V13_KEY, 'true');
  return INITIAL_OPERATORS;
}

export function saveStoredOperators(operators: Operator[]): void {
  try {
    localStorage.setItem(OPERATORS_STORAGE_KEY, JSON.stringify(operators));
  } catch (e) {
    console.error('Failed to save operators to storage', e);
  }
}

export function loadStoredMonthlyDataByMonth(
  operators: Operator[]
): Record<string, Record<string, OperatorMonthlyData>> {
  const defaultKey = getDefaultMonthKey();
  const { year: defYear, month: defMonth } = parseMonthKey(defaultKey);

  try {
    const rawV2 = localStorage.getItem(MONTHLY_DATA_BY_MONTH_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2);
      if (parsed && typeof parsed === 'object') {
        if (localStorage.getItem(SAMPLE_CLEANED_FLAG_KEY) !== 'true') {
          let modified = false;
          const nextParsed: Record<string, Record<string, OperatorMonthlyData>> = { ...parsed };
          Object.keys(nextParsed).forEach((mKey) => {
            if (nextParsed[mKey] && hasOnlySeededSampleDeviations(nextParsed[mKey])) {
              nextParsed[mKey] = stripDeviationsFromMonthMap(nextParsed[mKey]);
              modified = true;
            }
          });
          localStorage.setItem(SAMPLE_CLEANED_FLAG_KEY, 'true');
          if (modified) {
            saveStoredMonthlyDataByMonth(nextParsed);
          }
          return nextParsed;
        }
        return parsed;
      }
    }

    // Migrate legacy single-month storage if it exists
    const rawLegacy = localStorage.getItem(MONTHLY_DATA_STORAGE_KEY);
    if (rawLegacy) {
      const legacyParsed = JSON.parse(rawLegacy);
      if (legacyParsed && typeof legacyParsed === 'object') {
        let normalizedMonth: Record<string, OperatorMonthlyData> = {};
        operators.forEach((op, idx) => {
          normalizedMonth[op.id] = normalizeOperatorMonthlyDays(
            legacyParsed[op.id],
            op.id,
            defYear,
            defMonth,
            idx
          );
        });
        if (
          localStorage.getItem(SAMPLE_CLEANED_FLAG_KEY) !== 'true' &&
          hasOnlySeededSampleDeviations(normalizedMonth)
        ) {
          normalizedMonth = stripDeviationsFromMonthMap(normalizedMonth);
        }
        localStorage.setItem(SAMPLE_CLEANED_FLAG_KEY, 'true');
        const migrated = { [defaultKey]: normalizedMonth };
        saveStoredMonthlyDataByMonth(migrated);
        return migrated;
      }
    }
  } catch (e) {
    console.error('Failed to load monthly data from storage', e);
  }

  localStorage.setItem(SAMPLE_CLEANED_FLAG_KEY, 'true');
  return {
    [defaultKey]: generateMonthDatasetForOperators(operators, defYear, defMonth, false)
  };
}

export function saveStoredMonthlyDataByMonth(
  dataByMonth: Record<string, Record<string, OperatorMonthlyData>>
): void {
  try {
    localStorage.setItem(MONTHLY_DATA_BY_MONTH_KEY, JSON.stringify(dataByMonth));
  } catch (e) {
    console.error('Failed to save monthly data by month to storage', e);
  }
}

export function loadStoredSelectedOperatorId(): string {
  try {
    const saved = localStorage.getItem(SELECTED_OPERATOR_STORAGE_KEY);
    if (saved) return saved;
  } catch (e) {}
  return INITIAL_OPERATORS[0]?.id || 'op-1';
}

export function saveStoredSelectedOperatorId(id: string): void {
  try {
    localStorage.setItem(SELECTED_OPERATOR_STORAGE_KEY, id);
  } catch (e) {}
}

export function loadStoredOperatorHistory(): Record<string, OperatorHistoryEvent[]> {
  try {
    const raw = localStorage.getItem(OPERATOR_HISTORY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    }
  } catch (e) {
    console.error('Failed to load operator history', e);
  }
  return {};
}

export function saveStoredOperatorHistory(history: Record<string, OperatorHistoryEvent[]>): void {
  try {
    localStorage.setItem(OPERATOR_HISTORY_STORAGE_KEY, JSON.stringify(history));
  } catch (e) {
    console.error('Failed to save operator history', e);
  }
}

export function loadStoredTransfers(): TransferRequest[] {
  try {
    const raw = localStorage.getItem(TRANSFERS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch (e) {
    console.error('Failed to load transfers', e);
  }
  return [];
}

export function saveStoredTransfers(transfers: TransferRequest[]): void {
  try {
    localStorage.setItem(TRANSFERS_STORAGE_KEY, JSON.stringify(transfers));
  } catch (e) {
    console.error('Failed to save transfers', e);
  }
}

export function loadStoredActiveSupervisorView(): string {
  try {
    const saved = localStorage.getItem(ACTIVE_SUPERVISOR_VIEW_KEY);
    if (saved) return saved;
  } catch (e) {}
  return 'gestor';
}

export function saveStoredActiveSupervisorView(sup: string): void {
  try {
    localStorage.setItem(ACTIVE_SUPERVISOR_VIEW_KEY, sup);
  } catch (e) {}
}

export function loadStoredDelayFollowUps(): DelayFollowUpRecord[] {
  try {
    const raw = localStorage.getItem(DELAY_FOLLOWUPS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch (e) {
    console.error('Failed to load delay follow-ups', e);
  }
  return [];
}

export function saveStoredDelayFollowUps(records: DelayFollowUpRecord[]): void {
  try {
    localStorage.setItem(DELAY_FOLLOWUPS_STORAGE_KEY, JSON.stringify(records));
  } catch (e) {
    console.error('Failed to save delay follow-ups', e);
  }
}

export function markAllMigrationsComplete(): void {
  localStorage.setItem(SAMPLE_CLEANED_FLAG_KEY, 'true');
  localStorage.setItem(OPS_SEEDED_V4_KEY, 'true');
  localStorage.setItem(OPERATIONS_SES_REMOVED_V5_KEY, 'true');
  localStorage.setItem(OPERATORS_SES_REMOVED_V5_KEY, 'true');
  localStorage.setItem(CAEMA_SUPERVISORS_SEEDED_V6_KEY, 'true');
  localStorage.setItem(CAEMA_OPERATORS_SEEDED_V6_KEY, 'true');
  localStorage.setItem(REDE_NASCER_SUPERVISORS_SEEDED_V7_KEY, 'true');
  localStorage.setItem(REDE_NASCER_OPERATORS_SEEDED_V7_KEY, 'true');
  localStorage.setItem(CAEMA_OPERATORS_BATCH2_SEEDED_V8_KEY, 'true');
  localStorage.setItem(CAERN_OPERATORS_BATCH2_SEEDED_V9_KEY, 'true');
  localStorage.setItem(OPS_JORNADA_370_V10_KEY, 'true');
  localStorage.setItem(OPERATORS_JORNADA_370_V10_KEY, 'true');
  localStorage.setItem(CAERN_SAMARA_TRANSFER_V11_KEY, 'true');
  localStorage.setItem(CAERN_SAMARA_SHIFT_V12_KEY, 'true');
  localStorage.setItem(CAERN_ROSTER_SYNC_V13_KEY, 'true');
  localStorage.setItem(REDE_NASCER_ABS_PAUSA_V14_KEY, 'true');
}

export function resetToDefaults(): {
  operations: Operation[];
  operators: Operator[];
  selectedMonthKey: string;
  monthlyDataByMonth: Record<string, Record<string, OperatorMonthlyData>>;
  operatorHistory: Record<string, OperatorHistoryEvent[]>;
  transfers: TransferRequest[];
} {
  localStorage.removeItem(OPERATIONS_STORAGE_KEY);
  localStorage.removeItem(SELECTED_OPERATION_STORAGE_KEY);
  localStorage.removeItem(OPERATORS_STORAGE_KEY);
  localStorage.removeItem(MONTHLY_DATA_STORAGE_KEY);
  localStorage.removeItem(MONTHLY_DATA_BY_MONTH_KEY);
  localStorage.removeItem(SELECTED_MONTH_STORAGE_KEY);
  localStorage.removeItem(SELECTED_OPERATOR_STORAGE_KEY);
  localStorage.removeItem(OPERATOR_HISTORY_STORAGE_KEY);
  localStorage.removeItem(TRANSFERS_STORAGE_KEY);
  localStorage.removeItem(DELAY_FOLLOWUPS_STORAGE_KEY);
  localStorage.removeItem(ACTIVE_SUPERVISOR_VIEW_KEY);

  const initialOperations = INITIAL_OPERATIONS;
  const initialOps = INITIAL_OPERATORS;
  const defaultKey = getDefaultMonthKey();
  const { year, month } = parseMonthKey(defaultKey);
  const initialMonth = generateMonthDatasetForOperators(initialOps, year, month, false);
  const initialByMonth = { [defaultKey]: initialMonth };

  markAllMigrationsComplete();
  saveStoredOperations(initialOperations);
  saveStoredOperators(initialOps);
  saveStoredMonthlyDataByMonth(initialByMonth);
  saveStoredSelectedOperationId(initialOperations[0].id);
  saveStoredSelectedMonthKey(defaultKey);
  saveStoredSelectedOperatorId(initialOps[0].id);

  return {
    operations: initialOperations,
    operators: initialOps,
    selectedMonthKey: defaultKey,
    monthlyDataByMonth: initialByMonth,
    operatorHistory: {},
    transfers: []
  };
}
