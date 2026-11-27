import * as DocumentPicker from 'expo-document-picker';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Camera, ClipboardPaste, CloudUpload, Images } from 'lucide-react-native';
import { useMemo, useEffect, useRef, useState } from 'react';
import { AppState, Keyboard, StyleSheet, Text, TextInput, View } from 'react-native';

import { fetchJobStatus, uploadPaperFile, uploadPaperText, type JobState } from '@/api/tpaper';
import { PipelineProgressCard } from '@/components/PipelineProgressCard';
import { PressableScale } from '@/components/motion/PressableScale';
import { useToast } from '@/components/motion/ToastHost';
import { useActiveGeneration } from '@/context/ActiveGenerationContext';
import { sendPaperReadyNotification } from '@/lib/notifications';
import { recordRecentPaper, saveActiveJob, type ActiveJob } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';
import { radii, spacing, type ThemeColors } from '@/theme/tokens';

type Mode = 'camera' | 'text';

const documentTypes = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/*',
  'text/plain',
];
const pollInterval = 2500;
const maxPolls = 720;

export function UploadWorkbench({ onPaperReady }: { onPaperReady: () => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { showToast } = useToast();
  const [mode, setMode] = useState<Mode | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const { activeJob, setActiveJob, setGenerating, restoring, restoreFailed } = useActiveGeneration();
  const [job, setJob] = useState<JobState | null>(null);
  const [readyId, setReadyId] = useState<string>();
  const [paused, setPaused] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [error, setError] = useState<string>();
  const visibleError = error ?? (restoreFailed ? '无法读取上次的生成任务' : '');
  const submitting = useRef(false);

  useEffect(() => {
    if (!activeJob || paused || readyId) return;

    const { jobId, fileName, sampleId } = activeJob;
    let stopped = false;
    let inFlight = false;
    let foreground = !AppState.currentState || AppState.currentState === 'active';
    let attempts = 0;
    let consecutiveFailures = 0;
    let lastAdvanceAt = Date.now();
    let previous: JobState | undefined;
    let timer: ReturnType<typeof setTimeout>;

    function pause(message: string) {
      stopped = true;
      clearTimeout(timer);
      setReconnecting(false);
      setError(message);
      setPaused(true);
    }

    async function poll() {
      if (stopped || inFlight || !foreground) return;
      inFlight = true;
      attempts += 1;

      const latest = await fetchJobStatus(jobId).catch(() => null);
      if (stopped) return;

      if (latest) {
        if (consecutiveFailures > 0) setReconnecting(false);
        consecutiveFailures = 0;
        if (latest.status === 'failed' || latest.status === 'ready') {
          if (latest.status === 'failed') {
            await saveActiveJob(null).catch(() => {});
            if (stopped) return;
            setError(latest.error || '试卷生成失败，请重试');
            setActiveJob(null);
            setGenerating(false);
            setJob(null);
            return;
          }

          const paper = latest.paper;
          const paperId = latest.paperId || paper?.id;
          if (!paperId) {
            pause('服务器未返回试卷编号');
            return;
          }

          try {
            await recordRecentPaper({
              id: paperId,
              title: paper?.title || latest.fileName || fileName,
              subject: paper?.subject ?? '',
              grade: paper?.grade ?? '',
              durationMinutes: paper?.durationMinutes ?? 0,
              totalPoints: paper?.totalPoints ?? 0,
              questionCount: paper?.questions.length ?? 0,
              isSample: Boolean(sampleId),
              school: paper?.school,
              accessTier: paper?.accessTier,
            });
            await saveActiveJob(null);
          } catch {
            if (!stopped) showToast('无法保存本次生成记录', 'error');
          }

          if (stopped) return;
          setJob(latest);
          setReadyId(paperId);
          setGenerating(false);
          onPaperReady();
          void sendPaperReadyNotification(paper?.title || latest.fileName || fileName).catch(() => {});
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          return;
        }
        const advancing = !previous
          || (latest.updatedAt != null && latest.updatedAt !== previous.updatedAt)
          || (latest.liveActivity != null && latest.liveActivity !== previous.liveActivity)
          || latest.progressPercent > previous.progressPercent
          || latest.status !== previous.status;
        if (advancing) {
          lastAdvanceAt = Date.now();
          attempts = 0;
        }
        previous = latest;
        setJob(latest);
      } else {
        consecutiveFailures += 1;
        if (consecutiveFailures === 1) setReconnecting(true);
      }

      inFlight = false;
      if (!foreground) return;
      const expired = Date.now() - lastAdvanceAt >= pollInterval * maxPolls;
      if (attempts >= maxPolls || (expired && (latest || consecutiveFailures >= 3))) {
        pause(consecutiveFailures > 0 ? '网络连接持续不稳定，请重新查询' : '查询进度已超时');
        return;
      }
      timer = setTimeout(poll, pollInterval);
    }

    const subscription = AppState.addEventListener('change', (nextState) => {
      const wasForeground = foreground;
      foreground = nextState === 'active';
      if (foreground === wasForeground) return;
      clearTimeout(timer);
      if (foreground) void poll();
    });

    timer = setTimeout(poll, 0);
    return () => {
      stopped = true;
      clearTimeout(timer);
      subscription.remove();
    };
  }, [activeJob, onPaperReady, paused, readyId, setActiveJob, setGenerating, showToast]);

  async function submit(select: () => Promise<ActiveJob | null>) {
    if (restoring || busy || activeJob || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setGenerating(true);
    setError('');
    let started = false;
    try {
      const next = await select();
      if (next) {
        try {
          await saveActiveJob(next);
        } catch {
          setError('无法保存任务，关闭应用后可能无法恢复');
        }
        setActiveJob(next);
        started = true;
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '提交失败，请重试');
    } finally {
      submitting.current = false;
      setBusy(false);
      if (!started) setGenerating(false);
    }
  }

  function chooseFile() {
    void submit(async () => {
      const result = await DocumentPicker.getDocumentAsync({
        type: documentTypes,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return null;
      const { uri, name, mimeType } = result.assets[0];
      const receipt = await uploadPaperFile({ uri, name, mimeType });
      return { jobId: receipt.jobId, fileName: receipt.fileName || name };
    });
  }

  function chooseImage(camera: boolean) {
    void submit(async () => {
      if (camera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) throw new Error('请在系统设置中允许相机权限');
      }
      const openPicker = camera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
      const result = await openPicker({ mediaTypes: ['images'], quality: 0.8 });
      if (result.canceled) return null;

      const { uri, fileName, mimeType } = result.assets[0];
      const name = fileName || uri.split('/').pop() || '试卷.jpg';
      const receipt = await uploadPaperFile({ uri, name, mimeType });
      return { jobId: receipt.jobId, fileName: receipt.fileName || name };
    });
  }

  function sendText() {
    const text = draft.trim();
    if (!text) return;
    Keyboard.dismiss();
    void submit(async () => {
      const receipt = await uploadPaperText(text);
      return { jobId: receipt.jobId, fileName: receipt.fileName || '文本试卷' };
    });
  }

  function reset() {
    setActiveJob(null);
    setGenerating(false);
    setJob(null);
    setReadyId(undefined);
    setPaused(false);
    setReconnecting(false);
    setError('');
    setDraft('');
  }

  async function clearPausedJob() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      await saveActiveJob(null);
      reset();
    } catch {
      showToast('无法清除上次的生成任务', 'error');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <View style={styles.workbench}>
      {activeJob ? (
        <PipelineProgressCard
          job={job}
          paused={paused}
          onStart={readyId ? () => router.push({ pathname: '/paper/[slug]', params: { slug: readyId } }) : undefined}
          onReset={reset}
        />
      ) : (
        <>
          <View style={styles.uploadCard}>
            <PressableScale disabled={restoring || busy} onPress={chooseFile} style={[styles.dropzone, busy && styles.disabled]}>
              <View style={styles.uploadIcon}><CloudUpload color={colors.blueAccent} size={24} /></View>
              <View style={styles.fileCopy}>
                <Text style={styles.uploadTitle}>选择试卷文件</Text>
                <Text style={styles.formats}>PDF · DOCX · 图片 · TXT</Text>
              </View>
            </PressableScale>
            <View style={styles.quickActions}>
              <PressableScale disabled={restoring || busy} accessibilityState={{ expanded: mode === 'camera' }}
                onPress={() => setMode(mode === 'camera' ? null : 'camera')} style={[styles.quickAction, mode === 'camera' && styles.quickActionActive]}>
                <Camera color={colors.ink} size={18} />
                <Text style={styles.actionText}>拍试卷</Text>
              </PressableScale>
              <PressableScale disabled={restoring || busy} accessibilityState={{ expanded: mode === 'text' }}
                onPress={() => {
                  if (mode === 'text') Keyboard.dismiss();
                  setMode(mode === 'text' ? null : 'text');
                }} style={[styles.quickAction, mode === 'text' && styles.quickActionActive]}>
                <ClipboardPaste color={colors.ink} size={18} />
                <Text style={styles.actionText}>贴文本</Text>
              </PressableScale>
            </View>
            {busy && <Text accessibilityLiveRegion="polite" style={styles.busyText}>处理中…</Text>}
          </View>
          {mode === 'camera' && (
            <View style={[styles.drawer, styles.imageActions]}>
              <PressableScale disabled={restoring || busy} onPress={() => chooseImage(true)} style={styles.imageButton}>
                <View style={styles.secondary}>
                  <Camera color={colors.blueAccent} size={19} />
                  <Text style={styles.actionText}>拍照上传</Text>
                </View>
              </PressableScale>
              <PressableScale disabled={restoring || busy} onPress={() => chooseImage(false)} style={styles.imageButton}>
                <View style={styles.secondary}>
                  <Images color={colors.blueAccent} size={19} />
                  <Text style={styles.actionText}>从相册选图</Text>
                </View>
              </PressableScale>
            </View>
          )}
          {mode === 'text' && (
            <View style={styles.drawer}>
              <TextInput
                accessibilityLabel="试卷文本"
                placeholder="粘贴试卷文本"
                placeholderTextColor={colors.textMuted}
                value={draft}
                onChangeText={setDraft}
                editable={!busy}
                multiline
                textAlignVertical="top"
                underlineColorAndroid="transparent"
                style={styles.input}
              />
              <PressableScale disabled={restoring || busy || !draft.trim()} onPress={sendText}>
                <View style={[styles.primary, (busy || !draft.trim()) && styles.disabled]}>
                  <Text style={styles.primaryText}>生成交互试卷</Text>
                </View>
              </PressableScale>
            </View>
          )}
        </>
      )}
      {reconnecting && <Text accessibilityLiveRegion="polite" style={styles.busyText}>网络波动，正在自动重连…</Text>}
      {visibleError ? <Text accessibilityRole="alert" style={styles.error}>{visibleError}</Text> : null}
      {paused && (
        <View style={styles.imageActions}>
          <PressableScale disabled={restoring || busy} style={styles.imageButton} onPress={() => {
            if (submitting.current) return;
            setError('');
            setPaused(false);
          }}>
            <View style={styles.secondary}>
              <Text style={styles.actionText}>重新查询</Text>
            </View>
          </PressableScale>
          <PressableScale disabled={restoring || busy} onPress={clearPausedJob} style={styles.imageButton}>
            <View style={styles.secondary}>
              <Text style={styles.actionText}>取消任务</Text>
            </View>
          </PressableScale>
        </View>
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  workbench: { gap: spacing.sm },
  uploadCard: {
    borderRadius: 20, padding: 14, gap: 12, backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
    boxShadow: '0 4px 16px rgba(15, 23, 42, 0.06)',
  },
  dropzone: {
    minHeight: 120, alignItems: 'center', justifyContent: 'center',
    gap: 8, paddingHorizontal: 12, paddingVertical: 14, borderRadius: 14,
    backgroundColor: colors.blueSoft, borderColor: colors.blueBorder, borderWidth: 1, borderStyle: 'dashed',
  },
  uploadIcon: {
    width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  fileCopy: { alignItems: 'center', gap: 3 },
  uploadTitle: { color: colors.ink, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  quickActions: { flexDirection: 'row', gap: 10 },
  quickAction: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
    paddingHorizontal: 8, paddingVertical: 8, borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.surfaceSubtle,
  },
  quickActionActive: { backgroundColor: colors.blueSoft, borderColor: colors.blueBorder },
  drawer: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: 14, padding: 10, gap: 10 },
  busyText: { color: colors.textSecondary, fontSize: 12, textAlign: 'center' },
  actionText: { color: colors.ink, textAlign: 'center', fontWeight: '700' },
  formats: { color: colors.textSecondary, fontSize: 12 },
  imageActions: { flexDirection: 'row', gap: spacing.sm },
  imageButton: { flex: 1 },
  secondary: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    minHeight: 64,
    padding: spacing.sm,
    gap: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    minHeight: 108,
    maxHeight: 220,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    color: colors.ink,
    fontSize: 15,
  },
  primary: {
    minHeight: 48,
    padding: spacing.sm,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radii.md,
  },
  disabled: { opacity: 0.55 },
  primaryText: { color: colors.onPrimary, fontWeight: '700' },
  error: { color: colors.red, fontSize: 13 },
});
