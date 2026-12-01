import { Image } from 'expo-image';
import { router, type Href } from 'expo-router';
import { Bell, ChevronRight, CircleHelp, GraduationCap, History, LogOut, Pencil, Settings, User } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { ActivityIndicator, Modal, View } from 'react-native';

import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AccountScreen, AccountScrollView, ActionButton, Field } from '@/components/me/AccountUI';
import { StreakSparkCard } from '@/components/me/StreakSparkCard';
import { useToast } from '@/components/motion/ToastHost';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardTitle } from '@/components/ui/Card';
import { Separator } from '@/components/ui/Separator';
import { Text } from '@/components/ui/Text';
import { useAuth, type ProfileDetails } from '@/context/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';

const menu: { label: string; Icon: typeof History; surface: string; color: 'blueAccent' | 'orange' | 'green' | 'violet'; href: Href }[][] = [
  [
    { label: '浏览记录', Icon: History, surface: 'bg-blue-soft', color: 'blueAccent', href: '/history' },
  ],
  [
    { label: '应用设置', Icon: Settings, surface: 'bg-violet-soft', color: 'violet', href: '/settings' },
    { label: '通知管理', Icon: Bell, surface: 'bg-orange-soft', color: 'orange', href: { pathname: '/settings', params: { section: 'notifications' } } },
    { label: '帮助与反馈', Icon: CircleHelp, surface: 'bg-green-soft', color: 'green', href: '/feedback' },
  ],
];

export default function MeScreen() {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const { session, pending, profile, updateProfile, signOut } = useAuth();
  const { showToast } = useToast();
  const [draft, setDraft] = useState<ProfileDetails | null>(null);
  const [nameError, setNameError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const user = session?.user;
  const displayName = profile?.name?.trim() || user?.name || '';
  const education = [profile?.school, profile?.grade].map((part) => part?.trim()).filter(Boolean).join(' · ');
  const initial = (displayName || user?.email || '').match(/[\p{L}\p{N}]/u)?.[0].toUpperCase();
  const [failedAvatar, setFailedAvatar] = useState<string>();

  async function save() {
    if (!draft || working.current) return;
    setError('');
    if (!draft.name.trim()) {
      setNameError('请填写姓名。');
      return;
    }
    working.current = true;
    setBusy(true);
    try {
      await updateProfile({ name: draft.name.trim(), school: draft.school.trim(), grade: draft.grade.trim() });
      setDraft(null);
      showToast('个人资料已更新', 'success');
    } catch {
      setError('保存个人资料失败，请重试');
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  async function logout() {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      await signOut();
    } catch {
      showToast('退出登录失败，请重试', 'error');
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  return (
    <AccountScreen title="我的" tab>
      <Card className="rounded-3xl shadow-xs">
        {pending && !user ? <ActivityIndicator accessibilityLabel="正在加载账号" color={colors.blueAccent} /> : (
          <View className="flex-row items-center gap-2.5">
            <View className="size-[42px] items-center justify-center overflow-hidden rounded-2xl border border-blue-border bg-blue-soft">
              {user?.image && failedAvatar !== user.image
                ? <Image source={user.image} style={{ width: 42, height: 42 }} contentFit="cover" onError={() => setFailedAvatar(user.image ?? undefined)} />
                : initial ? <Text className="text-base font-bold text-blue-text">{initial}</Text>
                  : <User size={20} color={colors.blueAccent} />}
            </View>
            <View className="min-w-0 flex-1 gap-0.5">
              <Text className="text-base leading-[21px] font-bold">{user ? displayName || 'TransPaper 用户' : '访客'}</Text>
              {user && <Text className="text-xs text-text-secondary">{user.email}</Text>}
            </View>
            {user && (
              <Button variant="ghost" size="icon" className="shrink-0" accessibilityLabel="编辑个人资料" disabled={busy} onPress={() => {
                setDraft({ name: displayName, school: profile?.school ?? '', grade: profile?.grade ?? '' });
                setNameError('');
                setError('');
              }}>
                <Pencil size={19} color={colors.blueAccent} />
              </Button>
            )}
          </View>
        )}
        {user && education ? (
          <Badge variant="blue" className="max-w-full">
            <GraduationCap size={14} color={colors.blueAccent} />
            <Text className="shrink">{education}</Text>
          </Badge>
        ) : null}
        {!pending && !user && <ActionButton className="min-h-10" label="登录或注册" onPress={() => router.push('/auth')} />}
      </Card>
      <StreakSparkCard />
      {menu.map((group) => (
        <Card key={group[0].label} className="gap-0 p-0">
          {group.map(({ label, Icon, href, surface, color }, index) => (
            <View key={label}>
              {index > 0 && <Separator className="ml-[52px] mr-3" />}
              <Button variant="ghost" className="min-h-[45px] justify-start gap-2.5 px-3 py-1.5" onPress={() => router.push(href)}>
                <View className={`size-[30px] shrink-0 items-center justify-center rounded-xl ${surface}`}>
                  <Icon color={colors[color]} size={18} />
                </View>
                <Text className="min-w-0 flex-1 font-semibold">{label}</Text>
                <ChevronRight color={colors.textMuted} size={17} />
              </Button>
            </View>
          ))}
        </Card>
      ))}
      {user && (
        <Button variant="outline" className="min-h-10" disabled={busy} onPress={() => void logout()}>
          <LogOut size={17} color={colors.textSecondary} />
          <Text>退出登录</Text>
        </Button>
      )}
      <Modal visible={!!draft} transparent animationType={reducedMotion ? 'none' : 'fade'} onRequestClose={() => { if (!busy) setDraft(null); }}>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.overlay }}>
          <AccountScrollView contentContainerClassName="grow items-center justify-center p-4">
            {draft && (
              <Card accessibilityViewIsModal className="w-full max-w-[420px] rounded-3xl p-3.5 shadow-sm">
                <CardTitle className="font-bold">编辑个人资料</CardTitle>
                <Field label="姓名" placeholder="例如，张同学" value={draft.name} errorMessage={nameError}
                  onChangeText={(name) => { setDraft({ ...draft, name }); setNameError(''); }} editable={!busy} autoComplete="name" />
                <Field label="学校（选填）" placeholder="输入学校名称" value={draft.school}
                  onChangeText={(school) => setDraft({ ...draft, school })} editable={!busy} />
                <Field label="年级（选填）" placeholder="例如，高二" value={draft.grade}
                  onChangeText={(grade) => setDraft({ ...draft, grade })} editable={!busy} />
                {error ? <Text accessibilityRole="alert" className="rounded-lg bg-red-soft p-3 text-sm text-red-text">{error}</Text> : null}
                <View className="flex-row gap-2">
                  <Button className="min-h-10 flex-1 py-1.5" variant="outline" disabled={busy} onPress={() => setDraft(null)}><Text>取消</Text></Button>
                  <Button className="min-h-10 flex-1 py-1.5" disabled={busy} onPress={() => void save()}><Text>{busy ? '保存中…' : '保存'}</Text></Button>
                </View>
              </Card>
            )}
          </AccountScrollView>
        </SafeAreaView>
      </Modal>
    </AccountScreen>
  );
}
