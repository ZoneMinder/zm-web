import { createFileRoute } from '@tanstack/react-router';
import { SkinPage } from '@/skins/SkinPage';

export const Route = createFileRoute('/settings/vision')({
  component: () => <SkinPage page="settings.vision" />,
});
