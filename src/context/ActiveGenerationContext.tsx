import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';

import { loadActiveJob, saveActiveJob, type ActiveJob } from '@/storage/exam-store';

const ActiveGenerationContext = createContext<{
  activeJob: ActiveJob | null;
  setActiveJob: Dispatch<SetStateAction<ActiveJob | null>>;
  generating: boolean;
  setGenerating: Dispatch<SetStateAction<boolean>>;
  activateJob: (job: ActiveJob) => Promise<boolean>;
  restoring: boolean;
  submitting: boolean;
  beginSubmission: () => boolean;
  endSubmission: () => void;
  restoreFailed: boolean;
} | null>(null);

export function ActiveGenerationProvider({ children }: { children: ReactNode }) {
  const [activeJob, setActiveJob] = useState<ActiveJob | null>(null);
  const [generating, setGenerating] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [restoreFailed, setRestoreFailed] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const submission = useRef(false);
  const beginSubmission = useCallback(() => {
    if (submission.current) return false;
    submission.current = true;
    setSubmitting(true);
    return true;
  }, []);
  const endSubmission = useCallback(() => {
    submission.current = false;
    setSubmitting(false);
  }, []);
  const activateJob = useCallback(async (job: ActiveJob) => {
    let persisted = true;
    try { await saveActiveJob(job); } catch { persisted = false; }
    setActiveJob(job);
    setGenerating(true);
    return persisted;
  }, []);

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

  const value = useMemo(() => ({
    activeJob, setActiveJob, generating, setGenerating, activateJob, restoring, restoreFailed, submitting, beginSubmission, endSubmission,
  }), [activateJob, activeJob, beginSubmission, endSubmission, generating, restoreFailed, restoring, submitting]);

  return (
    <ActiveGenerationContext.Provider value={value}>
      {children}
    </ActiveGenerationContext.Provider>
  );
}

export function useActiveGeneration() {
  const context = useContext(ActiveGenerationContext);
  if (!context) throw new Error('Missing ActiveGenerationProvider');
  return context;
}
