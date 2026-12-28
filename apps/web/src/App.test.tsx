import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App.js';
import { useAuthStore } from './stores/auth-store.js';

describe('@obscura/web signing in and getting around', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      status: 'unauthenticated',
      session: null,
    });
  });

  it('asks people to sign in, and explains what is missing when they create an account', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Create an account' }));
    expect(screen.getByLabelText('Your name')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByText(/your name must be at least 2 characters/i)).toBeInTheDocument();
    expect(screen.getByText(/enter a valid email address/i)).toBeInTheDocument();
    expect(screen.getByText(/password must be at least 10 characters/i)).toBeInTheDocument();
  });

  it('offers every section that needs no case, and a way to start without any case', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      session: {
        csrfToken: 'test-csrf',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        user: {
          id: '00000000-0000-0000-0000-000000000001',
          email: 'lead@obscura.local',
          displayName: 'Elena Vance',
          role: 'investigator',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      },
    });

    // A response can be read once, and the page asks for several things.
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      new Response(
        String(input).includes('/inconsistencies') ? '[]' : JSON.stringify({
          metrics: {
            activeInvestigations: 1,
            totalInvestigations: 1,
            archivedInvestigations: 0,
            totalEvidence: 0,
            totalEntities: 0,
            totalEvents: 0,
            unresolvedInconsistencies: 0,
            pendingReviews: 0,
          },
          activeInvestigations: [],
          recentInvestigations: [],
          recentEvidence: [],
          recentActivity: [],
          systemStatus: { databaseDriver: 'pglite', uptimeSeconds: 12 },
          items: [],
          total: 0,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(
      <MemoryRouter initialEntries={['/']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Start with a case' })).toBeInTheDocument();
    const nav = within(screen.getByRole('navigation', { name: 'Main' }));
    for (const label of ['Home', 'Cases', 'Search', 'Activity', 'Settings']) {
      expect(nav.getByRole('link', { name: label })).toBeInTheDocument();
    }
  });
});
