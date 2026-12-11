import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { Check, ChevronDown, ChevronRight, X } from 'lucide-react-native';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, interpolate, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue,
  withRepeat, withSequence, withTiming,
} from 'react-native-reanimated';

import type { PaperPassage, Question, QuestionOption } from '@/api/tpaper';
import { normalizeChoice } from '@/components/exam/choice-answers';
import { shouldUseTwoColumnOptions } from '@/components/exam/explanation-layout';
import { MathFormula, MathRichText } from '@/components/exam/MathContent';
import { PassageCard } from '@/components/exam/PassageCard';
import { CodeCard, VisualBlock } from '@/components/exam/VisualBlock';
import { PressableScale } from '@/components/motion/PressableScale';
import { EASE_OUT } from '@/components/motion/worklets';
import type { PaperLanguage } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';
import { type ThemeColors } from '@/theme/tokens';
import { scaleFontSize } from '@/theme/typography';

export const questionTypes = {
  'single-choice': '单选题',
  'multiple-choice': '多选题',
  'fill-blank': '填空题',
  'long-answer': '主观题',
} as const;

const languages = [['bi', '双语'], ['en', 'EN'], ['zh', '中']] as const;

export function localized(lang: PaperLanguage, fallback: string, en?: string, zh?: string) {
  const english = en?.trim();
  const chinese = zh?.trim();
  if (lang === 'en') return english || fallback || chinese || '';
  if (lang === 'zh') return chinese || fallback || english || '';
  const sharedCode = /\n\n```[\s\S]*$/.exec(english ?? '')?.[0];
  if (english && sharedCode && chinese?.endsWith(sharedCode) && english !== chinese) {
    return [english.slice(0, -sharedCode.length), chinese].join('\n\n');
  }
  return [...new Set([english, chinese].filter(Boolean))].join('\n\n') || fallback;
}

export function blankValues(answer: string, count: number): string[] {
  let values = [answer];
  if (answer.startsWith('@blanks:')) {
    try {
      const saved: unknown = JSON.parse(answer.slice('@blanks:'.length));
      if (Array.isArray(saved) && saved.every((value) => typeof value === 'string')) values = saved;
    } catch {
      // Preserve pre-existing plain-text responses.
    }
  }
  return Array.from({ length: count }, (_, index) => values[index] ?? '');
}

export function blankLabel(blank: NonNullable<Question['blanks']>[number], index: number) {
  return blank.label?.trim() || '第 ' + (index + 1) + ' 空';
}

const stampTiming = { duration: 110, easing: EASE_OUT, reduceMotion: ReduceMotion.System };
const chevronTiming = { duration: 130, easing: EASE_OUT, reduceMotion: ReduceMotion.System };

type StageStyles = ReturnType<typeof createStyles>;

function AccordionChevron({ expanded, reduced }: { expanded: boolean; reduced: boolean }) {
  const { colors } = useTheme();
  const rotation = useSharedValue(expanded ? 1 : 0);

  useEffect(() => {
    const target = expanded ? 1 : 0;
    rotation.set(reduced ? target : withTiming(target, chevronTiming));
  }, [expanded, reduced, rotation]);

  const chevronStyle = useAnimatedStyle(() => {
    'worklet';
    return { transform: [{ rotate: `${rotation.get() * 180}deg` }] };
  });

  return (
    <Animated.View style={chevronStyle}>
      <ChevronDown size={17} color={colors.textSecondary} />
    </Animated.View>
  );
}

const ScanLine = memo(function ScanLine({ color, reduced }: { color: string; reduced: boolean }) {
  const progress = useSharedValue(0);
  const trackWidth = useSharedValue(280);

  useEffect(() => {
    if (reduced) {
      progress.set(0.5);
      return;
    }
    progress.set(0);
    progress.set(withRepeat(
      withTiming(1, { duration: 920, easing: Easing.inOut(Easing.ease), reduceMotion: ReduceMotion.System }),
      -1,
      false,
    ));
    return () => cancelAnimation(progress);
  }, [progress, reduced]);

  const barStyle = useAnimatedStyle(() => {
    'worklet';
    const w = trackWidth.get();
    const barW = Math.max(48, w * 0.28);
    if (reduced) {
      return {
        opacity: 0.65,
        transform: [{ translateX: 0 }, { scaleX: 1 }],
      };
    }
    const p = progress.get();
    const tx = interpolate(p, [0, 1], [-barW, w]);
    const op = interpolate(p, [0, 0.15, 0.85, 1], [0.2, 0.95, 0.95, 0.2]);
    return {
      opacity: op,
      transform: [{ translateX: tx }],
    };
  });

  return (
    <View
      pointerEvents="none"
      onLayout={({ nativeEvent: { layout } }) => {
        if (layout.width > 0) trackWidth.set(layout.width);
      }}
      style={scanStyles.track}>
      <Animated.View
        style={[
          reduced ? scanStyles.staticBar : scanStyles.bar,
          { backgroundColor: color },
          barStyle,
        ]}
      />
    </View>
  );
});

const scanStyles = StyleSheet.create({
  track: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
    overflow: 'hidden',
  },
  bar: {
    width: '28%',
    height: 2,
    borderRadius: 1,
  },
  staticBar: {
    width: '100%',
    height: 2,
  },
});

type ChoiceOptionRowProps = {
  option: QuestionOption;
  text: string;
  secondary?: string;
  bilingual?: boolean;
  compact?: boolean;
  selected: boolean;
  expected: boolean;
  showResult: boolean;
  editable: boolean;
  styles: StageStyles;
  onSelect: (optionKey: string) => 'correct' | 'wrong' | undefined;
};

const ChoiceOptionRow = memo(function ChoiceOptionRow({
  option,
  text,
  secondary,
  bilingual,
  compact,
  selected,
  expected,
  showResult,
  editable,
  styles,
  onSelect,
}: ChoiceOptionRowProps) {
  const { colors } = useTheme();
  const correct = showResult && expected;
  const wrong = showResult && selected && !expected;
  const accent = correct ? colors.green : wrong ? colors.red : undefined;
  const border = correct ? colors.green : wrong ? colors.red : colors.blueAccent;
  const tint = correct ? colors.greenSoft : wrong ? colors.redSoft : colors.blueSoft;
  const badgeFill = correct ? colors.greenText : wrong ? colors.redText : colors.blueAccent;
  const badgeTextColor = '#FFFFFF';
  const highlighted = !!accent || selected;
  const reduced = useReducedMotion();
  const justAnsweredRef = useRef<'correct' | 'wrong' | undefined>(undefined);
  const highlight = useSharedValue(Number(highlighted));
  const badgeScale = useSharedValue(1);
  const shake = useSharedValue(0);

  useLayoutEffect(() => {
    const opacity = Number(highlighted);
    highlight.set(reduced ? opacity : withTiming(opacity, stampTiming));
    if (!reduced && highlighted) {
      badgeScale.set(0.9);
      badgeScale.set(withTiming(1, stampTiming));
    }
  }, [badgeScale, border, highlight, highlighted, reduced]);

  useLayoutEffect(() => {
    const verdict = justAnsweredRef.current;
    justAnsweredRef.current = undefined;
    if (!verdict) return;
    const tone = verdict === 'correct' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error;
    void Haptics.notificationAsync(tone).catch(() => {});
    if (verdict === 'wrong' && !reduced) {
      const tick = { duration: 32, easing: EASE_OUT, reduceMotion: ReduceMotion.System };
      shake.set(withSequence(withTiming(-4, tick), withTiming(4, tick), withTiming(-2, tick), withTiming(0, tick)));
    }
  });

  const handlePress = useCallback(() => {
    const verdict = onSelect(option.key);
    justAnsweredRef.current = verdict;
    if (!verdict) void Haptics.selectionAsync().catch(() => {});
  }, [onSelect, option.key]);

  const optionHighlight = useAnimatedStyle(() => {
    'worklet';
    return { opacity: highlight.get() };
  });
  const badgeMotion = useAnimatedStyle(() => {
    'worklet';
    return { transform: [{ scale: badgeScale.get() }] };
  });
  const shakeStyle = useAnimatedStyle(() => {
    'worklet';
    return { transform: [{ translateX: shake.get() }] };
  });
  const optionTextStyle = useMemo(
    () => (bilingual ? [styles.optionText, styles.optionPrimary] : styles.optionText),
    [bilingual, styles.optionPrimary, styles.optionText],
  );
  const VerdictIcon = correct ? Check : X;

  return (
    <Animated.View style={[compact && styles.optionGridItem, shakeStyle]}>
      <PressableScale
        disabled={!editable}
        accessibilityState={{ selected }}
        accessibilityLabel={`${option.key}，${text}${secondary ? `，${secondary}` : ''}${correct ? '，正确答案' : wrong ? '，错误选项' : ''}`}
        onPress={handlePress}
        style={[styles.option, compact && styles.optionCompact]}>
        <Animated.View
          pointerEvents="none"
          style={[styles.optionHighlight, { borderColor: border, backgroundColor: tint }, optionHighlight]}
        />
        <View style={[styles.optionLine, compact && styles.optionLineCompact]}>
          <Animated.View
            style={[
              styles.optionKeyBadge,
              highlighted && { backgroundColor: badgeFill, borderColor: badgeFill },
              badgeMotion,
            ]}>
            <Text style={[styles.optionKey, highlighted && { color: badgeTextColor }]}>{option.key}</Text>
          </Animated.View>
          <View style={styles.optionCopy}>
            <MathRichText codeVariant="option" style={optionTextStyle} text={text} />
            {!!secondary && <MathRichText codeVariant="option" style={styles.optionSecondary} text={secondary} />}
          </View>
          {accent && <VerdictIcon size={14} color={correct ? colors.greenText : colors.redText} strokeWidth={2.5} />}
        </View>
      </PressableScale>
    </Animated.View>
  );
});

type Props = {
  question: Question;
  width: number;
  passage?: PaperPassage | string;
  passageExpanded?: boolean;
  defaultPassageExpanded: boolean;
  onTogglePassage?: () => void;
  metadataLine: string;
  isBilingual: boolean;
  lang: PaperLanguage;
  onSelectLanguage: (lang: PaperLanguage) => void;
  primaryStem: string;
  translation?: string;
  questionImageUri?: string;
  onOpenZoomImage: () => void;
  code?: { body: string; lang?: string };
  isChoice: boolean;
  chosen: readonly string[];
  expectedChoices: readonly string[];
  showResult: boolean;
  canEdit: boolean;
  onSelectOption: (optionKey: string) => 'correct' | 'wrong' | undefined;
  practiceMultiple: boolean;
  pendingChoice?: string;
  onConfirmMultipleChoice: () => void;
  blanks?: Question['blanks'];
  values?: string[];
  answer: string;
  codeTrace: boolean;
  busy: boolean;
  examMode: boolean;
  onChangeAnswer: (update: string | ((previous: string) => string), options?: { defer?: boolean }) => void;
  onInputFocus: () => void;
  onGradeAnswer: () => void;
  error: string;
  canViewExplanation: boolean;
  score?: number;
  onOpenExplanation: () => void;
  draftOpen: boolean;
  draftValue: string;
  onToggleDraft: () => void;
  onChangeDraft: (value: string) => void;
  guessed?: boolean;
  onToggleGuessed?: () => void;
};

export const QuestionStage = memo(function QuestionStage({
  question,
  width,
  passage,
  passageExpanded,
  defaultPassageExpanded,
  onTogglePassage,
  metadataLine,
  isBilingual,
  lang,
  onSelectLanguage,
  primaryStem,
  translation,
  questionImageUri,
  onOpenZoomImage,
  code,
  isChoice,
  chosen,
  expectedChoices,
  showResult,
  canEdit,
  onSelectOption,
  practiceMultiple,
  pendingChoice,
  onConfirmMultipleChoice,
  blanks,
  values,
  answer,
  codeTrace,
  busy,
  examMode,
  onChangeAnswer,
  onInputFocus,
  onGradeAnswer,
  error,
  canViewExplanation,
  score,
  onOpenExplanation,
  draftOpen,
  draftValue,
  onToggleDraft,
  onChangeDraft,
  guessed = false,
  onToggleGuessed,
}: Props) {
  const { colors, fontScale, appFontFamily } = useTheme();
  const styles = useMemo(() => createStyles(colors, fontScale, appFontFamily), [appFontFamily, colors, fontScale]);
  const reduceMotion = useReducedMotion();

  const useTwoColumnOptions = isChoice && width >= 350 && shouldUseTwoColumnOptions(question, isBilingual, lang);
  const zeroPointSubjective = !isChoice && question.points === 0;

  return (
    <>
      <View style={styles.metaRow}>
        <Text style={styles.metaText} numberOfLines={1}>
          {metadataLine}
        </Text>
        {onToggleGuessed && (canEdit || guessed) && (
          <PressableScale
            accessibilityRole="switch"
            accessibilityLabel={guessed ? '取消标记蒙的' : '标记蒙的'}
            accessibilityState={{ checked: guessed, disabled: !canEdit }}
            disabled={!canEdit}
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              onToggleGuessed();
            }}
            style={[styles.guessChip, guessed && styles.guessChipActive]}>
            <Text numberOfLines={1} style={[styles.guessLabel, guessed && styles.guessLabelActive]}>
              蒙的
            </Text>
          </PressableScale>
        )}
        {isBilingual && (
          <View style={styles.languageGroup} accessibilityRole="radiogroup" accessibilityLabel="题目语言">
            {languages.map(([value, label]) => (
              <PressableScale
                key={value}
                accessibilityRole="radio"
                accessibilityState={{ checked: lang === value }}
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {});
                  onSelectLanguage(value);
                }}
                style={[styles.languageSegment, lang === value && styles.languageSelected]}>
                <Text numberOfLines={1} style={[styles.languageLabel, lang === value && styles.languageSelectedLabel]}>
                  {label}
                </Text>
              </PressableScale>
            ))}
          </View>
        )}
      </View>

      {passage !== undefined && (
        <PassageCard
          passage={passage}
          mode="stem"
          language={lang}
          defaultExpanded={defaultPassageExpanded}
          expanded={passageExpanded}
          onToggleExpand={onTogglePassage}
        />
      )}

      <View style={styles.questionCard}>
        <MathRichText interactive accessibilityRole="header" style={styles.stemPrimary} text={primaryStem} />
        {translation && (
          <View style={styles.stemTranslation}>
            <MathRichText interactive style={styles.stemSecondary} text={translation} />
          </View>
        )}
      </View>

      {!!question.formula && <MathFormula latex={question.formula} />}

      {!!questionImageUri && (
        <Pressable accessibilityRole="button" accessibilityLabel="点击放大查看配图" onPress={onOpenZoomImage}>
          <Image
            source={questionImageUri}
            contentFit="contain"
            style={styles.questionImage}
            accessibilityLabel="试题配图"
          />
        </Pressable>
      )}

      {question.stemVisualHtml?.map((html, i) => <VisualBlock key={i} html={html} />)}
      {!!code?.body && <CodeCard code={code.body} lang={code.lang} />}

      {isChoice ? (
        <View style={styles.answers}>
          <View style={useTwoColumnOptions ? styles.answersGrid : styles.answers}>
            {(question.options ?? []).map((option) => {
              const key = normalizeChoice(option.key);
              const chinese = option.textZh?.trim();
              const english = option.textEn?.trim() || (chinese && chinese !== option.text.trim() ? option.text : undefined);
              const bilingualOption = isBilingual && lang === 'bi' && Boolean(english && chinese && english !== chinese);
              return (
                <ChoiceOptionRow
                  key={option.key}
                  option={option}
                  text={bilingualOption && english ? english : localized(lang, option.text, english, chinese)}
                  secondary={bilingualOption && english !== chinese ? chinese : undefined}
                  bilingual={bilingualOption}
                  compact={useTwoColumnOptions}
                  selected={chosen.includes(key)}
                  expected={expectedChoices.includes(key)}
                  showResult={showResult && !question.answerUnconfirmed}
                  editable={canEdit}
                  styles={styles}
                  onSelect={onSelectOption}
                />
              );
            })}
          </View>
          {practiceMultiple && pendingChoice !== undefined && (
            <PressableScale
              onPress={onConfirmMultipleChoice}
              disabled={!canEdit || !pendingChoice}
              style={[styles.action, styles.primary, (!canEdit || !pendingChoice) && styles.disabled]}>
              <Text style={styles.primaryText}>确认答案</Text>
            </PressableScale>
          )}
        </View>
      ) : (
        <View style={styles.answers}>
          <View style={styles.answerBox}>
            {blanks?.length && values ? (
              <View style={styles.blankFields}>
                {blanks.map((blank, i) => {
                  const label = blankLabel(blank, i);
                  return (
                    <View key={i} style={styles.blankField}>
                      <Text style={styles.smallButton}>{label}</Text>
                      <TextInput
                        accessibilityLabel={label}
                        editable={canEdit}
                        value={values[i]}
                        style={[styles.input, styles.blankInput]}
                        onFocus={onInputFocus}
                        onChangeText={(value) =>
                          onChangeAnswer((previous) => {
                            const next = blankValues(previous, blanks.length);
                            next[i] = value;
                            return next.some((item) => item.trim()) ? '@blanks:' + JSON.stringify(next) : '';
                          }, { defer: true })
                        }
                      />
                    </View>
                  );
                })}
              </View>
            ) : (
              <TextInput
                accessibilityLabel="作答"
                placeholder={
                  codeTrace
                    ? '输入核心 XAML / C# 代码或实现要点'
                    : question.type === 'fill-blank'
                      ? '填写答案'
                      : '输入解题过程与答案'
                }
                placeholderTextColor={colors.textSecondary}
                autoCapitalize={codeTrace ? 'none' : undefined}
                autoCorrect={codeTrace ? false : undefined}
                spellCheck={codeTrace ? false : undefined}
                multiline
                editable={canEdit}
                style={[
                  styles.input,
                  question.presentation?.layout === 'derivation' && styles.inputDerivation,
                  codeTrace && styles.inputCode,
                ]}
                value={answer}
                onFocus={onInputFocus}
                onChangeText={(value) => onChangeAnswer(value, { defer: true })}
              />
            )}
            {busy && <ScanLine color={colors.blueAccent} reduced={reduceMotion} />}
          </View>
          {!examMode && !question.answerUnconfirmed && (
            <PressableScale
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                onGradeAnswer();
              }}
              disabled={!canEdit || !answer.trim()}
              style={[styles.action, styles.primary, (!canEdit || !answer.trim()) && styles.disabled]}>
              <Text style={styles.primaryText}>{busy ? '批改中…' : '提交 / AI 批改'}</Text>
            </PressableScale>
          )}
        </View>
      )}

      {!!error && (
        <Text accessibilityLiveRegion="polite" style={styles.wrongText}>
          {error}
        </Text>
      )}

      {canViewExplanation && (
        <PressableScale
          accessibilityRole="button"
          disabled={busy}
          onPress={() => {
            void Haptics.selectionAsync().catch(() => {});
            onOpenExplanation();
          }}
          style={[styles.accordion, styles.panel, busy && styles.disabled]}>
          <View style={styles.accordionLine}>
            <Text style={[styles.smallButton, styles.accordionLabel]}>查看答案解析</Text>
            {score !== undefined && (
              <Text style={[
                styles.scoreStamp,
                zeroPointSubjective ? styles.reviewedStamp : score >= question.points ? styles.correctStamp : styles.wrongStamp,
              ]}>
                {zeroPointSubjective ? 'AI 已评阅' : `${score} / ${question.points} 分`}
              </Text>
            )}
            <ChevronRight size={17} color={colors.textSecondary} />
          </View>
        </PressableScale>
      )}

      <View style={styles.panel}>
        <PressableScale
          accessibilityState={{ expanded: draftOpen }}
          onPress={() => {
            void Haptics.selectionAsync().catch(() => {});
            onToggleDraft();
          }}
          style={styles.accordion}>
          <View style={styles.accordionLine}>
            <Text style={[styles.smallButton, styles.accordionLabel]}>草稿</Text>
            <AccordionChevron expanded={draftOpen} reduced={reduceMotion} />
          </View>
        </PressableScale>
        {draftOpen && (
          <TextInput
            accessibilityLabel="逐题草稿"
            multiline
            placeholder="记录思路"
            placeholderTextColor={colors.textSecondary}
            style={[styles.input, styles.draft]}
            value={draftValue}
            onFocus={onInputFocus}
            onChangeText={onChangeDraft}
          />
        )}
      </View>
    </>
  );
});

const createStyles = (colors: ThemeColors, fontScale = 1, appFontFamily?: string) => {
  const fontRule = appFontFamily ? { fontFamily: appFontFamily } : undefined;
  return StyleSheet.create({
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      minHeight: 28,
    },
    metaText: {
      flex: 1,
      minWidth: 0,
      color: colors.textSecondary,
      fontSize: scaleFontSize(12.5, fontScale),
      fontWeight: '500',
      fontVariant: ['tabular-nums'],
      ...fontRule,
    },
    guessChip: {
      minHeight: 26,
      paddingHorizontal: 10,
      borderRadius: 999,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: colors.surfaceSubtle,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    guessChipActive: {
      backgroundColor: colors.yellowSoft,
      borderColor: colors.yellowBorder,
    },
    guessLabel: {
      color: colors.textSecondary,
      fontSize: scaleFontSize(11.5, fontScale),
      fontWeight: '600',
      ...fontRule,
    },
    guessLabelActive: {
      color: colors.yellowText,
      fontWeight: '700',
    },
    languageGroup: {
      flexDirection: 'row',
      padding: 2,
      borderRadius: 999,
      backgroundColor: colors.surfaceSubtle,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    languageSegment: {
      minWidth: 32,
      minHeight: 26,
      paddingHorizontal: 8,
      justifyContent: 'center',
      alignItems: 'center',
      borderRadius: 999,
    },
    languageSelected: {
      backgroundColor: colors.blueSoft,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.blueBorder,
    },
    languageLabel: {
      color: colors.textSecondary,
      fontSize: scaleFontSize(11.5, fontScale),
      fontWeight: '600',
      ...fontRule,
    },
    languageSelectedLabel: {
      color: colors.blueText,
      fontWeight: '700',
    },
    questionCard: {
      paddingTop: 4,
      paddingBottom: 14,
      backgroundColor: colors.canvas,
    },
    stemPrimary: {
      color: colors.ink,
      fontSize: scaleFontSize(15.5, fontScale),
      fontWeight: '600',
      lineHeight: scaleFontSize(23.5, fontScale),
      letterSpacing: -0.15,
      ...fontRule,
    },
    stemTranslation: {
      marginTop: 6,
    },
    stemSecondary: {
      color: colors.textSecondary,
      fontSize: scaleFontSize(13.5, fontScale),
      fontWeight: '400',
      lineHeight: scaleFontSize(20, fontScale),
      ...fontRule,
    },
    questionImage: {
      width: '100%',
      height: 220,
      backgroundColor: colors.surface,
      borderRadius: 12,
    },
    answers: { gap: 10 },
    answersGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'stretch',
      gap: 10,
    },
    optionGridItem: {
      flexBasis: '48%',
      flexGrow: 1,
      minWidth: 140,
    },
    option: {
      minHeight: 50,
      borderRadius: 16,
      borderCurve: 'continuous',
      paddingHorizontal: 14,
      paddingVertical: 13,
      backgroundColor: colors.surfaceSubtle,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      justifyContent: 'center',
      overflow: 'hidden',
    },
    optionCompact: {
      minHeight: 52,
      flexGrow: 1,
      paddingHorizontal: 12,
      paddingVertical: 11,
    },
    optionLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 11,
    },
    optionLineCompact: {
      gap: 8,
    },
    optionHighlight: {
      ...StyleSheet.absoluteFill,
      borderRadius: 16,
      borderCurve: 'continuous',
      borderWidth: 1.5,
    },
    optionKeyBadge: {
      width: 26,
      height: 26,
      borderRadius: 13,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    optionKey: {
      color: colors.ink,
      fontWeight: '700',
      fontSize: scaleFontSize(12.5, fontScale),
      ...fontRule,
    },
    optionCopy: { flex: 1, minWidth: 0 },
    optionText: {
      color: colors.ink,
      fontSize: scaleFontSize(13.5, fontScale),
      lineHeight: scaleFontSize(20, fontScale),
      ...fontRule,
    },
    optionPrimary: { fontWeight: '500' },
    optionSecondary: {
      color: colors.textSecondary,
      fontSize: scaleFontSize(12.5, fontScale),
      fontWeight: '400',
      lineHeight: scaleFontSize(18, fontScale),
      ...fontRule,
    },
    wrongText: {
      color: colors.redText,
      fontSize: scaleFontSize(13, fontScale),
      ...fontRule,
    },
    input: {
      minHeight: 96,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      borderRadius: 14,
      borderCurve: 'continuous',
      padding: 12,
      fontSize: scaleFontSize(14.5, fontScale),
      color: colors.ink,
      backgroundColor: colors.surface,
      textAlignVertical: 'top',
      ...fontRule,
    },
    inputDerivation: { minHeight: 132 },
    inputCode: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
    answerBox: { borderRadius: 14, overflow: 'hidden' },
    blankFields: { gap: 8 },
    blankField: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    blankInput: { flex: 1, minHeight: 48, textAlignVertical: 'center' },
    draft: { margin: 10, backgroundColor: colors.surfaceSubtle },
    panel: {
      borderRadius: 16,
      borderCurve: 'continuous',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      overflow: 'hidden',
    },
    accordion: {
      minHeight: 48,
      justifyContent: 'center',
      paddingHorizontal: 16,
      borderRadius: 16,
    },
    accordionLabel: { fontSize: 14.5 },
    accordionLine: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    scoreStamp: {
      marginLeft: 'auto',
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 3,
      fontSize: 12,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
      overflow: 'hidden',
    },
    reviewedStamp: {
      borderColor: colors.border,
      color: colors.textSecondary,
      backgroundColor: colors.surfaceSubtle,
    },
    correctStamp: {
      borderColor: colors.greenBorder,
      color: colors.greenText,
      backgroundColor: colors.greenSoft,
    },
    wrongStamp: {
      borderColor: colors.redBorder,
      color: colors.redText,
      backgroundColor: colors.redSoft,
    },
    action: {
      minHeight: 46,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 14,
      borderRadius: 999,
      backgroundColor: colors.surfaceSubtle,
      overflow: 'hidden',
    },
    primary: { backgroundColor: colors.primary },
    smallButton: {
      flexShrink: 1,
      fontSize: scaleFontSize(13, fontScale),
      fontWeight: '600',
      color: colors.ink,
      ...fontRule,
    },
    primaryText: {
      flexShrink: 1,
      fontSize: scaleFontSize(13, fontScale),
      fontWeight: '600',
      color: colors.onPrimary,
      ...fontRule,
    },
    disabled: { opacity: 0.42 },
  });
};
