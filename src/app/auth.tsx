import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AccountScreen, AccountSection, ActionButton, Field } from '@/components/me/AccountUI';
import { useToast } from '@/components/motion/ToastHost';
import { SegmentedControl } from '@/components/motion/SegmentedControl';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { useAuth, type ProfileDetails } from '@/context/AuthProvider';
import { authClient } from '@/lib/auth-client';
import { useTheme } from '@/theme/ThemeProvider';

const authHero = require('@/assets/brand3d/b07-auth-sheets.jpg');
const authHeroDark = require('@/assets/brand3d/b07-auth-sheets-dark.jpg');

const modes = [{ key: 'login', label: '登录' }, { key: 'register', label: '注册' }] as const;
type Mode = typeof modes[number]['key'];
type FieldErrors = Partial<Record<'name' | 'email' | 'password', string>>;
const minPasswordLength = 8;
const maxPasswordLength = 128;

const authErrorMessages: Record<string, string> = {
  EMAIL_NOT_VERIFIED: '邮箱尚未验证，请先查收验证邮件后再登录。',
  TOO_MANY_REQUESTS: '请求过于频繁，请稍后再试。',
  USER_NOT_FOUND: '未找到该邮箱对应的账号，请先注册。',
  FAILED_TO_CREATE_USER: '创建账号失败，请稍后重试。',
  SOCIAL_ACCOUNT_ALREADY_LINKED: '该第三方账号已绑定其他用户。',
  SESSION_EXPIRED: '登录会话已过期，请重新登录。',
};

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
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [school, setSchool] = useState('');
  const [grade, setGrade] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const pendingProfile = useRef<(ProfileDetails & { email: string }) | null>(null);
  const registering = mode === 'register';

  async function authenticate(provider?: 'github' | 'google') {
    if (submitting.current) return;
    setNotice('');
    setError('');
    if (!provider) {
      const validation: FieldErrors = {};
      if (registering && !name.trim()) validation.name = '请填写姓名。';
      if (!email.trim()) validation.email = '请填写邮箱。';
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) validation.email = '请输入有效的邮箱地址。';
      if (!password) validation.password = '请填写密码。';
      else if (registering && password.length < minPasswordLength) validation.password = `密码至少需要 ${minPasswordLength} 位。`;
      else if (registering && password.length > maxPasswordLength) validation.password = `密码最多 ${maxPasswordLength} 位。`;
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
        // The browser callback may be cancelled without creating a session.
        const session = await authClient.getSession();
        if (session.data) router.replace('/me');
        return;
      }

      const credentials = { email: email.trim(), password };
      const details = { name: name.trim(), school: school.trim(), grade: grade.trim() };
      const signUpBody = { ...credentials, ...details, callbackURL: '/me' };
      const result = registering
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
          default:
            setError(resolveAuthErrorMessage(result.error, registering ? '注册失败，请重试。' : '登录失败，请重试。'));
            return;
        }
      }
      const current = await authClient.getSession();
      if (!current.data) {
        if (registering) {
          pendingProfile.current = { ...details, email: credentials.email.toLowerCase() };
          setMode('login');
          setPassword('');
          setNotice('请查收验证邮件，然后登录。');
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
      router.replace('/me');
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : '';
      setError(isNetworkFailure(message) ? '网络连接失败，请检查网络后重试。' : '操作失败，请重试。');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <AccountScreen title="账号" keyboardAvoiding grouped>
      <View style={[styles.heroFrame, {
        borderColor: colors.glassBorder,
        backgroundColor: isDark ? '#040710' : '#EAEDF6',
      }]}>
        <Image source={isDark ? authHeroDark : authHero} style={styles.heroImage} contentFit="cover" accessible={false} />
      </View>
      <Card className="rounded-[24px] shadow-xs">
        <SegmentedControl options={modes} value={mode} onChange={(next) => {
          if (!busy) { setMode(next); setError(''); setFieldErrors({}); setNotice(''); }
        }} />
        {registering && <Field label="姓名" placeholder="例如，张同学" value={name} errorMessage={fieldErrors.name}
          onChangeText={(value) => { setName(value); setFieldErrors((previous) => ({ ...previous, name: undefined })); }}
          autoComplete="name" editable={!busy} />}
        <Field label="邮箱" placeholder="name@example.com" value={email} errorMessage={fieldErrors.email}
          onChangeText={(value) => { setEmail(value); setFieldErrors((previous) => ({ ...previous, email: undefined })); }}
          keyboardType="email-address" autoCapitalize="none"
          autoComplete="email" autoCorrect={false} editable={!busy} />
        <Field key={mode} label="密码" placeholder={registering ? `至少 ${minPasswordLength} 位密码` : '请输入密码'}
          value={password} errorMessage={fieldErrors.password} secureToggle autoCapitalize="none" autoCorrect={false}
          onChangeText={(value) => { setPassword(value); setFieldErrors((previous) => ({ ...previous, password: undefined })); }}
          autoComplete={registering ? 'new-password' : 'current-password'} editable={!busy} />
        {registering && <>
          <Field label="学校（选填）" placeholder="输入学校名称" value={school} onChangeText={setSchool} editable={!busy} />
          <Field label="年级（选填）" placeholder="例如，高二" value={grade} onChangeText={setGrade} editable={!busy} />
        </>}
        {notice ? <Text accessibilityLiveRegion="polite" className="rounded-lg bg-blue-soft p-3 text-sm text-blue-text">{notice}</Text> : null}
        {error ? <Text accessibilityRole="alert" className="rounded-lg bg-red-soft p-3 text-sm text-red-text">{error}</Text> : null}
        <ActionButton label={busy ? '处理中…' : registering ? '创建账号' : '登录'} onPress={() => void authenticate()} disabled={busy} />
      </Card>
      {(providers.github || providers.google) && (
        <AccountSection title="其他登录方式">
          {providers.github && <ActionButton label="使用 GitHub 继续" secondary disabled={busy} onPress={() => void authenticate('github')} />}
          {providers.google && <ActionButton label="使用 Google 继续" secondary disabled={busy} onPress={() => void authenticate('google')} />}
        </AccountSection>
      )}
    </AccountScreen>
  );
}

const styles = StyleSheet.create({
  heroFrame: {
    width: '100%', aspectRatio: 16 / 9, maxHeight: 164, borderRadius: 20, borderCurve: 'continuous',
    overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth,
  },
  heroImage: { width: '100%', height: '100%' },
});
