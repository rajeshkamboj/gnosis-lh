import type { ReactNode } from 'react';
import { OfflineDevice } from '@/components/offline/device';
import { WorkspaceShell } from '@/components/workspace-shell';
import { requireWorkspace } from '@/lib/auth/session';

export default async function ProtectedLayout({ children }: { children: ReactNode }) {
  const { institute, name, userId } = await requireWorkspace();
  return (
    <OfflineDevice key={userId + ':' + institute.id} scope={userId + ':' + institute.id}>
      <WorkspaceShell name={name} institute={institute.name}>
        {children}
      </WorkspaceShell>
    </OfflineDevice>
  );
}
