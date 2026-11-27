import { Image } from 'expo-image';
import { router, type Href } from 'expo-router';
import { Bell, ChevronRight, CircleHelp, History, Pencil, Settings, User } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AccountScreen, ActionButton, Field, useAccountStyles } from '@/components/me/AccountUI';
import { StreakSparkCard } from '@/components/me/StreakSparkCard';
import { PressableScale } from '@/components/motion/PressableScale';
import { useToast } from '@/components/motion/ToastHost';
import { useAuth, type ProfileDetails } from '@/context/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';

const links: { label: string; Icon: typeof History; href: Href }[] = [
  { label: '浏览记录', Icon: History, href: '/history' },
  { label: '应用设置', Icon: Settings, href: '/settings' },
  { label: '通知管理', Icon: Bell, href: { pathname: '/settings', params: { section: 'notifications' } } },
  { label: '帮助与反馈', Icon: CircleHelp, href: '/feedback' },
];

export default function MeScreen() {
  const styles = useAccountStyles();
  const { colors } = useTheme();
  const { session, pending, profile, updateProfile, signOut } = useAuth();
  const { showToast } = useToast();
  const [draft, setDraft] = useState<ProfileDetails | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const user = session?.user;
  const displayName = profile?.name?.trim() || user?.name || '';
  const education = [profile?.school, profile?.grade].filter(Boolean).join(' · ');

  async function save() {
    if (!draft || working.current) return;
    if (!draft.name.trim()) {
      setError('请填写姓名');
      return;
    }
    working.current = true;
    setBusy(true);
    setError('');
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
      <View style={styles.card}>
        {pending && !user ? <ActivityIndicator accessibilityLabel="正在加载账号" color={colors.blueAccent} /> : (
          <View style={styles.row}>
            <View style={[layout.avatar, { backgroundColor: colors.blueSoft }]}>
              {user?.image
                ? <Image source={user.image} style={layout.avatarImage} contentFit="cover" />
                : <User size={25} color={colors.blueAccent} />}
            </View>
            <View style={layout.identity}>
              <Text style={styles.heading}>{user ? displayName || 'TransPaper 用户' : '访客'}</Text>
              {!!user && <Text style={styles.body}>{user.email}</Text>}
              {!!user && (
                <View style={styles.wrap}>
                  {!!education && <View style={styles.pill}><Text style={styles.body}>{education}</Text></View>}
                  <View style={[styles.pill, { backgroundColor: colors.blueSoft }]}>
                    <Text style={styles.actionText}>免费版</Text>
                  </View>
                </View>
              )}
            </View>
            {user && (
              <PressableScale accessibilityLabel="编辑个人资料" style={styles.iconButton} disabled={busy} onPress={() => {
                setDraft({ name: displayName, school: profile?.school ?? '', grade: profile?.grade ?? '' });
                setError('');
              }}>
                <Pencil size={19} color={colors.blueAccent} />
              </PressableScale>
            )}
          </View>
        )}
        {!pending && !user && <ActionButton label="登录或注册" onPress={() => router.push('/auth')} />}
      </View>
      <StreakSparkCard />
      <View style={styles.group}>
        {links.map(({ label, Icon, href }, index) => (
          <PressableScale style={[styles.listRow, index > 0 && styles.divider]} key={label} onPress={() => router.push(href)}>
            <Icon color={colors.blueAccent} size={20} />
            <Text style={[styles.label, { flex: 1 }]}>{label}</Text>
            <ChevronRight color={colors.textMuted} size={17} />
          </PressableScale>
        ))}
      </View>
      {!!user && <ActionButton label="退出登录" secondary disabled={busy} onPress={() => void logout()} />}
      <Modal visible={!!draft} transparent animationType="none" onRequestClose={() => { if (!busy) setDraft(null); }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[layout.modal, { backgroundColor: colors.overlay }]}>
          {draft && (
            <View accessibilityViewIsModal style={[styles.card, layout.form]}>
              <Text accessibilityRole="header" style={styles.heading}>编辑个人资料</Text>
              <Field label="姓名" value={draft.name} onChangeText={(name) => setDraft({ ...draft, name })} editable={!busy} />
              <Field label="学校" value={draft.school} onChangeText={(school) => setDraft({ ...draft, school })} editable={!busy} />
              <Field label="年级" value={draft.grade} onChangeText={(grade) => setDraft({ ...draft, grade })} editable={!busy} />
              {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
              <ActionButton label={busy ? '保存中…' : '保存'} disabled={busy} onPress={() => void save()} />
              <ActionButton label="取消" secondary disabled={busy} onPress={() => setDraft(null)} />
            </View>
          )}
        </ScrollView>
      </Modal>
    </AccountScreen>
  );
}

const layout = StyleSheet.create({
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { width: 56, height: 56 },
  identity: { flex: 1, gap: 5 },
  modal: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
  form: { width: '100%', maxWidth: 420 },
});
