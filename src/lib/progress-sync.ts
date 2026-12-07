import {
  applySyncedExamRecord,
  listStoredExamRecords,
  loadExamRecord,
  markExamRecordSynced,
  type ExamState,
} from '@/storage/exam-store';

import {
  canonicalToExamState,
  examStateToCanonical,
  mergeCanonicalProgress,
  type CanonicalPaperProgress,
} from './progress-codec';

export {
  canonicalToExamState,
  examStateToCanonical,
  mergeCanonicalProgress,
  type CanonicalExamHistoryItem,
  type CanonicalPaperProgress,
} from './progress-codec';

export type AuthedFetchFn = (path: string, init?: RequestInit) => Promise<Response>;

type SyncListener = () => void;

interface RemoteProgressItem {
  paperId: string;
  progress: CanonicalPaperProgress;
  updatedAt: number;
}

const syncListeners = new Set<SyncListener>();
const pushTimers = new Map<string, ReturnType<typeof setTimeout>>();
let activeBatchSync: Promise<boolean> | null = null;

export function subscribeProgressSync(listener: SyncListener): () => void {
  syncListeners.add(listener);
  return () => {
    syncListeners.delete(listener);
  };
}

export function notifyProgressSynced(): void {
  for (const listener of [...syncListeners]) {
    try {
      listener();
    } catch {}
  }
}

function recordHasMeaningfulData(record: {
  answers: Record<number, string>;
  drafts: Record<number, string>;
  starred: number[];
  wrongIds: number[];
  history: unknown[];
  session?: { exam?: unknown; practiceGrades?: Record<number, unknown> };
  _meta?: { webState?: Record<string, unknown> };
}): boolean {
  return (
    Object.keys(record.answers).length > 0
    || Object.keys(record.drafts).length > 0
    || record.starred.length > 0
    || record.wrongIds.length > 0
    || record.history.length > 0
    || Boolean(record.session?.exam)
    || Boolean(record.session?.practiceGrades && Object.keys(record.session.practiceGrades).length > 0)
    || Boolean(record._meta?.webState && Object.keys(record._meta.webState).length > 0)
  );
}

export function syncAllProgressWithCloud(authedFetch: AuthedFetchFn, userId: string): Promise<boolean> {
  if (!userId) return Promise.resolve(false);
  if (activeBatchSync) return activeBatchSync;

  const task = (async () => {
    const records = await listStoredExamRecords();
    const relevant = records.filter(({ record }) => {
      const owner = record._meta?.ownerUserId;
      if (owner && owner !== userId) return false;
      return recordHasMeaningfulData(record);
    });

    const payloadItems = relevant.map(({ paperId, record }) => {
      const updatedAt = record._meta?.updatedAt ?? Date.now();
      const canonical = examStateToCanonical(
        { progress: record, session: record.session ?? {} },
        { updatedAt, webState: record._meta?.webState },
      );
      const dirty = record._meta?.dirty !== false || !record._meta?.syncedAt;
      return {
        paperId,
        progress: canonical,
        dirty,
        baseUpdatedAt: record._meta?.syncedAt ?? null,
      };
    });

    const response = await authedFetch('/api/me/progress/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: payloadItems }),
    });
    if (!response.ok) return false;

    const json = await response.json().catch(() => null);
    if (!json?.success || !Array.isArray(json.items)) return false;

    let appliedAny = false;
    for (const remote of json.items as RemoteProgressItem[]) {
      if (!remote?.paperId || !remote.progress) continue;
      const converted = canonicalToExamState(remote.progress);
      const remoteUpdatedAt = typeof remote.updatedAt === 'number' ? remote.updatedAt : remote.progress.updatedAt;
      const changed = await applySyncedExamRecord(
        remote.paperId,
        converted.state as ExamState,
        {
          updatedAt: remoteUpdatedAt,
          syncedAt: remoteUpdatedAt,
          ownerUserId: userId,
          webState: converted.webState,
        },
      );
      if (changed) appliedAny = true;
    }

    if (appliedAny) notifyProgressSynced();
    return appliedAny;
  })();

  activeBatchSync = task.finally(() => {
    if (activeBatchSync === task) activeBatchSync = null;
  });
  return activeBatchSync;
}

async function pushPaperNow(
  authedFetch: AuthedFetchFn,
  userId: string,
  paperId: string,
  state: ExamState,
): Promise<boolean> {
  const existing = await loadExamRecord(paperId).catch(() => null);
  const canonical = examStateToCanonical(state, {
    updatedAt: existing?._meta?.updatedAt ?? Date.now(),
    webState: existing?._meta?.webState,
  });

  const response = await authedFetch(`/api/me/progress/${encodeURIComponent(paperId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      progress: canonical,
      mode: 'replace',
      baseUpdatedAt: existing?._meta?.syncedAt ?? null,
    }),
  });
  if (!response.ok) return false;

  const json = await response.json().catch(() => null);
  const item = json?.item as RemoteProgressItem | undefined;
  if (!item?.progress) return false;

  const remoteUpdatedAt = typeof item.updatedAt === 'number' ? item.updatedAt : item.progress.updatedAt;
  if (
    existing?._meta?.syncedAt !== undefined
    && item.updatedAt > existing._meta.syncedAt
    && (item.progress.webState || item.progress.answers)
  ) {
    const converted = canonicalToExamState(item.progress);
    await applySyncedExamRecord(paperId, converted.state as ExamState, {
      updatedAt: remoteUpdatedAt,
      syncedAt: remoteUpdatedAt,
      ownerUserId: userId,
      webState: converted.webState,
    });
  } else {
    await markExamRecordSynced(paperId, remoteUpdatedAt, userId);
  }
  return true;
}

export function schedulePushPaperProgress(
  authedFetch: AuthedFetchFn,
  userId: string,
  paperId: string,
  state: ExamState,
  options?: { immediate?: boolean },
): void {
  if (!userId || !paperId) return;
  const existingTimer = pushTimers.get(paperId);
  if (existingTimer) {
    clearTimeout(existingTimer);
    pushTimers.delete(paperId);
  }

  if (options?.immediate) {
    void pushPaperNow(authedFetch, userId, paperId, state).catch(() => {});
    return;
  }

  const timer = setTimeout(() => {
    pushTimers.delete(paperId);
    void pushPaperNow(authedFetch, userId, paperId, state).catch(() => {});
  }, 1500);
  pushTimers.set(paperId, timer);
}

export async function pullPaperProgressFromCloud(
  authedFetch: AuthedFetchFn,
  userId: string,
  paperId: string,
): Promise<ExamState | null> {
  if (!userId || !paperId) return null;
  const response = await authedFetch(`/api/me/progress/${encodeURIComponent(paperId)}`, {
    cache: 'no-store',
  });
  if (!response.ok) return null;

  const json = await response.json().catch(() => null);
  const remote = json?.item as RemoteProgressItem | null | undefined;
  if (!remote?.progress) return null;

  const local = await loadExamRecord(paperId);
  const remoteUpdatedAt = typeof remote.updatedAt === 'number' ? remote.updatedAt : remote.progress.updatedAt;

  if (!local || (!local._meta?.dirty && remoteUpdatedAt > (local._meta?.syncedAt ?? 0))) {
    const converted = canonicalToExamState(remote.progress);
    const applied = await applySyncedExamRecord(paperId, converted.state as ExamState, {
      updatedAt: remoteUpdatedAt,
      syncedAt: remoteUpdatedAt,
      ownerUserId: userId,
      webState: converted.webState,
    });
    if (applied) {
      notifyProgressSynced();
      return converted.state as ExamState;
    }
    return null;
  }

  const localDirty = local._meta?.dirty === true && (!local._meta?.ownerUserId || local._meta.ownerUserId === userId);
  if (localDirty && remoteUpdatedAt !== (local._meta?.syncedAt ?? 0)) {
    const localCanonical = examStateToCanonical(
      { progress: local, session: local.session ?? {} },
      { updatedAt: local._meta?.updatedAt ?? Date.now(), webState: local._meta?.webState },
    );
    const merged = mergeCanonicalProgress(localCanonical, remote.progress);
    const pushRes = await authedFetch(`/api/me/progress/${encodeURIComponent(paperId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ progress: merged, mode: 'merge', baseUpdatedAt: remoteUpdatedAt }),
    });
    if (!pushRes.ok) return null;
    const pushJson = await pushRes.json().catch(() => null);
    const saved = pushJson?.item as RemoteProgressItem | undefined;
    if (!saved?.progress) return null;
    const converted = canonicalToExamState(saved.progress);
    const savedUpdatedAt = typeof saved.updatedAt === 'number' ? saved.updatedAt : saved.progress.updatedAt;
    await applySyncedExamRecord(paperId, converted.state as ExamState, {
      updatedAt: savedUpdatedAt,
      syncedAt: savedUpdatedAt,
      ownerUserId: userId,
      webState: converted.webState,
    });
    notifyProgressSynced();
    return converted.state as ExamState;
  }

  return null;
}
