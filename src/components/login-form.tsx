'use client';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Mail } from 'lucide-react';
import { requestLink } from '@/lib/auth/actions';
import { emailSchema } from '@/lib/auth/validation';
import { Button } from './ui/button';
import { Input } from './ui/input';

export function LoginForm({ configured }: { configured: boolean }) {
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<{ email: string }>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const submit = handleSubmit(async ({ email }) => {
    setMessage('');
    setError('');
    try {
      const result = await requestLink(email);
      if (result.error) setError(result.error);
      else setMessage('If this address has access, a sign-in link will arrive shortly.');
    } catch {
      setError('Sign-in is temporarily unavailable. Try again.');
    }
  });
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div>
        <label htmlFor="email" className="mb-2 block text-sm font-semibold">
          Email address
        </label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? 'email-error' : undefined}
          {...register('email', {
            validate: (v) => emailSchema.safeParse(v).success || 'Enter a valid email address.',
          })}
        />
        {errors.email && (
          <p id="email-error" role="alert" className="mt-2 text-sm text-destructive">
            {errors.email.message}
          </p>
        )}
      </div>
      <Button type="submit" className="w-full" disabled={!configured || isSubmitting}>
        <Mail size={18} aria-hidden />
        {isSubmitting ? 'Requesting link…' : 'Email me a sign-in link'}
      </Button>
      {message && (
        <p role="status" className="rounded-lg bg-muted p-3 text-sm">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!configured && (
        <p className="text-sm text-muted-foreground">
          Supabase sign-in is not configured in this environment.
        </p>
      )}
    </form>
  );
}
