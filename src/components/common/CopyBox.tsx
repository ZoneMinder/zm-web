import { useRef, useState } from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { Button } from './Button';

/** A command to copy and run somewhere else. */
export function CopyBox({ text, className }: { text: string; className?: string }) {
  const { t } = useTranslation();
  const box = useRef<HTMLElement>(null);
  const [copied, setCopied] = useState<boolean | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // A page over plain http has no clipboard, but can still copy what is selected.
      getSelection()?.selectAllChildren(box.current!);
      setCopied(document.execCommand('copy'));
    }
  };

  return (
    <div className={clsx('flex flex-wrap items-center gap-2', className)}>
      <code ref={box} dir="ltr" className="min-w-0 rounded border border-border-subtle bg-surface px-2 py-1 font-mono text-xs text-fg break-all">
        {text}
      </code>
      <Button size="sm" onClick={() => { void copy(); }}>{t('Copy')}</Button>
      <span role="status" className="text-xs text-fg-muted">
        {copied === true && t('Copied.')}
        {copied === false && t('Could not copy it. The text is selected, so you can copy it yourself.')}
      </span>
    </div>
  );
}
