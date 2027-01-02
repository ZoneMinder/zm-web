import { clsx } from 'clsx';
import { AlertTriangle } from 'lucide-react';
import type { NoModel, ZmNextProblem } from '@/api/zmnext';
import { CopyBox } from '@/components/common/CopyBox';
import type { Monitor } from '@/types';
import { usePipeline } from './usePipeline';
import { useZmNextProblems } from './useZmNextStatus';

interface WorkerNoticeProps {
  problems: ZmNextProblem[];
  noModel?: NoModel | null;
  className?: string;
}

/**
 * What a zm-next monitor goes without and what to do about it, in zm-api's
 * words: first, in red, what stops recording. Nothing when nothing is wrong.
 */
export function WorkerNotice({ problems, noModel, className }: WorkerNoticeProps) {
  const texts = (stops: boolean) => problems.filter((p) => p.stops_recording === stops).map((p) => p.text);
  return (
    <>
      <Notice stops messages={texts(true)} className={className} />
      <Notice messages={[...texts(false), ...(noModel ? [noModel.message] : [])]} command={noModel?.command} className={className} />
    </>
  );
}

function Notice({ stops, messages, command, className }: {
  stops?: boolean;
  messages: string[];
  command?: string | null;
  className?: string;
}) {
  if (messages.length === 0) return null;
  return (
    <div className={clsx('flex items-start gap-2 px-3 py-2 text-sm text-fg', stops ? 'border-danger bg-danger/10' : 'border-warn bg-warn/15', className)}>
      <AlertTriangle size={16} className={clsx('mt-0.5 shrink-0', stops ? 'text-danger' : 'text-warn')} aria-hidden />
      <div className="min-w-0 space-y-2">
        <div role="alert" className="space-y-2">
          {messages.map((message) => <p key={message} dir="auto" className="break-words">{message}</p>)}
        </div>
        {command && <CopyBox text={command} />}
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
