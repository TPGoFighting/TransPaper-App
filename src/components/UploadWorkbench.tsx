import * as DocumentPicker from 'expo-document-picker';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Camera, ClipboardPaste, FileUp, Images, type LucideIcon } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { AppState, Keyboard, type ScrollView, View } from 'react-native';

import { fetchJobStatus, uploadPaperFile, uploadPaperText, type JobState } from '@/api/tpaper';
import { PipelineProgressCard } from '@/components/PipelineProgressCard';
import { useToast } from '@/components/motion/ToastHost';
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

type UploadFile = Parameters<typeof uploadPaperFile>[0];

export function UploadWorkbench({ onPaperReady, scrollRef }: {
  onPaperReady: () => void;
  scrollRef: RefObject<ComponentRef<typeof ScrollView> | null>;
}) {
  const { showToast } = useToast();
  const [showText, setShowText] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [importStatus, setImportStatus] = useState<'selecting' | 'uploading' | 'submittingText'>();
  const [pendingFile, setPendingFile] = useState<UploadFile>();
  const [textSubmitFailed, setTextSubmitFailed] = useState(false);
  const { activeJob, setActiveJob, setGenerating, restoring, restoreFailed } = useActiveGeneration();
  const [job, setJob] = useState<JobState | null>(null);
  const [readyId, setReadyId] = useState<string>();
  const [paused, setPaused] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [error, setError] = useState<string>();
  const visibleError = error ?? (restoreFailed ? '无法读取上次的生成任务' : '');
  const submitting = useRef(false);
  const textForm = useRef<ComponentRef<typeof View>>(null);
  const textFocused = useRef(false);

  const revealTextForm = useCallback(() => {
    requestAnimationFrame(() => {
      if (!textFocused.current) return;
      const scroll = scrollRef.current;
      const content = scroll?.getInnerViewRef();
      if (!scroll || !content) return;
      textForm.current?.measureLayout(content, (_x, y) => {
        if (textFocused.current) scroll.scrollTo({ y: Math.max(0, y - 12), animated: true });
      });
    });
  }, [scrollRef]);

  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidShow', revealTextForm);
    return () => subscription.remove();
  }, [revealTextForm]);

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
          setError('');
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
        pause(consecutiveFailures > 0 ? '网络连接持续不稳定' : '查询进度已超时');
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

  async function submit(status: typeof importStatus, select: () => Promise<ActiveJob | null>) {
    if (restoring || busy || activeJob || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setImportStatus(status);
    setPendingFile(undefined);
    setTextSubmitFailed(false);
    setError('');
    try {
      const next = await select();
      if (next) {
        try {
          await saveActiveJob(next);
        } catch {
          setError('无法保存任务，关闭应用后可能无法恢复');
        }
        setPendingFile(undefined);
        setActiveJob(next);
        setGenerating(true);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '提交失败，请重试');
      setTextSubmitFailed(status === 'submittingText');
    } finally {
      submitting.current = false;
      setBusy(false);
      setImportStatus(undefined);
    }
  }

  async function uploadFile(file: UploadFile) {
    setPendingFile(file);
    setImportStatus('uploading');
    const receipt = await uploadPaperFile(file);
    return { jobId: receipt.jobId, fileName: receipt.fileName || file.name };
  }

  function chooseFile() {
    void submit('selecting', async () => {
      const result = await DocumentPicker.getDocumentAsync({
        type: documentTypes,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return null;
      const { uri, name, mimeType } = result.assets[0];
      return uploadFile({ uri, name, mimeType });
    });
  }

  function chooseImage(camera: boolean) {
    void submit('selecting', async () => {
      if (camera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) throw new Error('请在系统设置中允许相机权限');
      }
      const openPicker = camera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
      const result = await openPicker({ mediaTypes: ['images'], quality: 0.8 });
      if (result.canceled) return null;

      const { uri, fileName, mimeType } = result.assets[0];
      const name = fileName || uri.split('/').pop() || '试卷.jpg';
      return uploadFile({ uri, name, mimeType });
    });
  }

  function sendText() {
    const text = draft.trim();
    if (!text) return;
    Keyboard.dismiss();
    void submit('submittingText', async () => {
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
  }

  async function clearPausedJob() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      await saveActiveJob(null);
      reset();
    } catch {
      showToast('无法从本机移除任务', 'error');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const disabled = restoring || busy;
  const importMessage = importStatus === 'selecting' ? '正在选择文件…'
    : importStatus === 'uploading' ? `正在上传 ${pendingFile?.name ?? ''}`
      : importStatus === 'submittingText' ? '正在提交文本…' : '';

  return (
    <View className="gap-2">
      {activeJob ? (
        <PipelineProgressCard
          job={job}
          paused={paused}
          onStart={readyId ? () => {
            router.push({ pathname: '/paper/[slug]', params: { slug: readyId, start: '1' } });
            reset();
          } : undefined}
        />
      ) : (
        <>
          <Text accessibilityRole="header" className="text-[15px] leading-5 font-bold">导入试卷</Text>
          <View className="gap-2">
            <View className="flex-row gap-2">
              <ImportButton Icon={FileUp} title="导入文件" formats="PDF / Word / TXT"
                disabled={disabled} onPress={chooseFile} />
              <ImportButton Icon={ClipboardPaste} title="粘贴文本" expanded={showText}
                disabled={disabled} onPress={() => {
                  if (showText) Keyboard.dismiss();
                  setShowText(!showText);
                }} />
            </View>
            <View className="flex-row gap-2">
              <ImportButton Icon={Camera} title="拍照识题" disabled={disabled} onPress={() => chooseImage(true)} />
              <ImportButton Icon={Images} title="相册选图" disabled={disabled} onPress={() => chooseImage(false)} />
            </View>
            {!!importMessage && (
              <Text accessibilityLiveRegion="polite" className="text-sm text-text-secondary">{importMessage}</Text>
            )}
            {!!error && pendingFile && !busy && (
              <View className="flex-row items-center gap-2">
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text className="text-sm font-semibold" numberOfLines={2}>{pendingFile.name}</Text>
                  <Text accessibilityRole="alert" className="text-sm text-red-text">{error}</Text>
                </View>
                <Button variant="outline" size="sm" disabled={disabled}
                  onPress={() => void submit('uploading', () => uploadFile(pendingFile))}>
                  <Text>重试</Text>
                </Button>
              </View>
            )}
          </View>
          {showText && (
            <Card ref={textForm} collapsable={false} className="gap-2 px-3 py-3">
              <Input
                accessibilityLabel="试卷文本"
                placeholder="在此粘贴试卷文本"
                value={draft}
                onChangeText={setDraft}
                onFocus={() => {
                  textFocused.current = true;
                  if (Keyboard.isVisible()) revealTextForm();
                }}
                onBlur={() => { textFocused.current = false; }}
                editable={!disabled}
                multiline
                textAlignVertical="top"
                className="min-h-28 max-h-40 bg-surface-subtle"
              />
              {textSubmitFailed && <Text accessibilityRole="alert" className="text-sm text-red-text">{error}</Text>}
              <View className="flex-row items-center gap-2">
                <Button variant="ghost" size="sm" disabled={disabled || !draft} onPress={() => setDraft('')}>
                  <Text className="text-xs text-text-secondary">清空文本</Text>
                </Button>
                <Button className="flex-1" disabled={disabled || !draft.trim()} onPress={sendText}>
                  <Text>{textSubmitFailed ? '重试' : '生成交互试卷'}</Text>
                </Button>
              </View>
            </Card>
          )}
        </>
      )}
      {reconnecting && (
        <Text accessibilityLiveRegion="polite" className="text-sm text-orange-text">网络波动，正在自动重连…</Text>
      )}
      {!!visibleError && !(error && (pendingFile || (textSubmitFailed && showText))) && (
        <Text accessibilityRole="alert" className="text-sm text-red-text">{visibleError}</Text>
      )}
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
            <Text>从本机移除</Text>
          </Button>
        </View>
      )}
    </View>
  );
}

function ImportButton({ Icon, title, formats, onPress, expanded, disabled }: {
  Icon: LucideIcon;
  title: string;
  formats?: string;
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
      className="min-h-16 min-w-0 flex-1 justify-start gap-2 rounded-2xl px-2.5 py-2.5">
      <View className="size-8 shrink-0 items-center justify-center rounded-lg bg-blue-soft">
        <Icon color={colors.blueAccent} size={18} />
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-sm leading-5 font-bold text-ink">{title}</Text>
        {!!formats && <Text className="text-xs leading-4 font-normal text-text-secondary">{formats}</Text>}
      </View>
    </Button>
  );
}
