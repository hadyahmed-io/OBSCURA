import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Compass, KeyRound, RotateCcw, Shield, Trash2 } from 'lucide-react';
import { changePasswordSchema } from '@obscura/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
  Field,
  Input,
  NoticeBanner,
  PageHeader,
  Panel,
} from '@obscura/ui';
import {
  api,
  ApiClientError,
  type HealthResponse,
  type SessionListItem,
} from '../api/client.js';
import { formatUtcTimestamp } from '../lib/presenters.js';
import { extractZodFieldErrors, type FieldErrorMap } from '../lib/validation.js';
import { useAuthStore } from '../stores/auth-store.js';
import { useTourStore } from '../stores/tour-store.js';
import { useToastStore, useUiStore } from '../stores/ui-store.js';

export function SettingsPage() {
  const navigate = useNavigate();
  const session = useAuthStore((s) => s.session);
  const density = useUiStore((s) => s.density);
  const setDensity = useUiStore((s) => s.setDensity);
  const setActiveContext = useUiStore((s) => s.setActiveInvestigationContext);
  const pushToast = useToastStore((s) => s.push);
  const startTour = useTourStore((s) => s.startTour);

  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwErrors, setPwErrors] = useState<FieldErrorMap>({});
  const [savingPw, setSavingPw] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const [sessRes, healthRes] = await Promise.all([api.auth.sessions(), api.health()]);
      setSessions(sessRes.sessions);
      setHealth(healthRes);
    } catch {
      // Handled gracefully
    }
  }, []);

  useEffect(() => {
    setActiveContext(null);
    void load();
  }, [load, setActiveContext]);

  const clearPwError = (field: string) => {
    if (pwErrors[field]) {
      setPwErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handlePasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = changePasswordSchema.safeParse({ currentPassword, newPassword });
    if (!parsed.success) {
      const nextErrors = extractZodFieldErrors(parsed);
      setPwErrors(nextErrors);
      const firstKey = Object.keys(nextErrors)[0];
      if (firstKey === 'currentPassword') document.getElementById('cur-pw')?.focus();
      else if (firstKey === 'newPassword') document.getElementById('new-pw')?.focus();
      return;
    }

    setPwErrors({});
    setSavingPw(true);
    try {
      await api.auth.changePassword(parsed.data);
      setCurrentPassword('');
      setNewPassword('');
      pushToast({
        tone: 'success',
        title: 'Password updated',
        description: 'New scrypt hash stored and event logged.',
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Password change failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to update password.',
      });
    } finally {
      setSavingPw(false);
    }
  };

  const handleRevoke = async (sessionId: string) => {
    try {
      await api.auth.revokeSession(sessionId);
      pushToast({ tone: 'info', title: 'Session revoked' });
      await load();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Failed to revoke session',
        description: err instanceof ApiClientError ? err.message : 'Operation failed.',
      });
    }
  };

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      <PageHeader
        title="Settings"
        scope="global"
        scopeLabel="Account & Security"
        description="Manage investigator credentials, active server sessions, workspace density, and the isolated fictional demonstration dataset."
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Panel title="Investigator Profile" subtitle="Active authenticated identity">
          {session && (
            <dl className="space-y-2.5 text-xs">
              <div className="flex justify-between gap-2 border-b border-[#1E2635] pb-2.5">
                <dt className="text-[#8492A8]">Display Name</dt>
                <dd dir="auto" className="font-medium text-[#F1F3F6]">
                  {session.user.displayName}
                </dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-[#1E2635] pb-2.5">
                <dt className="text-[#8492A8]">Email</dt>
                <dd className="font-mono text-[#D6DCE6]">{session.user.email}</dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-[#1E2635] pb-2.5">
                <dt className="text-[#8492A8]">Role</dt>
                <dd>
                  <Badge tone="info" mono>
                    {session.user.role}
                  </Badge>
                </dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-[#1E2635] pb-2.5">
                <dt className="text-[#8492A8]">Session CSRF Token</dt>
                <dd>
                  <Badge tone={session.csrfToken ? 'success' : 'warning'} dot>
                    {session.csrfToken ? 'Present in session' : 'Not loaded'}
                  </Badge>
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#8492A8]">Session Expires</dt>
                <dd className="font-mono text-[11px] text-[#A9B5C8]">
                  {formatUtcTimestamp(session.expiresAt)}
                </dd>
              </div>
            </dl>
          )}
        </Panel>

        <Panel title="Interface & Verified Runtime" subtitle="Display preference and live API probe">
          <div className="space-y-4">
            <div>
              <p className="text-xs font-medium text-[#C5D0E1] mb-2">Information Density</p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant={density === 'comfortable' ? 'primary' : 'secondary'}
                  onClick={() => setDensity('comfortable')}
                >
                  Comfortable
                </Button>
                <Button
                  size="sm"
                  variant={density === 'compact' ? 'primary' : 'secondary'}
                  onClick={() => setDensity('compact')}
                >
                  Compact
                </Button>
              </div>
            </div>

            {health ? (
              <dl className="space-y-2.5 pt-3 border-t border-[#1E2635] text-xs">
                <div className="flex justify-between items-center">
                  <dt className="text-[#8492A8]">Live API Health</dt>
                  <dd>
                    <Badge tone="success" dot>
                      {health.status}
                    </Badge>
                  </dd>
                </div>
                <div className="flex justify-between items-center">
                  <dt className="text-[#8492A8]">PostgreSQL Driver</dt>
                  <dd className="font-mono text-[#D6DCE6]">{health.databaseDriver}</dd>
                </div>
              </dl>
            ) : (
              <p className="pt-3 border-t border-[#1E2635] text-xs text-[#8492A8]">
                Checking live API runtime status…
              </p>
            )}
          </div>
        </Panel>
      </div>

      <Panel
        title="Rotate Account Password"
        subtitle="New passwords are hashed server-side using per-user salted scrypt and recorded in the audit log."
      >
        <form
          noValidate
          onSubmit={handlePasswordChange}
          className="grid grid-cols-1 md:grid-cols-3 gap-3 items-start"
        >
          <Field
            label="Current Password"
            htmlFor="cur-pw"
            required
            error={pwErrors.currentPassword}
          >
            <Input
              id="cur-pw"
              type="password"
              value={currentPassword}
              invalid={Boolean(pwErrors.currentPassword)}
              aria-required="true"
              onChange={(e) => {
                setCurrentPassword(e.target.value);
                clearPwError('currentPassword');
              }}
            />
          </Field>
          <Field
            label="New Password (min 10 chars)"
            htmlFor="new-pw"
            required
            error={pwErrors.newPassword}
          >
            <Input
              id="new-pw"
              type="password"
              value={newPassword}
              invalid={Boolean(pwErrors.newPassword)}
              aria-required="true"
              onChange={(e) => {
                setNewPassword(e.target.value);
                clearPwError('newPassword');
              }}
            />
          </Field>
          <div className="md:pt-[22px]">
            <Button
              type="submit"
              variant="primary"
              loading={savingPw}
              leftIcon={<KeyRound className="h-3.5 w-3.5" />}
            >
              Update Password
            </Button>
          </div>
        </form>
      </Panel>

      <Panel
        title={`Active Sessions (${sessions.length})`}
        subtitle="Revoking a session immediately invalidates its hashed token in PostgreSQL."
        noPadding
      >
        <div className="divide-y divide-[#1D2534]">
          {sessions.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-3 px-4 py-3 text-xs hover:bg-[#171E2B]/60 transition-colors"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Shield className="h-3.5 w-3.5 text-[#6C9BF2] shrink-0" />
                  <span className="font-mono text-[#E4EAF3]">{item.id.slice(0, 12)}</span>
                  {item.isCurrent && (
                    <Badge tone="success" dot>
                      Current Session
                    </Badge>
                  )}
                </div>
                <p className="mt-1 text-[11.5px] text-[#8492A8] truncate">
                  IP: {item.ipAddress ?? 'local'} · Created {formatUtcTimestamp(item.createdAt)}
                </p>
              </div>
              {!item.isCurrent && (
                <Button
                  variant="danger"
                  size="xs"
                  leftIcon={<Trash2 className="h-3 w-3" />}
                  onClick={() => void handleRevoke(item.id)}
                >
                  Revoke
                </Button>
              )}
            </div>
          ))}
        </div>
      </Panel>

      <NoticeBanner
        tone="epistemic"
        title="DEMO ENVIRONMENT — Operation Glass Harbor (Fictional)"
        icon={<Compass className="h-4 w-4" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Compass className="h-3.5 w-3.5" />}
              loading={demoBusy}
              onClick={async () => {
                setDemoBusy(true);
                try {
                  const res = await api.demo.seed();
                  startTour(res.investigationId);
                  navigate(`/investigations/${res.investigationId}`);
                  pushToast({
                    tone: 'info',
                    title: 'Fictional demonstration ready',
                    description: `${res.counts.evidence} evidence items and ${res.counts.events} timeline events loaded.`,
                  });
                } catch (err) {
                  pushToast({
                    tone: 'danger',
                    title: 'Unable to seed demo',
                    description: err instanceof ApiClientError ? err.message : 'Request failed.',
                  });
                } finally {
                  setDemoBusy(false);
                }
              }}
            >
              Launch 8-Step Guided Demo
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              disabled={demoBusy}
              onClick={() => setResetOpen(true)}
            >
              Reset Fictional Demo Data
            </Button>
          </div>
        }
      >
        Seed or reset the standalone fictional demonstration case without modifying or deleting any
        of your real investigations.
      </NoticeBanner>

      <ConfirmDialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        onConfirm={async () => {
          setDemoBusy(true);
          try {
            const res = await api.demo.reset();
            setResetOpen(false);
            startTour(res.investigationId);
            navigate(`/investigations/${res.investigationId}`);
            pushToast({
              tone: 'success',
              title: 'Fictional demonstration reset',
              description: 'Original fictional scenario restored cleanly.',
            });
          } catch (err) {
            pushToast({
              tone: 'danger',
              title: 'Reset failed',
              description: err instanceof ApiClientError ? err.message : 'Request failed.',
            });
          } finally {
            setDemoBusy(false);
          }
        }}
        loading={demoBusy}
        title="Reset Fictional Demonstration Case"
        description="Deletes your existing fictional demonstration workspace and re-seeds the original scenario. Your real user investigations will not be modified."
        confirmLabel="Reset Demo Case"
      />
    </div>
  );
}
