import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Compass, RotateCcw } from 'lucide-react';
import { changePasswordSchema } from '@obscura/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
  Field,
  Input,
  PageHeader,
  SegmentedControl,
} from '@obscura/ui';
import { api, ApiClientError, type SessionListItem } from '../api/client.js';
import { LoadError, LoadingLine } from '../components/CaseSection.js';
import { START_OVER_TEXT, useExampleCase } from '../lib/example-case.js';
import { formatRelativeTime } from '../lib/presenters.js';
import { extractZodFieldErrors, type FieldErrorMap } from '../lib/validation.js';
import { useAuthStore } from '../stores/auth-store.js';
import { useToastStore, useUiStore } from '../stores/ui-store.js';

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-x-10 gap-y-4 border-t border-line py-7 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        {description && <p className="mt-1 text-xs text-soft">{description}</p>}
      </div>
      <div>{children}</div>
    </section>
  );
}

/** "Chrome on Windows" from a browser's long self-description. */
function describeDevice(userAgent: string | null): string {
  if (!userAgent) return 'Unknown browser';
  const pick = (options: Array<[RegExp, string]>) =>
    options.find(([pattern]) => pattern.test(userAgent))?.[1];
  const browser = pick([
    [/Edg\//, 'Edge'],
    [/OPR\//, 'Opera'],
    [/Firefox\//, 'Firefox'],
    [/Chrome\//, 'Chrome'],
    [/Safari\//, 'Safari'],
  ]);
  const system = pick([
    [/Windows/, 'Windows'],
    [/Android/, 'Android'],
    [/iPhone|iPad/, 'iPhone or iPad'],
    [/Mac OS/, 'Mac'],
    [/Linux/, 'Linux'],
  ]);
  if (!browser) return userAgent.slice(0, 60);
  return system ? `${browser} on ${system}` : browser;
}

function PasswordForm() {
  const pushToast = useToastStore((s) => s.push);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrorMap>({});
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = changePasswordSchema.safeParse({ currentPassword, newPassword });
    if (!parsed.success) {
      const next = extractZodFieldErrors(parsed);
      setErrors(next);
      document.getElementById(next.currentPassword ? 'current-password' : 'new-password')?.focus();
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      await api.auth.changePassword(parsed.data);
      setCurrentPassword('');
      setNewPassword('');
      pushToast({
        tone: 'success',
        title: 'Password changed',
        description: 'Your other devices have been signed out.',
      });
    } catch (err) {
      setErrors({
        currentPassword:
          err instanceof ApiClientError ? err.message : 'That did not work. Try again in a moment.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="max-w-sm space-y-4">
      <Field label="Current password" htmlFor="current-password" error={errors.currentPassword}>
        <Input
          id="current-password"
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          invalid={Boolean(errors.currentPassword)}
          onChange={(e) => setCurrentPassword(e.target.value)}
        />
      </Field>
      <Field
        label="New password"
        htmlFor="new-password"
        hint="At least 10 characters."
        error={errors.newPassword}
      >
        <Input
          id="new-password"
          type="password"
          autoComplete="new-password"
          value={newPassword}
          invalid={Boolean(errors.newPassword)}
          onChange={(e) => setNewPassword(e.target.value)}
        />
      </Field>
      <Button type="submit" variant="primary" size="sm" loading={saving}>
        Change password
      </Button>
    </form>
  );
}

function Devices() {
  const pushToast = useToastStore((s) => s.push);
  const [sessions, setSessions] = useState<SessionListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setSessions((await api.auth.sessions()).sessions);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Try again in a moment.');
    }
  }, []);
  useEffect(() => void load(), [load]);

  const signOut = async (item: SessionListItem) => {
    setBusyId(item.id);
    try {
      await api.auth.revokeSession(item.id);
      pushToast({
        tone: 'success',
        title: 'Signed out',
        description: describeDevice(item.userAgent),
      });
      await load();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'That device is still signed in',
        description: err instanceof ApiClientError ? err.message : 'Try again in a moment.',
      });
    } finally {
      setBusyId(null);
    }
  };

  if (error) return <LoadError message={error} onRetry={() => void load()} />;
  if (!sessions) return <LoadingLine>Loading devices</LoadingLine>;
  return (
    <ul>
      {sessions.map((item) => (
        <li
          key={item.id}
          className="flex min-h-14 items-center justify-between gap-3 border-t border-line py-2.5 first:border-t-0 first:pt-0"
        >
          <div className="min-w-0">
            <p className="text-sm font-medium">{describeDevice(item.userAgent)}</p>
            <p className="text-xs text-soft">
              Signed in {formatRelativeTime(item.createdAt)}
              {item.ipAddress && ` from ${item.ipAddress}`}
            </p>
          </div>
          {item.isCurrent ? (
            <Badge tone="success">This device</Badge>
          ) : (
            <Button size="xs" loading={busyId === item.id} onClick={() => void signOut(item)}>
              Sign out
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function SettingsPage() {
  const user = useAuthStore((s) => s.session?.user);
  const { theme, setTheme, density, setDensity } = useUiStore();
  const example = useExampleCase();
  const [confirmStartOver, setConfirmStartOver] = useState(false);

  return (
    <div className="mx-auto max-w-[960px]">
      <PageHeader title="Settings" />
      <div className="mt-6">
        <Section title="Appearance">
          <div className="space-y-5">
            <Field label="Colours">
              <SegmentedControl
                ariaLabel="Colours"
                value={theme}
                options={[
                  { value: 'system', label: 'Same as computer' },
                  { value: 'light', label: 'Light' },
                  { value: 'dark', label: 'Dark' },
                ]}
                onChange={setTheme}
              />
            </Field>
            <Field label="Space between rows">
              <SegmentedControl
                ariaLabel="Space between rows"
                value={density}
                options={[
                  { value: 'comfortable', label: 'Roomy' },
                  { value: 'compact', label: 'Tight' },
                ]}
                onChange={setDensity}
              />
            </Field>
          </div>
        </Section>

        <Section title="Account">
          {user && (
            <>
              <p dir="auto" className="text-sm font-medium">
                {user.displayName}
              </p>
              <p className="text-sm text-soft">{user.email}</p>
            </>
          )}
        </Section>

        <Section
          title="Password"
          description="Changing it signs out every other device. A forgotten password cannot be recovered."
        >
          <PasswordForm />
        </Section>

        <Section title="Signed-in devices" description="Sign out any device you do not recognise.">
          <Devices />
        </Section>

        <Section
          title="Example case"
          description="A made-up case with a short tour. It never touches your own cases."
        >
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              leftIcon={<Compass className="h-4 w-4" />}
              loading={example.busy}
              onClick={() => void example.open()}
            >
              Take the tour
            </Button>
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<RotateCcw className="h-4 w-4" />}
              disabled={example.busy}
              onClick={() => setConfirmStartOver(true)}
            >
              Start example over
            </Button>
          </div>
        </Section>
      </div>

      <ConfirmDialog
        open={confirmStartOver}
        onClose={() => setConfirmStartOver(false)}
        onConfirm={async () => {
          if (await example.startOver()) setConfirmStartOver(false);
        }}
        loading={example.busy}
        title="Start the example over?"
        description={START_OVER_TEXT}
        confirmLabel="Start over"
      />
    </div>
  );
}
