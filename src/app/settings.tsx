import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useContext, useRef, useState } from 'react';
import { AppState, Linking, Platform, Switch, Text, View } from 'react-native';

import { AccountScreen, ActionButton, useAccountStyles } from '@/components/me/AccountUI';
import { PressableScale } from '@/components/motion/PressableScale';
import { SegmentedControl } from '@/components/motion/SegmentedControl';
import { useToast } from '@/components/motion/ToastHost';
import { useActiveGeneration } from '@/context/ActiveGenerationContext';
import { OtaCheckContext } from '@/hooks/useOtaUpdate';
import {
  defaultNotificationPrefs, getNotificationPermissionStatus, loadNotificationPrefs, requestNotificationPermission,
  saveNotificationPrefs, sendTestNotification, syncDailyStreakReminder, type NotificationPrefs,
} from '@/lib/notifications';
import { clearPaperCache, languagePreferenceKey, type PaperLanguage } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';

const appearances = [
  { key: 'light', label: '日间' }, { key: 'dark', label: '夜间' }, { key: 'system', label: '跟随系统' },
] as const;
const languages = [{ key: 'bi', label: '双语' }, { key: 'en', label: 'EN' }, { key: 'zh', label: '中' }] as const;
const times = [{ hour: 8, minute: 0 }, { hour: 12, minute: 0 }, { hour: 20, minute: 0 }, { hour: 21, minute: 30 }, { hour: 22, minute: 0 }];
type Permission = Awaited<ReturnType<typeof getNotificationPermissionStatus>>;

function SettingSwitch({ label, value, onChange, disabled }: {
  label: string; value: boolean; onChange: (next: boolean) => void; disabled?: boolean;
}) {
  const styles = useAccountStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.row}>
      <Text style={[styles.label, { flex: 1 }]}>{label}</Text>
      <Switch accessibilityLabel={label} disabled={disabled} value={value} onValueChange={onChange}
        trackColor={{ false: colors.border, true: colors.blueAccent }} />
    </View>
  );
}

export default function SettingsScreen() {
  const { section } = useLocalSearchParams<{ section?: string }>();
  const styles = useAccountStyles();
  const { mode, setMode } = useTheme();
  const { showToast } = useToast();
  const updates = useContext(OtaCheckContext);
  const { generating, restoring } = useActiveGeneration();
  const [prefs, setPrefs] = useState(defaultNotificationPrefs);
  const [permission, setPermission] = useState<Permission>();
  const [language, setLanguage] = useState<PaperLanguage>('bi');
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [clearing, setClearing] = useState(false);
  const savingRef = useRef(false);
  const lastPermission = useRef<Permission | undefined>(undefined);

  useFocusEffect(useCallback(() => {
    let active = true;

    async function refreshPermission() {
      try {
        const next = await getNotificationPermissionStatus();
        if (!active || savingRef.current) return;
        setPermission(next);
        if (lastPermission.current !== next) {
          const stored = await loadNotificationPrefs();
          if (!active || savingRef.current) return;
          await syncDailyStreakReminder(stored);
          lastPermission.current = next;
        }
      } catch {
        if (active) setPermission(undefined);
      }
    }

    void Promise.all([loadNotificationPrefs(), AsyncStorage.getItem(languagePreferenceKey)]).then(([stored, preferred]) => {
      if (!active) return;
      setPrefs(stored);
      if (preferred === 'bi' || preferred === 'en' || preferred === 'zh') setLanguage(preferred);
      setLoaded(true);
    }).catch(() => { if (active) showToast('无法读取应用设置', 'error'); });
    void refreshPermission();
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshPermission();
    });
    return () => { active = false; listener.remove(); };
  }, [showToast]));

  async function updatePrefs(changes: Partial<NotificationPrefs>) {
    if (!loaded || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    const next = { ...prefs, ...changes };
    try {
      if (changes.enabled) {
        const status = await requestNotificationPermission();
        setPermission(status);
        lastPermission.current = status;
        if (status !== 'granted') showToast('请在系统设置中允许 TransPaper 发送通知');
      }
      await saveNotificationPrefs(next);
      setPrefs(next);
      await syncDailyStreakReminder(next);
    } catch {
      showToast('无法更新通知设置，请重试', 'error');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function checkUpdate() {
    if (!updates || checking) return;
    setChecking(true);
    try {
      if (!await updates.checkForUpdate()) showToast('当前已是最新版本', 'success');
      else if (generating || restoring) showToast('发现新版本，试卷生成结束后会提示更新。');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '检查更新失败，请重试', 'error');
    } finally {
      setChecking(false);
    }
  }

  async function clearCache() {
    if (clearing) return;
    setClearing(true);
    try {
      await clearPaperCache();
      showToast('离线试卷缓存已清理', 'success');
    } catch {
      showToast('清理离线缓存失败', 'error');
    } finally {
      setClearing(false);
    }
  }

  const disabled = !loaded || saving || permission === 'unavailable';
  const notificationSettings = (
    <View style={styles.card}>
      <Text style={styles.heading}>通知</Text>
      <SettingSwitch label="允许通知" value={prefs.enabled} disabled={disabled} onChange={(enabled) => void updatePrefs({ enabled })} />
      {(Platform.OS === 'android' || Platform.OS === 'ios') && (
        <View style={[styles.row, { flexWrap: 'wrap' }]}>
          <Text style={[styles.body, { flex: 1 }]}>
            系统通知权限 · {permission === 'granted' ? '已开启' : permission === 'denied' ? '已拒绝' : permission === 'undetermined' ? '尚未请求' : '未获取'}
          </Text>
          {permission === 'denied' && (
            <ActionButton label="去系统开启" secondary onPress={() => void Linking.openSettings().catch(() => showToast('无法打开系统设置', 'error'))} />
          )}
        </View>
      )}
      <SettingSwitch label="每日续火花提醒" value={prefs.dailyReminderEnabled} disabled={disabled || !prefs.enabled}
        onChange={(dailyReminderEnabled) => void updatePrefs({ dailyReminderEnabled })} />
      {prefs.dailyReminderEnabled && (
        <View accessibilityRole="radiogroup" accessibilityLabel="提醒时间" style={styles.wrap}>
          {times.map(({ hour, minute }) => {
            const label = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
            const selected = prefs.reminderHour === hour && prefs.reminderMinute === minute;
            return (
              <PressableScale key={label} disabled={disabled || !prefs.enabled} accessibilityRole="radio" accessibilityState={{ checked: selected }}
                style={[styles.pill, selected && styles.pillActive]} onPress={() => void updatePrefs({ reminderHour: hour, reminderMinute: minute })}>
                <Text style={selected ? styles.actionText : styles.body}>{label}</Text>
              </PressableScale>
            );
          })}
        </View>
      )}
      <SettingSwitch label="试卷生成完成提醒" value={prefs.paperReadyEnabled} disabled={disabled || !prefs.enabled}
        onChange={(paperReadyEnabled) => void updatePrefs({ paperReadyEnabled })} />
      <ActionButton label="发送测试通知" secondary disabled={disabled || !prefs.enabled || permission !== 'granted'}
        onPress={() => void sendTestNotification().catch(() => showToast('发送测试通知失败', 'error'))} />
    </View>
  );
  const appearanceSettings = (
    <View style={styles.card}>
      <Text style={styles.heading}>外观</Text>
      <SegmentedControl options={appearances} value={mode}
        onChange={(next) => void setMode(next).catch(() => showToast('无法保存外观偏好', 'error'))} />
    </View>
  );

  return (
    <AccountScreen title={section === 'notifications' ? '通知管理' : '应用设置'}>
      {section === 'notifications' ? <>{notificationSettings}{appearanceSettings}</> : <>{appearanceSettings}{notificationSettings}</>}
      <View style={styles.card}>
        <Text style={styles.heading}>通用</Text>
        <Text style={styles.label}>默认题目语言</Text>
        <SegmentedControl options={languages} value={language} onChange={(next) => {
          if (!loaded) return;
          setLanguage(next);
          void AsyncStorage.setItem(languagePreferenceKey, next).catch(() => showToast('无法保存语言偏好', 'error'));
        }} />
        <ActionButton label={clearing ? '清理中…' : '清理离线缓存'} secondary disabled={clearing} onPress={() => void clearCache()} />
        <ActionButton label={checking ? '检查中…' : '检查更新'} secondary disabled={checking} onPress={() => void checkUpdate()} />
        {updates?.apkRelease && (
          <ActionButton label={`下载 v${updates.apkRelease.latestVersion} 安装包`} secondary onPress={updates.reopenApk} />
        )}
        <Text style={styles.body}>v1.2.0</Text>
      </View>
    </AccountScreen>
  );
}
