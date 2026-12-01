import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { Image } from 'expo-image';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Platform, View } from 'react-native';

import { AccountScreen, AccountSection, ActionButton, Field } from '@/components/me/AccountUI';
import { useToast } from '@/components/motion/ToastHost';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Separator } from '@/components/ui/Separator';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/context/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';

const version = Constants.expoConfig?.version ?? '1.3.0';
const categories = ['题目渲染', '转换超时', '功能建议', '其他'] as const;
const faq = [
  ['可以导入哪些文件？', '工作台支持 PDF、Word（.docx）、图片和文本。也可以直接拍照或粘贴题目。'],
  ['转换等了很久怎么办？', '回到工作台查看进度。网络中断后可以重新查询生成任务，无需再次上传。'],
  ['没网时还能打开试卷吗？', '最近成功加载的 10 份试卷可从浏览记录再次打开。联网后可使用在线批改。'],
  ['如何切换中英文？', '在双语试卷的题目上方选择「双语」「EN」或「中」。默认语言可以在应用设置中调整。'],
];

export default function FeedbackScreen() {
  const { colors } = useTheme();
  const { authedFetch } = useAuth();
  const { showToast } = useToast();
  const [expanded, setExpanded] = useState<number>();
  const [category, setCategory] = useState<typeof categories[number]>('题目渲染');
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
      const response = await authedFetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category, description: description.trim(), contact: contact.trim() || undefined,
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
    <AccountScreen title="帮助与反馈" keyboardAvoiding>
      <Card className="flex-row flex-wrap items-center rounded-3xl">
        <View className="size-9 items-center justify-center rounded-xl bg-surface-subtle">
          <Image source={require('@/assets/brand/tp-logo.png')} style={{ width: 26, height: 26 }} contentFit="contain" />
        </View>
        <Text className="min-w-0 flex-1 text-[15px] leading-5 font-bold">TransPaper</Text>
      </Card>
      <AccountSection title="常见问题">
        <View>
          {faq.map(([question, answer], index) => {
            const open = expanded === index;
            const Icon = open ? ChevronUp : ChevronDown;
            return (
              <View key={question}>
                {index > 0 && <Separator />}
                <Button variant="ghost" accessibilityState={{ expanded: open }} className="min-h-10 justify-start px-0 py-1.5"
                  onPress={() => setExpanded(open ? undefined : index)}>
                  <Text className="flex-1 text-sm">{question}</Text>
                  <Icon size={18} color={colors.textSecondary} />
                </Button>
                {open && <Text className="pb-2 text-sm leading-5 text-text-secondary">{answer}</Text>}
              </View>
            );
          })}
        </View>
      </AccountSection>
      <AccountSection title="提交反馈" className="p-3.5">
        <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup" accessibilityLabel="反馈类型">
          {categories.map((item) => (
            <Button key={item} variant={item === category ? 'secondary' : 'outline'} size="sm" className="rounded-full"
              disabled={sending} accessibilityRole="radio" accessibilityState={{ checked: item === category }}
              onPress={() => setCategory(item)}>
              <Text>{item}</Text>
            </Button>
          ))}
        </View>
        <Field label="问题描述" placeholder="例如，哪一道题显示异常？" multiline value={description}
          errorMessage={descriptionError} onChangeText={(next) => { setDescription(next); setDescriptionError(''); }}
          editable={!sending} maxLength={3000} />
        <Field label="联系方式（选填）" placeholder="邮箱或其他联系方式" value={contact}
          onChangeText={setContact} editable={!sending} maxLength={160} autoCapitalize="none" />
        {error ? <Text accessibilityRole="alert" className="rounded-lg bg-red-soft p-3 text-sm text-red-text">{error}</Text> : null}
        <ActionButton label={sending ? '提交中…' : '提交反馈'} disabled={sending} onPress={() => void submit()} />
      </AccountSection>
    </AccountScreen>
  );
}
