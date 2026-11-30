import * as DocumentPicker from 'expo-document-picker';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Camera, ClipboardPaste, FileUp, Images, type LucideIcon } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { AppState, Keyboard, View } from 'react-native';

import { fetchJobStatus, uploadPaperFile, uploadPaperText, type JobState } from '@/api/tpaper';
import { PipelineProgressCard } from '@/components/PipelineProgressCard';
import { useToast } from '@/components/motion/ToastHost';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { useActiveGeneration } from '@/context/ActiveGenerationContext';
import { sendPaperReadyNotification } from '@/lib/notifications';
import { recordRecentPaper, saveActiveJob, type ActiveJob } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';

const documentTypes = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/*',
  'text/plain',
];
const pollInterval = 2500;
const maxPolls = 720;

export function UploadWorkbench({ onPaperReady }: { onPaperReady: () => void }) {
  const { showToast } = useToast();
  const [showText, setShowText] = useState(false);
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

  const disabled = restoring || busy;

  return (
    <View className="gap-2.5">
      {activeJob ? (
        <PipelineProgressCard
          job={job}
          paused={paused}
          onStart={readyId ? () => router.push({ pathname: '/paper/[slug]', params: { slug: readyId } }) : undefined}
          onReset={reset}
        />
      ) : (
        <>
          <Text accessibilityRole="header" className="text-xl font-bold">导入试卷</Text>
          <View className="gap-2.5">
            <View className="flex-row gap-2.5">
              <ImportButton Icon={FileUp} title="导入文件" formats="PDF / Word / TXT"
                disabled={disabled} onPress={chooseFile} />
              <ImportButton Icon={ClipboardPaste} title="粘贴文本" formats="快速识别粘贴文本" expanded={showText}
                disabled={disabled} onPress={() => {
                  if (showText) Keyboard.dismiss();
                  setShowText(!showText);
                }} />
            </View>
            <View className="flex-row gap-2.5">
              <ImportButton Icon={Camera} title="拍照识题" formats="拍摄纸质试卷" disabled={disabled} onPress={() => chooseImage(true)} />
              <ImportButton Icon={Images} title="相册选图" formats="导入试卷图片" disabled={disabled} onPress={() => chooseImage(false)} />
            </View>
            {busy && <Text accessibilityLiveRegion="polite" className="text-center text-xs text-text-secondary">正在处理导入…</Text>}
          </View>
          {showText && (
            <Card className="gap-2 px-3 py-3">
              <Input
                accessibilityLabel="试卷文本"
                placeholder="在此粘贴试卷文本"
                value={draft}
                onChangeText={setDraft}
                editable={!disabled}
                multiline
                textAlignVertical="top"
                className="min-h-28 max-h-52 bg-surface-subtle text-[15px]"
              />
              <View className="flex-row items-center justify-between gap-2">
                <Badge variant="secondary"><Text>{Array.from(draft).length} 字</Text></Badge>
                <Button variant="ghost" size="sm" disabled={disabled || !draft} onPress={() => setDraft('')}>
                  <Text className="text-xs text-text-secondary">清空文本</Text>
                </Button>
              </View>
              <Button disabled={disabled || !draft.trim()} onPress={sendText}>
                <Text>生成交互试卷</Text>
              </Button>
            </Card>
          )}
        </>
      )}
      {reconnecting && (
        <Text accessibilityLiveRegion="polite" className="text-sm text-orange">网络波动，正在自动重连…</Text>
      )}
      {!!visibleError && <Text accessibilityRole="alert" className="text-sm text-red">{visibleError}</Text>}
      {paused && (
        <View className="flex-row flex-wrap gap-2">
          <Button disabled={disabled} variant="secondary" onPress={() => {
            if (submitting.current) return;
            setError('');
            setPaused(false);
          }}>
            <Text>重新查询</Text>
          </Button>
          <Button disabled={disabled} variant="destructive" onPress={clearPausedJob}>
            <Text>取消任务</Text>
          </Button>
        </View>
      )}
    </View>
  );
}

function ImportButton({ Icon, title, formats, onPress, expanded, disabled }: {
  Icon: LucideIcon;
  title: string;
  formats: string;
  onPress: () => void;
  expanded?: boolean;
  disabled: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Button
      variant={expanded ? 'secondary' : 'outline'}
      disabled={disabled}
      aria-expanded={expanded}
      onPress={onPress}
      className="h-[104px] min-w-0 flex-1 flex-col items-stretch justify-start gap-1 rounded-2xl px-3 pt-3">
      <View className="mb-0.5 size-[34px] items-center justify-center rounded-lg bg-blue-soft">
        <Icon color={colors.blueAccent} size={18} />
      </View>
      <Text className="text-sm leading-5 font-bold text-ink" numberOfLines={1}>{title}</Text>
      <Text className="text-xs leading-4 font-normal text-text-secondary" numberOfLines={1}>{formats}</Text>
    </Button>
  );
}
