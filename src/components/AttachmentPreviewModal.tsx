import React from 'react';
import { OperatorAttachment } from '../types/abs';
import {
  formatAttachmentSize,
  isImageAttachment,
  isPdfAttachment,
  downloadAttachmentFile
} from '../utils/attachments';
import { Download, FileText, X } from 'lucide-react';

interface AttachmentPreviewModalProps {
  attachment: OperatorAttachment | null;
  onClose: () => void;
}

export const AttachmentPreviewModal: React.FC<AttachmentPreviewModalProps> = ({
  attachment,
  onClose
}) => {
  if (!attachment) return null;

  const isImg = isImageAttachment(attachment);
  const isPdf = isPdfAttachment(attachment);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/75 backdrop-blur-xs p-4 animate-backdrop-in">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden animate-scale-in">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
              {attachment.name}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {formatAttachmentSize(attachment.size)} · Enviado em{' '}
              {new Date(attachment.uploadedAt).toLocaleString('pt-BR')}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => downloadAttachmentFile(attachment)}
              className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#006772] hover:bg-[#005059] rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Baixar Arquivo</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar visualização"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-4 bg-slate-50 dark:bg-slate-950 flex items-center justify-center min-h-[320px]">
          {isImg ? (
            <img
              src={attachment.dataUrl}
              alt={attachment.name}
              className="max-w-full max-h-[74vh] object-contain rounded-lg border border-slate-200 dark:border-slate-800 bg-white"
            />
          ) : isPdf ? (
            <embed
              src={attachment.dataUrl}
              type="application/pdf"
              className="w-full h-[74vh] rounded-lg border border-slate-200 dark:border-slate-800 bg-white"
            />
          ) : (
            <div className="text-center space-y-3 p-8 max-w-md">
              <FileText className="w-12 h-12 text-[#006772] dark:text-[#2dd4bf] mx-auto" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                Pré-visualização indisponível para este formato de arquivo.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Clique no botão abaixo para baixar e abrir o documento no seu computador.
              </p>
              <button
                type="button"
                onClick={() => downloadAttachmentFile(attachment)}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#006772] hover:bg-[#005059] rounded-lg cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Baixar {attachment.name}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
