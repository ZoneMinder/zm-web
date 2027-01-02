import { createFileRoute } from '@tanstack/react-router';
import { SkinPage } from '@/skins/SkinPage';
import { parseSearchPageParams } from '@/features/search/searchParams';

export const Route = createFileRoute('/events/search')({
  component: () => <SkinPage page="events.search" />,
  validateSearch: parseSearchPageParams,
});
