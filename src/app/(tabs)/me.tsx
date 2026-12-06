import { Image } from 'expo-image';
import { router, type Href } from 'expo-router';
import { ChevronRight, GraduationCap, Pencil } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Linking, Modal, StyleSheet, View } from 'react-native';

import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AccountScreen, AccountScrollView, Field } from '@/components/me/AccountUI';
import { StreakSparkCard } from '@/components/me/StreakSparkCard';
import { PressableScale } from '@/components/motion/PressableScale';
import { useToast } from '@/components/motion/ToastHost';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardTitle } from '@/components/ui/Card';
import { DirectoryRow } from '@/components/ui/DirectoryRow';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Text';
import { useAuth, type ProfileDetails } from '@/context/AuthProvider';
import { BASE_URL } from '@/lib/config';
import { useTheme } from '@/theme/ThemeProvider';

const menu: { label: string; href: Href }[] = [
  { label: '错题与收藏', href: '/mistakes' as Href },
  { label: '浏览记录', href: '/history' },
  { label: '设置', href: '/settings' },
  { label: '帮助与反馈', href: '/feedback' },
];
const portrait = require('@/assets/brand3d/b04-avatar.jpg');
const portraitDark = require('@/assets/brand3d/b04-avatar-dark.jpg');
const profileEntrance = FadeIn.duration(180);

export default function MeScreen() {
  const { colors, isDark } = useTheme();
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

  const imageUrl = user?.image;
  const avatar = (
    <Image source={imageUrl && failedAvatar !== imageUrl ? imageUrl : (isDark ? portraitDark : portrait)}
      style={[styles.avatar, { borderColor: colors.glassBorder }]} contentFit="cover"
      onError={imageUrl ? () => setFailedAvatar(imageUrl) : undefined} />
  );

  return (
    <AccountScreen title="我的" tab>
      {pending && !user ? (
        <View accessible accessibilityLabel="正在加载账号"
          style={[styles.account, { backgroundColor: colors.surfaceSubtle, borderColor: colors.glassBorder }]}>
          <Skeleton className="size-[62px] rounded-full" />
          <View className="flex-1 gap-2">
            <Skeleton className="h-4 w-28 rounded" />
            <Skeleton className="h-3 w-40 rounded" />
          </View>
        </View>
      ) : user ? (
        <View style={[styles.account, { backgroundColor: colors.surfaceSubtle, borderColor: colors.heroGlassBorder }]}>
          {avatar}
          <View className="min-w-0 flex-1 gap-1">
            <View className="flex-row flex-wrap items-center gap-1.5">
              <Text className="text-base leading-[21px] font-semibold">{displayName || 'TransPaper 用户'}</Text>
              {profile?.isAdmin && (
                <Badge variant="blue" className="rounded-full">
                  <Text>管理员</Text>
                </Badge>
              )}
            </View>
            <Text className="text-xs text-text-secondary" numberOfLines={2}>{user.email}</Text>
            {!!education && (
              <Badge variant="blue" className="max-w-full self-start rounded-full">
                <GraduationCap size={14} color={colors.blueText} />
                <Text className="shrink">{education}</Text>
              </Badge>
            )}
          </View>
          <Button variant="ghost" size="icon" className="shrink-0 rounded-full" accessibilityLabel="编辑个人资料"
            disabled={busy} onPress={() => {
              setDraft({ name: displayName, school: profile?.school ?? '', grade: profile?.grade ?? '' });
              setNameError('');
              setError('');
            }}>
            <Pencil size={17} color={colors.ink} />
          </Button>
        </View>
      ) : (
        <PressableScale style={[styles.account, { backgroundColor: colors.surfaceSubtle, borderColor: colors.heroGlassBorder }]}
          accessibilityLabel="访客，登录账号" onPress={() => router.push('/auth')}>
          {avatar}
          <View className="min-w-0 flex-1 gap-1">
            <Text className="text-base leading-[21px] font-semibold">访客</Text>
            <View className="flex-row items-center gap-0.5">
              <Text className="text-xs text-blue-text">登录账号</Text>
              <ChevronRight size={12} color={colors.blueText} />
            </View>
          </View>
        </PressableScale>
      )}
      <View>
        <StreakSparkCard />
        {menu.map(({ label, href }) => <DirectoryRow key={label} label={label} onPress={() => router.push(href)} />)}
        {profile?.isAdmin && (
          <DirectoryRow label="管理后台" onPress={() => void Linking.openURL(`${BASE_URL}/admin`)} />
        )}
        {user && <DirectoryRow label="退出登录" disabled={busy} onPress={() => void logout()} />}
      </View>
      <Modal visible={!!draft} transparent animationType="none" onRequestClose={() => { if (!busy) setDraft(null); }}>
        <Animated.View style={{ flex: 1, backgroundColor: colors.overlay }} entering={reducedMotion ? undefined : profileEntrance}>
          <SafeAreaView style={{ flex: 1 }}>
            <AccountScrollView contentContainerClassName="grow items-center justify-center p-4">
              {draft && (
                <Card accessibilityViewIsModal className="w-full max-w-[420px] rounded-3xl p-4 shadow-sm">
                  <CardTitle className="font-bold">编辑个人资料</CardTitle>
                  <Field label="姓名" placeholder="例如，张同学" value={draft.name} errorMessage={nameError}
                    onChangeText={(name) => { setDraft({ ...draft, name }); setNameError(''); }} editable={!busy} autoComplete="name" />
                  <Field label="学校（选填）" placeholder="输入学校名称" value={draft.school}
                    onChangeText={(school) => setDraft({ ...draft, school })} editable={!busy} />
                  <Field label="年级（选填）" placeholder="例如，高二" value={draft.grade}
                    onChangeText={(grade) => setDraft({ ...draft, grade })} editable={!busy} />
                  {error ? <Text accessibilityRole="alert" className="rounded-lg bg-red-soft p-3 text-sm text-red-text">{error}</Text> : null}
                  <View className="flex-row gap-2">
                    <Button className="min-h-10 flex-1 rounded-full py-1.5" variant="outline" disabled={busy} onPress={() => setDraft(null)}><Text>取消</Text></Button>
                    <Button className="min-h-10 flex-1 rounded-full py-1.5" disabled={busy} onPress={() => void save()}><Text>{busy ? '保存中…' : '保存'}</Text></Button>
                  </View>
                </Card>
              )}
            </AccountScrollView>
          </SafeAreaView>
        </Animated.View>
      </Modal>
    </AccountScreen>
  );
}

const styles = StyleSheet.create({
  account: {
    flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden',
  },
  avatar: { width: 62, height: 62, borderRadius: 31, borderWidth: StyleSheet.hairlineWidth },
});
