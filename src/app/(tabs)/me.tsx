import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, type Href } from 'expo-router';
import { ChevronRight, Clock, Crown, Flame, GraduationCap, HelpCircle, Pencil, Settings, Shield, Star } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Linking, Modal, StyleSheet, View } from 'react-native';

import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppIcon } from '@/components/apple/AppIcon';
import { AccountScreen, AccountScrollView, Field, GroupedSection, NeutralIconBadge } from '@/components/me/AccountUI';
import { StreakSparkCard } from '@/components/me/StreakSparkCard';
import { PressableScale } from '@/components/motion/PressableScale';
import { useToast } from '@/components/motion/ToastHost';
import { Button } from '@/components/ui/Button';
import { Card, CardTitle } from '@/components/ui/Card';
import { DirectoryRow } from '@/components/ui/DirectoryRow';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Text';
import { useAuth, type ProfileDetails } from '@/context/AuthProvider';
import { BASE_URL } from '@/lib/config';
import { useTheme } from '@/theme/ThemeProvider';

const portrait = require('@/assets/brand3d/b04-avatar.jpg');
const portraitDark = require('@/assets/brand3d/b04-avatar-dark.jpg');
const profileEntrance = FadeIn.duration(140);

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
  const [mountNowMs] = useState(() => Date.now());
  const membershipDetail = !user
    ? '开通通票'
    : profile?.isPaidMember
      ? `${(profile.membershipTier || 'pro').toUpperCase()} · ${
          profile.membershipExpiresAt
            ? `剩 ${Math.max(1, Math.ceil((profile.membershipExpiresAt - mountNowMs) / 86_400_000))} 天`
            : '长期有效'
        }`
      : (profile?.credits ?? 0) > 0
        ? `剩余 ${profile?.credits} 点`
        : '免费版';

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
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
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
    <View style={[styles.avatarWrap, { borderColor: colors.border, backgroundColor: colors.surfaceSubtle }]}>
      <Image
        source={imageUrl && failedAvatar !== imageUrl ? imageUrl : (isDark ? portraitDark : portrait)}
        cachePolicy="memory-disk"
        transition={0}
        style={styles.avatar}
        contentFit="cover"
        onError={imageUrl ? () => setFailedAvatar(imageUrl) : undefined}
      />
    </View>
  );

  return (
    <AccountScreen title="我的" tab grouped>
      {pending && !user ? (
        <View
          accessible
          accessibilityLabel="正在加载账号"
          style={[styles.account, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Skeleton className="size-16 rounded-full" />
          <View className="flex-1 gap-2">
            <Skeleton className="h-4 w-28 rounded" />
            <Skeleton className="h-3 w-40 rounded" />
          </View>
        </View>
      ) : user ? (
        <View style={[styles.account, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {avatar}
          <View className="min-w-0 flex-1 gap-1">
            <View className="flex-row flex-wrap items-center gap-1.5">
              <Text className="text-[18px] leading-[23px] font-bold">{displayName || 'TransPaper 用户'}</Text>
              {profile?.isAdmin && (
                <View style={[styles.neutralPill, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
                  <Text style={[styles.neutralPillText, { color: colors.ink }]}>管理员</Text>
                </View>
              )}
            </View>
            <Text className="text-[13px] text-text-secondary" numberOfLines={2}>{user.email}</Text>
            {!!education && (
              <View style={[styles.neutralPill, styles.educationPill, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
                <AppIcon sf="graduationcap" fallback={GraduationCap} size={12} color={colors.textSecondary} />
                <Text style={[styles.neutralPillText, { color: colors.textSecondary }]} numberOfLines={1}>
                  {education}
                </Text>
              </View>
            )}
          </View>
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0 rounded-full"
            accessibilityLabel="编辑个人资料"
            disabled={busy}
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              setDraft({ name: displayName, school: profile?.school ?? '', grade: profile?.grade ?? '' });
              setNameError('');
              setError('');
            }}>
            <AppIcon sf="pencil" fallback={Pencil} size={17} color={colors.ink} />
          </Button>
        </View>
      ) : (
        <PressableScale
          style={[styles.account, { backgroundColor: colors.surface, borderColor: colors.border }]}
          accessibilityLabel="访客，登录账号"
          onPress={() => {
            void Haptics.selectionAsync().catch(() => {});
            router.push('/auth');
          }}>
          {avatar}
          <View className="min-w-0 flex-1 gap-1">
            <Text className="text-[18px] leading-[23px] font-bold">访客</Text>
            <View className="flex-row items-center gap-0.5">
              <Text className="text-[13px] font-medium text-ink">登录账号</Text>
              <AppIcon sf="chevron.right" fallback={ChevronRight} size={12} weight="semibold" color={colors.textSecondary} />
            </View>
          </View>
        </PressableScale>
      )}

      <GroupedSection>
        <DirectoryRow
          label="会员与点数"
          detail={membershipDetail}
          insetDivider
          icon={<NeutralIconBadge sf="crown" fallback={Crown} />}
          onPress={() => router.push('/pricing' as Href)}
        />
        <StreakSparkCard
          insetDivider
          icon={<NeutralIconBadge sf="flame.fill" fallback={Flame} iconColor={colors.orange} />}
        />
        <DirectoryRow
          label="错题与收藏"
          insetDivider
          icon={<NeutralIconBadge sf="star" fallback={Star} />}
          onPress={() => router.push('/mistakes' as Href)}
        />
        <DirectoryRow
          label="浏览记录"
          isLast
          insetDivider
          icon={<NeutralIconBadge sf="clock" fallback={Clock} />}
          onPress={() => router.push('/history')}
        />
      </GroupedSection>

      <GroupedSection>
        <DirectoryRow
          label="设置"
          insetDivider
          icon={<NeutralIconBadge sf="gearshape" fallback={Settings} />}
          onPress={() => router.push('/settings')}
        />
        <DirectoryRow
          label="帮助与反馈"
          isLast={!profile?.isAdmin}
          insetDivider
          icon={<NeutralIconBadge sf="questionmark.circle" fallback={HelpCircle} />}
          onPress={() => router.push('/feedback')}
        />
        {profile?.isAdmin && (
          <DirectoryRow
            label="管理后台"
            isLast
            insetDivider
            icon={<NeutralIconBadge sf="shield.lefthalf.filled" fallback={Shield} />}
            onPress={() => void Linking.openURL(`${BASE_URL}/admin`)}
          />
        )}
      </GroupedSection>

      {user && (
        <GroupedSection>
          <DirectoryRow label="退出登录" destructive isLast disclosure={null} disabled={busy} onPress={() => void logout()} />
        </GroupedSection>
      )}

      <Modal visible={!!draft} transparent animationType="none" onRequestClose={() => { if (!busy) setDraft(null); }}>
        <Animated.View style={{ flex: 1, backgroundColor: colors.overlay }} entering={reducedMotion ? undefined : profileEntrance}>
          <SafeAreaView style={{ flex: 1 }}>
            <AccountScrollView contentContainerClassName="grow items-center justify-center p-4">
              {draft && (
                <Card accessibilityViewIsModal className="w-full max-w-[420px] rounded-[28px] p-5">
                  <CardTitle className="font-bold">编辑个人资料</CardTitle>
                  <Field
                    label="姓名"
                    placeholder="例如，张同学"
                    value={draft.name}
                    errorMessage={nameError}
                    onChangeText={(name) => { setDraft({ ...draft, name }); setNameError(''); }}
                    editable={!busy}
                    autoComplete="name"
                  />
                  <Field
                    label="学校（选填）"
                    placeholder="输入学校名称"
                    value={draft.school}
                    onChangeText={(school) => setDraft({ ...draft, school })}
                    editable={!busy}
                  />
                  <Field
                    label="年级（选填）"
                    placeholder="例如，高二"
                    value={draft.grade}
                    onChangeText={(grade) => setDraft({ ...draft, grade })}
                    editable={!busy}
                  />
                  {error ? <Text accessibilityRole="alert" className="rounded-lg bg-red-soft p-3 text-sm text-red-text">{error}</Text> : null}
                  <View className="flex-row gap-2.5 pt-1">
                    <Button className="min-h-[44px] flex-1 rounded-full py-1.5" variant="outline" disabled={busy} onPress={() => setDraft(null)}>
                      <Text>取消</Text>
                    </Button>
                    <Button className="min-h-[44px] flex-1 rounded-full py-1.5" disabled={busy} onPress={() => void save()}>
                      <Text>{busy ? '保存中…' : '保存'}</Text>
                    </Button>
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 20,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  avatarWrap: { width: 60, height: 60, borderRadius: 30, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  avatar: { width: '100%', height: '100%' },
  neutralPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
  },
  educationPill: {
    maxWidth: '100%',
    marginTop: 2,
  },
  neutralPillText: {
    fontSize: 11.5,
    fontWeight: '600',
    flexShrink: 1,
  },
});
