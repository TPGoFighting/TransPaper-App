import { createContext, useContext, useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';

import { loadActiveJob, type ActiveJob } from '@/storage/exam-store';

const ActiveGenerationContext = createContext<{
  activeJob: ActiveJob | null;
  setActiveJob: Dispatch<SetStateAction<ActiveJob | null>>;
  generating: boolean;
  setGenerating: Dispatch<SetStateAction<boolean>>;
  restoring: boolean;
  restoreFailed: boolean;
} | null>(null);

export function ActiveGenerationProvider({ children }: { children: ReactNode }) {
  const [activeJob, setActiveJob] = useState<ActiveJob | null>(null);
  const [generating, setGenerating] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [restoreFailed, setRestoreFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void loadActiveJob().then((job) => {
      if (active) {
        setActiveJob(job);
        setGenerating(Boolean(job));
      }
    }).catch(() => {
      if (active) setRestoreFailed(true);
    }).finally(() => {
      if (active) setRestoring(false);
    });
    return () => { active = false; };
  }, []);

  return (
    <ActiveGenerationContext.Provider value={{ activeJob, setActiveJob, generating, setGenerating, restoring, restoreFailed }}>
      {children}
    </ActiveGenerationContext.Provider>
  );
}

export function useActiveGeneration() {
  const context = useContext(ActiveGenerationContext);
  if (!context) throw new Error('Missing ActiveGenerationProvider');
  return context;
}
