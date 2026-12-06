import type { ReactNode } from 'react';
import { WorkspaceShell } from '@/components/workspace-shell';
import { requireWorkspace } from '@/lib/auth/session';

export default async function ProtectedLayout({ children }: { children: ReactNode }) {
  const { institute, name } = await requireWorkspace();
  return (
    <WorkspaceShell name={name} institute={institute.name}>
      {children}
    </WorkspaceShell>
  );
}
