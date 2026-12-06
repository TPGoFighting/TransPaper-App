import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import {
  Bell, ChevronRight, Download, FileText, Flame, Globe, RefreshCw, Send, SlidersHorizontal, Sun, Trash2, Type,
  type LucideIcon,
} from 'lucide-react-native';
import { useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Alert, AppState, Linking, Platform, StyleSheet, Switch, Text as NativeText, View } from 'react-native';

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
import {
  clampFontScale, DEFAULT_FONT_SCALE, FONT_PRESET_OPTIONS, FONT_SCALE_MAX, FONT_SCALE_MIN,
  FONT_SCALE_STEP, FONT_SCALE_STEPS, resolveAppFontFamily, scaleFontSize,
} from '@/theme/typography';

const version = Constants.expoConfig?.version ?? '1.4.0';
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
  const { colors, mode, setMode, fontScale, setFontScale, fontPreset, setFontPreset, appFontFamily } = useTheme();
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

  const updateFontScale = (next: number) => {
    const target = clampFontScale(next);
    if (target === fontScale) return;
    void Haptics.selectionAsync().catch(() => {});
    void setFontScale(target).catch(() => showToast('无法保存字体大小', 'error'));
  };

  const typographySettings = (
    <SettingsGroup
      icon={Type}
      title="字体与排版"
      right={fontScale !== DEFAULT_FONT_SCALE ? (
        <PressableScale
          accessibilityLabel="恢复默认字号"
          onPress={() => updateFontScale(DEFAULT_FONT_SCALE)}
          style={[styles.resetPill, { backgroundColor: colors.blueSoft, borderColor: colors.blueBorder }]}>
          <Text className="text-[11.5px] font-semibold text-blue-text">恢复默认</Text>
        </PressableScale>
      ) : undefined}>
      <Card className="gap-3.5 p-4">
        <View style={[styles.previewBox, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
          <NativeText
            style={{
              color: colors.ink,
              fontSize: scaleFontSize(14.5, fontScale),
              lineHeight: scaleFontSize(21, fontScale),
              fontWeight: '600',
              fontFamily: appFontFamily,
              letterSpacing: fontPreset === 'compact' ? -0.2 : undefined,
            }}>
            求函数 f(x) = x² + 2x 在 x = 1 处的导数。
          </NativeText>
          <NativeText
            style={{
              color: colors.textSecondary,
              fontSize: scaleFontSize(12.5, fontScale),
              lineHeight: scaleFontSize(18, fontScale),
              fontFamily: appFontFamily,
              letterSpacing: fontPreset === 'compact' ? -0.2 : undefined,
            }}>
            A. 2    B. 3    C. 4    D. 5
          </NativeText>
        </View>
        <View className="gap-2">
          <View className="flex-row items-center justify-between">
            <Text className="text-[14px] font-medium">字体大小</Text>
            <Text className="text-[12.5px] font-semibold text-blue-text tabular-nums">{Math.round(fontScale * 100)}%</Text>
          </View>
          <View className="flex-row items-center gap-2">
            <PressableScale
              accessibilityLabel="减小字体"
              disabled={fontScale <= FONT_SCALE_MIN}
              onPress={() => updateFontScale(fontScale - FONT_SCALE_STEP)}
              style={[styles.stepBtn, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border, opacity: fontScale <= FONT_SCALE_MIN ? 0.4 : 1 }]}>
              <NativeText style={{ color: colors.ink, fontSize: 12.5, fontWeight: '700' }}>A-</NativeText>
            </PressableScale>
            <View accessibilityRole="adjustable" accessibilityLabel="字体大小调节" style={styles.scaleTrack}>
              <View style={[styles.scaleRail, { backgroundColor: colors.border }]} />
              {FONT_SCALE_STEPS.map((step) => {
                const active = Math.abs(step - fontScale) < 0.001;
                const passed = step <= fontScale + 0.001;
                return (
                  <PressableScale
                    key={step}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    accessibilityLabel={`字号 ${Math.round(step * 100)}%`}
                    onPress={() => updateFontScale(step)}
                    style={styles.scaleStopTouch}>
                    <View
                      style={[
                        styles.scaleDot,
                        active
                          ? [styles.scaleDotActive, { backgroundColor: colors.blueAccent, borderColor: colors.canvas }]
                          : { backgroundColor: passed ? colors.blueAccent : colors.border },
                      ]}
                    />
                  </PressableScale>
                );
              })}
            </View>
            <PressableScale
              accessibilityLabel="增大字体"
              disabled={fontScale >= FONT_SCALE_MAX}
              onPress={() => updateFontScale(fontScale + FONT_SCALE_STEP)}
              style={[styles.stepBtn, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border, opacity: fontScale >= FONT_SCALE_MAX ? 0.4 : 1 }]}>
              <NativeText style={{ color: colors.ink, fontSize: 14, fontWeight: '700' }}>A+</NativeText>
            </PressableScale>
          </View>
        </View>
        <Separator />
        <View className="gap-2">
          <Text className="text-[14px] font-medium">默认字体</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel="APP 默认字体" style={styles.fontGrid}>
            {FONT_PRESET_OPTIONS.map((option) => {
              const selected = fontPreset === option.key;
              const previewFamily = resolveAppFontFamily(option.key, Platform.OS);
              return (
                <PressableScale
                  key={option.key}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={`${option.label}，${option.sample}`}
                  onPress={() => {
                    if (selected) return;
                    void Haptics.selectionAsync().catch(() => {});
                    void setFontPreset(option.key).catch(() => showToast('无法保存字体偏好', 'error'));
                  }}
                  style={[
                    styles.fontCard,
                    {
                      backgroundColor: selected ? colors.blueSoft : colors.surfaceSubtle,
                      borderColor: selected ? colors.blueBorder : colors.border,
                    },
                  ]}>
                  <NativeText
                    style={{
                      color: selected ? colors.blueText : colors.ink,
                      fontSize: 13.5,
                      fontWeight: '700',
                      fontFamily: previewFamily,
                    }}>
                    {option.label}
                  </NativeText>
                  <NativeText
                    style={{
                      color: selected ? colors.blueText : colors.textSecondary,
                      fontSize: 11.5,
                      fontFamily: previewFamily,
                    }}>
                    {option.sample}
                  </NativeText>
                </PressableScale>
              );
            })}
          </View>
        </View>
      </Card>
    </SettingsGroup>
  );

  return (
    <AccountScreen title={section === 'notifications' ? '通知管理' : '应用设置'}>
      {section === 'notifications'
        ? <>{notificationSettings}{appearanceSettings}{typographySettings}</>
        : <>{appearanceSettings}{typographySettings}{notificationSettings}</>}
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
  resetPill: {
    paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth,
  },
  previewBox: {
    borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 10, gap: 4,
  },
  stepBtn: {
    width: 38, height: 34, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center', justifyContent: 'center',
  },
  scaleTrack: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 34, position: 'relative',
  },
  scaleRail: {
    position: 'absolute', left: 10, right: 10, height: 2, borderRadius: 1,
  },
  scaleStopTouch: {
    width: 24, height: 34, alignItems: 'center', justifyContent: 'center',
  },
  scaleDot: {
    width: 8, height: 8, borderRadius: 4,
  },
  scaleDotActive: {
    width: 16, height: 16, borderRadius: 8, borderWidth: 2,
  },
  fontGrid: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 8,
  },
  fontCard: {
    flexBasis: '48%', flexGrow: 1, borderRadius: 12, borderWidth: 1,
    paddingHorizontal: 12, paddingVertical: 10, gap: 2,
  },
});
