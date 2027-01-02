import { createFileRoute } from '@tanstack/react-router';
import { EventRedactRoute } from '@/features/nav/routeComponents';

export const Route = createFileRoute('/events/$eventId_/redact')({
  component: EventRedactRoute,
});
