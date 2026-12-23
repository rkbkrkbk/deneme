import { useState } from 'react';
import { Check, Copy, Download, FileText } from 'lucide-react';
import { buildDownloadFilename } from '../lib/parser';
import { ReportSettings } from '../types';

interface ReportSheetProps {
  reportText: string;
  hasData: boolean;
  isoDate: string;
  settings: ReportSettings;
  onSettingsChange: (patch: Partial<ReportSettings>) => void;
  onDownload: () => void;
}

export function ReportSheet({
  reportText,
  hasData,
  isoDate,
  settings,
  onSettingsChange,
  onDownload,
}: ReportSheetProps) {
  const [copied, setCopied] = useState(false);
  const filename = buildDownloadFilename(settings.brandName, isoDate);

  const handleCopy = async () => {
    if (!hasData) return;
    try {
      await navigator.clipboard.writeText(reportText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      const area = document.createElement('textarea');
      area.value = reportText;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] flex flex-col">
      <div className="px-6 py-4 border-b border-[#2b2b40] flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold text-white">
          Hazır TXT Rapor
        </h2>
        <span className="text-xs font-mono text-[#8e90a6] truncate">
          {filename}
        </span>
      </div>

      <div className="p-6 flex-1 flex flex-col">
        {hasData ? (
          <pre
            className="flex-1 font-mono text-[13.5px] leading-[1.7] text-[#e8eaf0] bg-[#151521] border border-[#2b2b40] rounded-lg p-5 whitespace-pre-wrap tabular-nums select-all min-h-[260px]"
            aria-label="Günlük TXT rapor çıktısı"
          >
            {reportText}
          </pre>
        ) : (
          <div className="flex-1 min-h-[260px] flex flex-col items-center justify-center text-center bg-[#151521] border border-dashed border-[#34344d] rounded-lg px-6">
            <FileText className="w-8 h-8 text-[#565674] mb-3" />
            <p className="text-sm font-medium text-[#b5b5c3]">
              Henüz dosya yüklenmedi
            </p>
            <p className="text-xs text-[#6c7293] mt-1">
              Excel veya CSV seçtiğinizde TXT çıktısı burada oluşturulur.
            </p>
          </div>
        )}

        <div className="pt-5 mt-5 border-t border-[#2b2b40] flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#9899ac] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={settings.rounding === 'decimals'}
              onChange={(e) =>
                onSettingsChange({
                  rounding: e.target.checked ? 'decimals' : 'round',
                })
              }
              className="w-4 h-4 accent-[#3699ff]"
            />
            <span>Küsüratlı göster</span>
          </label>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              disabled={!hasData}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium text-[#e8eaf0] bg-[#2b2b40] hover:bg-[#35354f] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-[#1bc5bd]" />
                  Kopyalandı
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  Kopyala
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onDownload}
              disabled={!hasData}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium text-white bg-[#3699ff] hover:bg-[#1f85f0] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Download className="w-4 h-4" />
              TXT İndir
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
