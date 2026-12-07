import { File, Paths } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import * as Sharing from 'expo-sharing';
import {
  AlertTriangle,
  ChevronRight,
  RotateCcw,
  Share2,
  Sparkles,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import {
  requestPaperDiagnosis,
  type DiagnosePaperRequest,
  type Question,
  type SamplePaper,
  type SubjectiveGrade,
} from '@/api/tpaper';
import { isChoiceAnswer, isCorrectChoice } from '@/components/exam/choice-answers';
import { DragSheet } from '@/components/motion/DragSheet';
import { PressableScale } from '@/components/motion/PressableScale';
import { useToast } from '@/components/motion/ToastHost';
import { Text } from '@/components/ui/Text';
import {
  buildExamReportSnapshot,
  buildTypeBreakdown,
  computePredictionDelta,
  detectWeakTypeStreaks,
  extractTrapSnippet,
  getQuestionTypeLabel,
  roundScore,
  type ExamReportSnapshot,
  type ReportHighRiskItem,
  type ReportQuestionInput,
} from '@/lib/exam-report';
import type { CanonicalExamAiDiagnosis, CanonicalExamTypeStat } from '@/lib/progress-codec';
import type { ExamHistoryEntry } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';
import { type ThemeColors } from '@/theme/tokens';

export type HistoryStreakSample = {
  date: string;
  typeStats?: Record<string, CanonicalExamTypeStat>;
};

export function historyEntryKey(
  entry: Pick<ExamHistoryEntry, 'date' | 'score' | 'total' | 'durationSec'>,
): string {
  return `${entry.date}|${entry.score}|${entry.total}|${entry.durationSec}`;
}

export function pickLatestHistoryEntry(history: readonly ExamHistoryEntry[]): ExamHistoryEntry | null {
  if (!history.length) return null;
  let latest = history[0];
  let latestTime = Date.parse(latest.date) || 0;
  for (let i = 1; i < history.length; i += 1) {
    const candidate = history[i];
    const time = Date.parse(candidate.date) || 0;
    if (time > latestTime) {
      latest = candidate;
      latestTime = time;
    }
  }
  return latest;
}

function cleanSnippet(text?: string, maxLen = 48): string {
  if (!text) return '';
  const cleaned = text.replace(/\s+/g, ' ').trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen)}…` : cleaned;
}

function formatCorrectAnswer(answer: Question['correctAnswer']): string {
  return Array.isArray(answer) ? answer.join(' / ') : String(answer ?? '');
}

function formatDuration(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  return `${pad(minutes)}:${pad(seconds)}`;
}

function formatDateLabel(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

export function buildReportQuestionInputs(
  questions: readonly Question[],
  answers: Record<number, string>,
  grades: Record<number, SubjectiveGrade> | undefined,
  guessedIds?: readonly number[],
): ReportQuestionInput[] {
  const guessedSet = new Set(guessedIds ?? []);
  const inputs: ReportQuestionInput[] = [];
  for (const q of questions) {
    if (q.answerUnconfirmed) continue;
    const response = answers[q.id]?.trim() ?? '';
    let earned = 0;
    if (response) {
      if (isChoiceAnswer(q)) {
        earned = isCorrectChoice(q, response) ? q.points : 0;
      } else {
        earned = grades?.[q.id]?.score ?? 0;
      }
    }
    inputs.push({
      id: q.id,
      type: q.type,
      section: q.section,
      points: q.points,
      earned,
      guessed: guessedSet.has(q.id),
      question: q.question,
      annotations: q.annotations,
    });
  }
  return inputs;
}

export function buildSnapshotFromHistoryEntry(
  paper: SamplePaper,
  entry: ExamHistoryEntry,
  allHistories: readonly HistoryStreakSample[],
  live?: {
    answers: Record<number, string>;
    grades?: Record<number, SubjectiveGrade>;
    guessedIds?: readonly number[];
  },
): ExamReportSnapshot {
  if (live) {
    const inputs = buildReportQuestionInputs(
      paper.questions,
      live.answers,
      live.grades,
      entry.guessedIds ?? live.guessedIds,
    );
    const computed = buildExamReportSnapshot({
      questions: inputs,
      durationSec: entry.durationSec,
      predictedScore: entry.predictedScore,
      histories: allHistories,
    });
    if (Math.abs(computed.score - entry.score) < 0.05 && Math.abs(computed.total - entry.total) < 0.05) {
      return computed;
    }
  }

  const byId = new Map(paper.questions.map((q) => [q.id, q]));
  const wrongSet = new Set(entry.wrongIds ?? []);
  const guessedSet = new Set(entry.guessedIds ?? []);
  const wrongQuestions: ReportHighRiskItem[] = [];
  let guessedWrongCount = 0;

  for (const id of wrongSet) {
    const q = byId.get(id);
    if (!q || q.answerUnconfirmed) continue;
    const guessed = guessedSet.has(id);
    if (guessed) guessedWrongCount += 1;
    const trap = extractTrapSnippet(q.annotations);
    wrongQuestions.push({
      id: q.id,
      type: q.type,
      typeLabel: getQuestionTypeLabel(q.type),
      ...(q.section ? { section: q.section } : {}),
      points: roundScore(q.points),
      earned: 0,
      lost: roundScore(q.points),
      guessed,
      questionSnippet: cleanSnippet(q.question),
      ...(trap ? { trap } : {}),
    });
  }
  wrongQuestions.sort((a, b) => b.lost - a.lost || a.id - b.id);

  const luckyGuesses: ReportHighRiskItem[] = [];
  const hasWrongRecord = entry.wrongIds !== undefined || entry.score >= entry.total - 0.01;
  if (hasWrongRecord) {
    for (const id of guessedSet) {
      if (wrongSet.has(id)) continue;
      const q = byId.get(id);
      if (!q || q.answerUnconfirmed || q.points <= 0) continue;
      const trap = extractTrapSnippet(q.annotations);
      luckyGuesses.push({
        id: q.id,
        type: q.type,
        typeLabel: getQuestionTypeLabel(q.type),
        ...(q.section ? { section: q.section } : {}),
        points: roundScore(q.points),
        earned: roundScore(q.points),
        lost: 0,
        guessed: true,
        questionSnippet: cleanSnippet(q.question),
        ...(trap ? { trap } : {}),
      });
    }
    luckyGuesses.sort((a, b) => b.points - a.points || a.id - b.id);
  }

  const typeStats = entry.typeStats ?? {};
  const score = roundScore(entry.score);
  const total = roundScore(entry.total);
  return {
    score,
    total,
    accuracy: total > 0 ? Math.max(0, Math.min(1, score / total)) : 0,
    durationSec: Math.max(0, Math.round(entry.durationSec)),
    ...(entry.predictedScore !== undefined ? { predictedScore: roundScore(entry.predictedScore) } : {}),
    predictionDelta: computePredictionDelta(entry.predictedScore, score),
    typeStats,
    typeBreakdown: buildTypeBreakdown(typeStats),
    wrongQuestions,
    luckyGuesses,
    guessedWrongCount,
    weakTypeStreaks: detectWeakTypeStreaks(allHistories),
  };
}

type ShareCardPayload = {
  title: string;
  subject: string;
  dateLabel: string;
  score: string;
  total: string;
  accuracyPct: number;
  durationLabel: string;
  predictionText: string | null;
  predictionTone: 'exact' | 'over' | 'under' | null;
  typeRows: {
    label: string;
    scoreText: string;
    lostText: string;
    rate: number;
  }[];
  wrongCount: number;
  resolvedWrongCount: number;
  luckyCount: number;
  summary: string | null;
};

function drawShareCardJsBody(): string {
  return `
function roundRectPath(ctx, x, y, w, h, r) {
  var rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
function wrapLines(ctx, text, maxWidth, maxLines) {
  var chars = Array.from(String(text || ''));
  var lines = [];
  var line = '';
  for (var i = 0; i < chars.length; i++) {
    var test = line + chars[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = chars[i];
      if (lines.length === maxLines) break;
    } else {
      line = test;
    }
  }
  if (lines.length < maxLines && line) lines.push(line);
  if (lines.length === maxLines) {
    var consumed = lines.join('').length;
    if (consumed < chars.length) {
      var last = lines[maxLines - 1];
      while (last.length > 1 && ctx.measureText(last + '…').width > maxWidth) {
        last = last.slice(0, -1);
      }
      lines[maxLines - 1] = last + '…';
    }
  }
  return lines;
}
function renderCard(canvas, d) {
  var W = 1080, H = 1920;
  canvas.width = W;
  canvas.height = H;
  var ctx = canvas.getContext('2d');
  var sans = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", sans-serif';
  var serif = 'Georgia, "Times New Roman", serif';

  ctx.fillStyle = '#FAF8F4';
  ctx.fillRect(0, 0, W, H);

  var grad = ctx.createRadialGradient(840, 260, 40, 840, 260, 620);
  grad.addColorStop(0, 'rgba(29, 99, 237, 0.06)');
  grad.addColorStop(1, 'rgba(29, 99, 237, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  roundRectPath(ctx, 48, 48, W - 96, H - 96, 44);
  ctx.strokeStyle = 'rgba(10, 10, 12, 0.09)';
  ctx.lineWidth = 2;
  ctx.stroke();

  var px = 104;
  var cw = W - px * 2;
  var y = 148;

  ctx.fillStyle = '#0A0A0C';
  ctx.font = '700 44px ' + serif;
  ctx.fillText('Trans', px, y);
  var tw = ctx.measureText('Trans').width;
  ctx.font = 'italic 400 44px ' + serif;
  ctx.fillText('Paper', px + tw, y);

  if (d.dateLabel) {
    ctx.fillStyle = '#6E6E76';
    ctx.font = '500 28px ' + sans;
    ctx.textAlign = 'right';
    ctx.fillText(d.dateLabel, W - px, y - 4);
    ctx.textAlign = 'left';
  }

  y += 96;
  if (d.subject) {
    ctx.font = '600 26px ' + sans;
    var sw = ctx.measureText(d.subject).width + 40;
    roundRectPath(ctx, px, y - 36, Math.min(sw, cw), 52, 26);
    ctx.fillStyle = '#EEF4FF';
    ctx.fill();
    ctx.strokeStyle = 'rgba(29, 99, 237, 0.24)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#1959C8';
    ctx.fillText(d.subject, px + 20, y - 1);
    y += 58;
  }

  ctx.fillStyle = '#0A0A0C';
  ctx.font = '700 48px ' + sans;
  var titleLines = wrapLines(ctx, d.title, cw, 3);
  for (var t = 0; t < titleLines.length; t++) {
    ctx.fillText(titleLines[t], px, y);
    y += 66;
  }

  y += 28;
  ctx.fillStyle = 'rgba(10, 10, 12, 0.08)';
  ctx.fillRect(px, y, cw, 2);
  y += 196;

  ctx.fillStyle = '#0A0A0C';
  ctx.font = '300 212px ' + sans;
  ctx.fillText(d.score, px - 6, y);
  var scoreW = ctx.measureText(d.score).width;
  ctx.fillStyle = '#6E6E76';
  ctx.font = '500 54px ' + sans;
  ctx.fillText('/ ' + d.total, px + scoreW + 18, y - 8);

  y += 72;
  ctx.fillStyle = '#626269';
  ctx.font = '500 32px ' + sans;
  ctx.fillText('得分率 ' + d.accuracyPct + '%   ·   用时 ' + d.durationLabel, px, y);

  if (d.predictionText) {
    y += 74;
    ctx.font = '600 28px ' + sans;
    var pw = Math.min(cw, ctx.measureText(d.predictionText).width + 52);
    var pBg = d.predictionTone === 'exact' ? 'rgba(37, 100, 66, 0.09)' : d.predictionTone === 'over' ? 'rgba(167, 45, 50, 0.08)' : '#EEF4FF';
    var pBd = d.predictionTone === 'exact' ? 'rgba(37, 100, 66, 0.25)' : d.predictionTone === 'over' ? 'rgba(167, 45, 50, 0.24)' : 'rgba(29, 99, 237, 0.26)';
    var pFg = d.predictionTone === 'exact' ? '#256442' : d.predictionTone === 'over' ? '#A72D32' : '#1959C8';
    roundRectPath(ctx, px, y - 42, pw, 62, 31);
    ctx.fillStyle = pBg;
    ctx.fill();
    ctx.strokeStyle = pBd;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = pFg;
    ctx.fillText(d.predictionText, px + 26, y - 1);
    y += 38;
  }

  y += 66;
  if (d.typeRows && d.typeRows.length > 0) {
    var boxH = 44 + d.typeRows.length * 108;
    roundRectPath(ctx, px, y, cw, boxH, 32);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = 'rgba(10, 10, 12, 0.08)';
    ctx.lineWidth = 2;
    ctx.stroke();

    var ry = y + 66;
    for (var r = 0; r < d.typeRows.length; r++) {
      var row = d.typeRows[r];
      ctx.fillStyle = '#0A0A0C';
      ctx.font = '600 30px ' + sans;
      ctx.fillText(row.label, px + 40, ry);

      ctx.textAlign = 'right';
      var rightX = px + cw - 40;
      if (row.lostText) {
        ctx.fillStyle = '#A72D32';
        ctx.font = '600 28px ' + sans;
        ctx.fillText(row.lostText, rightX, ry);
        rightX -= ctx.measureText(row.lostText).width + 20;
      }
      ctx.fillStyle = '#626269';
      ctx.font = '500 28px ' + sans;
      ctx.fillText(row.scoreText, rightX, ry);
      ctx.textAlign = 'left';

      var barX = px + 40;
      var barY = ry + 22;
      var barW = cw - 80;
      var barH = 14;
      roundRectPath(ctx, barX, barY, barW, barH, 7);
      ctx.fillStyle = '#EFECE5';
      ctx.fill();

      var fillW = Math.max(row.rate > 0 ? 14 : 0, Math.round(barW * Math.max(0, Math.min(1, row.rate))));
      if (fillW > 0) {
        roundRectPath(ctx, barX, barY, fillW, barH, 7);
        ctx.fillStyle = row.rate >= 0.8 ? '#39805B' : row.rate >= 0.6 ? '#1D63ED' : '#C54242';
        ctx.fill();
      }
      ry += 108;
    }
    y += boxH + 40;
  }

  roundRectPath(ctx, px, y, cw, 118, 28);
  ctx.fillStyle = d.wrongCount === 0 ? 'rgba(37, 100, 66, 0.08)' : '#F2EFE8';
  ctx.fill();
  ctx.strokeStyle = d.wrongCount === 0 ? 'rgba(37, 100, 66, 0.24)' : 'rgba(10, 10, 12, 0.08)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.font = '600 32px ' + sans;
  ctx.fillStyle = d.wrongCount === 0 ? '#256442' : '#0A0A0C';
  var stamp = d.wrongCount === 0
    ? '本卷错题已清零'
    : '待修复 ' + d.wrongCount + ' 题';
  if (d.resolvedWrongCount > 0) stamp += '   ·   已封堵 ' + d.resolvedWrongCount + ' 题';
  if (d.luckyCount > 0) stamp += '   ·   蒙对 ' + d.luckyCount + ' 题';
  ctx.fillText(stamp, px + 40, y + 70);
  y += 156;

  if (d.summary && y < H - 270) {
    ctx.fillStyle = '#626269';
    ctx.font = '400 28px ' + sans;
    var sumLines = wrapLines(ctx, d.summary, cw, 2);
    for (var s = 0; s < sumLines.length; s++) {
      ctx.fillText(sumLines[s], px, y);
      y += 44;
    }
  }

  var footerY = H - 128;
  ctx.fillStyle = 'rgba(10, 10, 12, 0.08)';
  ctx.fillRect(px, footerY - 56, cw, 2);
  ctx.fillStyle = '#0A0A0C';
  ctx.font = '600 28px ' + serif;
  ctx.fillText('transpaper.space', px, footerY);
  ctx.fillStyle = '#8A867E';
  ctx.font = '500 24px ' + sans;
  ctx.textAlign = 'right';
  ctx.fillText('Diagnostic Card', W - px, footerY);
  ctx.textAlign = 'left';
}
`;
}

function buildShareCardHtml(payload: ShareCardPayload): string {
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  return `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#FAF8F4;"><canvas id="c"></canvas><script>
${drawShareCardJsBody()}
try {
  var data = ${safeJson};
  var canvas = document.getElementById('c');
  renderCard(canvas, data);
  var url = canvas.toDataURL('image/png');
  window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ ok: true, dataUrl: url }));
} catch (err) {
  window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ ok: false, error: String(err && err.message || err) }));
}
</script></body></html>`;
}

export type ExamReportSheetProps = {
  visible: boolean;
  onClose: () => void;
  onDismiss?: () => void;
  paper: SamplePaper;
  entry: ExamHistoryEntry | null;
  snapshot: ExamReportSnapshot | null;
  wrongCount: number;
  resolvedWrongCount: number;
  wrongAnswerMap?: Record<number, string>;
  onJumpToQuestion?: (questionId: number) => void;
  onReviewWrong?: (wrongIds: number[]) => void;
  onGenerateWrongMock?: (wrongIds: number[]) => void;
  onRestartExam?: () => void;
  onDiagnosisReady?: (entry: ExamHistoryEntry, diagnosis: CanonicalExamAiDiagnosis) => void;
};

export function ExamReportSheet({
  visible,
  onClose,
  onDismiss,
  paper,
  entry,
  snapshot,
  wrongCount,
  resolvedWrongCount,
  wrongAnswerMap,
  onJumpToQuestion,
  onReviewWrong,
  onGenerateWrongMock,
  onRestartExam,
  onDiagnosisReady,
}: ExamReportSheetProps) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [diagnosingKey, setDiagnosingKey] = useState<string | null>(null);
  const [diagnosisErrorState, setDiagnosisErrorState] = useState<{ key: string; message: string } | null>(null);
  const [localDiagnosis, setLocalDiagnosis] = useState<{ key: string; value: CanonicalExamAiDiagnosis } | null>(null);
  const [exportHtml, setExportHtml] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const activeKey = entry ? historyEntryKey(entry) : '';
  const activeKeyRef = useRef(activeKey);
  const exportTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    activeKeyRef.current = activeKey;
  }, [activeKey]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (exportTimeoutRef.current) clearTimeout(exportTimeoutRef.current);
    };
  }, []);

  const diagnosing = diagnosingKey !== null && diagnosingKey === activeKey;
  const diagnosisError = diagnosisErrorState?.key === activeKey ? diagnosisErrorState.message : '';

  const diagnosis = entry?.aiDiagnosis ?? (localDiagnosis?.key === activeKey ? localDiagnosis.value : undefined);
  const wrongIds = useMemo(
    () => (snapshot ? snapshot.wrongQuestions.map((item) => item.id) : []),
    [snapshot],
  );
  const questionById = useMemo(
    () => new Map(paper.questions.map((q) => [q.id, q])),
    [paper.questions],
  );

  const shareFallbackText = useMemo(() => {
    if (!snapshot) return paper.title;
    const pct = Math.round(snapshot.accuracy * 100);
    const delta = snapshot.predictionDelta ? ` · ${snapshot.predictionDelta.label}` : '';
    return `${paper.title}：${snapshot.score}/${snapshot.total} 分（${pct}%${delta}） — transpaper.space`;
  }, [paper.title, snapshot]);

  const buildSharePayload = useCallback((): ShareCardPayload | null => {
    if (!snapshot || !entry) return null;
    const delta = snapshot.predictionDelta;
    return {
      title: paper.title,
      subject: paper.subject?.trim() ?? '',
      dateLabel: formatDateLabel(entry.date),
      score: String(snapshot.score),
      total: String(snapshot.total),
      accuracyPct: Math.round(snapshot.accuracy * 100),
      durationLabel: formatDuration(snapshot.durationSec),
      predictionText: delta ? `自评 ${delta.predicted} · 实得 ${delta.actual} · ${delta.label}` : null,
      predictionTone: delta?.status ?? null,
      typeRows: snapshot.typeBreakdown.slice(0, 5).map((row) => ({
        label: row.label,
        scoreText: `${row.earned}/${row.total}`,
        lostText: row.lost > 0 ? `-${row.lost}` : '',
        rate: row.rate,
      })),
      wrongCount,
      resolvedWrongCount,
      luckyCount: snapshot.luckyGuesses.length,
      summary: diagnosis?.summary ?? null,
    };
  }, [diagnosis?.summary, entry, paper.subject, paper.title, resolvedWrongCount, snapshot, wrongCount]);

  const clearExportTimer = useCallback(() => {
    if (exportTimeoutRef.current) {
      clearTimeout(exportTimeoutRef.current);
      exportTimeoutRef.current = null;
    }
  }, []);

  const handleShareCard = useCallback(async () => {
    if (exporting) return;
    const payload = buildSharePayload();
    if (!payload) return;
    void Haptics.selectionAsync().catch(() => {});

    if (Platform.OS === 'web') {
      setExporting(true);
      try {
        const doc = (globalThis as { document?: Document }).document;
        if (!doc) throw new Error('no-doc');
        const canvas = doc.createElement('canvas');
        const draw = new Function('canvas', 'd', `${drawShareCardJsBody()}\nrenderCard(canvas, d);`);
        draw(canvas, payload);
        const dataUrl = canvas.toDataURL('image/png');
        const anchor = doc.createElement('a');
        anchor.href = dataUrl;
        anchor.download = `transpaper-${paper.id || 'report'}.png`;
        doc.body.appendChild(anchor);
        anchor.click();
        doc.body.removeChild(anchor);
        showToast('已导出 9:16 战报卡', 'success');
      } catch {
        try {
          await Share.share({ message: shareFallbackText });
        } catch {
          showToast('导出战报卡失败', 'error');
        }
      } finally {
        if (mountedRef.current) setExporting(false);
      }
      return;
    }

    setExporting(true);
    setExportHtml(buildShareCardHtml(payload));
    clearExportTimer();
    exportTimeoutRef.current = setTimeout(() => {
      if (!mountedRef.current) return;
      setExportHtml(null);
      setExporting(false);
      showToast('战报卡渲染超时，请重试', 'error');
    }, 10_000);
  }, [buildSharePayload, clearExportTimer, exporting, paper.id, shareFallbackText, showToast]);

  const handleWebViewMessage = useCallback(async (event: WebViewMessageEvent) => {
    clearExportTimer();
    setExportHtml(null);
    try {
      const parsed = JSON.parse(event.nativeEvent.data) as { ok?: boolean; dataUrl?: string; error?: string };
      if (!parsed.ok || typeof parsed.dataUrl !== 'string') {
        throw new Error(parsed.error || '渲染失败');
      }
      const base64 = parsed.dataUrl.replace(/^data:image\/png;base64,/, '');
      const file = new File(Paths.cache, 'tpaper-report-share.png');
      if (file.exists) {
        try { file.delete(); } catch { /* overwrite directly */ }
      }
      await file.write(base64, { encoding: 'base64' });
      const canShare = await Sharing.isAvailableAsync().catch(() => false);
      if (canShare) {
        await Sharing.shareAsync(file.uri, {
          mimeType: 'image/png',
          UTI: 'public.png',
          dialogTitle: '分享战报卡',
        });
      } else {
        await Share.share({ message: shareFallbackText });
      }
    } catch {
      if (mountedRef.current) {
        try {
          await Share.share({ message: shareFallbackText });
        } catch {
          showToast('分享战报卡失败，请重试', 'error');
        }
      }
    } finally {
      if (mountedRef.current) setExporting(false);
    }
  }, [clearExportTimer, shareFallbackText, showToast]);

  const handleRequestDiagnosis = useCallback(async () => {
    if (!entry || !snapshot || diagnosing) return;
    const reqKey = historyEntryKey(entry);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setDiagnosingKey(reqKey);
    setDiagnosisErrorState(null);
    try {
      const payload: DiagnosePaperRequest = {
        paperId: paper.id,
        paperTitle: paper.title,
        ...(paper.subject ? { subject: paper.subject } : {}),
        score: snapshot.score,
        total: snapshot.total,
        ...(snapshot.predictedScore !== undefined ? { predictedScore: snapshot.predictedScore } : {}),
        durationSec: snapshot.durationSec,
        ...(Object.keys(snapshot.typeStats).length > 0 ? { typeStats: snapshot.typeStats } : {}),
        wrongItems: snapshot.wrongQuestions.slice(0, 20).map((item) => {
          const full = questionById.get(item.id);
          const traps = full?.annotations?.map((a) => a.text?.trim()).filter((t): t is string => Boolean(t));
          const userAnswer = wrongAnswerMap?.[item.id]?.trim();
          const stem = (full?.question ?? item.questionSnippet).trim() || `第 ${item.id} 题`;
          return {
            id: item.id,
            type: item.type,
            ...(item.section ? { section: item.section } : {}),
            question: stem.slice(0, 350),
            ...(userAnswer ? { userAnswer: userAnswer.slice(0, 250) } : {}),
            ...(full ? { correctAnswer: formatCorrectAnswer(full.correctAnswer).slice(0, 250) } : {}),
            points: item.points,
            earned: item.earned,
            ...(traps?.length ? { traps: traps.slice(0, 3) } : {}),
          };
        }),
        ...(snapshot.luckyGuesses.length > 0 ? {
          guessedCorrectItems: snapshot.luckyGuesses.slice(0, 15).map((item) => {
            const full = questionById.get(item.id);
            const traps = full?.annotations?.map((a) => a.text?.trim()).filter((t): t is string => Boolean(t));
            const stem = (full?.question ?? item.questionSnippet).trim() || `第 ${item.id} 题`;
            return {
              id: item.id,
              type: item.type,
              ...(item.section ? { section: item.section } : {}),
              question: stem.slice(0, 350),
              ...(traps?.length ? { traps: traps.slice(0, 3) } : {}),
            };
          }),
        } : {}),
      };
      const res = await requestPaperDiagnosis(payload);
      if (!mountedRef.current || activeKeyRef.current !== reqKey) return;
      setLocalDiagnosis({ key: reqKey, value: res.diagnosis });
      onDiagnosisReady?.(entry, res.diagnosis);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (failure) {
      if (mountedRef.current && activeKeyRef.current === reqKey) {
        setDiagnosisErrorState({
          key: reqKey,
          message: failure instanceof Error ? failure.message : '诊断生成失败，请重试',
        });
      }
    } finally {
      if (mountedRef.current) {
        setDiagnosingKey((prev) => (prev === reqKey ? null : prev));
      }
    }
  }, [diagnosing, entry, onDiagnosisReady, paper.id, paper.subject, paper.title, questionById, snapshot, wrongAnswerMap]);

  const handleStreakPractice = useCallback((type: string) => {
    if (!onGenerateWrongMock || !snapshot) return;
    const wrongOfType = snapshot.wrongQuestions.filter((item) => item.type === type).map((item) => item.id);
    const ids = wrongOfType.length > 0
      ? wrongOfType
      : wrongIds.length > 0
        ? wrongIds
        : paper.questions.filter((q) => !q.answerUnconfirmed && q.type === type).map((q) => q.id);
    if (ids.length > 0) onGenerateWrongMock(ids);
  }, [onGenerateWrongMock, paper.questions, snapshot, wrongIds]);

  const accuracyPct = snapshot ? Math.round(snapshot.accuracy * 100) : 0;
  const delta = snapshot?.predictionDelta;
  const deltaStyle = delta?.status === 'exact'
    ? { bg: colors.greenSoft, border: colors.greenBorder, text: colors.greenText }
    : delta?.status === 'over'
      ? { bg: colors.redSoft, border: colors.redBorder, text: colors.redText }
      : { bg: colors.blueSoft, border: colors.blueBorder, text: colors.blueText };

  return (
    <DragSheet
      visible={visible && Boolean(snapshot && entry)}
      onClose={onClose}
      onDismiss={onDismiss}
      title="诊断报告"
      height={600}
      allowExpand
    >
      {snapshot && entry && (
        <View style={styles.root}>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
          >
            {/* Header & Hero Score */}
            <View style={styles.heroCard}>
              <Text style={styles.paperTitle} numberOfLines={2}>{paper.title}</Text>
              <View style={styles.scoreRow}>
                <View style={styles.scorePair}>
                  <Text style={styles.scoreMain}>{snapshot.score}</Text>
                  <Text style={styles.scoreTotal}>/ {snapshot.total}</Text>
                </View>
                <View style={styles.heroStats}>
                  <Text style={styles.heroStatText}>{accuracyPct}%</Text>
                  <Text style={styles.heroStatDot}>·</Text>
                  <Text style={styles.heroStatText}>{formatDuration(snapshot.durationSec)}</Text>
                </View>
              </View>
              {delta && (
                <View
                  style={[
                    styles.deltaChip,
                    { backgroundColor: deltaStyle.bg, borderColor: deltaStyle.border },
                  ]}>
                  <Text style={[styles.deltaText, { color: deltaStyle.text }]}>
                    {`自评 ${delta.predicted} · 实得 ${delta.actual} · ${delta.label}`}
                  </Text>
                </View>
              )}
            </View>

            {/* 3-Consecutive-Same-Type Miss Alert */}
            {snapshot.weakTypeStreaks.length > 0 && (
              <View style={styles.streakStack}>
                {snapshot.weakTypeStreaks.slice(0, 2).map((streak) => (
                  <View key={streak.type} style={styles.streakPill}>
                    <AlertTriangle size={14} color={colors.orangeText} strokeWidth={2.2} />
                    <Text style={styles.streakText} numberOfLines={1}>
                      {`${streak.label}连续 ${streak.streak} 次低于 60%（均分 ${Math.round(streak.avgRate * 100)}%）`}
                    </Text>
                    {onGenerateWrongMock && (
                      <PressableScale
                        style={styles.streakAction}
                        onPress={() => {
                          void Haptics.selectionAsync().catch(() => {});
                          handleStreakPractice(streak.type);
                        }}>
                        <Text style={styles.streakActionText}>变式强化</Text>
                      </PressableScale>
                    )}
                  </View>
                ))}
              </View>
            )}

            {/* Per-Question-Type Breakdown Bars */}
            {snapshot.typeBreakdown.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>题型得分</Text>
                <View style={styles.card}>
                  {snapshot.typeBreakdown.map((item, idx) => {
                    const fillColor = item.rate >= 0.8
                      ? colors.green
                      : item.rate >= 0.6
                        ? colors.blueAccent
                        : colors.red;
                    return (
                      <View
                        key={item.type}
                        style={[styles.typeRow, idx > 0 && styles.typeRowDivider]}>
                        <View style={styles.typeHeader}>
                          <Text style={styles.typeLabel}>{item.label}</Text>
                          <View style={styles.typeNumbers}>
                            <Text style={styles.typeScore}>{`${item.earned}/${item.total}`}</Text>
                            {item.lost > 0 && (
                              <Text style={styles.typeLost}>{`-${item.lost}`}</Text>
                            )}
                          </View>
                        </View>
                        <View style={styles.track}>
                          <View
                            style={[
                              styles.trackFill,
                              {
                                width: `${Math.round(item.rate * 100)}%`,
                                backgroundColor: fillColor,
                              },
                            ]}
                          />
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>
            )}

            {/* High-Risk Wrong Questions */}
            {snapshot.wrongQuestions.length > 0 && (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionLabel}>高危失分题</Text>
                  <Text style={styles.sectionCount}>{snapshot.wrongQuestions.length}</Text>
                </View>
                <View style={styles.card}>
                  {snapshot.wrongQuestions.map((item, idx) => (
                    <PressableScale
                      key={item.id}
                      disabled={!onJumpToQuestion}
                      onPress={() => {
                        void Haptics.selectionAsync().catch(() => {});
                        onJumpToQuestion?.(item.id);
                      }}
                      style={[styles.riskRow, idx > 0 && styles.rowDivider]}>
                      <View style={styles.riskTop}>
                        <Text style={styles.riskTitle}>{`第 ${item.id} 题`}</Text>
                        <Text style={styles.riskType}>{item.typeLabel}</Text>
                        {item.guessed && (
                          <View style={styles.guessTag}>
                            <Text style={styles.guessTagText}>蒙错</Text>
                          </View>
                        )}
                        <Text style={styles.riskLost}>{`-${item.lost}`}</Text>
                        {onJumpToQuestion && <ChevronRight size={15} color={colors.textMuted} />}
                      </View>
                      {!!item.questionSnippet && (
                        <Text style={styles.riskSnippet} numberOfLines={1}>
                          {item.questionSnippet}
                        </Text>
                      )}
                      {!!item.trap && (
                        <View style={styles.trapBox}>
                          <Text style={styles.trapText} numberOfLines={2}>{item.trap}</Text>
                        </View>
                      )}
                    </PressableScale>
                  ))}
                </View>
              </View>
            )}

            {/* Lucky Guesses */}
            {snapshot.luckyGuesses.length > 0 && (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionLabel}>蒙对但高危</Text>
                  <Text style={styles.sectionCount}>{snapshot.luckyGuesses.length}</Text>
                </View>
                <View style={styles.card}>
                  {snapshot.luckyGuesses.map((item, idx) => (
                    <PressableScale
                      key={item.id}
                      disabled={!onJumpToQuestion}
                      onPress={() => {
                        void Haptics.selectionAsync().catch(() => {});
                        onJumpToQuestion?.(item.id);
                      }}
                      style={[styles.riskRow, idx > 0 && styles.rowDivider]}>
                      <View style={styles.riskTop}>
                        <Text style={styles.riskTitle}>{`第 ${item.id} 题`}</Text>
                        <Text style={styles.riskType}>{item.typeLabel}</Text>
                        <View style={styles.guessTag}>
                          <Text style={styles.guessTagText}>蒙对</Text>
                        </View>
                        <Text style={styles.luckyPts}>{`${item.points} 分`}</Text>
                        {onJumpToQuestion && <ChevronRight size={15} color={colors.textMuted} />}
                      </View>
                      {!!item.questionSnippet && (
                        <Text style={styles.riskSnippet} numberOfLines={1}>
                          {item.questionSnippet}
                        </Text>
                      )}
                    </PressableScale>
                  ))}
                </View>
              </View>
            )}

            {/* On-Demand AI Diagnosis */}
            <View style={styles.section}>
              {diagnosis ? (
                <View style={styles.aiCard}>
                  <View style={styles.aiHeader}>
                    <Sparkles size={14} color={colors.blueText} />
                    <Text style={styles.aiTitle}>AI 深度诊断</Text>
                  </View>
                  {!!diagnosis.summary && (
                    <Text style={styles.aiSummary}>{diagnosis.summary}</Text>
                  )}
                  {diagnosis.actions.length > 0 && (
                    <View style={styles.aiList}>
                      {diagnosis.actions.slice(0, 3).map((action, idx) => (
                        <View key={idx} style={styles.aiActionRow}>
                          <View style={styles.aiIndex}>
                            <Text style={styles.aiIndexText}>{idx + 1}</Text>
                          </View>
                          <Text style={styles.aiActionText}>{action}</Text>
                        </View>
                      ))}
                    </View>
                  )}
                  {diagnosis.traps.length > 0 && (
                    <View style={styles.aiTrapList}>
                      {diagnosis.traps.slice(0, 3).map((trap, idx) => (
                        <Text key={idx} style={styles.aiTrapText}>{`· ${trap}`}</Text>
                      ))}
                    </View>
                  )}
                </View>
              ) : (
                <View style={styles.aiTriggerWrap}>
                  <PressableScale
                    disabled={diagnosing}
                    onPress={() => void handleRequestDiagnosis()}
                    style={[styles.aiButton, diagnosing && styles.disabled]}>
                    {diagnosing ? (
                      <ActivityIndicator size="small" color={colors.blueText} />
                    ) : (
                      <Sparkles size={15} color={colors.blueText} />
                    )}
                    <Text style={styles.aiButtonText}>
                      {diagnosing ? '诊断中…' : 'AI 深度诊断'}
                    </Text>
                  </PressableScale>
                  {!!diagnosisError && (
                    <Text accessibilityRole="alert" style={styles.errorText}>
                      {diagnosisError}
                    </Text>
                  )}
                </View>
              )}
            </View>
          </ScrollView>

          {/* Bottom Action Bar */}
          <View style={styles.footer}>
            {wrongIds.length > 0 && onGenerateWrongMock ? (
              <>
                <PressableScale
                  style={styles.primaryCta}
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                    onGenerateWrongMock(wrongIds);
                  }}>
                  <Sparkles size={15} color={colors.onPrimary} />
                  <Text style={styles.primaryCtaText}>一键出错题变式卷</Text>
                </PressableScale>
                <View style={styles.secondaryRow}>
                  {onReviewWrong && (
                    <PressableScale
                      style={styles.secondaryCta}
                      onPress={() => {
                        void Haptics.selectionAsync().catch(() => {});
                        onReviewWrong(wrongIds);
                      }}>
                      <Text style={styles.secondaryCtaText} numberOfLines={1}>只看错题</Text>
                    </PressableScale>
                  )}
                  <PressableScale
                    disabled={exporting}
                    style={[styles.secondaryCta, exporting && styles.disabled]}
                    onPress={() => void handleShareCard()}>
                    {exporting ? (
                      <ActivityIndicator size="small" color={colors.ink} />
                    ) : (
                      <Share2 size={14} color={colors.ink} />
                    )}
                    <Text style={styles.secondaryCtaText} numberOfLines={1}>
                      {exporting ? '导出中…' : '分享战报卡'}
                    </Text>
                  </PressableScale>
                  {onRestartExam && (
                    <PressableScale
                      style={styles.secondaryCta}
                      onPress={() => {
                        void Haptics.selectionAsync().catch(() => {});
                        onRestartExam();
                      }}>
                      <RotateCcw size={14} color={colors.ink} />
                      <Text style={styles.secondaryCtaText} numberOfLines={1}>再考一次</Text>
                    </PressableScale>
                  )}
                </View>
              </>
            ) : (
              <View style={styles.secondaryRow}>
                <PressableScale
                  disabled={exporting}
                  style={[styles.primaryCta, styles.flexBtn, exporting && styles.disabled]}
                  onPress={() => void handleShareCard()}>
                  {exporting ? (
                    <ActivityIndicator size="small" color={colors.onPrimary} />
                  ) : (
                    <Share2 size={15} color={colors.onPrimary} />
                  )}
                  <Text style={styles.primaryCtaText}>
                    {exporting ? '导出中…' : '分享战报卡'}
                  </Text>
                </PressableScale>
                {onRestartExam && (
                  <PressableScale
                    style={styles.secondaryCta}
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      onRestartExam();
                    }}>
                    <RotateCcw size={14} color={colors.ink} />
                    <Text style={styles.secondaryCtaText}>再考一次</Text>
                  </PressableScale>
                )}
              </View>
            )}
          </View>

          {Platform.OS !== 'web' && exportHtml !== null && (
            <View pointerEvents="none" style={styles.hiddenCanvas}>
              <WebView
                originWhitelist={['*']}
                javaScriptEnabled
                source={{ html: exportHtml }}
                onMessage={(e) => void handleWebViewMessage(e)}
                onError={() => {
                  clearExportTimer();
                  setExportHtml(null);
                  setExporting(false);
                  showToast('战报卡渲染失败', 'error');
                }}
              />
            </View>
          )}
        </View>
      )}
    </DragSheet>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  root: { flex: 1 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 18, gap: 16 },
  heroCard: {
    borderRadius: 22,
    borderCurve: 'continuous',
    padding: 18,
    gap: 10,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  paperTitle: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  scorePair: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
  scoreMain: {
    color: colors.ink,
    fontSize: 44,
    lineHeight: 48,
    fontWeight: '300',
    letterSpacing: -1.6,
    fontVariant: ['tabular-nums'],
  },
  scoreTotal: {
    color: colors.textMuted,
    fontSize: 17,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  heroStats: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  heroStatText: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  heroStatDot: {
    color: colors.textMuted,
    fontSize: 13,
  },
  deltaChip: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  deltaText: {
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  streakStack: { gap: 8 },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    borderCurve: 'continuous',
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: colors.orangeSoft,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.orangeBorder,
  },
  streakText: {
    flex: 1,
    minWidth: 0,
    color: colors.orangeText,
    fontSize: 12.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  streakAction: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.orangeBorder,
  },
  streakActionText: {
    color: colors.orangeText,
    fontSize: 11.5,
    fontWeight: '700',
  },
  section: { gap: 8 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  sectionLabel: {
    color: colors.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
    paddingHorizontal: 2,
  },
  sectionCount: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  card: {
    borderRadius: 18,
    borderCurve: 'continuous',
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  typeRow: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 7,
  },
  typeRowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  typeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  typeLabel: {
    color: colors.ink,
    fontSize: 13.5,
    fontWeight: '600',
  },
  typeNumbers: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  typeScore: {
    color: colors.textSecondary,
    fontSize: 12.5,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  typeLost: {
    color: colors.redText,
    fontSize: 12.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  track: {
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  trackFill: {
    height: '100%',
    borderRadius: 2.5,
  },
  riskRow: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 5,
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  riskTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  riskTitle: {
    color: colors.ink,
    fontSize: 13.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  riskType: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '500',
  },
  guessTag: {
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    backgroundColor: colors.yellowSoft,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.yellowBorder,
  },
  guessTagText: {
    color: colors.yellowText,
    fontSize: 10.5,
    fontWeight: '700',
  },
  riskLost: {
    marginLeft: 'auto',
    color: colors.redText,
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  luckyPts: {
    marginLeft: 'auto',
    color: colors.textSecondary,
    fontSize: 12.5,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  riskSnippet: {
    color: colors.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  trapBox: {
    marginTop: 2,
    borderRadius: 10,
    borderCurve: 'continuous',
    paddingHorizontal: 9,
    paddingVertical: 5,
    backgroundColor: colors.redSoft,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.redBorder,
  },
  trapText: {
    color: colors.redText,
    fontSize: 11.5,
    lineHeight: 16,
  },
  aiCard: {
    borderRadius: 18,
    borderCurve: 'continuous',
    padding: 14,
    gap: 10,
    backgroundColor: colors.blueSoft,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.blueBorder,
  },
  aiHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  aiTitle: {
    color: colors.blueText,
    fontSize: 13,
    fontWeight: '700',
  },
  aiSummary: {
    color: colors.ink,
    fontSize: 13.5,
    lineHeight: 20,
    fontWeight: '500',
  },
  aiList: { gap: 7 },
  aiActionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  aiIndex: {
    width: 18,
    height: 18,
    borderRadius: 9,
    marginTop: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.blueBorder,
  },
  aiIndexText: {
    color: colors.blueText,
    fontSize: 10.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  aiActionText: {
    flex: 1,
    color: colors.ink,
    fontSize: 12.5,
    lineHeight: 18.5,
  },
  aiTrapList: {
    gap: 4,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.blueBorder,
  },
  aiTrapText: {
    color: colors.redText,
    fontSize: 12,
    lineHeight: 17,
  },
  aiTriggerWrap: { gap: 6 },
  aiButton: {
    minHeight: 44,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.blueSoft,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.blueBorder,
  },
  aiButtonText: {
    color: colors.blueText,
    fontSize: 13.5,
    fontWeight: '600',
  },
  errorText: {
    color: colors.redText,
    fontSize: 12,
    textAlign: 'center',
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 12,
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.surfaceElevated,
  },
  primaryCta: {
    minHeight: 46,
    borderRadius: 999,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
  },
  primaryCtaText: {
    color: colors.onPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  secondaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  secondaryCta: {
    flex: 1,
    minHeight: 42,
    borderRadius: 999,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  secondaryCtaText: {
    color: colors.ink,
    fontSize: 12.5,
    fontWeight: '600',
  },
  flexBtn: { flex: 1.4 },
  disabled: { opacity: 0.48 },
  hiddenCanvas: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 1,
    height: 1,
    opacity: 0.01,
    overflow: 'hidden',
  },
});
