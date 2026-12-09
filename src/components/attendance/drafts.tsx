'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import type { Mark } from '@/lib/attendance/model';

export type AttendanceDraft = {
  marks: Record<string, Mark | null>;
  reason: string;
  requestKey: string;
};

const Drafts = createContext<Map<string, AttendanceDraft> | null>(null);

export function AttendanceDrafts({ children }: { children: ReactNode }) {
  const [drafts] = useState(() => new Map<string, AttendanceDraft>());
  return <Drafts value={drafts}>{children}</Drafts>;
}

export function useAttendanceDrafts() {
  return useContext(Drafts);
}
