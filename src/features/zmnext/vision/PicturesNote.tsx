import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import type { VisionProvider } from '@/api/vision';

interface PicturesNoteProps {
  id: string;
  /** What zm-api says. Null when the address decides and zm-api hasn't seen it yet. */
  leave: boolean | null;
  provider: VisionProvider | undefined;
  /** zm-api's name for it, for a user who may not see the providers. */
  name: string;
  /** Set when they don't go to the provider's own address. */
  address?: string | null;
  className?: string;
}

/** Where a camera's pictures go, said beside every choice that sends them there. */
export function PicturesNote({ id, leave, provider, name, address, className }: PicturesNoteProps) {
  const { t } = useTranslation();
  const Icon = leave === false ? ShieldCheck : AlertTriangle;
  // A company has a name of its own. "Local server" at a public address hasn't.
  const company = !address && (provider ? provider.pictures_leave_network === true : name !== 'local' && name !== 'custom');
  return (
    <p
      id={id}
      role="status"
      className={clsx('flex items-start gap-2 text-sm text-fg', leave !== false && 'rounded border border-warn bg-warn/15 px-3 py-2', className)}
    >
      <Icon size={16} className={clsx('mt-0.5 shrink-0', leave === false ? 'text-ok' : 'text-warn')} aria-hidden />
      <span className="min-w-0 break-words">
        {leave === false ? t('Pictures stay on your network.')
          : leave === null ? t('Pictures go to this address. If it is not on your network, they leave your network.')
            : company ? t('Pictures leave your network. They go to {{provider}}.', { provider: provider?.label ?? name })
              : t('Pictures leave your network. They go to the server at the address set for this.')}
      </span>
    </p>
  );
}
