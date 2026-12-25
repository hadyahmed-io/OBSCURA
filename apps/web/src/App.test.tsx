import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App.js';
import { useAuthStore } from './stores/auth-store.js';

describe('@obscura/web Phase 1 UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      status: 'unauthenticated',
      session: null,
    });
  });

  it('redirects unauthenticated users to the sign-in screen and toggles registration mode', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(await screen.findByText('OBSCURA')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sign in to workspace/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /create investigator account/i }));
    expect(screen.getByLabelText(/investigator display name/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /initialize investigator account/i }),
    ).toBeInTheDocument();

    // Verify custom forensic validation triggers inline alerts without native browser tooltips
    await user.click(screen.getByRole('button', { name: /initialize investigator account/i }));
    expect(screen.getByText(/display name must be at least 2 characters/i)).toBeInTheDocument();
    expect(screen.getByText(/enter a valid email address/i)).toBeInTheDocument();
    expect(screen.getByText(/password must be at least 10 characters/i)).toBeInTheDocument();
  });

  it('renders all 12 persistent navigation sections when authenticated', async () => {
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

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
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
          systemStatus: { databaseDriver: 'pglite', phase: 2, uptimeSeconds: 12 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(
      <MemoryRouter initialEntries={['/']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const expectedNavLabels = [
      'Command Center',
      'Investigations',
      'Evidence Repository',
      'Entity Explorer',
      'Relationship Graph',
      'Timeline',
      'Analysis',
      'Hypotheses',
      'Global Search',
      'Reports',
      'Activity Log',
      'Settings',
    ];

    await screen.findByText('Active Cases');

    const sidebar = screen.getByRole('complementary', { name: /primary navigation/i });
    const nav = within(sidebar);

    for (const label of expectedNavLabels) {
      expect(nav.getByRole('link', { name: new RegExp(label, 'i') })).toBeInTheDocument();
    }
  });
});
