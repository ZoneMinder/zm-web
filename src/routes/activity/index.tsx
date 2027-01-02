import { createFileRoute } from '@tanstack/react-router';
import { SkinPage } from '@/skins/SkinPage';
import { parseActivityParams } from '@/features/activity/activityParams';

export const Route = createFileRoute('/activity/')({
  component: () => <SkinPage page="activity" />,
  validateSearch: parseActivityParams,
});
