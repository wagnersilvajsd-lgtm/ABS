import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import ExcelJS from 'exceljs';
import {
  DelayFollowUpActionType,
  DelayFollowUpRecord,
  Operation,
  Operator,
  OperatorAttachment,
  OperatorHistoryEvent
} from '../types/abs';
import { formatMonthLabel } from './calendar';
import { formatAttachmentSize, isImageAttachment, isPdfAttachment } from './attachments';

const ACTION_LABELS: Record<DelayFollowUpActionType, string> = {
  acompanhamento: 'Acompanhamento de Atraso',
  feedback: 'Feedback / Alinhamento',
  advertencia_verbal: 'Advertência Verbal',
  advertencia_escrita: 'Advertência Escrita',
  suspensao: 'Suspensão Disciplinar'
};

const JUSTIFICATION_LABELS: Record<string, string> = {
  em_analise: 'Em Análise',
  justificado: 'Justificado',
  injustificado: 'Injustificado'
};

function sanitizePart(text: string): string {
  return (text || 'relatorio')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .toUpperCase();
}

function formatDatePt(isoOrDate: string): string {
  if (!isoOrDate) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) {
    const [y, m, d] = isoOrDate.split('-');
    return `${d}/${m}/${y}`;
  }
  try {
    return new Date(isoOrDate).toLocaleDateString('pt-BR');
  } catch {
    return isoOrDate;
  }
}

function escapeHtml(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface UnifiedAttachmentEntry {
  attachment: OperatorAttachment;
  operatorName: string;
  supervisor: string;
  dateLabel: string;
  categoryLabel: string;
  notes: string;
}

export function collectUnifiedAttachments(
  followUps: DelayFollowUpRecord[],
  historyEvents: OperatorHistoryEvent[],
  operatorsById: Map<string, Operator>
): UnifiedAttachmentEntry[] {
  const seenIds = new Set<string>();
  const list: UnifiedAttachmentEntry[] = [];

  followUps.forEach((rec) => {
    (rec.attachments || []).forEach((att) => {
      if (seenIds.has(att.id)) return;
      seenIds.add(att.id);
      list.push({
        attachment: att,
        operatorName: rec.operatorName,
        supervisor: rec.supervisor,
        dateLabel: formatDatePt(rec.occurrenceDate),
        categoryLabel: ACTION_LABELS[rec.actionType] || 'Acompanhamento',
        notes: rec.feedbackSummary || rec.supervisorNotes || rec.delayReason
      });
    });
  });

  historyEvents.forEach((ev) => {
    const op = operatorsById.get(ev.operatorId);
    const catLabel =
      ev.measureType === 'advertencia_verbal'
        ? 'Advertência Verbal'
        : ev.measureType === 'advertencia_escrita'
        ? 'Advertência Escrita'
        : ev.measureType === 'suspensao'
        ? 'Suspensão Disciplinar'
        : ev.measureType === 'feedback'
        ? 'Feedback / Alinhamento'
        : 'Histórico do Perfil';
    (ev.attachments || []).forEach((att) => {
      if (seenIds.has(att.id)) return;
      seenIds.add(att.id);
      list.push({
        attachment: att,
        operatorName: op?.nome || 'Colaborador',
        supervisor: op?.supervisor || ev.appliedBy,
        dateLabel: formatDatePt(ev.dateTime),
        categoryLabel: catLabel,
        notes: ev.description
      });
    });
  });

  return list;
}

function loadImageDimensions(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 800, height: img.naturalHeight || 600 });
    img.onerror = () => resolve({ width: 800, height: 600 });
    img.src = dataUrl;
  });
}

/**
 * Generates an executive PDF report with all delay follow-ups, feedbacks, advertências,
 * and embeds all attached image documents + lists non-image attachments.
 */
export async function exportDelayFollowUpPdfReport(params: {
  operationName: string;
  supervisorName: string;
  monthKey: string;
  followUps: DelayFollowUpRecord[];
  historyEvents: OperatorHistoryEvent[];
  operators: Operator[];
  singleOperatorName?: string;
}): Promise<void> {
  const {
    operationName,
    supervisorName,
    monthKey,
    followUps,
    historyEvents,
    operators,
    singleOperatorName
  } = params;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const monthLabel = formatMonthLabel(monthKey);
  const operatorsMap = new Map(operators.map((o) => [o.id, o]));
  const attachmentsList = collectUnifiedAttachments(followUps, historyEvents, operatorsMap);

  // Header Banner
  doc.setFillColor(0, 80, 89);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  const titleText = singleOperatorName
    ? `DOSSIÊ DE ATRASOS, FEEDBACKS E DOCUMENTOS · ${singleOperatorName.toUpperCase()}`
    : `ACOMPANHAMENTO DE ATRASOS E MEDIDAS · ${supervisorName.toUpperCase()}`;
  doc.text(titleText, 12, 10.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(204, 251, 241);
  doc.text(
    `Operação: ${operationName}   |   Competência: ${monthLabel}   |   Gerado em: ${new Date().toLocaleString('pt-BR')}`,
    12,
    18
  );

  // KPI strip
  const totalDelayMin = followUps.reduce((acc, r) => acc + (r.delayMinutes || 0), 0);
  const feedbackCount =
    followUps.filter((r) => r.actionType === 'feedback').length +
    historyEvents.filter((e) => e.category === 'pedagogico' && e.measureType === 'feedback' && !e.delayFollowUpId).length;
  const advCount =
    followUps.filter((r) =>
      ['advertencia_verbal', 'advertencia_escrita', 'suspensao'].includes(r.actionType)
    ).length +
    historyEvents.filter(
      (e) =>
        e.category === 'pedagogico' &&
        !e.delayFollowUpId &&
        ['advertencia_verbal', 'advertencia_escrita', 'suspensao'].includes(e.measureType || '')
    ).length;

  const kpis = [
    { label: 'Acompanhamentos', value: String(followUps.length) },
    { label: 'Atraso Registrado', value: `${totalDelayMin} min` },
    { label: 'Feedbacks', value: String(feedbackCount) },
    { label: 'Advertências / Susp.', value: String(advCount) },
    { label: 'Documentos Anexados', value: String(attachmentsList.length) }
  ];

  const cardW = (pageWidth - 24 - 16) / 5;
  kpis.forEach((k, idx) => {
    const x = 12 + idx * (cardW + 4);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(x, 28, cardW, 15, 2, 2, 'FD');
    doc.setTextColor(100, 116, 139);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.text(k.label.toUpperCase(), x + 3, 33.5);
    doc.setTextColor(0, 80, 89);
    doc.setFontSize(12);
    doc.text(k.value, x + 3, 40.5);
  });

  // Table 1: Delay Follow-Ups
  const tableRows = followUps.map((rec) => [
    formatDatePt(rec.occurrenceDate),
    rec.operatorName,
    `${rec.delayMinutes} min`,
    `${rec.delayReason}\n(${JUSTIFICATION_LABELS[rec.justificationStatus] || rec.justificationStatus})`,
    ACTION_LABELS[rec.actionType] || rec.actionType,
    rec.feedbackSummary
      ? `${rec.supervisorNotes}\n[Feedback/Medida]: ${rec.feedbackSummary}`
      : rec.supervisorNotes,
    (rec.attachments || []).length > 0
      ? (rec.attachments || []).map((a) => a.name).join(', ')
      : '—'
  ]);

  autoTable(doc, {
    startY: 48,
    head: [['Data', 'Colaborador', 'Atraso', 'Motivo / Status', 'Ação / Medida', 'Acompanhamento / Feedback', 'Anexos']],
    body:
      tableRows.length > 0
        ? tableRows
        : [['—', 'Nenhum acompanhamento de atraso preenchido neste filtro', '—', '—', '—', '—', '—']],
    theme: 'grid',
    headStyles: {
      fillColor: [0, 80, 89],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8
    },
    styles: {
      fontSize: 7.5,
      cellPadding: 2.2,
      valign: 'middle',
      textColor: [15, 23, 42]
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252]
    },
    columnStyles: {
      0: { cellWidth: 22 },
      1: { cellWidth: 46 },
      2: { cellWidth: 18, halign: 'center' },
      3: { cellWidth: 38 },
      4: { cellWidth: 36 },
      5: { cellWidth: 75 },
      6: { cellWidth: 38 }
    }
  });

  // Table 2: Standalone Pedagogical History (not created via delay follow-up)
  const standalonePedagogical = historyEvents.filter(
    (e) => e.category === 'pedagogico' && !e.delayFollowUpId
  );
  if (standalonePedagogical.length > 0) {
    const prevY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 120;
    autoTable(doc, {
      startY: prevY + 8,
      head: [['Data/Hora', 'Colaborador', 'Medida Pedagógica', 'Motivo', 'Detalhamento', 'Aplicado por', 'Anexos']],
      body: standalonePedagogical.map((ev) => [
        formatDatePt(ev.dateTime),
        operatorsMap.get(ev.operatorId)?.nome || 'Colaborador',
        ACTION_LABELS[ev.measureType || 'feedback'] || 'Feedback',
        ev.reason || '—',
        ev.description,
        ev.appliedBy,
        (ev.attachments || []).length > 0
          ? (ev.attachments || []).map((a) => a.name).join(', ')
          : '—'
      ]),
      theme: 'grid',
      headStyles: {
        fillColor: [216, 150, 39],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8
      },
      styles: {
        fontSize: 7.5,
        cellPadding: 2.2,
        textColor: [15, 23, 42]
      }
    });
  }

  // Document Attachments Section (Embed Images + List Non-Image Files)
  if (attachmentsList.length > 0) {
    const nonImages = attachmentsList.filter((item) => !isImageAttachment(item.attachment));
    const images = attachmentsList.filter((item) => isImageAttachment(item.attachment));

    if (nonImages.length > 0) {
      doc.addPage();
      doc.setFillColor(0, 80, 89);
      doc.rect(0, 0, pageWidth, 18, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(12);
      doc.setFont('helvetica', 'bold');
      doc.text('DOCUMENTOS ANEXADOS (PDF / ARQUIVOS)', 12, 11.5);

      autoTable(doc, {
        startY: 24,
        head: [['Arquivo', 'Colaborador', 'Medida / Feedback', 'Data', 'Tamanho', 'Observação']],
        body: nonImages.map((item) => [
          item.attachment.name,
          item.operatorName,
          item.categoryLabel,
          item.dateLabel,
          formatAttachmentSize(item.attachment.size),
          item.notes || '—'
        ]),
        theme: 'grid',
        headStyles: { fillColor: [0, 80, 89], textColor: [255, 255, 255], fontSize: 8 },
        styles: { fontSize: 8, cellPadding: 2.5 }
      });

      const noteY =
        ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 70) + 8;
      doc.setTextColor(100, 116, 139);
      doc.setFontSize(8.5);
      doc.setFont('helvetica', 'italic');
      doc.text(
        'Obs.: Para visualizar ou baixar os arquivos PDF anexados diretamente dentro do relatório, utilize também o botão "Baixar Dossiê c/ Documentos (HTML)".',
        12,
        noteY
      );
    }

    for (let i = 0; i < images.length; i++) {
      const item = images[i];
      doc.addPage();
      doc.setFillColor(0, 80, 89);
      doc.rect(0, 0, pageWidth, 18, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(11);
      doc.setFont('helvetica', 'bold');
      doc.text(
        `ANEXO ${i + 1}/${images.length} · ${item.operatorName} — ${item.categoryLabel}`,
        12,
        8
      );
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(204, 251, 241);
      doc.text(
        `Arquivo: ${item.attachment.name} (${formatAttachmentSize(item.attachment.size)})   |   Data: ${item.dateLabel}   |   Supervisor: ${item.supervisor}`,
        12,
        14
      );

      try {
        const dims = await loadImageDimensions(item.attachment.dataUrl);
        const maxW = pageWidth - 24;
        const maxH = pageHeight - 36;
        const scale = Math.min(maxW / dims.width, maxH / dims.height);
        const drawW = dims.width * scale;
        const drawH = dims.height * scale;
        const xPos = (pageWidth - drawW) / 2;
        const fmt = item.attachment.mimeType.includes('png') ? 'PNG' : 'JPEG';
        doc.addImage(item.attachment.dataUrl, fmt, xPos, 24, drawW, drawH);
      } catch {
        doc.setTextColor(185, 28, 28);
        doc.setFontSize(10);
        doc.text(`Não foi possível renderizar a imagem "${item.attachment.name}".`, 14, 34);
      }
    }
  }

  const targetPart = singleOperatorName
    ? sanitizePart(singleOperatorName)
    : sanitizePart(supervisorName);
  doc.save(`RELATORIO_ATRASOS_FEEDBACKS_${targetPart}_${monthKey}.pdf`);
}

/**
 * Generates a self-contained offline HTML Dossier that embeds ALL follow-ups, feedbacks,
 * advertências, AND every attached document (images AND PDFs inline + 1-click download).
 */
export function exportDelayFollowUpDossierHtml(params: {
  operationName: string;
  supervisorName: string;
  monthKey: string;
  followUps: DelayFollowUpRecord[];
  historyEvents: OperatorHistoryEvent[];
  operators: Operator[];
  singleOperatorName?: string;
}): void {
  const {
    operationName,
    supervisorName,
    monthKey,
    followUps,
    historyEvents,
    operators,
    singleOperatorName
  } = params;

  const monthLabel = formatMonthLabel(monthKey);
  const operatorsMap = new Map(operators.map((o) => [o.id, o]));
  const attachmentsList = collectUnifiedAttachments(followUps, historyEvents, operatorsMap);
  const totalDelayMin = followUps.reduce((acc, r) => acc + (r.delayMinutes || 0), 0);

  const followUpRowsHtml =
    followUps.length === 0
      ? `<tr><td colspan="7" style="text-align:center;color:#64748b;padding:18px;">Nenhum acompanhamento registrado neste recorte.</td></tr>`
      : followUps
          .map(
            (rec) => `
        <tr>
          <td>${escapeHtml(formatDatePt(rec.occurrenceDate))}</td>
          <td><strong>${escapeHtml(rec.operatorName)}</strong><br/><span class="muted">${escapeHtml(rec.supervisor)}</span></td>
          <td class="mono">${rec.delayMinutes} min</td>
          <td>${escapeHtml(rec.delayReason)}<br/><span class="muted">${escapeHtml(JUSTIFICATION_LABELS[rec.justificationStatus] || rec.justificationStatus)}</span></td>
          <td><strong>${escapeHtml(ACTION_LABELS[rec.actionType] || rec.actionType)}</strong></td>
          <td>${escapeHtml(rec.supervisorNotes)}${rec.feedbackSummary ? `<div class="note-sub"><strong>Feedback/Medida:</strong> ${escapeHtml(rec.feedbackSummary)}</div>` : ''}</td>
          <td>${(rec.attachments || []).length} anexo(s)</td>
        </tr>`
          )
          .join('');

  const attachmentsHtml =
    attachmentsList.length === 0
      ? `<p class="muted">Nenhum documento de feedback ou advertência anexado neste relatório.</p>`
      : attachmentsList
          .map((item, idx) => {
            const att = item.attachment;
            const isImg = isImageAttachment(att);
            const isPdf = isPdfAttachment(att);
            const previewBlock = isImg
              ? `<img src="${att.dataUrl}" alt="${escapeHtml(att.name)}" class="doc-img" />`
              : isPdf
              ? `<embed src="${att.dataUrl}" type="application/pdf" class="doc-pdf" />`
              : `<div class="doc-generic">Arquivo anexado: <strong>${escapeHtml(att.name)}</strong> (${formatAttachmentSize(att.size)})</div>`;

            return `
          <div class="doc-card">
            <div class="doc-head">
              <div>
                <div class="doc-title">Anexo ${idx + 1} · ${escapeHtml(item.operatorName)} — ${escapeHtml(item.categoryLabel)}</div>
                <div class="doc-meta">${escapeHtml(att.name)} · ${formatAttachmentSize(att.size)} · Data: ${escapeHtml(item.dateLabel)} · Supervisor: ${escapeHtml(item.supervisor)}</div>
                ${item.notes ? `<div class="doc-notes">${escapeHtml(item.notes)}</div>` : ''}
              </div>
              <a href="${att.dataUrl}" download="${escapeHtml(att.name)}" class="btn-dl">Baixar Arquivo</a>
            </div>
            <div class="doc-body">${previewBlock}</div>
          </div>`;
          })
          .join('');

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Dossiê WFM · ${escapeHtml(singleOperatorName || supervisorName)} (${escapeHtml(monthLabel)})</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background:#f8fafc; color:#0f172a; margin:0; padding:24px; }
  .wrap { max-width:1120px; margin:0 auto; background:#fff; border:1px solid #e2e8f0; border-radius:14px; overflow:hidden; box-shadow:0 8px 24px rgba(15,23,42,0.06); }
  .banner { background:#005059; color:#fff; padding:22px 26px; display:flex; justify-content:space-between; align-items:center; gap:16px; flex-wrap:wrap; }
  .banner h1 { margin:0; font-size:20px; }
  .banner p { margin:4px 0 0; font-size:13px; color:#ccfbf1; }
  .btn-print { background:#d89627; color:#fff; border:none; padding:9px 16px; border-radius:8px; font-weight:700; font-size:12px; cursor:pointer; }
  .content { padding:24px 26px; }
  .kpis { display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:12px; margin-bottom:22px; }
  .kpi { background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:12px 14px; }
  .kpi span { display:block; font-size:11px; color:#64748b; text-transform:uppercase; font-weight:700; }
  .kpi strong { display:block; font-size:20px; color:#005059; margin-top:4px; }
  h2 { font-size:15px; margin:24px 0 10px; color:#0f172a; border-bottom:1px solid #e2e8f0; padding-bottom:6px; }
  table { width:100%; border-collapse:collapse; font-size:12px; }
  th { background:#005059; color:#fff; text-align:left; padding:9px 10px; font-size:11px; }
  td { border-bottom:1px solid #e2e8f0; padding:9px 10px; vertical-align:top; }
  tr:nth-child(even) td { background:#f8fafc; }
  .mono { font-family: ui-monospace, SFMono-Regular, monospace; font-weight:700; }
  .muted { color:#64748b; font-size:11px; }
  .note-sub { margin-top:4px; padding-top:4px; border-top:1px dashed #cbd5e1; color:#005059; }
  .doc-card { border:1px solid #cbd5e1; border-radius:12px; margin-top:16px; overflow:hidden; page-break-inside:avoid; }
  .doc-head { background:#f1f5f9; padding:12px 16px; display:flex; justify-content:space-between; align-items:flex-start; gap:12px; border-bottom:1px solid #e2e8f0; }
  .doc-title { font-weight:700; font-size:13px; color:#0f172a; }
  .doc-meta { font-size:11px; color:#475569; margin-top:2px; }
  .doc-notes { font-size:12px; color:#334155; margin-top:6px; }
  .btn-dl { background:#006772; color:#fff; text-decoration:none; padding:7px 12px; border-radius:7px; font-size:12px; font-weight:600; white-space:nowrap; }
  .doc-body { padding:14px; background:#fff; text-align:center; }
  .doc-img { max-width:100%; max-height:680px; border-radius:6px; border:1px solid #e2e8f0; }
  .doc-pdf { width:100%; height:560px; border:1px solid #e2e8f0; border-radius:6px; }
  .doc-generic { padding:20px; background:#f8fafc; border-radius:8px; font-size:13px; }
  @media print { .btn-print, .btn-dl { display:none; } body { padding:0; background:#fff; } .wrap { box-shadow:none; border:none; } }
</style>
</head>
<body>
  <div class="wrap">
    <div class="banner">
      <div>
        <h1>${escapeHtml(singleOperatorName ? `Dossiê Individual · ${singleOperatorName}` : `Acompanhamento de Atrasos · ${supervisorName}`)}</h1>
        <p>${escapeHtml(operationName)} · Competência: ${escapeHtml(monthLabel)} · Gerado em ${escapeHtml(new Date().toLocaleString('pt-BR'))}</p>
      </div>
      <button class="btn-print" onclick="window.print()">Imprimir / Salvar PDF</button>
    </div>
    <div class="content">
      <div class="kpis">
        <div class="kpi"><span>Acompanhamentos</span><strong>${followUps.length}</strong></div>
        <div class="kpi"><span>Atraso Registrado</span><strong>${totalDelayMin} min</strong></div>
        <div class="kpi"><span>Feedbacks</span><strong>${followUps.filter((r) => r.actionType === 'feedback').length}</strong></div>
        <div class="kpi"><span>Advertências / Susp.</span><strong>${followUps.filter((r) => ['advertencia_verbal', 'advertencia_escrita', 'suspensao'].includes(r.actionType)).length}</strong></div>
        <div class="kpi"><span>Documentos Anexados</span><strong>${attachmentsList.length}</strong></div>
      </div>

      <h2>Registros de Acompanhamento de Atrasos e Medidas</h2>
      <table>
        <thead>
          <tr>
            <th>Data</th>
            <th>Colaborador</th>
            <th>Atraso</th>
            <th>Motivo</th>
            <th>Medida</th>
            <th>Acompanhamento / Feedback</th>
            <th>Anexos</th>
          </tr>
        </thead>
        <tbody>${followUpRowsHtml}</tbody>
      </table>

      <h2>Documentos Anexados (Feedbacks e Advertências)</h2>
      ${attachmentsHtml}
    </div>
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const targetPart = singleOperatorName
    ? sanitizePart(singleOperatorName)
    : sanitizePart(supervisorName);
  link.setAttribute('download', `DOSSIE_ATRASOS_DOCUMENTOS_${targetPart}_${monthKey}.html`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Generates an Excel (.xlsx) report with follow-ups, pedagogical measures, and embedded image attachments.
 */
export async function exportDelayFollowUpExcelReport(params: {
  operation: Operation;
  supervisorName: string;
  monthKey: string;
  followUps: DelayFollowUpRecord[];
  historyEvents: OperatorHistoryEvent[];
  operators: Operator[];
}): Promise<void> {
  const { operation, supervisorName, monthKey, followUps, historyEvents, operators } = params;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'JSD Telecom · WFM ABS';
  wb.created = new Date();

  const operatorsMap = new Map(operators.map((o) => [o.id, o]));
  const attachmentsList = collectUnifiedAttachments(followUps, historyEvents, operatorsMap);

  // Sheet 1: Acompanhamento de Atrasos
  const ws = wb.addWorksheet('Acompanhamento Atrasos');
  ws.addRow([
    'DATA',
    'COLABORADOR',
    'SUPERVISOR',
    'ATRASO (MIN)',
    'MOTIVO',
    'CLASSIFICAÇÃO',
    'AÇÃO / MEDIDA',
    'ACOMPANHAMENTO DO SUPERVISOR',
    'FEEDBACK / ORIENTAÇÃO',
    'DOCUMENTOS ANEXADOS'
  ]);
  const headerRow = ws.getRow(1);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF005059' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  followUps.forEach((rec) => {
    ws.addRow([
      formatDatePt(rec.occurrenceDate),
      rec.operatorName,
      rec.supervisor,
      rec.delayMinutes,
      rec.delayReason,
      JUSTIFICATION_LABELS[rec.justificationStatus] || rec.justificationStatus,
      ACTION_LABELS[rec.actionType] || rec.actionType,
      rec.supervisorNotes,
      rec.feedbackSummary || '—',
      (rec.attachments || []).map((a) => a.name).join(', ') || '—'
    ]);
  });

  ws.columns = [
    { width: 14 },
    { width: 32 },
    { width: 26 },
    { width: 14 },
    { width: 26 },
    { width: 16 },
    { width: 24 },
    { width: 38 },
    { width: 34 },
    { width: 32 }
  ];

  // Sheet 2: Documentos Anexados (with embedded image previews)
  const wsDocs = wb.addWorksheet('Documentos Anexados');
  wsDocs.addRow(['ANEXO', 'COLABORADOR', 'SUPERVISOR', 'DATA', 'MEDIDA / CATEGORIA', 'ARQUIVO', 'TAMANHO', 'PRÉVIA VISUAL']);
  wsDocs.getRow(1).height = 24;
  wsDocs.getRow(1).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF005059' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  for (let i = 0; i < attachmentsList.length; i++) {
    const item = attachmentsList[i];
    const rowIdx = i + 2;
    const row = wsDocs.addRow([
      i + 1,
      item.operatorName,
      item.supervisor,
      item.dateLabel,
      item.categoryLabel,
      item.attachment.name,
      formatAttachmentSize(item.attachment.size),
      isImageAttachment(item.attachment) ? '' : 'Arquivo anexo (use PDF/Dossiê HTML para abrir)'
    ]);

    if (isImageAttachment(item.attachment)) {
      row.height = 110;
      try {
        const ext = item.attachment.mimeType.includes('png') ? 'png' : 'jpeg';
        const imgId = wb.addImage({
          base64: item.attachment.dataUrl,
          extension: ext
        });
        wsDocs.addImage(imgId, {
          tl: { col: 7, row: rowIdx - 1 },
          ext: { width: 160, height: 120 }
        });
      } catch {
        // ignore invalid image format
      }
    } else {
      row.height = 22;
    }
  }

  wsDocs.columns = [
    { width: 10 },
    { width: 30 },
    { width: 24 },
    { width: 14 },
    { width: 24 },
    { width: 30 },
    { width: 14 },
    { width: 28 }
  ];

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute(
    'download',
    `ACOMPANHAMENTO_ATRASOS_${sanitizePart(operation.nome)}_${sanitizePart(supervisorName)}_${monthKey}.xlsx`
  );
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
