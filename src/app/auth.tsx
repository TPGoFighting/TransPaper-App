import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { ChevronDown } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { AccountScreen, AccountSection, ActionButton, Field } from '@/components/me/AccountUI';
import { GitHubLogo, GoogleLogo } from '@/components/me/SocialBrandIcons';
import { PressableScale } from '@/components/motion/PressableScale';
import { SegmentedControl } from '@/components/motion/SegmentedControl';
import { useToast } from '@/components/motion/ToastHost';
import { EASE_OUT } from '@/components/motion/worklets';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { useAuth, type ProfileDetails } from '@/context/AuthProvider';
import { authClient } from '@/lib/auth-client';
import { useTheme } from '@/theme/ThemeProvider';

const authHero = require('@/assets/brand3d/b07-auth-sheets.jpg');
const authHeroDark = require('@/assets/brand3d/b07-auth-sheets-dark.jpg');

const modes = [
  { key: 'otp', label: '验证码' },
  { key: 'login', label: '密码登录' },
  { key: 'register', label: '注册' },
] as const;
type Mode = typeof modes[number]['key'];
type FieldErrors = Partial<Record<'name' | 'email' | 'password' | 'confirmPassword' | 'otp', string>>;
const minPasswordLength = 8;
const maxPasswordLength = 128;
const otpCooldownSeconds = 60;
const chevronTiming = { duration: 130, easing: EASE_OUT, reduceMotion: ReduceMotion.System };

const authErrorMessages: Record<string, string> = {
  EMAIL_NOT_VERIFIED: '邮箱尚未验证，请先查收验证邮件后再登录。',
  TOO_MANY_REQUESTS: '请求过于频繁，请稍后再试。',
  USER_NOT_FOUND: '未找到该邮箱对应的账号，请先注册。',
  FAILED_TO_CREATE_USER: '创建账号失败，请稍后重试。',
  SOCIAL_ACCOUNT_ALREADY_LINKED: '该第三方账号已绑定其他用户。',
  SESSION_EXPIRED: '登录会话已过期，请重新登录。',
  INVALID_OTP: '验证码错误，请核对后重试。',
  OTP_EXPIRED: '验证码已过期，请重新获取。',
  TOO_MANY_ATTEMPTS: '验证码尝试次数过多，请重新获取。',
  SERVICE_UNAVAILABLE: '邮箱验证码服务暂未配置，请改用密码登录。',
  FORBIDDEN: '当前暂未开放新用户注册。',
};

function validateEmail(email: string): string | undefined {
  if (!email) return '请填写邮箱。';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return '请输入有效的邮箱地址。';
}

function isNetworkFailure(text?: string | null): boolean {
  return Boolean(text && /network|fetch|timeout|timed out|offline|abort|econn|enotfound/i.test(text));
}

function resolveAuthErrorMessage(err: { code?: string | null; message?: string | null }, fallback: string): string {
  const code = err.code ?? '';
  if (code && authErrorMessages[code]) return authErrorMessages[code];
  if (isNetworkFailure(code) || isNetworkFailure(err.message)) return '网络连接失败，请检查网络后重试。';
  return fallback;
}

export default function AuthScreen() {
  const { colors, isDark } = useTheme();
  const { showToast } = useToast();
  const { providers, updateProfile } = useAuth();
  const reducedMotion = useReducedMotion();
  const [selectedMode, setMode] = useState<Mode | null>(null);
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [school, setSchool] = useState('');
  const [grade, setGrade] = useState('');
  const [optionalOpen, setOptionalOpen] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const pendingProfile = useRef<(ProfileDetails & { email: string }) | null>(null);
  const mode = selectedMode ?? (providers.emailOtp ? 'otp' : 'login');
  const usingOtp = mode === 'otp';
  const otpUnavailable = usingOtp && !providers.emailOtp;
  const registering = mode === 'register';

  const chevronProgress = useSharedValue(0);
  useEffect(() => {
    const target = optionalOpen ? 1 : 0;
    chevronProgress.set(reducedMotion ? target : withTiming(target, chevronTiming));
  }, [chevronProgress, optionalOpen, reducedMotion]);

  const chevronStyle = useAnimatedStyle(() => {
    'worklet';
    return { transform: [{ rotate: `${chevronProgress.get() * 180}deg` }] };
  });

  useEffect(() => {
    if (!resendAt) return;
    const timer = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));
      setResendSeconds(remaining);
      if (!remaining) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [resendAt]);

  async function sendOtp() {
    if (!providers.emailOtp || submitting.current || Date.now() < resendAt) return;
    setNotice('');
    setError('');
    const targetEmail = pendingVerifyEmail ?? email.trim();
    const emailError = validateEmail(targetEmail);
    setFieldErrors(emailError ? { email: emailError } : {});
    if (emailError) return;

    submitting.current = true;
    setBusy(true);
    const fallback = '发送验证码失败，请重试。';
    try {
      const result = await authClient.emailOtp.sendVerificationOtp({
        email: targetEmail,
        type: pendingVerifyEmail ? 'email-verification' : 'sign-in',
      });
      if (result.error) {
        setError(resolveAuthErrorMessage(result.error, fallback));
        return;
      }
      setResendAt(Date.now() + otpCooldownSeconds * 1000);
      setResendSeconds(otpCooldownSeconds);
      setNotice('验证码已发送，请查收邮件。');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (failure) {
      setError(resolveAuthErrorMessage(failure instanceof Error ? failure : {}, fallback));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function verifyPendingEmail() {
    if (!pendingVerifyEmail || submitting.current) return;
    setNotice('');
    setError('');
    const trimmedOtp = otp.trim();
    if (!/^\d{6}$/.test(trimmedOtp)) {
      setFieldErrors({ otp: '请输入 6 位验证码。' });
      return;
    }
    submitting.current = true;
    setBusy(true);
    try {
      const result = await authClient.emailOtp.verifyEmail({ email: pendingVerifyEmail, otp: trimmedOtp });
      if (result.error) {
        setError(resolveAuthErrorMessage(result.error, '邮箱验证失败，请核对验证码后重试。'));
        return;
      }
      const current = await authClient.getSession();
      if (!current.data) {
        setError('验证已完成，请使用密码重新登录。');
        setPendingVerifyEmail(null);
        setMode('login');
        return;
      }
      const deferred = pendingProfile.current;
      if (deferred && deferred.email === pendingVerifyEmail.toLowerCase() && (deferred.school || deferred.grade)) {
        try {
          await updateProfile({ name: deferred.name, school: deferred.school, grade: deferred.grade }, current.data.user.id);
          pendingProfile.current = null;
        } catch {
          showToast('账号已创建，学校和年级可在「我的」中补填。', 'error');
        }
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      router.replace('/me');
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : '';
      setError(isNetworkFailure(message) ? '网络连接失败，请检查网络后重试。' : '验证失败，请重试。');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function authenticate(provider?: 'github' | 'google') {
    if (submitting.current || (!provider && otpUnavailable)) return;
    setMode(mode);
    setNotice('');
    setError('');
    const trimmedEmail = email.trim();
    const trimmedOtp = otp.trim();
    if (!provider) {
      const validation: FieldErrors = {};
      if (registering && !name.trim()) validation.name = '请填写姓名。';
      const emailError = validateEmail(trimmedEmail);
      if (emailError) validation.email = emailError;
      if (usingOtp) {
        if (!/^\d{6}$/.test(trimmedOtp)) validation.otp = '请输入 6 位验证码。';
      } else {
        if (!password) validation.password = '请填写密码。';
        else if (registering && password.length < minPasswordLength) validation.password = `密码至少需要 ${minPasswordLength} 位。`;
        else if (registering && password.length > maxPasswordLength) validation.password = `密码最多 ${maxPasswordLength} 位。`;
        if (registering) {
          if (!confirmPassword) validation.confirmPassword = '请再次输入密码。';
          else if (confirmPassword !== password) validation.confirmPassword = '两次输入的密码不一致。';
        }
      }
      setFieldErrors(validation);
      if (Object.keys(validation).length) return;
    }
    submitting.current = true;
    setBusy(true);
    try {
      if (provider) {
        const result = await authClient.signIn.social({ provider, callbackURL: '/me' });
        if (result.error) {
          setError(resolveAuthErrorMessage(result.error, '登录失败，请重试。'));
          return;
        }
        const session = await authClient.getSession();
        if (session.data) router.replace('/me');
        return;
      }

      const credentials = { email: trimmedEmail, password };
      const details = { name: name.trim(), school: school.trim(), grade: grade.trim() };
      const signUpBody = { ...credentials, ...details, callbackURL: '/me' };
      const result = usingOtp
        ? await authClient.signIn.emailOtp({ email: trimmedEmail, otp: trimmedOtp })
        : registering
          ? await authClient.signUp.email(signUpBody)
          : await authClient.signIn.email(credentials);
      if (result.error) {
        switch (result.error.code) {
          case 'INVALID_EMAIL':
            setFieldErrors({ email: '请输入有效的邮箱地址。' });
            return;
          case 'USER_ALREADY_EXISTS':
          case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL':
            setFieldErrors({ email: '此邮箱已注册，请直接登录。' });
            return;
          case 'INVALID_EMAIL_OR_PASSWORD':
            setFieldErrors({ password: '邮箱或密码有误，请核对后重试。' });
            return;
          case 'INVALID_PASSWORD':
            setFieldErrors({ password: '密码有误，请核对后重试。' });
            return;
          case 'PASSWORD_TOO_SHORT':
            setFieldErrors({ password: `密码至少需要 ${minPasswordLength} 位。` });
            return;
          case 'PASSWORD_TOO_LONG':
            setFieldErrors({ password: `密码最多 ${maxPasswordLength} 位。` });
            return;
          case 'EMAIL_NOT_VERIFIED':
            setPendingVerifyEmail(trimmedEmail);
            setOtp('');
            setResendAt(Date.now() + otpCooldownSeconds * 1000);
            setResendSeconds(otpCooldownSeconds);
            setNotice('邮箱尚未验证，已发送 6 位验证码，请查收。');
            return;
          default:
            setError(resolveAuthErrorMessage(result.error, registering ? '注册失败，请重试。' : '登录失败，请重试。'));
            return;
        }
      }
      const current = await authClient.getSession();
      if (!current.data) {
        if (registering) {
          pendingProfile.current = { ...details, email: credentials.email.toLowerCase() };
          setPendingVerifyEmail(trimmedEmail);
          setOtp('');
          setResendAt(Date.now() + otpCooldownSeconds * 1000);
          setResendSeconds(otpCooldownSeconds);
          setNotice('验证码已发送至邮箱，请输入 6 位验证码完成验证。');
        } else {
          setError('登录会话尚未建立，请重试。');
        }
        return;
      }
      const deferred = pendingProfile.current;
      const profile = registering ? details : deferred?.email === credentials.email.toLowerCase() ? deferred : null;
      if (profile && (profile.school || profile.grade)) {
        try {
          await updateProfile({ name: profile.name, school: profile.school, grade: profile.grade }, current.data.user.id);
          pendingProfile.current = null;
        } catch {
          showToast('账号已创建，学校和年级可在「我的」中补填。', 'error');
        }
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      router.replace('/me');
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : '';
      setError(isNetworkFailure(message) ? '网络连接失败，请检查网络后重试。' : '操作失败，请重试。');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const optionalSummary = [school.trim(), grade.trim()].filter(Boolean).join(' · ');

  return (
    <AccountScreen title="账号" keyboardAvoiding grouped>
      <View
        style={[
          styles.heroFrame,
          registering && styles.heroFrameCompact,
          { borderColor: colors.border, backgroundColor: colors.surfaceSubtle },
        ]}>
        <Image source={isDark ? authHeroDark : authHero} style={styles.heroImage} contentFit="cover" accessible={false} />
      </View>

      {pendingVerifyEmail ? (
        <Card className="rounded-[24px]">
          <Text accessibilityRole="header" className="text-lg font-bold text-ink">验证注册邮箱</Text>
          <Text className="text-sm text-text-secondary">{pendingVerifyEmail}</Text>
          <View className="flex-row items-start gap-2">
            <View className="min-w-0 flex-1">
              <Field
                label="邮箱验证码"
                placeholder="6 位验证码"
                value={otp}
                errorMessage={fieldErrors.otp}
                onChangeText={(value) => { setOtp(value); setFieldErrors((previous) => ({ ...previous, otp: undefined })); }}
                keyboardType="number-pad"
                maxLength={6}
                autoComplete="one-time-code"
                editable={!busy}
              />
            </View>
            <ActionButton
              label={resendSeconds ? `${resendSeconds} 秒后重发` : '重新发送'}
              className="mt-6"
              onPress={() => void sendOtp()}
              secondary
              disabled={busy || resendSeconds > 0}
            />
          </View>
          {notice ? (
            <View style={[styles.noticeBanner, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
              <Text accessibilityLiveRegion="polite" className="text-sm text-ink">{notice}</Text>
            </View>
          ) : null}
          {error ? <Text accessibilityRole="alert" className="rounded-xl bg-red-soft p-3 text-sm text-red-text">{error}</Text> : null}
          <ActionButton label={busy ? '验证中…' : '验证邮箱并登录'} onPress={() => void verifyPendingEmail()} disabled={busy} />
          <ActionButton
            label="返回修改"
            secondary
            disabled={busy}
            onPress={() => {
              setPendingVerifyEmail(null);
              setOtp('');
              setError('');
              setNotice('');
              setFieldErrors({});
            }}
          />
        </Card>
      ) : (
        <Card className="rounded-[24px]">
          <SegmentedControl
            options={modes}
            value={mode}
            onChange={(next) => {
              if (!busy) {
                void Haptics.selectionAsync().catch(() => {});
                setMode(next);
                setError('');
                setFieldErrors({});
                setNotice('');
              }
            }}
          />
          {registering && (
            <Field
              label="姓名"
              placeholder="例如，张同学"
              value={name}
              errorMessage={fieldErrors.name}
              onChangeText={(value) => { setName(value); setFieldErrors((previous) => ({ ...previous, name: undefined })); }}
              autoComplete="name"
              editable={!busy}
            />
          )}
          <Field
            label="邮箱"
            placeholder="name@example.com"
            value={email}
            errorMessage={fieldErrors.email}
            onFocus={() => setMode(mode)}
            onChangeText={(value) => {
              setEmail(value);
              setOtp('');
              if (usingOtp) setNotice('');
              setFieldErrors((previous) => ({ ...previous, email: undefined, otp: undefined }));
            }}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            editable={!busy}
          />
          {usingOtp ? (
            <View className="flex-row items-start gap-2">
              <View className="min-w-0 flex-1">
                <Field
                  label="验证码"
                  placeholder="6 位验证码"
                  value={otp}
                  errorMessage={fieldErrors.otp}
                  onChangeText={(value) => { setOtp(value); setFieldErrors((previous) => ({ ...previous, otp: undefined })); }}
                  keyboardType="number-pad"
                  maxLength={6}
                  autoComplete="one-time-code"
                  editable={!busy && !otpUnavailable}
                />
              </View>
              <ActionButton
                label={resendSeconds ? `${resendSeconds} 秒后重试` : '获取验证码'}
                className="mt-6"
                onPress={() => void sendOtp()}
                secondary
                disabled={busy || otpUnavailable || resendSeconds > 0}
              />
            </View>
          ) : (
            <>
              <Field
                key={mode}
                label="密码"
                placeholder={registering ? `至少 ${minPasswordLength} 位密码` : '请输入密码'}
                value={password}
                errorMessage={fieldErrors.password}
                secureToggle
                autoCapitalize="none"
                autoCorrect={false}
                onFocus={() => setMode(mode)}
                onChangeText={(value) => {
                  setPassword(value);
                  setFieldErrors((previous) => ({ ...previous, password: undefined, confirmPassword: undefined }));
                }}
                autoComplete={registering ? 'new-password' : 'current-password'}
                editable={!busy}
              />
              {registering && (
                <Field
                  label="确认密码"
                  placeholder="请再次输入密码"
                  value={confirmPassword}
                  errorMessage={fieldErrors.confirmPassword}
                  secureToggle
                  autoCapitalize="none"
                  autoCorrect={false}
                  onChangeText={(value) => {
                    setConfirmPassword(value);
                    setFieldErrors((previous) => ({ ...previous, confirmPassword: undefined }));
                  }}
                  autoComplete="new-password"
                  editable={!busy}
                />
              )}
            </>
          )}
          {registering && (
            <View style={[styles.optionalBox, { borderColor: colors.border, backgroundColor: colors.surfaceSubtle }]}>
              <PressableScale
                accessibilityRole="button"
                accessibilityState={{ expanded: optionalOpen }}
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {});
                  setOptionalOpen((open) => !open);
                }}
                style={styles.optionalToggle}>
                <View className="min-w-0 flex-1 flex-row items-center gap-2">
                  <Text className="text-[13px] font-medium text-ink">学校与年级（选填）</Text>
                  {!optionalOpen && !!optionalSummary && (
                    <Text className="shrink text-[12px] text-text-secondary" numberOfLines={1}>
                      {optionalSummary}
                    </Text>
                  )}
                </View>
                <Animated.View style={chevronStyle}>
                  <ChevronDown size={16} color={colors.textSecondary} />
                </Animated.View>
              </PressableScale>
              {optionalOpen && (
                <View style={[styles.optionalFields, { borderTopColor: colors.border }]}>
                  <Field label="学校" placeholder="输入学校名称" value={school} onChangeText={setSchool} editable={!busy} />
                  <Field label="年级" placeholder="例如，高二" value={grade} onChangeText={setGrade} editable={!busy} />
                </View>
              )}
            </View>
          )}
          {otpUnavailable ? <Text className="text-sm text-text-secondary">{authErrorMessages.SERVICE_UNAVAILABLE}</Text> : null}
          {notice ? (
            <View style={[styles.noticeBanner, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
              <Text accessibilityLiveRegion="polite" className="text-sm text-ink">{notice}</Text>
            </View>
          ) : null}
          {error ? <Text accessibilityRole="alert" className="rounded-xl bg-red-soft p-3 text-sm text-red-text">{error}</Text> : null}
          <ActionButton
            label={busy ? '处理中…' : usingOtp ? '验证并登录' : registering ? '创建账号并验证邮箱' : '登录'}
            onPress={() => void authenticate()}
            disabled={busy || otpUnavailable}
          />
        </Card>
      )}

      {(providers.google || providers.github) && (
        <AccountSection title={registering ? '快捷注册与登录' : '其他登录方式'}>
          {providers.google && (
            <ActionButton
              label={registering ? '使用 Google 注册' : '使用 Google 登录'}
              icon={<GoogleLogo size={18} />}
              secondary
              disabled={busy}
              onPress={() => void authenticate('google')}
            />
          )}
          {providers.github && (
            <ActionButton
              label={registering ? '使用 GitHub 注册' : '使用 GitHub 登录'}
              icon={<GitHubLogo size={18} color={colors.ink} />}
              secondary
              disabled={busy}
              onPress={() => void authenticate('github')}
            />
          )}
        </AccountSection>
      )}
    </AccountScreen>
  );
}

const styles = StyleSheet.create({
  heroFrame: {
    width: '100%',
    height: 136,
    borderRadius: 20,
    borderCurve: 'continuous',
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  heroFrameCompact: {
    height: 84,
  },
  heroImage: { width: '100%', height: '100%' },
  noticeBanner: {
    borderRadius: 12,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  optionalBox: {
    borderRadius: 14,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  optionalToggle: {
    minHeight: 44,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  optionalFields: {
    borderTopWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 12,
  },
});
