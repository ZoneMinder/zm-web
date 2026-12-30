import { createFileRoute } from '@tanstack/react-router';
import { SkinPage } from '@/skins/SkinPage';
import { parseResultsParams } from '@/features/results/resultsParams';

export const Route = createFileRoute('/events/results')({
  component: () => <SkinPage page="events.results" />,
  validateSearch: parseResultsParams,
});
