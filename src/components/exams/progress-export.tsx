'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';

export function ProgressExport({
  institute,
  name,
  period,
  summary,
  rows,
}: {
  institute: string;
  name: string;
  period: string;
  summary: string;
  rows: { title: string; detail: string }[];
}) {
  const [error, setError] = useState('');
  function download() {
    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 350 + rows.length * 112;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setError('PNG export is unavailable in this browser.');
      return;
    }
    ctx.fillStyle = '#f5f7fa';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#0b665a';
    ctx.fillRect(0, 0, canvas.width, 140);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 40px system-ui';
    ctx.fillText('GnosisLH', 48, 62, 904);
    ctx.font = '26px system-ui';
    ctx.fillText(institute, 48, 108, 904);
    ctx.fillStyle = '#133044';
    ctx.font = '700 39px system-ui';
    ctx.fillText(name, 48, 202, 904);
    ctx.font = '26px system-ui';
    ctx.fillText(period, 48, 250, 904);
    ctx.fillText(summary, 48, 300, 904);
    rows.forEach((row, index) => {
      const y = 335 + index * 112;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(48, y, 904, 96);
      ctx.fillStyle = '#133044';
      ctx.font = '700 26px system-ui';
      ctx.fillText(row.title, 66, y + 37, 866);
      ctx.font = '22px system-ui';
      ctx.fillText(row.detail, 66, y + 75, 866);
    });
    canvas.toBlob((blob) => {
      if (!blob) {
        setError('PNG export could not be created.');
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'GnosisLH-progress.png';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  }
  return (
    <div className="space-y-3 print:hidden">
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => window.print()}>
          Print or save A4 PDF
        </Button>
        <Button type="button" variant="outline" onClick={download}>
          Download PNG preview
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
