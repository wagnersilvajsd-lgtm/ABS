export type StatusType =
  | 'dia ok'
  | 'dia ok/atraso'
  | 'abono' // Declaração médica/universidade etc. (horas faltantes justificadas que GERAM ABS)
  | 'abono_legal' // Saída antecipada programada com banco de horas (NÃO gera ABS)
  | 'banco_horas_integral' // Dia integral em banco de horas (NÃO gera ABS)
  | 'folga_aniversario' // Folga aniversário (NÃO gera ABS)
  | 'abono_feriado' // Abono feriado municipal/estadual/nacional (NÃO gera ABS)
  | 'afastamento' // Afastamento médico/licença (NÃO gera ABS)
  | 'atestado'
  | 'falta'
  | 'folga'
  | 'suspensão';

export interface BreakWindow {
  inicio: string; // 'HH:MM'
  fim: string; // 'HH:MM'
}

export interface OperatorPausasSchedule {
  descanso1?: BreakWindow; // Pausa Descanso 1 (10 min)
  lanche?: BreakWindow; // Pausa Lanche (20 min)
  descanso2?: BreakWindow; // Pausa Descanso 2 (10 min)
}

export type BreakLogStatus = 'pendente' | 'realizada' | 'excedida';

export interface DailyBreakEntry {
  status: BreakLogStatus;
  inicioReal?: string; // 'HH:MM'
  fimReal?: string; // 'HH:MM'
  duracaoMin?: number; // actual minutes taken
}

export interface DayPausasRecord {
  descanso1?: DailyBreakEntry;
  lanche?: DailyBreakEntry;
  descanso2?: DailyBreakEntry;
}

export interface DayRecord {
  dia: number;
  status: StatusType;
  atraso: number; // in minutes
  abonoMin?: number; // missing minutes in 'abono' (generates ABS) or BH minutes in 'abono_legal' (no ABS)
  sourceMonthKey?: string; // 'YYYY-MM' origin month when viewing cross-month periods
  pausas?: DayPausasRecord; // daily NR-17 break registrations (10m, 20m, 10m)
  motivoObservacao?: string; // ajuste / motivo/observação importado do PontoMais ou editado manualmente
}

export interface PeriodFilterSelection {
  mode: 'single-month' | 'cross-month';
  days?: number[]; // day numbers (1..31) when mode === 'single-month'
  startDate?: string; // 'YYYY-MM-DD' when mode === 'cross-month'
  endDate?: string; // 'YYYY-MM-DD' when mode === 'cross-month'
}

export interface Operation {
  id: string;
  nome: string;
  cliente: string;
  logoUrl?: string;
  metaAbs: number; // e.g. 0.03 (3.00%)
  monthlyMetas?: Record<string, number>; // per-month overrides keyed by 'YYYY-MM', e.g. { '2026-11': 0.035 }
  jornadaPadraoMin: number; // typically 370 min/dia (base ABS)
  contabilizarAbsPausa?: boolean; // true = minutos excedidos nas pausas NR-17 somam no ABS
  descricao?: string;
  supervisores: string[];
}

export interface Operator {
  id: string;
  nome: string;
  supervisor: string;
  entrada: string;
  saida: string;
  jornadaMin: number; // typically 370 min/dia (base ABS)
  offDayOfWeek: number; // 1 = Dom, 2 = Seg, ..., 7 = Sáb
  operacaoId?: string; // id da operação vinculada (ex: 'caern')
  pausas?: OperatorPausasSchedule; // horário programado das pausas NR-17 (10m, 20m, 10m)
}

export type PedagogicalMeasureType =
  | 'feedback'
  | 'advertencia_verbal'
  | 'advertencia_escrita'
  | 'suspensao';

export type HistoryEventCategory = 'pedagogico' | 'transferencia' | 'horario';

export interface OperatorAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  dataUrl: string;
  uploadedAt: string;
}

export interface OperatorHistoryEvent {
  id: string;
  operatorId: string;
  category: HistoryEventCategory;
  measureType?: PedagogicalMeasureType;
  reason?: string;
  description: string;
  appliedBy: string;
  dateTime: string; // ISO timestamp
  suspensionDays?: number;
  fromSupervisor?: string;
  toSupervisor?: string;
  fromSchedule?: string;
  toSchedule?: string;
  transferStatus?: 'pendente' | 'aceita' | 'recusada';
  attachments?: OperatorAttachment[];
  delayFollowUpId?: string;
}

export type DelayJustificationStatus = 'em_analise' | 'justificado' | 'injustificado';
export type DelayFollowUpActionType =
  | 'acompanhamento'
  | 'feedback'
  | 'advertencia_verbal'
  | 'advertencia_escrita'
  | 'suspensao';

export interface DelayFollowUpRecord {
  id: string;
  operatorId: string;
  operatorName: string;
  operacaoId: string;
  supervisor: string;
  monthKey: string;
  occurrenceDate: string; // YYYY-MM-DD
  delayMinutes: number;
  delayReason: string;
  justificationStatus: DelayJustificationStatus;
  supervisorNotes: string;
  actionType: DelayFollowUpActionType;
  feedbackSummary?: string;
  suspensionDays?: number;
  attachments?: OperatorAttachment[];
  historyEventId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TransferRequest {
  id: string;
  operatorId: string;
  operatorName: string;
  operacaoId: string;
  fromSupervisor: string;
  toSupervisor: string;
  fromEntrada: string;
  fromSaida: string;
  fromJornadaMin: number;
  toEntrada: string;
  toSaida: string;
  toJornadaMin: number;
  requestedAt: string; // ISO timestamp
  requestedBy: string;
  reason: string;
  status: 'pendente' | 'aceita' | 'recusada';
  respondedAt?: string;
  responseNote?: string;
}

export interface OperatorMonthlyData {
  operatorId: string;
  dias: DayRecord[]; // Exact days of month (28, 29, 30, or 31)
}

export interface OperatorStats {
  minutosPerdidos: number;
  minutosEscalados: number;
  absMensal: number; // 0 to 1
  diasTrabalhados: number;
  diasFolga: number;
  diasFalta: number;
  diasAtestado: number;
  diasSuspensao: number;
  diasAtraso: number;
  diasAbono: number;
  minutosAbonados: number;
  diasAbonoLegal: number;
  minutosAbonoLegal: number;
  diasFolgaAniversario: number;
  diasAbonoFeriado: number;
  diasBancoHorasIntegral: number;
  diasAfastamento: number;
  minutosPausaExcedida: number;
}

export interface SupervisorStats {
  supervisor: string;
  totalOperadores: number;
  minutosPerdidos: number;
  minutosEscalados: number;
  absPercent: number; // 0 to 1
  operadores: Operator[];
}

export interface OperationSummary {
  totalOperadores: number;
  totalMinutosPerdidos: number;
  totalMinutosEscalados: number;
  absGeral: number;
  totalFaltas: number;
  totalAtestados: number;
  totalSuspensoes: number;
  totalMinutosAtraso: number;
  totalDiasAbono: number;
  totalMinutosAbonados: number;
  totalDiasAbonoLegal: number;
  totalMinutosAbonoLegal: number;
  totalFolgaAniversario: number;
  totalAbonoFeriado: number;
  totalBancoHorasIntegral: number;
  totalAfastamentos: number;
  totalMinutosPausaExcedida: number;
  supervisores: SupervisorStats[];
}
