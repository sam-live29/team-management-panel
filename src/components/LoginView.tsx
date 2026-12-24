import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { PlaneLogo } from './Icons';
import { Button, Input } from './ui';

interface LoginViewProps {
  workspaceName: string;
  onLoginWithPassword: (email: string, password: string) => Promise<boolean>;
  onSendEmailOtp: (email: string) => Promise<boolean>;
  onVerifyEmailOtp: (email: string, code: string) => Promise<boolean>;
  onSignInWithGoogle?: () => Promise<boolean>;
  googleSigningIn?: boolean;
  onClearError: () => void;
  onNotify: (message: string) => void;
  loggingIn: boolean;
  sendingOtp: boolean;
  verifyingOtp: boolean;
  error: string | null;
}

const OTP_LENGTH = 6;

export function LoginView({
  workspaceName,
  onLoginWithPassword,
  onSendEmailOtp,
  onVerifyEmailOtp,
  onSignInWithGoogle,
  googleSigningIn = false,
  onClearError,
  onNotify,
  loggingIn,
  sendingOtp,
  verifyingOtp,
  error,
}: LoginViewProps) {
  const [step, setStep] = useState<'password' | 'otp'>('password');
  const [email, setEmail] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      const param = new URLSearchParams(window.location.search).get('email');
      return param ? param.trim().toLowerCase() : '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpFocused, setOtpFocused] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const otpInputRef = useRef<HTMLInputElement | null>(null);
  const lastAttemptedCodeRef = useRef<string | null>(null);

  const isBusy = loggingIn || sendingOtp || verifyingOtp || googleSigningIn;
  const displayError = localError || error;
  const activeSlot = Math.min(otp.length, OTP_LENGTH - 1);

  useEffect(() => {
    if (step !== 'otp') return;
    if (otp.length < OTP_LENGTH) {
      lastAttemptedCodeRef.current = null;
      return;
    }
    if (verifyingOtp || lastAttemptedCodeRef.current === otp) return;

    lastAttemptedCodeRef.current = otp;
    let cancelled = false;
    (async () => {
      const ok = await onVerifyEmailOtp(email, otp);
      if (!ok && !cancelled) {
        otpInputRef.current?.focus();
        otpInputRef.current?.select();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [email, onVerifyEmailOtp, otp, step, verifyingOtp]);

  const clearErrors = () => {
    if (localError) setLocalError(null);
    if (error) onClearError();
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearErrors();
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setLocalError('Enter a valid email address.');
      return;
    }
    if (!password) {
      setLocalError('Enter your password.');
      return;
    }
    await onLoginWithPassword(trimmedEmail, password);
  };

  const handleSendOtp = async () => {
    if (isBusy) return;
    clearErrors();
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setLocalError('Enter your email address first.');
      return;
    }
    const ok = await onSendEmailOtp(trimmedEmail);
    if (ok) {
      setOtp('');
      lastAttemptedCodeRef.current = null;
      setStep('otp');
      onNotify(`Code sent to ${trimmedEmail}`);
      window.setTimeout(() => otpInputRef.current?.focus(), 30);
    }
  };

  const handleResend = async () => {
    if (sendingOtp || verifyingOtp) return;
    clearErrors();
    const trimmedEmail = email.trim().toLowerCase();
    const ok = await onSendEmailOtp(trimmedEmail);
    if (ok) {
      setOtp('');
      lastAttemptedCodeRef.current = null;
      onNotify(`New code sent to ${trimmedEmail}`);
      otpInputRef.current?.focus();
    }
  };

  const handleBack = () => {
    setStep('password');
    setOtp('');
    setOtpFocused(false);
    lastAttemptedCodeRef.current = null;
    clearErrors();
  };

  const handleOtpChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const cleaned = e.target.value.replace(/\D/g, '').slice(0, OTP_LENGTH);
    setOtp(cleaned);
    clearErrors();
  };

  return (
    <div className="flex min-h-screen w-screen flex-col items-center justify-center bg-[var(--bg-canvas)] px-6 py-12 text-[var(--fg-primary)]">
      <main className="w-full max-w-[340px]">
        <div className="flex flex-col items-center text-center">
          <PlaneLogo className="mb-5 h-7 w-7 text-[var(--fg-primary)]" />
          <h1 className="font-display text-[22px] font-semibold tracking-[-0.025em] text-[var(--fg-primary)]">
            {step === 'otp' ? 'Enter verification code' : `Log in to ${workspaceName}`}
          </h1>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--fg-secondary)]">
            {step === 'otp'
              ? `We sent a 6-digit code to ${email.trim().toLowerCase()}.`
              : 'Access is restricted to invited team members.'}
          </p>
        </div>

        {step === 'password' ? (
          <form onSubmit={handlePasswordSubmit} noValidate className="mt-7">
            <div className="space-y-3">
              <div>
                <label htmlFor="auth-email" className="sr-only">
                  Email address
                </label>
                <Input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  disabled={isBusy}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    clearErrors();
                  }}
                  placeholder="Email address"
                  className="h-10 px-3 text-[13.5px]"
                />
              </div>

              <div className="relative">
                <label htmlFor="auth-password" className="sr-only">
                  Password
                </label>
                <Input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  disabled={isBusy}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    clearErrors();
                  }}
                  placeholder="Password"
                  className="h-10 pl-3 pr-10 text-[13.5px]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-0 top-0 flex h-10 w-10 items-center justify-center text-[var(--fg-muted)] transition-colors hover:text-[var(--fg-primary)]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="mt-3.5 flex items-center justify-center gap-1.5 text-[12.5px] text-[var(--fg-muted)]">
              <span>Can&apos;t log in?</span>
              <button
                type="button"
                disabled={isBusy}
                onClick={handleSendOtp}
                className="font-medium text-[var(--fg-primary)] underline underline-offset-4 transition-opacity hover:opacity-75 disabled:opacity-50"
              >
                {sendingOtp ? 'Sending OTP…' : 'Send OTP to log in'}
              </button>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="md"
              fullWidth
              loading={loggingIn}
              disabled={isBusy}
              className="mt-3.5 h-10 text-[13.5px]"
            >
              <span>{loggingIn ? 'Logging in…' : 'Log in'}</span>
            </Button>

            <div
              role="alert"
              aria-live="polite"
              className="mt-2.5 min-h-[20px] text-center text-[12px] leading-[20px] text-[var(--danger)]"
            >
              {displayError || ''}
            </div>

            {onSignInWithGoogle && (
              <div className="mt-3">
                <div className="relative mb-3 flex items-center justify-center">
                  <div className="w-full border-t border-[var(--border)]" />
                  <span className="absolute bg-[var(--bg-canvas)] px-2 text-[11px] text-[var(--fg-muted)]">
                    or
                  </span>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  fullWidth
                  loading={googleSigningIn}
                  disabled={isBusy}
                  onClick={() => void onSignInWithGoogle()}
                  className="h-10 text-[13.5px]"
                >
                  {!googleSigningIn && (
                    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                      />
                    </svg>
                  )}
                  <span>{googleSigningIn ? 'Connecting…' : 'Continue with Google'}</span>
                </Button>
              </div>
            )}
          </form>
        ) : (
          <div className="mt-7">
            <div className={`relative mx-auto w-full ${verifyingOtp ? 'opacity-70' : ''}`}>
              <div
                aria-hidden="true"
                className="pointer-events-none grid grid-cols-6 gap-2"
              >
                {Array.from({ length: OTP_LENGTH }, (_, index) => {
                  const char = otp[index] ?? '';
                  const isActive = otpFocused && !verifyingOtp && index === activeSlot;
                  const borderClass = displayError
                    ? 'border-[var(--danger)]'
                    : isActive
                      ? 'border-[var(--fg-primary)]'
                      : 'border-[var(--border)]';

                  return (
                    <div
                      key={index}
                      className={`flex h-12 items-center justify-center rounded-md border bg-[var(--bg-surface)] font-mono text-[18px] font-medium text-[var(--fg-primary)] transition-colors ${borderClass}`}
                    >
                      {char ? (
                        <span>{char}</span>
                      ) : isActive ? (
                        <span className="h-5 w-[1.5px] animate-pulse bg-[var(--fg-primary)]" />
                      ) : null}
                    </div>
                  );
                })}
              </div>

              <label htmlFor="otp-input" className="sr-only">
                6-digit verification code
              </label>
              <input
                ref={otpInputRef}
                id="otp-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={OTP_LENGTH}
                disabled={verifyingOtp}
                value={otp}
                onChange={handleOtpChange}
                onFocus={() => setOtpFocused(true)}
                onBlur={() => setOtpFocused(false)}
                className="absolute inset-0 h-full w-full cursor-text opacity-0"
              />
            </div>

            <div className="mt-3 flex min-h-[20px] items-center justify-center text-center text-[12px] leading-[20px]">
              {verifyingOtp ? (
                <span className="inline-flex items-center gap-1.5 text-[var(--fg-secondary)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Verifying code…</span>
                </span>
              ) : (
                <span role="alert" aria-live="polite" className="text-[var(--danger)]">
                  {displayError || ''}
                </span>
              )}
            </div>

            <div className="mt-4 flex items-center justify-between text-[12.5px]">
              <button
                type="button"
                disabled={verifyingOtp}
                onClick={handleBack}
                className="text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)] disabled:opacity-50"
              >
                Back
              </button>
              <button
                type="button"
                disabled={sendingOtp || verifyingOtp}
                onClick={handleResend}
                className="text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)] disabled:opacity-50"
              >
                {sendingOtp ? 'Sending…' : 'Resend code'}
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
