import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

import type { WorkbenchSelection } from '@/lib/workbench-picker';

export type WorkbenchAction = 'open' | 'mock' | 'transcribe' | 'camera' | 'file' | 'paste';
type Request = { action: WorkbenchAction; selection?: WorkbenchSelection };

const WorkbenchActionContext = createContext<{
  pending: Request | null;
  request: (action: WorkbenchAction, selection?: WorkbenchSelection) => void;
  consume: (request: Request) => boolean;
} | null>(null);

export function WorkbenchActionProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Request | null>(null);
  const queued = useRef<Request | null>(null);
  const request = useCallback((action: WorkbenchAction, selection?: WorkbenchSelection) => {
    const next = { action, selection };
    queued.current = next;
    setPending(next);
  }, []);
  const consume = useCallback((next: Request) => {
    if (queued.current !== next) return false;
    queued.current = null;
    setPending(null);
    return true;
  }, []);
  return <WorkbenchActionContext.Provider value={{ pending, request, consume }}>{children}</WorkbenchActionContext.Provider>;
}

export function useWorkbenchAction() {
  const context = useContext(WorkbenchActionContext);
  if (!context) throw new Error('Missing WorkbenchActionProvider');
  return context;
}
