import { create } from 'zustand';
import type { PlateMatch } from '@/api/results';
import { useAuthStore } from '@/stores/auth';

/**
 * The plate and the name being searched for. They are personal data, and the
 * address bar ends up in the browser's history, in synced devices and in
 * links people share. So they live here, in memory only: Back from an event
 * still finds the search, and a reload, a closed tab or a sign-out ends it.
 * Do not add `persist` to this store.
 */
interface PrivateSearch {
  plate: { text: string; match: PlateMatch } | null;
  name: string;
}

const NOTHING: PrivateSearch = { plate: null, name: '' };

export const usePrivateSearch = create<PrivateSearch>()(() => NOTHING);

useAuthStore.subscribe((now, before) => {
  if (before.isAuthenticated && !now.isAuthenticated) usePrivateSearch.setState(NOTHING);
});
