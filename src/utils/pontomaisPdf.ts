import * as pdfjsLib from 'pdfjs-dist';
import {
  DailyBreakEntry,
  DayPausasRecord,
  DayRecord,
  Operator,
  StatusType
} from '../types/abs';
import { formatMonthKey } from './calendar';
import {
  BREAK_DEFINITION_MAP,
  BreakKey,
  diffMinutesHHMM,
  isWorkingDayForBreaks,
  parseTimeToMinutes
} from './pausas';

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
}

export interface PdfTextToken {
  x: number;
  y: number;
  text: string;
}

export interface PontomaisDayRow {
  dateIso: string; // YYYY-MM-DD
  dateLabel: string; // DD/MM/YYYY
  weekdayPdf: string; // Seg, Ter, ...
  monthKey: string; // YYYY-MM
  dia: number;
  entrada1?: string;
  saida1?: string;
  entrada2?: string;
  saida2?: string;
  entrada3?: string;
  saida3?: string;
  entrada4?: string;
  saida4?: string;
  creditoMin: number;
  debitoMin: number;
  intervaloMin: number;
  horasNormaisMin: number;
  extra50Min: number;
  extra100Min: number;
  motivoObservacao: string;
  status: StatusType;
  atraso: number;
  abonoMin?: number;
  pausas?: DayPausasRecord;
  isEntryDelayCompensated?: boolean;
  entryDelayCompensatedMin?: number;
}

export interface PontomaisOperatorReport {
  pageNumbers: number[];
  colaboradorPdf: string;
  supervisorFiltro?: string;
  supervisorPdf?: string;
  departamentoPdf?: string;
  suggestedEntrada?: string;
  suggestedSaida?: string;
  suggestedJornadaMin?: number;
  periodoInicio?: string;
  periodoFim?: string;
  rows: PontomaisDayRow[];
  matchedOperatorId: string | null;
  matchedScore: number;
  matchReason: string;
}

export interface PontomaisParseResult {
  totalPages: number;
  supervisorFiltro?: string;
  detectedSupervisors: string[];
  periodoInicio?: string;
  periodoFim?: string;
  reports: PontomaisOperatorReport[];
}

export interface PontomaisParseOptions {
  targetSupervisor?: string;
  compensateEntryDelayWhenMotivoAtraso?: boolean;
  importBreaks?: boolean;
}

const DATE_ROW_REGEX = /^(Seg|Ter|Qua|Qui|Sex|S[áa]b|Dom),?\s*(\d{2}\/\d{2}\/\d{4})$/i;
const HHMM_REGEX = /^\d{1,2}:\d{2}$/;

const PT_STOPWORDS = new Set(['DA', 'DE', 'DO', 'DOS', 'DAS', 'E']);

function normalizeText(value: string): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function phoneticNormalizeToken(token: string): string {
  return token
    .replace(/LL/g, 'L')
    .replace(/NN/g, 'N')
    .replace(/TT/g, 'T')
    .replace(/SS/g, 'S')
    .replace(/CC/g, 'C')
    .replace(/TH/g, 'T')
    .replace(/PH/g, 'F')
    .replace(/EE/g, 'I')
    .replace(/H/g, '')
    .replace(/K/g, 'C')
    .replace(/Y/g, 'I')
    .replace(/W/g, 'V');
}

function getCoreTokens(name: string): string[] {
  return normalizeText(name)
    .split(' ')
    .filter((t) => t.length > 0 && !PT_STOPWORDS.has(t));
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  return dp[n];
}

function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const pa = phoneticNormalizeToken(a);
  const pb = phoneticNormalizeToken(b);
  if (pa === pb) return 0.96;
  const maxLen = Math.max(pa.length, pb.length);
  if (maxLen === 0) return 0;
  const dist = levenshtein(pa, pb);
  const sim = 1 - dist / maxLen;
  return sim >= 0.65 ? sim : 0;
}

export function matchPontomaisOperator(
  pdfName: string,
  operators: Operator[],
  preferredSupervisor?: string
): { operatorId: string | null; score: number; reason: string } {
  const normPdf = normalizeText(pdfName);
  if (!normPdf || operators.length === 0) {
    return { operatorId: null, score: 0, reason: 'Sem correspondência' };
  }

  const pdfTokens = getCoreTokens(pdfName);
  const normPrefSup = preferredSupervisor ? normalizeText(preferredSupervisor) : '';

  let bestId: string | null = null;
  let bestScore = 0;
  let bestReason = 'Sem correspondência';

  for (const op of operators) {
    const normOp = normalizeText(op.nome);
    const opTokens = getCoreTokens(op.nome);
    const sameSup =
      normPrefSup.length > 0 && normalizeText(op.supervisor) === normPrefSup;
    const supBonus = sameSup ? 0.04 : 0;

    let baseScore = 0;
    let reason = '';

    if (normOp === normPdf) {
      baseScore = 1.0;
      reason = 'Nome exato';
    } else if (opTokens.join(' ') === pdfTokens.join(' ')) {
      baseScore = 0.98;
      reason = 'Correspondência exata';
    } else if (
      opTokens.length >= 2 &&
      opTokens.length < pdfTokens.length &&
      opTokens.every((t, idx) => tokenSimilarity(t, pdfTokens[idx] || '') >= 0.88)
    ) {
      // Prefix name saved shortened in app (e.g. "WISLANNY MARIA" <-> "WISLANNY MARIA DA SILVA SANTANA")
      baseScore = 0.92;
      reason = 'Nome abreviado';
    } else if (opTokens.length >= 2 && pdfTokens.length >= 2) {
      // Ordered matching allowing 1-letter middle initials (e.g. "KAUANNE KARLA M R DA SILVA")
      let pIdx = 0;
      let matchedWeight = 0;
      let matchedCount = 0;

      for (const ot of opTokens) {
        let bestLocal = 0;
        let bestLocalIdx = -1;

        for (let j = pIdx; j < pdfTokens.length; j++) {
          const pt = pdfTokens[j];
          if (ot.length === 1 && pt.startsWith(ot)) {
            bestLocal = 0.9;
            bestLocalIdx = j;
            break;
          }
          if (pt.length === 1 && ot.startsWith(pt)) {
            bestLocal = 0.9;
            bestLocalIdx = j;
            break;
          }
          const sim = tokenSimilarity(ot, pt);
          if (sim > bestLocal) {
            bestLocal = sim;
            bestLocalIdx = j;
          }
        }

        if (bestLocal >= 0.72 && bestLocalIdx !== -1) {
          matchedWeight += bestLocal;
          matchedCount += 1;
          pIdx = bestLocalIdx + 1;
        }
      }

      const coverageOp = matchedCount / opTokens.length;
      const firstSim = tokenSimilarity(opTokens[0], pdfTokens[0]);
      if (coverageOp >= 0.75 && firstSim >= 0.65) {
        baseScore = (matchedWeight / opTokens.length) * 0.94;
        reason = matchedCount === opTokens.length ? 'Correspondência por iniciais/fonética' : 'Nome aproximado';
      }
    }

    const finalScore = baseScore > 0 ? Math.min(1, baseScore + supBonus) : 0;
    if (finalScore > bestScore) {
      bestScore = finalScore;
      bestId = op.id;
      bestReason = reason;
    }
  }

  if (bestScore < 0.72) {
    return { operatorId: null, score: bestScore, reason: 'Não encontrado automaticamente' };
  }

  return { operatorId: bestId, score: bestScore, reason: bestReason };
}

export function hhmmToMinutes(value?: string): number {
  if (!value) return 0;
  const trimmed = value.trim();
  const sign = trimmed.startsWith('-') ? -1 : 1;
  const clean = trimmed.replace(/^[+-]/, '');
  const parts = clean.split(':');
  if (parts.length < 2) return 0;
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (isNaN(h) || isNaN(m)) return 0;
  return sign * (h * 60 + m);
}

interface ColumnLayout {
  dataX: number;
  punchXs: number[]; // 8 slots: e1, s1, e2, s2, e3, s3, e4, s4
  creditoX: number;
  debitoX: number;
  intervaloX: number;
  normaisX: number;
  he1X: number;
  he2X: number;
  adicionalX: number;
  saldoX: number;
  motivoX: number;
}

const DEFAULT_LAYOUT: ColumnLayout = {
  dataX: 32,
  punchXs: [84, 111, 137, 164, 190, 216, 243, 269],
  creditoX: 296,
  debitoX: 322,
  intervaloX: 348,
  normaisX: 375,
  he1X: 402,
  he2X: 430,
  adicionalX: 458,
  saldoX: 486,
  motivoX: 512
};

function detectColumnLayout(tokens: PdfTextToken[]): { layout: ColumnLayout; headerY: number } {
  const dataToken = tokens.find((t) => normalizeText(t.text) === 'DATA' && t.x < 60 && t.y > 680);
  const headerY = dataToken ? dataToken.y : 728;

  const headerTokens = tokens
    .filter((t) => Math.abs(t.y - headerY) <= 4)
    .sort((a, b) => a.x - b.x);

  if (headerTokens.length < 10) {
    return { layout: DEFAULT_LAYOUT, headerY };
  }

  const findX = (predicate: (norm: string, t: PdfTextToken) => boolean, fallback: number) => {
    const found = headerTokens.find((t) => predicate(normalizeText(t.text), t));
    return found ? found.x : fallback;
  };

  const entradas = headerTokens.filter((t) => normalizeText(t.text) === 'ENTRADA');
  const s1 = headerTokens.find((t) => normalizeText(t.text).includes('1') && normalizeText(t.text).includes('SAIDA'));
  const s2 = headerTokens.find((t) => normalizeText(t.text).includes('2') && normalizeText(t.text).includes('SAIDA'));
  const s3 = headerTokens.find((t) => normalizeText(t.text).includes('3') && normalizeText(t.text).includes('SAIDA'));
  const s4 = headerTokens.find((t) => normalizeText(t.text).includes('4') && normalizeText(t.text).includes('SAIDA'));

  const punchXs = [
    entradas[0]?.x ?? DEFAULT_LAYOUT.punchXs[0],
    s1?.x ?? DEFAULT_LAYOUT.punchXs[1],
    entradas[1]?.x ?? DEFAULT_LAYOUT.punchXs[2],
    s2?.x ?? DEFAULT_LAYOUT.punchXs[3],
    entradas[2]?.x ?? DEFAULT_LAYOUT.punchXs[4],
    s3?.x ?? DEFAULT_LAYOUT.punchXs[5],
    entradas[3]?.x ?? DEFAULT_LAYOUT.punchXs[6],
    s4?.x ?? DEFAULT_LAYOUT.punchXs[7]
  ];

  const layout: ColumnLayout = {
    dataX: dataToken?.x ?? DEFAULT_LAYOUT.dataX,
    punchXs,
    creditoX: findX((n) => n === 'CREDITO', DEFAULT_LAYOUT.creditoX),
    debitoX: findX((n) => n === 'DEBITO', DEFAULT_LAYOUT.debitoX),
    intervaloX: findX((n) => n === 'INTERVALO', DEFAULT_LAYOUT.intervaloX),
    normaisX: findX((n) => n === 'NORMAIS', DEFAULT_LAYOUT.normaisX),
    he1X: findX((n) => n === '50', DEFAULT_LAYOUT.he1X),
    he2X: findX((n) => n === '100', DEFAULT_LAYOUT.he2X),
    adicionalX: findX((n) => n === 'NOTURNO', DEFAULT_LAYOUT.adicionalX),
    saldoX: findX((n) => n === 'SALDO', DEFAULT_LAYOUT.saldoX),
    motivoX: findX((n) => n.includes('MOTIVO'), DEFAULT_LAYOUT.motivoX)
  };

  return { layout, headerY };
}

function buildBreakEntry(key: BreakKey, inicioReal?: string, fimReal?: string): DailyBreakEntry | undefined {
  if (!inicioReal || !fimReal) return undefined;
  const duracao = diffMinutesHHMM(inicioReal, fimReal);
  if (duracao === null || duracao < 0 || duracao > 240) return undefined;
  const expected = BREAK_DEFINITION_MAP[key].durationMin;
  return {
    status: duracao > expected ? 'excedida' : 'realizada',
    inicioReal,
    fimReal,
    duracaoMin: duracao
  };
}

function mapPontomaisDayStatus(
  params: {
    motivoObservacao: string;
    debitoMin: number;
    creditoMin: number;
    horasNormaisMin: number;
    entrada1?: string;
    hasAnyPunch: boolean;
    jornadaMin: number;
    entradaEscala?: string;
  },
  options: PontomaisParseOptions
): {
  status: StatusType;
  atraso: number;
  abonoMin?: number;
  isEntryDelayCompensated?: boolean;
  entryDelayCompensatedMin?: number;
} {
  const normMotivo = normalizeText(params.motivoObservacao);
  const clampedDebito = Math.max(0, Math.min(params.jornadaMin, params.debitoMin));

  // Optional entry delay calculation when supervisor compensated at end of shift
  let entryDelayCompensatedMin = 0;
  if (params.entrada1 && params.entradaEscala) {
    const actualEntry = parseTimeToMinutes(params.entrada1);
    const schedEntry = parseTimeToMinutes(params.entradaEscala);
    if (actualEntry !== null && schedEntry !== null) {
      let diff = actualEntry - schedEntry;
      if (diff < -720) diff += 1440;
      if (diff > 5 && diff <= 180) {
        entryDelayCompensatedMin = diff;
      }
    }
  }

  // 1. Explicit non-working / special classifications in Motivo/Observação
  const prefixMotivo = normalizeText(params.motivoObservacao.split('|')[0] || '');

  if (/\bSUSPENS(AO|OES)?\b/.test(normMotivo)) {
    return { status: 'suspensão', atraso: 0 };
  }

  if (/\bAFASTAMENTO\b/.test(normMotivo)) {
    return { status: 'afastamento', atraso: 0 };
  }

  if (/\bATESTADO\b/.test(prefixMotivo) || (/\bATESTADO\b/.test(normMotivo) && params.horasNormaisMin === 0)) {
    return { status: 'atestado', atraso: 0 };
  }

  if (/\bANIVERSARIO\b/.test(normMotivo)) {
    return { status: 'folga_aniversario', atraso: 0 };
  }

  if (/\bFOLGA\b/.test(prefixMotivo) || (/\bFOLGA\b/.test(normMotivo) && params.horasNormaisMin === 0)) {
    return { status: 'folga', atraso: 0 };
  }

  const isHolidayMotivo =
    /\bFERIAD[OA]S?\b/.test(normMotivo) ||
    (!/\bDECLARACAO\b/.test(normMotivo) &&
      /\b(?:MUNICIPAL|ESTADUAL|ESTATUAL|NACIONAL)\b/.test(normMotivo));

  if (isHolidayMotivo && !params.hasAnyPunch && params.horasNormaisMin === 0) {
    return { status: 'abono_feriado', atraso: 0 };
  }

  if (
    /\bSAIDA AUTORIZ/.test(normMotivo) ||
    /\bABONO LEGAL\b/.test(normMotivo)
  ) {
    if (params.horasNormaisMin === 0 && !params.hasAnyPunch && params.debitoMin > 0) {
      return { status: 'banco_horas_integral', atraso: 0 };
    }
    return {
      status: 'abono_legal',
      atraso: 0,
      abonoMin: clampedDebito
    };
  }

  if (
    (/\bBANCO DE HORAS\b/.test(normMotivo) || /\bCOMPENSACAO\b/.test(normMotivo)) &&
    params.horasNormaisMin === 0 &&
    !params.hasAnyPunch
  ) {
    return { status: 'banco_horas_integral', atraso: 0 };
  }

  if (
    (/\bFALTAS?\b/.test(prefixMotivo) || /\bFALTA JUSTIFICADA\b/.test(normMotivo)) &&
    params.horasNormaisMin === 0
  ) {
    return { status: 'falta', atraso: 0 };
  }

  if (
    (/\bDECLARACAO\b/.test(normMotivo) || (/\bABONO\b/.test(normMotivo) && !/\bLEGAL\b/.test(normMotivo))) &&
    params.debitoMin > 0
  ) {
    return {
      status: 'abono',
      atraso: 0,
      abonoMin: clampedDebito
    };
  }

  // 2. Unjustified full-day absence (no punches, 0 normal hours, full debit)
  if (!params.hasAnyPunch && params.horasNormaisMin === 0 && params.debitoMin > 0) {
    return { status: 'falta', atraso: 0 };
  }

  // 3. Partial debit on a working day -> Atraso
  if (params.debitoMin > 0) {
    return {
      status: 'dia ok/atraso',
      atraso: clampedDebito
    };
  }

  // 4. Optional fallback when Pontomais motivo says "ATRASO" but shift was compensated (Débito = 00:00)
  const hasAtrasoMotivo = normMotivo.includes('ATRASO') && entryDelayCompensatedMin > 0;
  if (hasAtrasoMotivo && options.compensateEntryDelayWhenMotivoAtraso) {
    return {
      status: 'dia ok/atraso',
      atraso: Math.min(params.jornadaMin, entryDelayCompensatedMin),
      isEntryDelayCompensated: true,
      entryDelayCompensatedMin
    };
  }

  return {
    status: 'dia ok',
    atraso: 0,
    ...(hasAtrasoMotivo ? { isEntryDelayCompensated: true, entryDelayCompensatedMin } : {})
  };
}

function assignTimeColumn(x: number, layout: ColumnLayout): { kind: 'punch'; index: number } | { kind: 'summary'; field: 'credito' | 'debito' | 'intervalo' | 'normais' | 'he1' | 'he2' | 'adicional' | 'saldo' } | null {
  const candidates: Array<{ x: number; target: ReturnType<typeof assignTimeColumn> }> = [
    ...layout.punchXs.map((px, idx) => ({ x: px, target: { kind: 'punch' as const, index: idx } })),
    { x: layout.creditoX, target: { kind: 'summary' as const, field: 'credito' as const } },
    { x: layout.debitoX, target: { kind: 'summary' as const, field: 'debito' as const } },
    { x: layout.intervaloX, target: { kind: 'summary' as const, field: 'intervalo' as const } },
    { x: layout.normaisX, target: { kind: 'summary' as const, field: 'normais' as const } },
    { x: layout.he1X, target: { kind: 'summary' as const, field: 'he1' as const } },
    { x: layout.he2X, target: { kind: 'summary' as const, field: 'he2' as const } },
    { x: layout.adicionalX, target: { kind: 'summary' as const, field: 'adicional' as const } },
    { x: layout.saldoX, target: { kind: 'summary' as const, field: 'saldo' as const } }
  ];

  let bestDist = Infinity;
  let bestTarget: ReturnType<typeof assignTimeColumn> = null;
  for (const c of candidates) {
    const dist = Math.abs(x - c.x);
    if (dist < bestDist) {
      bestDist = dist;
      bestTarget = c.target;
    }
  }
  return bestDist <= 16 ? bestTarget : null;
}

const GENERIC_SUPERVISOR_VALUES = new Set([
  'TODOS',
  'TODAS',
  'GERAL',
  'ATIVOS',
  'ATIVO',
  'NENHUM',
  'NENHUMA',
  'ALL'
]);

function isValidSupervisorName(val?: string): val is string {
  if (!val) return false;
  const trimmed = val.trim();
  if (trimmed.length < 3) return false;
  if (trimmed.includes(',')) return false;
  const norm = normalizeText(trimmed);
  if (!norm || GENERIC_SUPERVISOR_VALUES.has(norm)) return false;
  if (/^\d+$/.test(norm)) return false;
  return true;
}

function extractLabeledHeaderField(
  sortedTokens: PdfTextToken[],
  labelNormSet: Set<string>,
  inlineRegex: RegExp,
  minY = 640
): string {
  const inlineTok = sortedTokens.find(
    (t) => t.y >= minY && inlineRegex.test(t.text.trim())
  );
  if (inlineTok) {
    const m = inlineTok.text.trim().match(inlineRegex);
    if (m?.[1]?.trim()) return m[1].trim();
  }

  const labelIdx = sortedTokens.findIndex(
    (t) => t.y >= minY && labelNormSet.has(normalizeText(t.text))
  );
  if (labelIdx !== -1) {
    const labelTok = sortedTokens[labelIdx];
    const sameLine = sortedTokens
      .filter((t, i) => i !== labelIdx && Math.abs(t.y - labelTok.y) <= 4 && t.x > labelTok.x)
      .sort((a, b) => a.x - b.x)
      .map((t) => t.text.trim())
      .join(' ')
      .replace(/^[:\-]\s*/, '')
      .trim();
    if (sameLine) return sameLine;
  }
  return '';
}

function inferScheduleFromRows(rows: PontomaisDayRow[]): {
  suggestedEntrada?: string;
  suggestedSaida?: string;
  suggestedJornadaMin?: number;
} {
  const entradaCounts = new Map<string, number>();
  const saidaCounts = new Map<string, number>();

  for (const r of rows) {
    if (r.entrada1 && HHMM_REGEX.test(r.entrada1)) {
      const val = `${r.entrada1.padStart(5, '0')}:00`;
      entradaCounts.set(val, (entradaCounts.get(val) || 0) + 1);
    }
    if (r.saida4 && HHMM_REGEX.test(r.saida4)) {
      const val = `${r.saida4.padStart(5, '0')}:00`;
      saidaCounts.set(val, (saidaCounts.get(val) || 0) + 1);
    }
  }

  const pickTop = (map: Map<string, number>): string | undefined => {
    let best: string | undefined;
    let bestCount = 0;
    map.forEach((count, key) => {
      if (count > bestCount) {
        best = key;
        bestCount = count;
      }
    });
    return best;
  };

  const suggestedEntrada = pickTop(entradaCounts);
  const suggestedSaida = pickTop(saidaCounts);
  let suggestedJornadaMin: number | undefined;
  if (suggestedEntrada && suggestedSaida) {
    const start = parseTimeToMinutes(suggestedEntrada.slice(0, 5));
    const end = parseTimeToMinutes(suggestedSaida.slice(0, 5));
    if (start !== null && end !== null) {
      let span = end - start;
      if (span <= 0) span += 1440;
      if (span >= 180 && span <= 720) {
        // Pontomais shifts of 6h20 (380m gross) correspond to 370m effective base in JSD
        suggestedJornadaMin = span === 380 ? 370 : span;
      }
    }
  }

  return { suggestedEntrada, suggestedSaida, suggestedJornadaMin };
}

export function recomputePontomaisMatching(
  result: PontomaisParseResult,
  operators: Operator[],
  targetSupervisor?: string
): PontomaisParseResult {
  const supSet = new Set<string>();
  const reports = result.reports.map((rep) => {
    const match = matchPontomaisOperator(
      rep.colaboradorPdf,
      operators,
      targetSupervisor || rep.supervisorPdf
    );
    const matchedOp = match.operatorId
      ? operators.find((o) => o.id === match.operatorId)
      : undefined;
    const effectiveSup = rep.supervisorPdf || matchedOp?.supervisor;
    if (effectiveSup && isValidSupervisorName(effectiveSup)) {
      supSet.add(effectiveSup);
    }
    return {
      ...rep,
      matchedOperatorId: match.operatorId,
      matchedScore: match.score,
      matchReason: match.reason
    };
  });

  return {
    ...result,
    detectedSupervisors: Array.from(supSet),
    reports
  };
}

export function parsePontomaisPages(
  pages: Array<{ pageNumber: number; tokens: PdfTextToken[] }>,
  operators: Operator[],
  options: PontomaisParseOptions = {}
): PontomaisParseResult {
  const distinctFilterSupervisors = new Set<string>();
  let detectedInicio: string | undefined;
  let detectedFim: string | undefined;

  const groupedByCollaborator = new Map<string, PontomaisOperatorReport>();
  let lastCollaboratorKey: string | null = null;

  for (const page of pages) {
    const sorted = [...page.tokens].sort((a, b) => b.y - a.y || a.x - b.x);
    const { layout, headerY } = detectColumnLayout(sorted);
    const headerMinY = Math.max(640, headerY + 4);

    // Extract page metadata
    const pageCollaborator = extractLabeledHeaderField(
      sorted,
      new Set(['COLABORADOR']),
      /^Colaborador\s*:\s*(.+)$/i,
      headerMinY
    );

    let pageSupervisor: string | undefined;
    const filterTok = sorted.find((t) => /Filtro por:/i.test(t.text));
    if (filterTok) {
      const sameFilterLine = sorted
        .filter((t) => Math.abs(t.y - filterTok.y) <= 4 && t.x >= filterTok.x)
        .sort((a, b) => a.x - b.x)
        .map((t) => t.text.trim())
        .join(' ');
      const m = sameFilterLine.match(/(?:Equipe|Supervisor|L[íi]der|Gestor)\s*[-:]\s*([^|;\n]+)/i);
      if (m?.[1] && isValidSupervisorName(m[1])) {
        pageSupervisor = m[1].trim();
        distinctFilterSupervisors.add(pageSupervisor);
      }
    }

    if (!pageSupervisor) {
      const explicitSup = extractLabeledHeaderField(
        sorted,
        new Set(['EQUIPE', 'SUPERVISOR', 'GESTOR', 'LIDER', 'RESPONSAVEL']),
        /^(?:Equipe|Supervisor|Gestor|L[íi]der|Respons[áa]vel)\s*:\s*(.+)$/i,
        headerMinY
      );
      if (isValidSupervisorName(explicitSup)) {
        pageSupervisor = explicitSup;
        distinctFilterSupervisors.add(pageSupervisor);
      }
    }

    const pageDepartamento = extractLabeledHeaderField(
      sorted,
      new Set(['DEPARTAMENTO', 'SETOR', 'UNIDADE']),
      /^(?:Departamento|Setor|Unidade)\s*:\s*(.+)$/i,
      headerMinY
    );

    let pagePeriodoInicio: string | undefined;
    let pagePeriodoFim: string | undefined;
    const periodTok = sorted.find((t) => /De\s+\d{2}\/\d{2}\/\d{4}\s+at[ée]\s+\d{2}\/\d{2}\/\d{4}/i.test(t.text));
    if (periodTok) {
      const m = periodTok.text.match(/De\s+(\d{2}\/\d{2}\/\d{4})\s+at[ée]\s+(\d{2}\/\d{2}\/\d{4})/i);
      if (m) {
        pagePeriodoInicio = m[1];
        pagePeriodoFim = m[2];
        if (!detectedInicio) detectedInicio = m[1];
        if (!detectedFim) detectedFim = m[2];
      }
    }

    const effectiveName: string = pageCollaborator || lastCollaboratorKey || '';
    if (!effectiveName) continue;
    lastCollaboratorKey = effectiveName;

    const collabKey = normalizeText(effectiveName);
    let report = groupedByCollaborator.get(collabKey);
    if (!report) {
      const match = matchPontomaisOperator(
        effectiveName,
        operators,
        options.targetSupervisor || pageSupervisor
      );
      report = {
        pageNumbers: [page.pageNumber],
        colaboradorPdf: effectiveName,
        supervisorFiltro: pageSupervisor,
        ...(pageSupervisor ? { supervisorPdf: pageSupervisor } : {}),
        ...(pageDepartamento ? { departamentoPdf: pageDepartamento } : {}),
        periodoInicio: pagePeriodoInicio || detectedInicio,
        periodoFim: pagePeriodoFim || detectedFim,
        rows: [],
        matchedOperatorId: match.operatorId,
        matchedScore: match.score,
        matchReason: match.reason
      };
      groupedByCollaborator.set(collabKey, report);
    } else {
      if (!report.pageNumbers.includes(page.pageNumber)) {
        report.pageNumbers.push(page.pageNumber);
      }
      if (!report.supervisorPdf && pageSupervisor) {
        report.supervisorPdf = pageSupervisor;
        report.supervisorFiltro = pageSupervisor;
      }
      if (!report.departamentoPdf && pageDepartamento) {
        report.departamentoPdf = pageDepartamento;
      }
    }

    const matchedOperator = operators.find((o) => o.id === report!.matchedOperatorId);
    const jornadaMin = matchedOperator?.jornadaMin || 370;

    // Group tokens below header into Y-lines
    const bodyTokens = sorted.filter((t) => t.y < headerY - 4);
    const lineGroups: Array<{ y: number; tokens: PdfTextToken[] }> = [];
    for (const tok of bodyTokens) {
      const last = lineGroups[lineGroups.length - 1];
      if (last && Math.abs(last.y - tok.y) <= 2.5) {
        last.tokens.push(tok);
      } else {
        lineGroups.push({ y: tok.y, tokens: [tok] });
      }
    }

    let currentRowDraft: {
      dateIso: string;
      dateLabel: string;
      weekdayPdf: string;
      monthKey: string;
      dia: number;
      punches: Array<string | undefined>;
      creditoStr: string;
      debitoStr: string;
      intervaloStr: string;
      normaisStr: string;
      he1Str: string;
      he2Str: string;
      motivoParts: string[];
    } | null = null;

    const finalizeDraft = () => {
      if (!currentRowDraft) return;
      const d = currentRowDraft;
      const debitoMin = hhmmToMinutes(d.debitoStr);
      const creditoMin = hhmmToMinutes(d.creditoStr);
      const intervaloMin = hhmmToMinutes(d.intervaloStr);
      const horasNormaisMin = hhmmToMinutes(d.normaisStr);
      const extra50Min = hhmmToMinutes(d.he1Str);
      const extra100Min = hhmmToMinutes(d.he2Str);
      const motivoObservacao = d.motivoParts.join(' ').replace(/\s+/g, ' ').trim();
      const hasAnyPunch = d.punches.some(Boolean);

      const mapped = mapPontomaisDayStatus(
        {
          motivoObservacao,
          debitoMin,
          creditoMin,
          horasNormaisMin,
          entrada1: d.punches[0],
          hasAnyPunch,
          jornadaMin,
          entradaEscala: matchedOperator?.entrada
        },
        options
      );

      let pausas: DayPausasRecord | undefined;
      if (options.importBreaks !== false && isWorkingDayForBreaks(mapped.status)) {
        const d1 = buildBreakEntry('descanso1', d.punches[1], d.punches[2]);
        const l = buildBreakEntry('lanche', d.punches[3], d.punches[4]);
        const d2 = buildBreakEntry('descanso2', d.punches[5], d.punches[6]);
        if (d1 || l || d2) {
          pausas = {
            ...(d1 ? { descanso1: d1 } : {}),
            ...(l ? { lanche: l } : {}),
            ...(d2 ? { descanso2: d2 } : {})
          };
        }
      }

      const row: PontomaisDayRow = {
        dateIso: d.dateIso,
        dateLabel: d.dateLabel,
        weekdayPdf: d.weekdayPdf,
        monthKey: d.monthKey,
        dia: d.dia,
        entrada1: d.punches[0],
        saida1: d.punches[1],
        entrada2: d.punches[2],
        saida2: d.punches[3],
        entrada3: d.punches[4],
        saida3: d.punches[5],
        entrada4: d.punches[6],
        saida4: d.punches[7],
        creditoMin,
        debitoMin,
        intervaloMin,
        horasNormaisMin,
        extra50Min,
        extra100Min,
        motivoObservacao,
        status: mapped.status,
        atraso: mapped.atraso,
        ...(mapped.abonoMin !== undefined ? { abonoMin: mapped.abonoMin } : {}),
        ...(pausas ? { pausas } : {}),
        ...(mapped.isEntryDelayCompensated ? { isEntryDelayCompensated: true } : {}),
        ...(mapped.entryDelayCompensatedMin ? { entryDelayCompensatedMin: mapped.entryDelayCompensatedMin } : {})
      };

      report!.rows.push(row);
      currentRowDraft = null;
    };

    for (const line of lineGroups) {
      const sortedLine = [...line.tokens].sort((a, b) => a.x - b.x);
      const firstText = sortedLine[0]?.text.trim() || '';

      if (/^TOTAIS/i.test(firstText) || /^Colaborador$/i.test(firstText)) {
        finalizeDraft();
        break;
      }

      const dateMatch = firstText.match(DATE_ROW_REGEX);
      if (dateMatch) {
        finalizeDraft();

        const weekdayPdf = dateMatch[1];
        const dateLabel = dateMatch[2];
        const [ddStr, mmStr, yyyyStr] = dateLabel.split('/');
        const dia = parseInt(ddStr, 10);
        const month = parseInt(mmStr, 10);
        const year = parseInt(yyyyStr, 10);
        const monthKey = formatMonthKey(year, month);
        const dateIso = `${year}-${String(month).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;

        currentRowDraft = {
          dateIso,
          dateLabel,
          weekdayPdf,
          monthKey,
          dia,
          punches: new Array(8).fill(undefined),
          creditoStr: '',
          debitoStr: '',
          intervaloStr: '',
          normaisStr: '',
          he1Str: '',
          he2Str: '',
          motivoParts: []
        };

        for (let i = 1; i < sortedLine.length; i++) {
          const tok = sortedLine[i];
          const text = tok.text.trim();
          if (!text) continue;

          if (tok.x >= layout.motivoX - 10) {
            currentRowDraft.motivoParts.push(text);
            continue;
          }

          if (HHMM_REGEX.test(text) || /^-?\d{1,3}:\d{2}$/.test(text)) {
            const col = assignTimeColumn(tok.x, layout);
            if (col?.kind === 'punch' && HHMM_REGEX.test(text)) {
              currentRowDraft.punches[col.index] = text.padStart(5, '0');
            } else if (col?.kind === 'summary') {
              if (col.field === 'credito') currentRowDraft.creditoStr = text;
              else if (col.field === 'debito') currentRowDraft.debitoStr = text;
              else if (col.field === 'intervalo') currentRowDraft.intervaloStr = text;
              else if (col.field === 'normais') currentRowDraft.normaisStr = text;
              else if (col.field === 'he1') currentRowDraft.he1Str = text;
              else if (col.field === 'he2') currentRowDraft.he2Str = text;
            }
          }
        }
      } else if (currentRowDraft) {
        // Check if this is a wrapped continuation line in Motivo/Observação column
        const wrappedMotivo = sortedLine
          .filter((t) => t.x >= layout.motivoX - 10)
          .map((t) => t.text.trim())
          .filter(Boolean);
        if (wrappedMotivo.length > 0 && sortedLine.every((t) => t.x >= layout.motivoX - 10)) {
          currentRowDraft.motivoParts.push(...wrappedMotivo);
        }
      }
    }

    finalizeDraft();
  }

  const detectedSupervisorsSet = new Set<string>(distinctFilterSupervisors);
  const finalizedReports = Array.from(groupedByCollaborator.values()).map((rep) => {
    const inferred = inferScheduleFromRows(rep.rows);
    const matchedOp = rep.matchedOperatorId
      ? operators.find((o) => o.id === rep.matchedOperatorId)
      : undefined;
    const effectiveSup = rep.supervisorPdf || matchedOp?.supervisor;
    if (effectiveSup && isValidSupervisorName(effectiveSup)) {
      detectedSupervisorsSet.add(effectiveSup);
    }
    return {
      ...rep,
      ...inferred
    };
  });

  const singleFilterSupervisor =
    distinctFilterSupervisors.size === 1 ? Array.from(distinctFilterSupervisors)[0] : undefined;

  return {
    totalPages: pages.length,
    supervisorFiltro: singleFilterSupervisor,
    detectedSupervisors: Array.from(detectedSupervisorsSet),
    periodoInicio: detectedInicio,
    periodoFim: detectedFim,
    reports: finalizedReports
  };
}

export async function parsePontomaisPdfFile(
  file: File,
  operators: Operator[],
  options: PontomaisParseOptions = {}
): Promise<PontomaisParseResult> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer)
  });
  const pdfDoc = await loadingTask.promise;

  const pages: Array<{ pageNumber: number; tokens: PdfTextToken[] }> = [];
  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const tc = await page.getTextContent();
    const tokens: PdfTextToken[] = [];
    for (const item of tc.items) {
      if ('str' in item && item.str.trim()) {
        tokens.push({
          x: item.transform[4],
          y: item.transform[5],
          text: item.str
        });
      }
    }
    pages.push({ pageNumber: p, tokens });
  }

  return parsePontomaisPages(pages, operators, options);
}

export function buildMergedDayRecord(existing: DayRecord | undefined, row: PontomaisDayRow, includeBreaks = true): DayRecord {
  const mergedPausas = includeBreaks
    ? row.pausas
      ? {
          ...(existing?.pausas || {}),
          ...row.pausas
        }
      : existing?.pausas
    : existing?.pausas;

  const hasWorkingBreaks = includeBreaks && isWorkingDayForBreaks(row.status) && mergedPausas;
  const trimmedMotivo = row.motivoObservacao.trim();

  const finalMotivo = trimmedMotivo || existing?.motivoObservacao?.trim() || '';

  return {
    dia: row.dia,
    status: row.status,
    atraso: row.atraso,
    ...(row.abonoMin !== undefined ? { abonoMin: row.abonoMin } : {}),
    ...(hasWorkingBreaks ? { pausas: mergedPausas } : {}),
    ...(finalMotivo ? { motivoObservacao: finalMotivo } : {})
  };
}
