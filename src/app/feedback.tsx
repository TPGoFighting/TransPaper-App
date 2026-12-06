import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { useLocalSearchParams } from 'expo-router';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Platform, View } from 'react-native';

import { AppIcon } from '@/components/apple/AppIcon';
import { AccountScreen, ActionButton, Field, GroupedSection } from '@/components/me/AccountUI';
import { useToast } from '@/components/motion/ToastHost';
import { Button } from '@/components/ui/Button';
import { Separator } from '@/components/ui/Separator';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/context/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';

const version = Constants.expoConfig?.version ?? '1.4.0';
const categories = ['题目渲染', '转换超时', '功能建议', '其他'] as const;
const faq = [
  ['可以导入哪些文件？', '工作台支持 PDF、Word（.docx）、图片和文本。也可以直接拍照或粘贴题目。'],
  ['转换等了很久怎么办？', '回到工作台查看进度。网络中断后可以重新查询生成任务，无需再次上传。'],
  ['没网时还能打开试卷吗？', '最近成功加载的 10 份试卷可从浏览记录再次打开。联网后可使用在线批改。'],
  ['如何切换中英文？', '在双语试卷的题目上方选择「双语」「EN」或「中」。默认语言可以在应用设置中调整。'],
];

export default function FeedbackScreen() {
  const params = useLocalSearchParams<{ paperId?: string; paperTitle?: string; questionId?: string }>();
  const paperId = (Array.isArray(params.paperId) ? params.paperId[0] : params.paperId)?.trim() || '';
  const paperTitle = (Array.isArray(params.paperTitle) ? params.paperTitle[0] : params.paperTitle)?.trim() || '';
  const questionId = (Array.isArray(params.questionId) ? params.questionId[0] : params.questionId)?.trim() || '';
  const questionContext = (paperTitle || paperId)
    ? `关联题目：${paperTitle || paperId}${questionId ? ` · 第 ${questionId} 题` : ''}`
    : questionId ? `关联题目：第 ${questionId} 题` : '';

  const { colors } = useTheme();
  const { authedFetch } = useAuth();
  const { showToast } = useToast();
  const [expanded, setExpanded] = useState<number>();
  const contextKey = `${paperId}|${paperTitle}|${questionId}`;
  const [categoryOverride, setCategoryOverride] = useState<{ key: string; value: typeof categories[number] }>();
  const category = categoryOverride?.key === contextKey ? categoryOverride.value : '题目渲染';
  const [description, setDescription] = useState('');
  const [contact, setContact] = useState('');
  const [descriptionError, setDescriptionError] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const submitting = useRef(false);

  async function submit() {
    if (submitting.current) return;
    setError('');
    if (!description.trim()) {
      setDescriptionError('请填写问题描述。');
      return;
    }
    submitting.current = true;
    setSending(true);
    try {
      const bodyDescription = questionContext ? `${questionContext}\n\n${description.trim()}` : description.trim();
      const response = await authedFetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category, description: bodyDescription, contact: contact.trim() || undefined,
          appVersion: version, platform: Platform.OS, deviceModel: Device.modelName,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.success === false) throw new Error('反馈提交失败');
      setDescription('');
      setContact('');
      showToast('反馈已提交', 'success');
    } catch {
      setError('反馈提交失败，请检查网络后重试。');
    } finally {
      submitting.current = false;
      setSending(false);
    }
  }

  return (
    <AccountScreen title="帮助与反馈" keyboardAvoiding grouped>
      <GroupedSection title="常见问题">
        {faq.map(([question, answer], index) => {
          const open = expanded === index;
          const Icon = open ? ChevronUp : ChevronDown;
          return (
            <View key={question}>
              {index > 0 && <Separator />}
              <Button variant="ghost" accessibilityState={{ expanded: open }} className="min-h-[48px] justify-start px-0 py-1.5"
                onPress={() => setExpanded(open ? undefined : index)}>
                <Text className="flex-1 text-[15px]">{question}</Text>
                <AppIcon sf={open ? 'chevron.up' : 'chevron.down'} fallback={Icon} size={15} weight="semibold" color={colors.textSecondary} />
              </Button>
              {open && <Text className="pb-3 text-sm leading-5 text-text-secondary">{answer}</Text>}
            </View>
          );
        })}
      </GroupedSection>
      <GroupedSection title="提交反馈" contentPadding>
        <View className="gap-3">
          {!!questionContext && (
            <View className="self-start rounded-full border border-border bg-surface-subtle px-3 py-1" style={{ borderCurve: 'continuous' }}>
              <Text className="text-xs text-text-secondary" numberOfLines={1}>{questionContext}</Text>
            </View>
          )}
          <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup" accessibilityLabel="反馈类型">
            {categories.map((item) => {
              const selected = item === category;
              return (
                <Button key={item} variant={selected ? 'secondary' : 'outline'} size="sm" className="min-h-[44px] rounded-full px-3.5"
                  disabled={sending} accessibilityRole="radio" accessibilityState={{ checked: selected }}
                  onPress={() => setCategoryOverride({ key: contextKey, value: item })}>
                  <Text className="text-[13px]">{item}</Text>
                </Button>
              );
            })}
          </View>
          <Field label="问题描述" placeholder="例如，哪一道题显示异常？" multiline value={description}
            errorMessage={descriptionError} onChangeText={(next) => { setDescription(next); setDescriptionError(''); }}
            editable={!sending} maxLength={3000} />
          <Field label="联系方式（选填）" placeholder="邮箱或其他联系方式" value={contact}
            onChangeText={setContact} editable={!sending} maxLength={160} autoCapitalize="none" />
          {error ? <Text accessibilityRole="alert" className="rounded-lg bg-red-soft p-3 text-sm text-red-text">{error}</Text> : null}
          <ActionButton label={sending ? '提交中…' : '提交反馈'} disabled={sending} onPress={() => void submit()} />
        </View>
      </GroupedSection>
    </AccountScreen>
  );
}
