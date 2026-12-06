'use client';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { beginAuthenticator, verifyAuthenticator } from '@/lib/auth/actions';
import { codeSchema } from '@/lib/auth/validation';
import { Button } from './ui/button';
import { Input } from './ui/input';

export function AuthenticatorForm({
  factorId,
  purpose,
}: {
  factorId?: string;
  purpose?: 'finance';
}) {
  const [factor, setFactor] = useState(factorId);
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<{ code: string }>();

  async function enroll() {
    setError('');
    setStarting(true);
    try {
      const response = await beginAuthenticator();
      if (response.error) setError(response.error);
      else {
        setFactor(response.id);
        setSecret(response.secret ?? '');
      }
    } catch {
      setError('Unable to start authenticator setup.');
    } finally {
      setStarting(false);
    }
  }

  const submit = handleSubmit(async ({ code }) => {
    if (!factor) return;
    setError('');
    const result = await verifyAuthenticator(factor, code, purpose);
    if (result.error) setError(result.error);
  });

  return (
    <div className="space-y-4">
      {!factor && (
        <Button type="button" onClick={enroll} disabled={starting}>
          {starting ? 'Setting up…' : 'Set up authenticator'}
        </Button>
      )}
      {secret && (
        <p className="break-all rounded-lg bg-muted p-3 text-sm">
          Add a time-based account in your authenticator using this setup key{' '}
          <strong className="mt-2 block font-mono">{secret}</strong>
        </p>
      )}
      {factor && (
        <form onSubmit={submit} noValidate className="space-y-3">
          <label htmlFor="code" className="block text-sm font-semibold">
            Authenticator code
          </label>
          <Input
            id="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            aria-invalid={Boolean(errors.code)}
            aria-describedby={errors.code ? 'code-error' : undefined}
            {...register('code', {
              validate: (value) =>
                codeSchema.safeParse(value).success || 'Enter the six-digit code.',
            })}
          />
          {errors.code && (
            <p id="code-error" role="alert" className="text-sm text-destructive">
              {errors.code.message}
            </p>
          )}
          <Button disabled={isSubmitting} type="submit">
            {isSubmitting ? 'Verifying…' : 'Verify code'}
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
