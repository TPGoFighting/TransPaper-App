import * as Device from 'expo-device';
import { Image } from 'expo-image';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';

import { AccountScreen, ActionButton, Field, useAccountStyles } from '@/components/me/AccountUI';
import { PressableScale } from '@/components/motion/PressableScale';
import { useToast } from '@/components/motion/ToastHost';
import { useAuth } from '@/context/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';

const categories = ['题目渲染', '转换超时', '功能建议', '其他'] as const;
const faq = [
  ['可以导入哪些文件？', '工作台支持 PDF、Word（.docx）、图片和文本。也可以直接拍照或粘贴题目。'],
  ['转换等了很久怎么办？', '回到工作台查看进度。网络中断后可以重新查询生成任务，无需再次上传。'],
  ['没网时还能打开试卷吗？', '最近成功加载的 10 份试卷可从浏览记录再次打开。联网后可使用在线批改。'],
  ['如何切换中英文？', '在双语试卷的题目上方选择「双语」「EN」或「中」。默认语言可以在应用设置中调整。'],
];

export default function FeedbackScreen() {
  const styles = useAccountStyles();
  const { colors } = useTheme();
  const { authedFetch } = useAuth();
  const { showToast } = useToast();
  const [expanded, setExpanded] = useState<number>();
  const [category, setCategory] = useState<typeof categories[number]>('题目渲染');
  const [description, setDescription] = useState('');
  const [contact, setContact] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const submitting = useRef(false);

  async function submit() {
    if (submitting.current || !description.trim()) return;
    submitting.current = true;
    setSending(true);
    setError('');
    try {
      const response = await authedFetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category, description: description.trim(), contact: contact.trim() || undefined,
          appVersion: '1.2.0', platform: Platform.OS, deviceModel: Device.modelName,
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
    <AccountScreen title="帮助与反馈">
      <View style={[styles.card, styles.row]}>
        <Image source={require('@/assets/brand/tp-logo.png')} style={{ width: 48, height: 48 }} contentFit="contain" />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={styles.heading}>TransPaper v1.2.0</Text>
          <Text style={styles.body}>把试卷转换成可交互的练习。</Text>
        </View>
      </View>
      <View style={styles.group}>
        {faq.map(([question, answer], index) => {
          const open = expanded === index;
          const Icon = open ? ChevronUp : ChevronDown;
          return (
            <View key={question} style={index > 0 && styles.divider}>
              <PressableScale accessibilityState={{ expanded: open }} style={styles.listRow}
                onPress={() => setExpanded(open ? undefined : index)}>
                <Text style={[styles.label, { flex: 1 }]}>{question}</Text>
                <Icon size={18} color={colors.textSecondary} />
              </PressableScale>
              {open && <Text style={[styles.body, { paddingHorizontal: 16, paddingBottom: 12 }]}>{answer}</Text>}
            </View>
          );
        })}
      </View>
      <View style={styles.card}>
        <Text style={styles.heading}>提交反馈</Text>
        <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="反馈类型">
          {categories.map((item) => (
            <PressableScale key={item} disabled={sending} accessibilityRole="radio" accessibilityState={{ checked: item === category }}
              onPress={() => setCategory(item)} style={[styles.pill, item === category && styles.pillActive]}>
              <Text style={item === category ? styles.actionText : styles.body}>{item}</Text>
            </PressableScale>
          ))}
        </View>
        <Field label="问题描述" multiline value={description} onChangeText={setDescription} editable={!sending} maxLength={3000} />
        <Field label="联系方式（选填）" value={contact} onChangeText={setContact} editable={!sending} maxLength={160} />
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        <ActionButton label={sending ? '提交中…' : '提交反馈'} disabled={sending || !description.trim()} onPress={() => void submit()} />
      </View>
    </AccountScreen>
  );
}
