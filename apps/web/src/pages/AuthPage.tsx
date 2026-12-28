import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { loginSchema, registerSchema } from '@obscura/shared';
import { Button, Field, Input, NoticeBanner } from '@obscura/ui';
import { ApiClientError } from '../api/client.js';
import { CameraObscuraDrawing, ObscuraMark } from '../components/Brand.js';
import {
  extractApiFieldErrors,
  extractZodFieldErrors,
  type FieldErrorMap,
} from '../lib/validation.js';
import { useAuthStore } from '../stores/auth-store.js';

export function AuthPage() {
  const navigate = useNavigate();
  const login = useAuthStore((s) => s.login);
  const register = useAuthStore((s) => s.register);
  const notice = useAuthStore((s) => s.notice);

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});

  const clearFieldError = (field: string) => {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const parsed =
      mode === 'login'
        ? loginSchema.safeParse({ email, password })
        : registerSchema.safeParse({ email, displayName, password });

    if (!parsed.success) {
      const nextErrors = extractZodFieldErrors(parsed);
      setFieldErrors(nextErrors);
      const firstKey = Object.keys(nextErrors)[0];
      if (firstKey === 'displayName') document.getElementById('auth-name')?.focus();
      else if (firstKey === 'email') document.getElementById('auth-email')?.focus();
      else if (firstKey === 'password') document.getElementById('auth-password')?.focus();
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login({ email: email.trim(), password });
      } else {
        await register({
          email: email.trim(),
          displayName: displayName.trim(),
          password,
        });
      }
      navigate('/', { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        const serverFields = extractApiFieldErrors(err);
        if (Object.keys(serverFields).length > 0) {
          setFieldErrors(serverFields);
        } else {
          setFormError(err.message);
        }
      } else {
        setFormError('That did not work. Try again in a moment.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const switchMode = () => {
    setMode((m) => (m === 'login' ? 'register' : 'login'));
    setFormError(null);
    setFieldErrors({});
  };
  const creating = mode === 'register';

  return (
    <div className="grid min-h-dvh bg-ground text-ink lg:grid-cols-[minmax(0,6fr)_minmax(420px,5fr)]">
      <div className="print-blue print-grid relative flex flex-col justify-between gap-6 overflow-hidden px-6 py-6 text-ink sm:px-10 lg:py-10">
        <p className="flex items-center gap-2.5 text-lg font-bold">
          <ObscuraMark className="h-7 w-7" />
          Obscura
        </p>
        <CameraObscuraDrawing className="animate-develop mx-auto w-full max-w-3xl" />
        <p className="hidden max-w-[46ch] text-lg text-soft lg:block">
          Collect the evidence, put events in order, and see where the records disagree.
        </p>
      </div>

      <div className="flex items-start justify-center px-6 py-10 sm:px-10 lg:items-center">
        <div className="w-full max-w-sm">
          <h1 className="text-xl font-bold tracking-[-0.015em]">
            {creating ? 'Create your account' : 'Sign in'}
          </h1>
          <form noValidate onSubmit={handleSubmit} className="mt-6 space-y-5">
            {notice && !formError && <NoticeBanner role="status">{notice}</NoticeBanner>}
            {formError && (
              <NoticeBanner tone="danger" role="alert">
                {formError}
              </NoticeBanner>
            )}

            {creating && (
              <Field label="Your name" htmlFor="auth-name" error={fieldErrors.displayName}>
                <Input
                  id="auth-name"
                  value={displayName}
                  invalid={Boolean(fieldErrors.displayName)}
                  onChange={(e) => {
                    setDisplayName(e.target.value);
                    clearFieldError('displayName');
                  }}
                  maxLength={80}
                  autoComplete="name"
                />
              </Field>
            )}

            <Field label="Email" htmlFor="auth-email" error={fieldErrors.email}>
              <Input
                id="auth-email"
                type="email"
                value={email}
                invalid={Boolean(fieldErrors.email)}
                onChange={(e) => {
                  setEmail(e.target.value);
                  clearFieldError('email');
                }}
                autoComplete="email"
                autoFocus
              />
            </Field>

            <Field
              label="Password"
              htmlFor="auth-password"
              error={fieldErrors.password}
              hint={creating ? 'At least 10 characters. There is no way to recover it.' : undefined}
              trailing={
                <button
                  type="button"
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((v) => !v)}
                  className="-my-1 rounded-sm py-1 text-xs font-medium text-accent hover:underline"
                >
                  {showPassword ? 'Hide password' : 'Show password'}
                </button>
              }
            >
              <Input
                id="auth-password"
                dir="ltr"
                type={showPassword ? 'text' : 'password'}
                value={password}
                invalid={Boolean(fieldErrors.password)}
                onChange={(e) => {
                  setPassword(e.target.value);
                  clearFieldError('password');
                }}
                autoComplete={creating ? 'new-password' : 'current-password'}
              />
            </Field>

            <Button type="submit" variant="primary" loading={submitting} className="w-full">
              {creating ? 'Create account' : 'Sign in'}
            </Button>
          </form>

          <p className="mt-6 text-xs text-soft">
            {creating ? 'Already have an account?' : 'New here?'}{' '}
            <button
              type="button"
              onClick={switchMode}
              className="rounded-sm py-1 font-semibold text-accent underline"
            >
              {creating ? 'Sign in instead' : 'Create an account'}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
