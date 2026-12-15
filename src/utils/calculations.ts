import { DayRecord, Operation, Operator, OperatorMonthlyData, OperatorStats, OperationSummary, StatusType, SupervisorStats } from '../types/abs';
import { getDayBreakExceededMinutes } from './pausas';

/**
 * Calculates daily ABS matching Google Sheets Formula in Col D,
 * optionally adding exceeded NR-17 break minutes when `contabilizarAbsPausa` is enabled.
 */
export function calculateDayAbs(
  status: StatusType,
  atraso: number,
  jornadaMin: number = 370,
  abonoMin: number = 0,
  extraPausaMin: number = 0,
  contabilizarAbsPausa: boolean = false
): number | null {
  const effectivePauseExtra = contabilizarAbsPausa ? Math.max(0, Number(extraPausaMin) || 0) : 0;

  if (
    status === 'folga' ||
    status === 'folga_aniversario' ||
    status === 'abono_feriado' ||
    status === 'banco_horas_integral' ||
    status === 'afastamento'
  ) {
    return null; // Não pontua e não gera ABS
  }
  if (status === 'dia ok') {
    if (effectivePauseExtra > 0 && jornadaMin > 0) {
      return Math.min(jornadaMin, effectivePauseExtra) / jornadaMin;
    }
    return 0;
  }
  if (status === 'abono') {
    // Declaração médica/universidade etc.: horas faltantes justificadas GERAM ABS
    const validMissing = Math.max(
      0,
      Math.min(jornadaMin, (Number(abonoMin) || 0) + effectivePauseExtra)
    );
    return jornadaMin > 0 ? validMissing / jornadaMin : 0;
  }
  if (status === 'abono_legal') {
    // Saída antecipada programada com Banco de Horas: NÃO gera ABS (exceto estouro de pausa se habilitado)
    const validBh = Math.max(0, Math.min(jornadaMin, Number(abonoMin) || 0));
    const workedMin = Math.max(0, jornadaMin - validBh);
    if (workedMin <= 0) return null;
    if (effectivePauseExtra > 0) {
      return Math.min(workedMin, effectivePauseExtra) / workedMin;
    }
    return 0;
  }
  if (status === 'dia ok/atraso') {
    const validDelay = Math.max(
      0,
      Math.min(jornadaMin, (Number(atraso) || 0) + effectivePauseExtra)
    );
    return jornadaMin > 0 ? validDelay / jornadaMin : 0;
  }
  if (status === 'falta' || status === 'atestado' || status === 'suspensão') {
    return 1.0; // 100%
  }
  return null;
}

/**
 * Calculates operator monthly stats matching Google Sheets formulas:
 * - 'abono' (Declaração / Horas Faltantes): soma horas faltantes em Minutos Perdidos (GERA ABS) e mantém jornadaMin em Escalados.
 * - 'abono_legal' (Saída Antecipada Programada com BH): NÃO gera ABS (0 min perdidos, apenas horas logadas em Escalados).
 * - 'folga', 'folga_aniversario', 'banco_horas_integral': NÃO geram ABS e NÃO entram em Minutos Escalados.
 * - Quando `contabilizarAbsPausa` = true, minutos excedidos nas pausas NR-17 somam aos Minutos Perdidos nos dias ativos.
 */
export function calculateOperatorStats(
  dias: DayRecord[],
  jornadaMin: number = 370,
  contabilizarAbsPausa: boolean = false
): OperatorStats {
  let minutosAtraso = 0;
  let minutosAbonoFaltante = 0;
  let minutosPausaExcedida = 0;
  let countFalta = 0;
  let countAtestado = 0;
  let countSuspensao = 0;
  let countDiaOk = 0;
  let countDiaOkAtraso = 0;
  let countFolga = 0;
  let countAbono = 0;
  let countAbonoLegal = 0;
  let minutosAbonoLegal = 0;
  let countFolgaAniversario = 0;
  let countAbonoFeriado = 0;
  let countBancoHorasIntegral = 0;
  let countAfastamento = 0;
  let minutosEscalados = 0;
  let diasTrabalhadosParciais = 0;

  for (const d of dias) {
    const status = (d.status || '').trim().toLowerCase();

    // Status vazio, folga DSR, folga aniversário, abono feriado, afastamento ou banco de horas integral NÃO entra em minutos escalados e NÃO gera ABS
    if (status === 'folga' || !status) {
      countFolga++;
      continue;
    }

    if (status === 'folga_aniversario') {
      countFolgaAniversario++;
      continue;
    }

    if (status === 'abono_feriado') {
      countAbonoFeriado++;
      continue;
    }

    if (status === 'banco_horas_integral') {
      countBancoHorasIntegral++;
      continue;
    }

    if (status === 'afastamento') {
      countAfastamento++;
      continue;
    }

    const extraPausa = contabilizarAbsPausa ? getDayBreakExceededMinutes(d) : 0;

    if (status === 'abono_legal') {
      countAbonoLegal++;
      const validBh = Math.max(0, Math.min(jornadaMin, Number(d.abonoMin) || 0));
      const workedMin = Math.max(0, jornadaMin - validBh);
      minutosAbonoLegal += validBh;
      minutosEscalados += workedMin;
      if (workedMin > 0) {
        diasTrabalhadosParciais++;
        if (extraPausa > 0) {
          minutosPausaExcedida += Math.min(workedMin, extraPausa);
        }
      }
      continue;
    }

    if (status === 'abono') {
      // Declaração médica/universidade etc.: horas faltantes justificadas GERAM ABS
      countAbono++;
      const validMissing = Math.max(0, Math.min(jornadaMin, Number(d.abonoMin) || 0));
      const workedMin = Math.max(0, jornadaMin - validMissing);
      minutosAbonoFaltante += validMissing;
      minutosEscalados += jornadaMin;
      if (extraPausa > 0) {
        minutosPausaExcedida += Math.min(Math.max(0, jornadaMin - validMissing), extraPausa);
      }
      if (workedMin > 0) {
        diasTrabalhadosParciais++;
      }
      continue;
    }

    // Qualquer outro status válido é considerado dia útil escalado integral
    minutosEscalados += jornadaMin;

    switch (status) {
      case 'dia ok':
        countDiaOk++;
        if (extraPausa > 0) {
          minutosPausaExcedida += Math.min(jornadaMin, extraPausa);
        }
        break;
      case 'dia ok/atraso': {
        countDiaOkAtraso++;
        const baseDelay = Math.max(0, Math.min(jornadaMin, Number(d.atraso) || 0));
        minutosAtraso += baseDelay;
        if (extraPausa > 0) {
          minutosPausaExcedida += Math.min(Math.max(0, jornadaMin - baseDelay), extraPausa);
        }
        break;
      }
      case 'falta':
        countFalta++;
        break;
      case 'atestado':
        countAtestado++;
        break;
      case 'suspensão':
        countSuspensao++;
        break;
    }
  }

  // Minutos Perdidos (Numerador): atrasos + horas faltantes em 'abono' (declaração) + pausas excedidas (se habilitado) + faltas/atestados/suspensões * jornadaMin
  const minutosPerdidos =
    minutosAtraso +
    minutosAbonoFaltante +
    minutosPausaExcedida +
    (countFalta + countAtestado + countSuspensao) * jornadaMin;

  // ABS Consolidado
  const absMensal = minutosEscalados > 0 ? minutosPerdidos / minutosEscalados : 0;

  return {
    minutosPerdidos,
    minutosEscalados,
    absMensal,
    diasTrabalhados: countDiaOk + countDiaOkAtraso + diasTrabalhadosParciais,
    diasFolga: countFolga,
    diasFalta: countFalta,
    diasAtestado: countAtestado,
    diasSuspensao: countSuspensao,
    diasAtraso: countDiaOkAtraso,
    diasAbono: countAbono,
    minutosAbonados: minutosAbonoFaltante,
    diasAbonoLegal: countAbonoLegal,
    minutosAbonoLegal,
    diasFolgaAniversario: countFolgaAniversario,
    diasAbonoFeriado: countAbonoFeriado,
    diasBancoHorasIntegral: countBancoHorasIntegral,
    diasAfastamento: countAfastamento,
    minutosPausaExcedida
  };
}

/**
 * Calculates Supervisor ABS matching Google Sheets Formula in F7:
 * =IFERROR(SUMIF(OPERADORES!B:B, B2, OPERADORES!F:F) / SUMIF(OPERADORES!B:B, B2, OPERADORES!G:G), 0)
 */
export function calculateSupervisorStats(
  supervisorName: string,
  operators: Operator[],
  monthlyData: Record<string, OperatorMonthlyData>,
  contabilizarAbsPausa: boolean = false
): SupervisorStats {
  const teamOperators = operators.filter(op => op.supervisor.toLowerCase().trim() === supervisorName.toLowerCase().trim());

  let totalPerdido = 0;
  let totalEscalado = 0;

  teamOperators.forEach(op => {
    const opData = monthlyData[op.id];
    if (opData) {
      const stats = calculateOperatorStats(opData.dias, op.jornadaMin, contabilizarAbsPausa);
      totalPerdido += stats.minutosPerdidos;
      totalEscalado += stats.minutosEscalados;
    }
  });

  const absPercent = totalEscalado > 0 ? totalPerdido / totalEscalado : 0;

  return {
    supervisor: supervisorName,
    totalOperadores: teamOperators.length,
    minutosPerdidos: totalPerdido,
    minutosEscalados: totalEscalado,
    absPercent,
    operadores: teamOperators
  };
}

/**
 * Calculates global operations WFM overview across all operators and supervisors
 */
export function calculateOperationSummary(
  operators: Operator[],
  monthlyData: Record<string, OperatorMonthlyData>,
  supervisores: string[],
  contabilizarAbsPausa: boolean = false
): OperationSummary {
  let totalMinutosPerdidos = 0;
  let totalMinutosEscalados = 0;
  let totalFaltas = 0;
  let totalAtestados = 0;
  let totalSuspensoes = 0;
  let totalMinutosAtraso = 0;
  let totalDiasAbono = 0;
  let totalMinutosAbonados = 0;
  let totalDiasAbonoLegal = 0;
  let totalMinutosAbonoLegal = 0;
  let totalFolgaAniversario = 0;
  let totalAbonoFeriado = 0;
  let totalBancoHorasIntegral = 0;
  let totalAfastamentos = 0;
  let totalMinutosPausaExcedida = 0;

  operators.forEach(op => {
    const opData = monthlyData[op.id];
    if (opData) {
      const stats = calculateOperatorStats(opData.dias, op.jornadaMin, contabilizarAbsPausa);
      totalMinutosPerdidos += stats.minutosPerdidos;
      totalMinutosEscalados += stats.minutosEscalados;
      totalFaltas += stats.diasFalta;
      totalAtestados += stats.diasAtestado;
      totalSuspensoes += stats.diasSuspensao;
      totalDiasAbono += stats.diasAbono;
      totalMinutosAbonados += stats.minutosAbonados;
      totalDiasAbonoLegal += stats.diasAbonoLegal;
      totalMinutosAbonoLegal += stats.minutosAbonoLegal;
      totalFolgaAniversario += stats.diasFolgaAniversario;
      totalAbonoFeriado += stats.diasAbonoFeriado;
      totalBancoHorasIntegral += stats.diasBancoHorasIntegral;
      totalAfastamentos += stats.diasAfastamento;
      totalMinutosPausaExcedida += stats.minutosPausaExcedida;
      // Extract delay minutes specifically
      opData.dias.forEach(d => {
        if (d.status === 'dia ok/atraso') {
          totalMinutosAtraso += Math.max(0, Math.min(op.jornadaMin, Number(d.atraso) || 0));
        }
      });
    }
  });

  const absGeral = totalMinutosEscalados > 0 ? totalMinutosPerdidos / totalMinutosEscalados : 0;

  const supervisorStatsList = supervisores.map(sup =>
    calculateSupervisorStats(sup, operators, monthlyData, contabilizarAbsPausa)
  );

  return {
    totalOperadores: operators.length,
    totalMinutosPerdidos,
    totalMinutosEscalados,
    absGeral,
    totalFaltas,
    totalAtestados,
    totalSuspensoes,
    totalMinutosAtraso,
    totalDiasAbono,
    totalMinutosAbonados,
    totalDiasAbonoLegal,
    totalMinutosAbonoLegal,
    totalFolgaAniversario,
    totalAbonoFeriado,
    totalBancoHorasIntegral,
    totalAfastamentos,
    totalMinutosPausaExcedida,
    supervisores: supervisorStatsList
  };
}

/**
 * Helper to format minutes as "XXh YYm"
 */
export function formatMinutesToHours(minutes: number): string {
  const rounded = Math.round(minutes);
  const hrs = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

/**
 * Helper to format percentages
 */
export function formatPercent(value: number): string {
  if (isNaN(value) || value === null || value === undefined) return '0.00%';
  return `${(value * 100).toFixed(2)}%`;
}

/**
 * Resolves the effective ABS target for a specific month ('YYYY-MM'),
 * falling back to the operation's default metaAbs (or 3.0%) when no monthly override is set.
 */
export function getOperationMetaForMonth(
  operation: Pick<Operation, 'metaAbs' | 'monthlyMetas'> | undefined,
  monthKey?: string
): number {
  if (
    monthKey &&
    operation?.monthlyMetas &&
    typeof operation.monthlyMetas[monthKey] === 'number' &&
    !isNaN(operation.monthlyMetas[monthKey])
  ) {
    return operation.monthlyMetas[monthKey];
  }
  return operation?.metaAbs || 0.03;
}
