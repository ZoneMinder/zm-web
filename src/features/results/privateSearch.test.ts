import { afterEach, expect, it } from 'vitest';
import { useAuthStore } from '@/stores/auth';
import { usePrivateSearch } from './privateSearch';

afterEach(() => { useAuthStore.getState().clearAuth(); });

it('forgets the plate and the name when the session ends', () => {
  useAuthStore.setState({ isAuthenticated: true });
  usePrivateSearch.setState({ plate: { text: '1AB2CD', match: 'exact' }, name: 'Ada' });
  // A new token is the same session.
  useAuthStore.setState({ accessToken: 'next' });
  expect(usePrivateSearch.getState()).toEqual({ plate: { text: '1AB2CD', match: 'exact' }, name: 'Ada' });
  useAuthStore.getState().clearAuth();
  expect(usePrivateSearch.getState()).toEqual({ plate: null, name: '' });
});
