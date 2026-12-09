export type Status = { enabled: boolean; mismatch: boolean; pending: number; expired: number };
export type LocalMark = 'present' | 'absent' | 'leave' | null;
export type Snapshot = {
  batch_id: string;
  day: string;
  batch_name: string;
  roster_key: string;
  revision: number;
  roster: {
    student_id: string;
    enrolment_id: string;
    name: string;
    status: LocalMark;
  }[];
};
export const maxRoster: number;
export const maxRegisters: number;
export function verifyScope(scope: string | null): Promise<Status>;
export function inspect(scope?: string): Promise<Status>;
export function enable(scope: string): Promise<Status>;
export function purge(confirmPending?: boolean): Promise<boolean>;
export function prepare(scope: string, snapshot: Snapshot): Promise<void>;
export function sync(scope: string): Promise<'auth' | 'disabled' | 'done' | 'retry'>;
export function watch(listener: () => void): () => void;
