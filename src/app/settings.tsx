import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import {
  Bell, ChevronRight, Download, FileText, Flame, Globe, RefreshCw, Send, SlidersHorizontal, Sun, Trash2,
  type LucideIcon,
} from 'lucide-react-native';
import { useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Alert, AppState, Linking, Platform, StyleSheet, Switch, View } from 'react-native';

import { AccountScreen } from '@/components/me/AccountUI';
import { PressableScale } from '@/components/motion/PressableScale';
import { SegmentedControl } from '@/components/motion/SegmentedControl';
import { useToast } from '@/components/motion/ToastHost';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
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
const languages = [{ key: 'bi', label: '双语' }, { key: 'en', label: 'EN' }, { key: 'zh', label: '中' }] as const;
const times = [{ hour: 8, minute: 0 }, { hour: 12, minute: 0 }, { hour: 20, minute: 0 }, { hour: 21, minute: 30 }, { hour: 22, minute: 0 }];
type Permission = Awaited<ReturnType<typeof getNotificationPermissionStatus>>;
const permissionLabels: Record<Permission, string> = {
  granted: '已允许', denied: '已拒绝', undetermined: '尚未请求', unavailable: '不可用',
};

function SettingsGroup({ icon: Icon, title, right, children }: {
  icon: LucideIcon; title: string; right?: ReactNode; children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View className="gap-2.5">
      <View className="flex-row items-center justify-between gap-2 px-1">
        <View className="flex-row items-center gap-2">
          <Icon size={18} color={colors.ink} />
          <Text accessibilityRole="header" className="text-[15.5px] font-semibold">{title}</Text>
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

function SettingIconTile({ icon: Icon, color }: { icon: LucideIcon; color?: string }) {
  const { colors } = useTheme();
  return (
    <View className="size-9 items-center justify-center rounded-xl bg-surface-subtle">
      <Icon size={17} color={color ?? colors.ink} />
    </View>
  );
}

function SettingSwitch({ icon, label, value, onChange, disabled }: {
  icon: LucideIcon; label: string; value: boolean; onChange: (next: boolean) => void; disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View className="min-h-[52px] flex-row items-center gap-3 py-1">
      <SettingIconTile icon={icon} color={disabled ? colors.textMuted : colors.ink} />
      <Text className={disabled ? 'flex-1 text-[14.5px] font-medium text-text-muted' : 'flex-1 text-[14.5px] font-medium'}>{label}</Text>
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
      if (changes.enabled && status !== 'granted') {
        next.enabled = false;
        if (status === 'denied') showToast('请在系统设置中允许通知权限', 'error');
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

  function confirmClearCache() {
    if (clearing) return;
    if (Platform.OS === 'web') {
      if (window.confirm('仅清理已缓存的试卷文件，不会删除答题进度、错题和成绩。')) void clearCache();
      return;
    }
    Alert.alert('清理离线缓存', '仅清理已缓存的试卷文件，不会删除答题进度、错题和成绩。', [
      { text: '取消', style: 'cancel' },
      { text: '清理', style: 'destructive', onPress: () => void clearCache() },
    ]);
  }

  const disabled = !loaded || saving || permission === 'unavailable';
  const notificationsActive = loaded && prefs.enabled && permission === 'granted';
  const remindersDisabled = disabled || !notificationsActive;
  const dailyReminderActive = notificationsActive && prefs.dailyReminderEnabled;
  const permissionBadge = permission && permission !== 'unavailable' ? (
    <Badge variant={permission === 'granted' ? 'green' : permission === 'denied' ? 'red' : 'outline'}>
      <Text>{permissionLabels[permission]}</Text>
    </Badge>
  ) : undefined;

  const notificationSettings = (
    <SettingsGroup icon={Bell} title="通知" right={permissionBadge}>
      <Card className="gap-1 p-4">
        {permission === 'unavailable' ? (
          <Text className="py-1 text-sm text-text-secondary">移动端 App 支持系统通知与每日提醒。</Text>
        ) : (
          <>
            {permission === 'denied' && (
              <View className="mb-1.5 gap-2 rounded-2xl bg-surface-subtle p-3">
                <Text className="text-sm text-text-secondary">系统权限关闭，提醒已暂停</Text>
                <Button variant="outline" className="min-h-10 rounded-full py-1.5"
                  onPress={() => void Linking.openSettings().catch(() => showToast('无法打开系统设置', 'error'))}>
                  <Text>打开系统设置</Text>
                </Button>
              </View>
            )}
            <SettingSwitch icon={Bell} label="允许通知" value={prefs.enabled} disabled={disabled}
              onChange={(enabled) => void updatePrefs({ enabled })} />
            <Separator />
            <SettingSwitch icon={Flame} label="每日续火花提醒" value={dailyReminderActive} disabled={remindersDisabled}
              onChange={(dailyReminderEnabled) => void updatePrefs({ dailyReminderEnabled })} />
            {dailyReminderActive && (
              <View accessibilityRole="radiogroup" accessibilityLabel="提醒时间" className="flex-row gap-1.5 pt-0.5 pb-2.5">
                {times.map(({ hour, minute }) => {
                  const label = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
                  const selected = prefs.reminderHour === hour && prefs.reminderMinute === minute;
                  return (
                    <PressableScale
                      key={label}
                      disabled={remindersDisabled}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected, disabled: remindersDisabled }}
                      accessibilityLabel={label}
                      style={[
                        styles.timePill,
                        {
                          backgroundColor: selected ? colors.blueSoft : colors.surfaceSubtle,
                          borderColor: selected ? colors.blueBorder : 'transparent',
                        },
                      ]}
                      onPress={() => void updatePrefs({ reminderHour: hour, reminderMinute: minute })}>
                      <Text
                        className="text-[12px] font-medium tabular-nums"
                        style={{ color: selected ? colors.blueText : colors.textSecondary }}>
                        {label}
                      </Text>
                    </PressableScale>
                  );
                })}
              </View>
            )}
            <Separator />
            <SettingSwitch icon={FileText} label="试卷生成完成提醒" value={notificationsActive && prefs.paperReadyEnabled}
              disabled={remindersDisabled} onChange={(paperReadyEnabled) => void updatePrefs({ paperReadyEnabled })} />
            <Button variant="secondary" className="mt-2 min-h-11 rounded-full" disabled={remindersDisabled}
              onPress={() => void sendTestNotification().catch(() => showToast('发送测试通知失败', 'error'))}>
              <Send size={15} color={remindersDisabled ? colors.textMuted : colors.blueText} />
              <Text className={remindersDisabled ? 'font-semibold text-text-muted' : 'font-semibold text-blue-text'}>发送测试通知</Text>
            </Button>
          </>
        )}
      </Card>
    </SettingsGroup>
  );

  const appearanceSettings = (
    <SettingsGroup icon={Sun} title="外观">
      <Card className="p-2.5">
        <SegmentedControl options={appearances} value={mode}
          onChange={(next) => void setMode(next).catch(() => showToast('无法保存外观偏好', 'error'))} />
      </Card>
    </SettingsGroup>
  );

  return (
    <AccountScreen title={section === 'notifications' ? '通知管理' : '应用设置'}>
      {section === 'notifications' ? <>{notificationSettings}{appearanceSettings}</> : <>{appearanceSettings}{notificationSettings}</>}
      <SettingsGroup icon={SlidersHorizontal} title="通用">
        <Card className="gap-1 p-4">
          <View className="min-h-[52px] flex-row items-center gap-3 py-1">
            <SettingIconTile icon={Globe} />
            <Text className="min-w-0 flex-1 text-[14.5px] font-medium" numberOfLines={1}>默认题目语言</Text>
            <View style={styles.languageSegmented}>
              <SegmentedControl compact options={languages} value={language} onChange={(next) => {
                if (!loaded) return;
                setLanguage(next);
                void AsyncStorage.setItem(languagePreferenceKey, next).catch(() => showToast('无法保存语言偏好', 'error'));
              }} />
            </View>
          </View>
          <Separator />
          <Button variant="ghost" className="min-h-[52px] justify-start gap-3 px-0 py-1" disabled={clearing} onPress={confirmClearCache}>
            <SettingIconTile icon={Trash2} color={colors.textSecondary} />
            <Text className="flex-1 text-[14.5px] font-medium">{clearing ? '清理中…' : '清理离线缓存'}</Text>
            <ChevronRight size={16} color={colors.textMuted} />
          </Button>
          <Separator />
          <Button variant="ghost" className="min-h-[52px] justify-start gap-3 px-0 py-1" disabled={!updates || checking} onPress={() => void checkUpdate()}>
            <SettingIconTile icon={RefreshCw} color={colors.blueAccent} />
            <Text className="flex-1 text-[14.5px] font-medium">{checking ? '检查中…' : '检查更新'}</Text>
            <Badge variant="outline" className="self-center"><Text>v{version}</Text></Badge>
          </Button>
          {updates?.apkRelease && (
            <>
              <Separator />
              <Button variant="ghost" className="min-h-[52px] justify-start gap-3 px-0 py-1" onPress={updates.reopenApk}>
                <SettingIconTile icon={Download} color={colors.blueAccent} />
                <Text className="flex-1 text-[14.5px] font-medium">下载 v{updates.apkRelease.latestVersion} 安装包</Text>
                <ChevronRight size={16} color={colors.textMuted} />
              </Button>
            </>
          )}
        </Card>
      </SettingsGroup>
    </AccountScreen>
  );
}

const styles = StyleSheet.create({
  timePill: {
    flex: 1, minHeight: 36, alignItems: 'center', justifyContent: 'center',
    borderRadius: 999, borderWidth: StyleSheet.hairlineWidth,
  },
  languageSegmented: { width: 152 },
});
