import { router } from 'expo-router';
import { useRef, useState } from 'react';

import { AccountScreen, AccountSection, ActionButton, Field } from '@/components/me/AccountUI';
import { useToast } from '@/components/motion/ToastHost';
import { SegmentedControl } from '@/components/motion/SegmentedControl';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { useAuth, type ProfileDetails } from '@/context/AuthProvider';
import { authClient } from '@/lib/auth-client';

const modes = [{ key: 'login', label: '登录' }, { key: 'register', label: '注册' }] as const;
type Mode = typeof modes[number]['key'];

export default function AuthScreen() {
  const { showToast } = useToast();
  const { providers, updateProfile } = useAuth();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [school, setSchool] = useState('');
  const [grade, setGrade] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const pendingProfile = useRef<(ProfileDetails & { email: string }) | null>(null);
  const registering = mode === 'register';

  async function authenticate(provider?: 'github' | 'google') {
    if (submitting.current) return;
    setNotice('');
    if (!provider) {
      const validation = registering && !name.trim() ? '请填写姓名。'
        : !email.trim() ? '请填写邮箱。'
          : !/^[^\s@]+@[^\s@]+$/.test(email.trim()) ? '请输入有效的邮箱地址。'
            : !password ? '请填写密码。' : '';
      if (validation) {
        setError(validation);
        return;
      }
    }
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      if (provider) {
        const result = await authClient.signIn.social({ provider, callbackURL: '/me' });
        if (result.error) throw new Error(result.error.message || '登录失败');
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
      if (result.error) throw new Error(result.error.message || '登录失败');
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
      setError(failure instanceof Error ? failure.message : '操作失败，请重试');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <AccountScreen title="账号">
      <Card className="rounded-3xl px-4 py-5 shadow-xs">
        <SegmentedControl options={modes} value={mode} onChange={(next) => {
          if (!busy) { setMode(next); setError(''); setNotice(''); }
        }} />
        {registering && <Field label="姓名" value={name} onChangeText={setName} autoComplete="name" editable={!busy} />}
        <Field label="邮箱" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none"
          autoComplete="email" autoCorrect={false} editable={!busy} />
        <Field label="密码" value={password} onChangeText={setPassword} secureTextEntry
          autoComplete={registering ? 'new-password' : 'current-password'} editable={!busy} />
        {registering && <>
          <Field label="学校（选填）" value={school} onChangeText={setSchool} editable={!busy} />
          <Field label="年级（选填）" value={grade} onChangeText={setGrade} editable={!busy} />
        </>}
        {notice ? <Text accessibilityLiveRegion="polite" className="rounded-lg bg-blue-soft p-3 text-sm text-blue-accent">{notice}</Text> : null}
        {error ? <Text accessibilityRole="alert" className="rounded-lg bg-red-soft p-3 text-sm text-red">{error}</Text> : null}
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
