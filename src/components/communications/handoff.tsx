'use client';

import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { exportCommunication, updateCommunication } from '@/lib/communications/actions';
import { prefilledMessage, whatsappLink } from '@/lib/communications/model';

type Ready = Extract<Awaited<ReturnType<typeof exportCommunication>>, { prepared: unknown }>;
const filename = 'GnosisLH-notice.png';

async function createCard(institute: string, title: string, lines: string[], qr: string | null) {
  const canvas = document.createElement('canvas');
  const width = 900;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('PNG export is unavailable.');
  ctx.font = '27px system-ui';
  const wrapped = lines.flatMap((input) =>
    input.split('\n').flatMap((line) => {
      const chunks: string[] = [];
      let current = '';
      for (const word of line.split(/\s+/)) {
        const next = current ? current + ' ' + word : word;
        if (current && ctx.measureText(next).width > 800) {
          chunks.push(current);
          current = word;
        } else current = next;
      }
      return [...chunks, current];
    }),
  );
  canvas.width = width;
  canvas.height = 240 + wrapped.length * 46 + (qr ? 390 : 0);
  ctx.fillStyle = '#f5f7fa';
  ctx.fillRect(0, 0, width, canvas.height);
  ctx.fillStyle = '#0b665a';
  ctx.fillRect(0, 0, width, 140);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 42px system-ui';
  ctx.fillText('GnosisLH', 48, 64, 800);
  ctx.font = '26px system-ui';
  ctx.fillText(institute, 48, 109, 800);
  ctx.fillStyle = '#133044';
  ctx.font = 'bold 36px system-ui';
  ctx.fillText(title, 48, 203, 800);
  ctx.font = '27px system-ui';
  wrapped.forEach((line, index) => ctx.fillText(line, 48, 257 + index * 46, 800));
  if (qr) {
    const img = new Image();
    img.src = qr;
    await img.decode();
    const y = 245 + wrapped.length * 46;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 48, y, 352, 352);
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('The card could not be generated.');
  return new File([blob], filename, { type: 'image/png' });
}

export function Handoff({
  id,
  institute,
  initial,
}: {
  id: string;
  institute: string;
  initial: 'Prepared' | 'Handed off' | 'Confirmed sent';
}) {
  const [ready, setReady] = useState<Ready>();
  const [file, setFile] = useState<File>();
  const [status, setStatus] = useState(initial);
  const [feedback, setFeedback] = useState('');
  const [pending, start] = useTransition();
  const [recipientChecked, setRecipientChecked] = useState(false);

  function refresh() {
    setReady(undefined);
    setFile(undefined);
    setRecipientChecked(false);
    setFeedback('');
    start(async () => {
      try {
        const result = await exportCommunication(id);
        if (!result.prepared) {
          setFeedback(result.error);
          return;
        }
        const png = await createCard(institute, result.prepared.title, result.lines, result.qr);
        setFile(png);
        setReady(result);
      } catch {
        setFeedback('The preview could not be generated. Try again.');
      }
    });
  }

  function verified() {
    if (!ready || !recipientChecked) return false;
    if (Date.now() > ready.expires) {
      setReady(undefined);
      setFile(undefined);
      setFeedback('Refresh the preview to recheck consent and source data.');
      return false;
    }
    return true;
  }

  const message = ready
    ? prefilledMessage(ready.prepared.kind, ready.prepared.title, ready.prepared.body)
    : '';
  const chat = ready ? whatsappLink(ready.prepared.target.phone, message) : '';
  const shareAvailable =
    !!file && typeof navigator !== 'undefined' && !!navigator.canShare?.({ files: [file] });

  function record(action: 'handoff' | 'sent') {
    setFeedback('');
    start(async () => {
      const result = await updateCommunication(id, action);
      if (result.error) setFeedback(result.error);
      else setStatus(action === 'handoff' ? 'Handed off' : 'Confirmed sent');
    });
  }

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <p className="text-sm font-semibold" role="status">
          {status}
        </p>
        <Button onClick={refresh} disabled={pending}>
          {pending ? 'Working…' : ready ? 'Refresh recipient and card' : 'Load recipient and card'}
        </Button>
        <p className="text-sm text-muted-foreground">
          Loaded cards can be shared for 30 seconds. Refresh to confirm the number, consent, and
          latest source details again.
        </p>
      </Card>
      {feedback && (
        <Card>
          <p role="alert" className="text-sm">
            {feedback}
          </p>
        </Card>
      )}
      {ready && (
        <Card className="space-y-4">
          <div>
            <p className="text-sm text-muted-foreground">Confirmed recipient number</p>
            <p className="font-bold">{ready.prepared.target.phone}</p>
            <p className="text-sm">{ready.prepared.target.members.map((m) => m.name).join(', ')}</p>
          </div>
          <article className="overflow-hidden rounded-lg border border-border">
            <div className="bg-[#0b665a] p-4 text-white">
              <p className="font-bold">GnosisLH</p>
              <p className="text-sm">{institute}</p>
            </div>
            <div className="space-y-2 p-4">
              <h2 className="text-lg font-bold">{ready.prepared.title}</h2>
              {ready.lines.map((line, index) => (
                <p key={index} className="text-sm break-words whitespace-pre-wrap">
                  {line}
                </p>
              ))}
              {ready.qr && (
                <picture>
                  <img
                    width="176"
                    height="176"
                    src={ready.qr}
                    alt="UPI payment QR for this verified payee and amount"
                  />
                </picture>
              )}
            </div>
          </article>
          <label className="grid gap-1 text-sm font-medium">
            WhatsApp message text
            <textarea
              readOnly
              value={message}
              className="min-h-24 rounded-lg border border-border bg-card p-3"
            />
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={recipientChecked}
              onChange={(event) => setRecipientChecked(event.target.checked)}
            />
            I checked the recipient and message.
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={!recipientChecked}
              onClick={() => {
                if (verified()) window.open(chat, '_blank', 'noopener,noreferrer');
              }}
            >
              Open WhatsApp chat
            </Button>
            <Button
              variant="outline"
              disabled={!recipientChecked}
              onClick={async () => {
                if (!verified()) return;
                try {
                  await navigator.clipboard.writeText(message);
                  setFeedback('Message copied.');
                } catch {
                  setFeedback('Select the message text above and use your browser’s Copy command.');
                }
              }}
            >
              Copy message
            </Button>
            <Button
              variant="outline"
              disabled={!recipientChecked || !file}
              onClick={() => {
                if (!verified() || !file) return;
                const url = URL.createObjectURL(file);
                const link = document.createElement('a');
                link.href = url;
                link.download = filename;
                link.click();
                window.setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
            >
              Download PNG
            </Button>
            {shareAvailable && (
              <Button
                variant="outline"
                disabled={!recipientChecked}
                onClick={async () => {
                  if (!verified() || !file) return;
                  try {
                    await navigator.share({ files: [file], title: ready.prepared.title });
                    setFeedback('Share sheet completed. Confirm the recipient in WhatsApp.');
                  } catch (error) {
                    if (!(error instanceof DOMException && error.name === 'AbortError'))
                      setFeedback(
                        'Sharing is unavailable. Download the PNG and attach it in WhatsApp.',
                      );
                  }
                }}
              >
                Share PNG
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Attach the card manually and confirm the recipient in WhatsApp. The status below records
            your action.
          </p>
        </Card>
      )}
      {status !== 'Confirmed sent' && (
        <Card className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Update the status after you complete the action outside GnosisLH.
          </p>
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => record(status === 'Prepared' ? 'handoff' : 'sent')}
          >
            {status === 'Prepared' ? 'Record manual handoff' : 'Confirm I sent it'}
          </Button>
        </Card>
      )}
    </div>
  );
}
