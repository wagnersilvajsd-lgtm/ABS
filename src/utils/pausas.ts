import {
  BreakLogStatus,
  DailyBreakEntry,
  DayPausasRecord,
  DayRecord,
  OperatorPausasSchedule,
  StatusType
} from '../types/abs';

export type BreakKey = 'descanso1' | 'lanche' | 'descanso2';

export interface BreakDefinition {
  key: BreakKey;
  label: string;
  shortLabel: string;
  code: string;
  durationMin: number;
}

export const BREAK_DEFINITIONS: BreakDefinition[] = [
  {
    key: 'descanso1',
    label: 'Pausa Descanso 1',
    shortLabel: 'Descanso 1',
    code: 'D1',
    durationMin: 10
  },
  {
    key: 'lanche',
    label: 'Pausa Lanche',
    shortLabel: 'Lanche',
    code: 'L',
    durationMin: 20
  },
  {
    key: 'descanso2',
    label: 'Pausa Descanso 2',
    shortLabel: 'Descanso 2',
    code: 'D2',
    durationMin: 10
  }
];

export const BREAK_DEFINITION_MAP: Record<BreakKey, BreakDefinition> = {
  descanso1: BREAK_DEFINITIONS[0],
  lanche: BREAK_DEFINITIONS[1],
  descanso2: BREAK_DEFINITIONS[2]
};

export function parseTimeToMinutes(timeStr?: string): number | null {
  if (!timeStr) return null;
  const parts = timeStr.trim().split(':');
  if (parts.length < 2) return null;
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (isNaN(h) || isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function formatMinutesToHHMM(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function addMinutesToHHMM(startTime: string, addMin: number): string {
  const start = parseTimeToMinutes(startTime);
  if (start === null) return '';
  return formatMinutesToHHMM(start + addMin);
}

export function diffMinutesHHMM(startTime?: string, endTime?: string): number | null {
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  if (start === null || end === null) return null;
  let diff = end - start;
  if (diff < 0) diff += 1440;
  return diff;
}

export function suggestOperatorPausas(entrada: string, saida: string): OperatorPausasSchedule {
  const startMin = parseTimeToMinutes(entrada) ?? 8 * 60;
  const rawEnd = parseTimeToMinutes(saida);
  let shiftDuration = 380;
  if (rawEnd !== null) {
    shiftDuration = rawEnd - startMin;
    if (shiftDuration <= 0) shiftDuration += 1440;
    if (shiftDuration < 120) shiftDuration = 380;
  }

  const round5 = (mins: number) => Math.round(mins / 5) * 5;
  const d1Start = startMin + round5(shiftDuration * 0.24);
  const lancheStart = startMin + round5(shiftDuration * 0.48);
  const d2Start = startMin + round5(shiftDuration * 0.76);

  return {
    descanso1: {
      inicio: formatMinutesToHHMM(d1Start),
      fim: formatMinutesToHHMM(d1Start + 10)
    },
    lanche: {
      inicio: formatMinutesToHHMM(lancheStart),
      fim: formatMinutesToHHMM(lancheStart + 20)
    },
    descanso2: {
      inicio: formatMinutesToHHMM(d2Start),
      fim: formatMinutesToHHMM(d2Start + 10)
    }
  };
}

export function isWorkingDayForBreaks(status: StatusType): boolean {
  return (
    status === 'dia ok' ||
    status === 'dia ok/atraso' ||
    status === 'abono' ||
    status === 'abono_legal'
  );
}

export function normalizeBreakEntry(
  key: BreakKey,
  entry: DailyBreakEntry | undefined,
  scheduled?: OperatorPausasSchedule
): DailyBreakEntry {
  const def = BREAK_DEFINITION_MAP[key];
  const scheduledWin = scheduled?.[key];
  if (!entry) {
    return {
      status: 'pendente',
      inicioReal: scheduledWin?.inicio || '',
      fimReal: scheduledWin?.fim || '',
      duracaoMin: def.durationMin
    };
  }
  return {
    status: entry.status || 'pendente',
    inicioReal: entry.inicioReal ?? scheduledWin?.inicio ?? '',
    fimReal: entry.fimReal ?? scheduledWin?.fim ?? '',
    duracaoMin: entry.duracaoMin !== undefined ? entry.duracaoMin : def.durationMin
  };
}

export function createCompletedDayPausas(
  scheduled?: OperatorPausasSchedule,
  existing?: DayPausasRecord
): DayPausasRecord {
  const next: DayPausasRecord = {};
  BREAK_DEFINITIONS.forEach((def) => {
    const cur = existing?.[def.key];
    if (cur?.status === 'excedida') {
      next[def.key] = cur;
      return;
    }
    const schedWin = scheduled?.[def.key];
    const inicioReal = cur?.inicioReal || schedWin?.inicio || '';
    const fimReal =
      cur?.fimReal ||
      schedWin?.fim ||
      (inicioReal ? addMinutesToHHMM(inicioReal, def.durationMin) : '');
    next[def.key] = {
      status: 'realizada',
      inicioReal,
      fimReal,
      duracaoMin: def.durationMin
    };
  });
  return next;
}

export function getNextQuickBreakEntry(
  key: BreakKey,
  current: DailyBreakEntry | undefined,
  scheduled?: OperatorPausasSchedule
): DailyBreakEntry {
  const def = BREAK_DEFINITION_MAP[key];
  const schedWin = scheduled?.[key];
  const currentStatus: BreakLogStatus = current?.status || 'pendente';
  if (currentStatus === 'pendente') {
    const inicioReal = current?.inicioReal || schedWin?.inicio || '';
    const fimReal =
      current?.fimReal ||
      schedWin?.fim ||
      (inicioReal ? addMinutesToHHMM(inicioReal, def.durationMin) : '');
    return {
      status: 'realizada',
      inicioReal,
      fimReal,
      duracaoMin: def.durationMin
    };
  }
  return {
    status: 'pendente',
    inicioReal: schedWin?.inicio || current?.inicioReal || '',
    fimReal: schedWin?.fim || current?.fimReal || '',
    duracaoMin: def.durationMin
  };
}

export interface OperatorBreakSummary {
  workingDays: number;
  descanso1Done: number;
  lancheDone: number;
  descanso2Done: number;
  fullyRegisteredDays: number;
  exceededCount: number;
  exceededExtraMin: number;
}

export function getDayBreakExceededMinutes(
  d: Pick<DayRecord, 'status' | 'pausas'>
): number {
  if (!isWorkingDayForBreaks(d.status) || !d.pausas) return 0;
  let extraMin = 0;
  BREAK_DEFINITIONS.forEach((def) => {
    const entry = d.pausas?.[def.key];
    if (!entry) return;
    if (entry.status === 'excedida' || entry.status === 'realizada') {
      const actual = entry.duracaoMin ?? def.durationMin;
      if (actual > def.durationMin) {
        extraMin += actual - def.durationMin;
      }
    }
  });
  return extraMin;
}

export function computeOperatorBreakSummary(dias: DayRecord[]): OperatorBreakSummary {
  let workingDays = 0;
  let descanso1Done = 0;
  let lancheDone = 0;
  let descanso2Done = 0;
  let fullyRegisteredDays = 0;
  let exceededCount = 0;
  let exceededExtraMin = 0;

  dias.forEach((d) => {
    if (!isWorkingDayForBreaks(d.status)) return;
    workingDays++;

    const d1 = d.pausas?.descanso1;
    const l = d.pausas?.lanche;
    const d2 = d.pausas?.descanso2;

    const isDone = (entry?: DailyBreakEntry) =>
      entry?.status === 'realizada' || entry?.status === 'excedida';

    const d1Ok = isDone(d1);
    const lOk = isDone(l);
    const d2Ok = isDone(d2);

    if (d1Ok) descanso1Done++;
    if (lOk) lancheDone++;
    if (d2Ok) descanso2Done++;
    if (d1Ok && lOk && d2Ok) fullyRegisteredDays++;

    const entries: Array<[BreakKey, DailyBreakEntry | undefined]> = [
      ['descanso1', d1],
      ['lanche', l],
      ['descanso2', d2]
    ];
    entries.forEach(([key, entry]) => {
      if (entry?.status === 'excedida' || entry?.status === 'realizada') {
        const expected = BREAK_DEFINITION_MAP[key].durationMin;
        const actual = entry.duracaoMin ?? expected;
        if (actual > expected) {
          exceededCount++;
          exceededExtraMin += actual - expected;
        }
      }
    });
  });

  return {
    workingDays,
    descanso1Done,
    lancheDone,
    descanso2Done,
    fullyRegisteredDays,
    exceededCount,
    exceededExtraMin
  };
}

export function formatSchedulePausasCompact(pausas?: OperatorPausasSchedule): string {
  if (!pausas) return 'Não definidas';
  const parts: string[] = [];
  if (pausas.descanso1?.inicio) {
    parts.push(`D1 ${pausas.descanso1.inicio}`);
  }
  if (pausas.lanche?.inicio) {
    parts.push(`L ${pausas.lanche.inicio}`);
  }
  if (pausas.descanso2?.inicio) {
    parts.push(`D2 ${pausas.descanso2.inicio}`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'Não definidas';
}
