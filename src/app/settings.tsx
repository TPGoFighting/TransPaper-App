import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ChevronRight, Download, RefreshCw, Trash2 } from 'lucide-react-native';
import { useCallback, useContext, useRef, useState } from 'react';
import { AppState, Linking, Platform, Switch, View } from 'react-native';

import { AccountScreen, AccountSection, ActionButton } from '@/components/me/AccountUI';
import { SegmentedControl } from '@/components/motion/SegmentedControl';
import { useToast } from '@/components/motion/ToastHost';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Separator } from '@/components/ui/Separator';
import { Text } from '@/components/ui/Text';
import { useActiveGeneration } from '@/context/ActiveGenerationContext';
import { OtaCheckContext } from '@/hooks/useOtaUpdate';
import {
  defaultNotificationPrefs, getNotificationPermissionStatus, loadNotificationPrefs, requestNotificationPermission,
  saveNotificationPrefs, sendTestNotification, syncDailyStreakReminder, type NotificationPrefs,
} from '@/lib/notifications';
import { clearPaperCache, languagePreferenceKey, type PaperLanguage } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';

const version = Constants.expoConfig?.version ?? '1.3.0';
const appearances = [
  { key: 'light', label: '日间' }, { key: 'dark', label: '夜间' }, { key: 'system', label: '跟随系统' },
] as const;
const languages = [{ key: 'bi', label: '双语' }, { key: 'en', label: '英文' }, { key: 'zh', label: '中文' }] as const;
const times = [{ hour: 8, minute: 0 }, { hour: 12, minute: 0 }, { hour: 20, minute: 0 }, { hour: 21, minute: 30 }, { hour: 22, minute: 0 }];
type Permission = Awaited<ReturnType<typeof getNotificationPermissionStatus>>;
const permissionLabels: Record<Permission, string> = {
  granted: '已允许', denied: '已拒绝', undetermined: '尚未请求', unavailable: '不可用',
};

function SettingSwitch({ label, value, onChange, disabled }: {
  label: string; value: boolean; onChange: (next: boolean) => void; disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View className="min-h-11 flex-row items-center gap-2">
      <Text className={disabled ? 'flex-1 text-sm font-semibold text-text-muted' : 'flex-1 text-sm font-semibold'}>{label}</Text>
      <Switch accessibilityLabel={label} disabled={disabled} value={value} onValueChange={onChange}
        trackColor={{ false: colors.border, true: colors.blueAccent }} />
    </View>
  );
}

export default function SettingsScreen() {
  const { section } = useLocalSearchParams<{ section?: string }>();
  const { colors, mode, setMode } = useTheme();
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
          try {
            await syncDailyStreakReminder(stored);
            lastPermission.current = next;
          } catch {
            if (active) showToast('无法同步每日提醒，请重试', 'error');
          }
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
    let status = permission;
    try {
      if (changes.enabled && permission !== 'granted') {
        status = await requestNotificationPermission();
        setPermission(status);
      }
      await saveNotificationPrefs(next);
      setPrefs(next);
      await syncDailyStreakReminder(next);
      lastPermission.current = status;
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
  const notificationsActive = loaded && prefs.enabled && permission === 'granted';
  const remindersDisabled = disabled || !notificationsActive;
  const dailyReminderActive = notificationsActive && prefs.dailyReminderEnabled;
  const notificationSettings = (
    <AccountSection title="通知">
      {permission === 'unavailable' ? (
        <Text className="text-sm text-text-secondary">移动端 App 支持系统通知与每日提醒。</Text>
      ) : (
        <>
          {(Platform.OS === 'android' || Platform.OS === 'ios') && (
            <View className="gap-2 rounded-xl bg-surface-subtle px-3 py-2">
              <View className="flex-row flex-wrap items-center justify-between gap-2">
                <Text className="text-sm text-text-secondary">系统通知权限</Text>
                <Badge className="self-center" variant={permission === 'granted' ? 'green' : permission === 'denied' ? 'red' : 'outline'}>
                  <Text>{permission ? permissionLabels[permission] : '未获取'}</Text>
                </Badge>
              </View>
              {permission === 'denied' && (
                <>
                  <Text className="text-sm text-text-secondary">系统权限关闭，提醒已暂停</Text>
                  <Button variant="outline" className="min-h-10 py-1.5" onPress={() => void Linking.openSettings().catch(() => showToast('无法打开系统设置', 'error'))}>
                    <Text>打开系统设置</Text>
                  </Button>
                </>
              )}
            </View>
          )}
          <View>
            <SettingSwitch label="允许通知" value={prefs.enabled} disabled={disabled} onChange={(enabled) => void updatePrefs({ enabled })} />
            <Separator />
            <SettingSwitch label="每日续火花提醒" value={dailyReminderActive} disabled={remindersDisabled}
              onChange={(dailyReminderEnabled) => void updatePrefs({ dailyReminderEnabled })} />
            {dailyReminderActive && (
              <View accessibilityRole="radiogroup" accessibilityLabel="提醒时间" className="flex-row flex-wrap gap-1.5 pb-3">
                {times.map(({ hour, minute }) => {
                  const label = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
                  const selected = prefs.reminderHour === hour && prefs.reminderMinute === minute;
                  return (
                    <Button key={label} variant={selected ? 'secondary' : 'outline'} size="xs" className="min-h-10 rounded-full py-1"
                      disabled={remindersDisabled} accessibilityRole="radio" accessibilityState={{ checked: selected }}
                      onPress={() => void updatePrefs({ reminderHour: hour, reminderMinute: minute })}>
                      <Text className="tabular-nums">{label}</Text>
                    </Button>
                  );
                })}
              </View>
            )}
            <Separator />
            <SettingSwitch label="试卷生成完成提醒" value={notificationsActive && prefs.paperReadyEnabled} disabled={remindersDisabled}
              onChange={(paperReadyEnabled) => void updatePrefs({ paperReadyEnabled })} />
          </View>
          <ActionButton label="发送测试通知" secondary disabled={remindersDisabled}
            onPress={() => void sendTestNotification().catch(() => showToast('发送测试通知失败', 'error'))} />
        </>
      )}
    </AccountSection>
  );

  const appearanceSettings = (
    <AccountSection title="外观">
      <SegmentedControl options={appearances} value={mode}
        onChange={(next) => void setMode(next).catch(() => showToast('无法保存外观偏好', 'error'))} />
    </AccountSection>
  );

  return (
    <AccountScreen title={section === 'notifications' ? '通知管理' : '应用设置'}>
      {section === 'notifications' ? <>{notificationSettings}{appearanceSettings}</> : <>{appearanceSettings}{notificationSettings}</>}
      <AccountSection title="通用">
        <View className="gap-2">
          <Text className="text-xs font-medium text-text-secondary">默认题目语言</Text>
          <SegmentedControl options={languages} value={language} onChange={(next) => {
            if (!loaded) return;
            setLanguage(next);
            void AsyncStorage.setItem(languagePreferenceKey, next).catch(() => showToast('无法保存语言偏好', 'error'));
          }} />
        </View>
        <View>
          <Separator />
          <Button variant="ghost" className="min-h-10 justify-start px-0 py-1.5" disabled={clearing} onPress={() => void clearCache()}>
            <Trash2 size={18} color={colors.textSecondary} />
            <Text className="flex-1 text-sm">{clearing ? '清理中…' : '清理离线缓存'}</Text>
            <ChevronRight size={16} color={colors.textMuted} />
          </Button>
          <Separator />
          <Button variant="ghost" className="min-h-10 justify-start px-0 py-1.5" disabled={!updates || checking} onPress={() => void checkUpdate()}>
            <RefreshCw size={18} color={colors.blueAccent} />
            <Text className="flex-1 text-sm">{checking ? '检查中…' : '检查更新'}</Text>
            <Badge variant="outline" className="self-center"><Text>v{version}</Text></Badge>
          </Button>
          {updates?.apkRelease && (
            <>
              <Separator />
              <Button variant="ghost" className="min-h-10 justify-start px-0 py-1.5" onPress={updates.reopenApk}>
                <Download size={18} color={colors.blueAccent} />
                <Text className="flex-1 text-sm">下载 v{updates.apkRelease.latestVersion} 安装包</Text>
                <ChevronRight size={16} color={colors.textMuted} />
              </Button>
            </>
          )}
        </View>
      </AccountSection>
    </AccountScreen>
  );
}
