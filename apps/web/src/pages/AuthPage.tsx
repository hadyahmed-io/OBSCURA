import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, ShieldCheck } from 'lucide-react';
import { loginSchema, registerSchema } from '@obscura/shared';
import { Button, Field, Input } from '@obscura/ui';
import { ApiClientError } from '../api/client.js';
import { ObscuraReticleLogo } from '../components/NoirBrandMarks.js';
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

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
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
        setFormError('Unable to authenticate with OBSCURA API.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-[#050609] text-[#E8EAF0] flex flex-col items-center justify-center p-6 overflow-hidden">
      {/* Subtle dark atmospheric noir backdrop */}
      <img
        src="/images/noir-command-hero.jpg"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-25 select-none"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 65% 55% at 50% 40%, rgba(198,40,61,0.10), rgba(5,6,9,0.92) 70%, #050609 100%)',
        }}
      />

      <div className="relative z-10 w-full max-w-[440px]">
        <div className="mb-6 flex items-center gap-3.5">
          <ObscuraReticleLogo className="h-10 w-10" />
          <div>
            <h1 className="text-[18px] font-semibold tracking-[0.24em] text-[#E8EAF0]">OBSCURA</h1>
            <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-[#8A92A3] mt-0.5">
              Digital Investigation Platform
            </p>
          </div>
        </div>

        <div className="relative rounded-[10px] border border-[#252A36] bg-[#10131B]/95 shadow-[0_24px_64px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.04)] overflow-hidden">
          <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[2px] bg-[#C6283D]/80" />
          <div className="grid grid-cols-2 border-b border-[#1D222E] bg-[#090B10]">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setFormError(null);
                setFieldErrors({});
              }}
              className={`h-11 flex items-center justify-center text-xs font-medium transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-[#10131B] text-[#E8EAF0] border-b-2 border-[#C6283D]'
                  : 'text-[#848C9C] hover:text-[#D5DAE5]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setFormError(null);
                setFieldErrors({});
              }}
              className={`h-11 flex items-center justify-center text-xs font-medium transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-[#10131B] text-[#E8EAF0] border-b-2 border-[#C6283D]'
                  : 'text-[#848C9C] hover:text-[#D5DAE5]'
              }`}
            >
              Create Investigator Account
            </button>
          </div>

          <form noValidate onSubmit={handleSubmit} className="p-6 space-y-4">
            {formError && (
              <div
                role="alert"
                className="rounded-[6px] border border-[#C6283D]/45 bg-[#C6283D]/12 px-3.5 py-2.5 text-xs text-[#F2939F]"
              >
                {formError}
              </div>
            )}

            {mode === 'register' && (
              <Field
                label="Investigator Display Name"
                htmlFor="auth-name"
                required
                error={fieldErrors.displayName}
              >
                <Input
                  id="auth-name"
                  value={displayName}
                  invalid={Boolean(fieldErrors.displayName)}
                  aria-required="true"
                  onChange={(e) => {
                    setDisplayName(e.target.value);
                    clearFieldError('displayName');
                  }}
                  placeholder="e.g., Elena Vance"
                  maxLength={80}
                  autoComplete="name"
                />
              </Field>
            )}

            <Field label="Email Address" htmlFor="auth-email" required error={fieldErrors.email}>
              <Input
                id="auth-email"
                type="email"
                value={email}
                invalid={Boolean(fieldErrors.email)}
                aria-required="true"
                onChange={(e) => {
                  setEmail(e.target.value);
                  clearFieldError('email');
                }}
                placeholder="investigator@agency.local"
                autoComplete="email"
                autoFocus
              />
            </Field>

            <Field
              label="Password"
              htmlFor="auth-password"
              required
              error={fieldErrors.password}
              hint={
                mode === 'register'
                  ? 'Minimum 10 characters. Hashed server-side with per-user salted scrypt.'
                  : undefined
              }
            >
              <Input
                id="auth-password"
                type="password"
                value={password}
                invalid={Boolean(fieldErrors.password)}
                aria-required="true"
                onChange={(e) => {
                  setPassword(e.target.value);
                  clearFieldError('password');
                }}
                placeholder="••••••••••••"
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              />
            </Field>

            <Button
              type="submit"
              variant="crimson"
              loading={submitting}
              leftIcon={<Lock className="h-3.5 w-3.5" />}
              className="w-full mt-2"
            >
              {mode === 'login' ? 'Sign In to Workspace' : 'Initialize Investigator Account'}
            </Button>
          </form>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-[8px] border border-[#202532] bg-[#0B0E14]/90 px-4 py-3 text-[11.5px] leading-relaxed text-[#9299A8]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#35B99A] mt-0.5" />
          <p>
            Sessions use server-side SHA-256 hashed tokens in{' '}
            <code className="font-mono text-[#D5DAE5]">HttpOnly</code> cookies paired with
            synchronizer CSRF validation. Original evidence bytes stay immutable and separate from
            analyst interpretation.
          </p>
        </div>
      </div>
    </div>
  );
}
