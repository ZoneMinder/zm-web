import { clsx } from 'clsx';
import { AlertTriangle } from 'lucide-react';
import type { NoModel } from '@/api/zmnext';
import { CopyBox } from '@/components/common/CopyBox';
import type { Monitor } from '@/types';
import { usePipeline } from './usePipeline';
import { useZmNextProblems } from './useZmNextStatus';

interface WorkerNoticeProps {
  problems: string[];
  noModel?: NoModel | null;
  className?: string;
}

/** What a zm-next monitor goes without and what to do about it, in zm-api's words. Nothing when nothing is wrong. */
export function WorkerNotice({ problems, noModel, className }: WorkerNoticeProps) {
  const messages = noModel ? [...problems, noModel.message] : problems;
  if (messages.length === 0) return null;
  return (
    <div className={clsx('flex items-start gap-2 border-warn bg-warn/15 px-3 py-2 text-sm text-fg', className)}>
      <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warn" aria-hidden />
      <div className="min-w-0 space-y-2">
        <div role="alert" className="space-y-2">
          {messages.map((message) => <p key={message} dir="auto" className="break-words">{message}</p>)}
        </div>
        {noModel?.command && <CopyBox text={noModel.command} />}
      </div>
    </div>
  );
}

/** The same for a page that asks nothing else about zm-next. Asks nothing for a monitor on zmc. */
export function MonitorWorkerNotice({ monitor, className }: { monitor: Monitor; className?: string }) {
  const problems = useZmNextProblems(monitor);
  const { data } = usePipeline(monitor);
  return <WorkerNotice problems={problems} noModel={data?.no_model} className={className} />;
}
