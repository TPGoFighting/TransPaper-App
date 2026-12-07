import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Check, Share2 } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Modal,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { AppIcon } from '@/components/apple/AppIcon';
import { AccountScreen, GroupedSection } from '@/components/me/AccountUI';
import { PressableScale } from '@/components/motion/PressableScale';
import { useToast } from '@/components/motion/ToastHost';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/context/AuthProvider';
import { parseAlipayNavigation } from '@/lib/alipay-bridge';
import { BASE_URL } from '@/lib/config';
import { useTheme } from '@/theme/ThemeProvider';

type ProviderId = 'alipay_web' | 'douyin' | 'wechat_manual' | 'alipay_manual';

interface SkuItem {
  code: string;
  kind: 'pass' | 'credits';
  title: string;
  priceCny: number;
  amountFen: number;
  grantDays: number;
  grantCredits: number;
  badge?: string;
}

interface ActiveOrder {
  outTradeNo: string;
  title: string;
  amountFen: number;
  provider: ProviderId;
  status: 'pending' | 'submitted' | 'paid' | 'expired' | 'rejected';
  payerNote: string;
  qrDataUrl?: string | null;
  qrImageUrl?: string | null;
  payUrl?: string | null;
}

const PROVIDERS: readonly { id: ProviderId; label: string; tag?: string }[] = [
  { id: 'alipay_web', label: '支付宝', tag: '官方' },
  { id: 'douyin', label: '抖音支付', tag: '秒开' },
  { id: 'wechat_manual', label: '微信支付' },
  { id: 'alipay_manual', label: '支付宝' },
];

export default function PricingScreen() {
  const { colors } = useTheme();
  const { session, profile, refreshProfile, authedFetch } = useAuth();
  const { showToast } = useToast();

  const [skus, setSkus] = useState<SkuItem[]>([]);
  const [availability, setAvailability] = useState<Record<ProviderId, boolean>>({
    alipay_web: false,
    douyin: true,
    wechat_manual: true,
    alipay_manual: true,
  });
  const [selectedSku, setSelectedSku] = useState('pass_30d');
  const [selectedProvider, setSelectedProvider] = useState<ProviderId>('alipay_web');
  const [activeOrder, setActiveOrder] = useState<ActiveOrder | null>(null);
  const [payerNote, setPayerNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [webLoading, setWebLoading] = useState(true);
  const lastAlipayLaunchAtRef = useRef(0);
  const activeOrderRef = useRef<ActiveOrder | null>(null);

  useEffect(() => {
    activeOrderRef.current = activeOrder;
  }, [activeOrder]);

  useEffect(() => {
    let active = true;
    void fetch(`${BASE_URL}/api/billing/plans`)
      .then(async (res) => {
        if (!res.ok) return null;
        return res.json();
      })
      .then((json) => {
        if (!active || !json) return;
        if (Array.isArray(json.skus)) setSkus(json.skus);
        if (json.providers) {
          const nextAvailability: Record<ProviderId, boolean> = {
            alipay_web: Boolean(json.providers.alipay_web),
            douyin: json.providers.douyin !== false,
            wechat_manual: json.providers.wechat_manual !== false,
            alipay_manual: json.providers.alipay_manual !== false,
          };
          setAvailability(nextAvailability);
          const list = nextAvailability.alipay_web
            ? PROVIDERS.filter((p) => p.id !== 'alipay_manual')
            : PROVIDERS.filter((p) => p.id !== 'alipay_web');
          setSelectedProvider((current) => {
            if (list.some((p) => p.id === current) && nextAvailability[current]) return current;
            const firstEnabled = list.find((p) => nextAvailability[p.id]);
            return firstEnabled ? firstEnabled.id : current;
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const syncOrderStatus = useCallback(
    async (outTradeNo: string) => {
      try {
        const res = await authedFetch(`/api/billing/orders/${encodeURIComponent(outTradeNo)}`);
        if (!res.ok) return;
        const json = await res.json();
        if (!json.order) return;
        setActiveOrder((prev) => (prev ? { ...prev, ...json.order } : json.order));
        if (json.order.status === 'paid') {
          setCheckoutUrl(null);
          await refreshProfile().catch(() => {});
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          showToast('权益已到账', 'success');
        }
      } catch {}
    },
    [authedFetch, refreshProfile, showToast],
  );

  useEffect(() => {
    if (!activeOrder) return;
    if (activeOrder.status !== 'pending' && activeOrder.status !== 'submitted') return;

    const timer = setInterval(() => {
      void syncOrderStatus(activeOrder.outTradeNo);
    }, activeOrder.provider === 'douyin' || activeOrder.provider === 'alipay_web' ? 2500 : 5000);

    return () => clearInterval(timer);
  }, [activeOrder, syncOrderStatus]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      const order = activeOrderRef.current;
      if (order && order.status === 'pending' && order.provider === 'alipay_web') {
        void syncOrderStatus(order.outTradeNo);
      }
    });
    return () => sub.remove();
  }, [syncOrderStatus]);

  function openAlipayCheckout(order: ActiveOrder) {
    const targetPath = order.payUrl || `/api/alipay/pay-form/${encodeURIComponent(order.outTradeNo)}`;
    const fullUrl = targetPath.startsWith('http') ? targetPath : `${BASE_URL}${targetPath}`;
    setWebLoading(true);
    setCheckoutUrl(fullUrl);
  }

  function closeCheckoutModal() {
    setCheckoutUrl(null);
    const order = activeOrderRef.current;
    if (order) {
      void syncOrderStatus(order.outTradeNo);
    }
  }

  function handleShouldStartLoad(request: { url: string }): boolean {
    const action = parseAlipayNavigation(request.url, BASE_URL);
    if (action.kind === 'allow') return true;
    if (action.kind === 'return') {
      closeCheckoutModal();
      return false;
    }
    if (action.kind === 'app') {
      const now = Date.now();
      if (now - lastAlipayLaunchAtRef.current >= 1500) {
        lastAlipayLaunchAtRef.current = now;
        void Linking.openURL(action.appUrl).catch(() => {
          showToast('未检测到支付宝 App，可在当前页面继续支付', 'info');
        });
      }
      return false;
    }
    return false;
  }

  async function handleCheckout() {
    if (!session?.user) {
      router.push('/auth');
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setBusy(true);
    try {
      const res = await authedFetch('/api/billing/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skuCode: selectedSku, provider: selectedProvider }),
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.order) {
        throw new Error(json.error || '创建订单失败');
      }
      setActiveOrder(json.order);
      setPayerNote('');
      if (json.order.provider === 'alipay_web') {
        void openAlipayCheckout(json.order);
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : '下单失败', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitProof() {
    if (!activeOrder || !payerNote.trim()) {
      showToast('请填写付款备注或单号后 4 位', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await authedFetch(`/api/billing/orders/${encodeURIComponent(activeOrder.outTradeNo)}/submit-proof`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payerNote: payerNote.trim() }),
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.order) {
        throw new Error(json.error || '提交失败');
      }
      setActiveOrder({ ...activeOrder, ...json.order });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast('已提交核验', 'success');
    } catch (e) {
      showToast(e instanceof Error ? e.message : '提交失败', 'error');
    } finally {
      setBusy(false);
    }
  }

  const visibleProviders = availability.alipay_web
    ? PROVIDERS.filter((p) => p.id !== 'alipay_manual')
    : PROVIDERS.filter((p) => p.id !== 'alipay_web');
  const currentSku = skus.find((s) => s.code === selectedSku);
  const qrSource = activeOrder?.qrDataUrl || activeOrder?.qrImageUrl || null;

  return (
    <AccountScreen title="通票与点数" grouped keyboardAvoiding>
      <View className="gap-4 pb-4">
        {session?.user && (
          <View className="flex-row flex-wrap items-center gap-2">
            <View
              style={[
                styles.statusPill,
                {
                  backgroundColor: profile?.isPaidMember ? colors.blueSoft : colors.surface,
                  borderColor: profile?.isPaidMember ? colors.blueBorder : colors.border,
                },
              ]}>
              <Text
                style={{
                  color: profile?.isPaidMember ? colors.blueText : colors.ink,
                  fontSize: 12,
                  fontWeight: '600',
                }}>
                {profile?.isPaidMember
                  ? `${(profile.membershipTier || 'pro').toUpperCase()} 通票有效`
                  : '免费版'}
              </Text>
            </View>
            <View
              style={[
                styles.statusPill,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}>
              <Text className="text-[12px] font-semibold text-text-secondary tabular-nums">
                点数 {profile?.credits ?? 0}
              </Text>
            </View>
          </View>
        )}

        <View style={styles.grid}>
          {skus.map((sku) => {
            const active = sku.code === selectedSku;
            return (
              <PressableScale
                key={sku.code}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {});
                  setSelectedSku(sku.code);
                }}
                style={[
                  styles.skuCard,
                  {
                    backgroundColor: active ? colors.blueSoft : colors.surface,
                    borderWidth: active ? 1.5 : StyleSheet.hairlineWidth,
                    borderColor: active ? colors.blueAccent : colors.border,
                  },
                ]}>
                <View className="flex-row items-center justify-between gap-1">
                  <Text className="text-[14px] font-semibold text-ink">{sku.title}</Text>
                  {sku.badge ? (
                    <View
                      style={[
                        styles.skuTag,
                        {
                          backgroundColor: active ? colors.blueAccent : colors.surfaceSubtle,
                          borderColor: active ? colors.blueAccent : colors.border,
                        },
                      ]}>
                      <Text
                        style={{
                          fontSize: 10,
                          fontWeight: '600',
                          color: active ? '#FFFFFF' : colors.textSecondary,
                        }}>
                        {sku.badge}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <View className="mt-3 flex-row items-baseline justify-between">
                  <Text className="text-[22px] font-bold text-ink tabular-nums">¥{sku.priceCny}</Text>
                  <Text className="text-[12px] text-text-secondary tabular-nums">
                    {sku.grantDays > 0 ? `${sku.grantDays} 天` : `${sku.grantCredits} 次`}
                  </Text>
                </View>
              </PressableScale>
            );
          })}
        </View>

        <GroupedSection title="支付方式" contentPadding>
          <View style={styles.providerRow}>
            {visibleProviders.map((p) => {
              const enabled = availability[p.id] !== false;
              const active = selectedProvider === p.id;
              return (
                <PressableScale
                  key={p.id}
                  disabled={!enabled}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active, disabled: !enabled }}
                  onPress={() => {
                    void Haptics.selectionAsync().catch(() => {});
                    setSelectedProvider(p.id);
                  }}
                  style={[
                    styles.providerCard,
                    {
                      opacity: enabled ? 1 : 0.4,
                      backgroundColor: active ? colors.blueSoft : colors.surface,
                      borderWidth: active ? 1.5 : StyleSheet.hairlineWidth,
                      borderColor: active ? colors.blueAccent : colors.border,
                    },
                  ]}>
                  <View className="flex-row items-center justify-center gap-1.5">
                    {active && <View style={[styles.activeDot, { backgroundColor: colors.blueAccent }]} />}
                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 13.5,
                        fontWeight: active ? '700' : '500',
                        color: active ? colors.blueText : colors.textSecondary,
                      }}>
                      {p.label}
                    </Text>
                  </View>
                  {p.tag ? (
                    <Text numberOfLines={1} className="mt-0.5 text-[10.5px] font-medium text-text-secondary">
                      {p.tag}
                    </Text>
                  ) : null}
                </PressableScale>
              );
            })}
          </View>
        </GroupedSection>

        <Button
          className="min-h-[48px] rounded-full"
          disabled={busy || !currentSku}
          onPress={() => void handleCheckout()}>
          <Text className="tabular-nums">
            {busy ? '正在生成订单…' : currentSku ? `立即支付 ¥${currentSku.priceCny}` : '加载中…'}
          </Text>
        </Button>

        {activeOrder && (
          <Card className="items-center gap-3.5 rounded-[22px] p-5">
            {activeOrder.status === 'paid' ? (
              <View className="items-center gap-2 py-4">
                <AppIcon sf="checkmark.circle.fill" fallback={Check} size={34} color={colors.green} />
                <Text className="text-[17px] font-bold text-ink">已到账</Text>
                <Text className="text-[13px] text-text-secondary">{activeOrder.title}</Text>
              </View>
            ) : (
              <>
                <View className="w-full flex-row items-center justify-between gap-2">
                  <Text className="text-[14px] font-semibold text-ink">{activeOrder.title}</Text>
                  <Badge
                    variant={activeOrder.status === 'submitted' ? 'orange' : 'outline'}
                    className="rounded-full">
                    <Text>
                      {activeOrder.status === 'submitted'
                        ? '待核验'
                        : activeOrder.status === 'expired'
                          ? '已过期'
                          : '待支付'}
                    </Text>
                  </Badge>
                </View>

                <Text className="text-[28px] font-bold text-ink tabular-nums">
                  ¥{(activeOrder.amountFen / 100).toFixed(activeOrder.amountFen % 100 === 0 ? 0 : 2)}
                </Text>

                {qrSource && (
                  <Image
                    source={qrSource}
                    style={styles.qrImage}
                    contentFit="contain"
                  />
                )}

                <Pressable
                  onPress={() => void Share.share({ message: activeOrder.outTradeNo }).catch(() => {})}
                  style={[
                    styles.orderNoChip,
                    { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
                  ]}>
                  <Text selectable className="font-mono text-[12px] text-text-secondary">
                    {activeOrder.outTradeNo}
                  </Text>
                  <AppIcon sf="square.and.arrow.up" fallback={Share2} size={13} color={colors.textSecondary} />
                </Pressable>

                {activeOrder.provider === 'alipay_web' ? (
                  <View className="w-full items-center gap-2.5 pt-1">
                    <Button
                      className="min-h-[44px] w-full rounded-full"
                      onPress={() => openAlipayCheckout(activeOrder)}>
                      <Text>打开支付宝支付</Text>
                    </Button>
                    <Text className="text-[12px] text-text-secondary">
                      支付宝付款后自动秒开
                    </Text>
                  </View>
                ) : activeOrder.provider === 'douyin' ? (
                  <Text className="text-[12px] text-text-secondary">
                    抖音扫码付款后自动秒开
                  </Text>
                ) : activeOrder.status === 'submitted' ? (
                  <Text className="text-center text-[13px]" style={{ color: colors.orangeText }}>
                    核验已提交（{activeOrder.payerNote}），审核通过后自动到账
                  </Text>
                ) : (
                  <View className="w-full gap-2.5 pt-1">
                    <TextInput
                      value={payerNote}
                      onChangeText={setPayerNote}
                      placeholder="填写付款昵称或转账单号后 4 位"
                      placeholderTextColor={colors.textMuted}
                      maxLength={80}
                      style={[
                        styles.proofInput,
                        {
                          borderColor: colors.border,
                          backgroundColor: colors.surfaceSubtle,
                          color: colors.ink,
                        },
                      ]}
                    />
                    <Button
                      className="min-h-[44px] rounded-full"
                      disabled={busy}
                      onPress={() => void handleSubmitProof()}>
                      <Text>{busy ? '提交中…' : '我已付款，提交核验'}</Text>
                    </Button>
                  </View>
                )}
              </>
            )}
          </Card>
        )}
      </View>

      <Modal
        visible={Boolean(checkoutUrl)}
        animationType="slide"
        presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : 'fullScreen'}
        onRequestClose={closeCheckoutModal}>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }} edges={['top', 'bottom']}>
          <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
            <Pressable onPress={closeCheckoutModal} hitSlop={10} style={styles.modalHeaderBtn}>
              <Text className="text-[14px] font-medium text-text-secondary">关闭</Text>
            </Pressable>
            <Text className="text-[15px] font-semibold text-ink">支付宝支付</Text>
            <Pressable
              onPress={() => {
                if (!checkoutUrl) return;
                void Linking.openURL(checkoutUrl).catch(() => showToast('未能拉起系统浏览器', 'error'));
              }}
              hitSlop={10}
              style={[styles.modalHeaderBtn, styles.modalHeaderBtnRight]}>
              <Text className="text-[14px] font-medium" style={{ color: colors.blueText }}>
                浏览器
              </Text>
            </Pressable>
          </View>
          <View style={{ flex: 1 }}>
            {checkoutUrl ? (
              <WebView
                source={{ uri: checkoutUrl }}
                originWhitelist={['*']}
                javaScriptEnabled
                domStorageEnabled
                sharedCookiesEnabled
                thirdPartyCookiesEnabled
                setSupportMultipleWindows={false}
                onShouldStartLoadWithRequest={handleShouldStartLoad}
                onLoadStart={() => setWebLoading(true)}
                onLoadEnd={() => setWebLoading(false)}
                style={{ flex: 1 }}
              />
            ) : null}
            {webLoading ? (
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.webLoadingOverlay]}>
                <ActivityIndicator size="small" color={colors.blueAccent} />
              </View>
            ) : null}
          </View>
        </SafeAreaView>
      </Modal>
    </AccountScreen>
  );
}

const styles = StyleSheet.create({
  statusPill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
  },
  skuCard: {
    width: '48%',
    borderRadius: 16,
    borderCurve: 'continuous',
    padding: 14,
  },
  skuTag: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 7,
    paddingVertical: 1.5,
  },
  providerRow: {
    flexDirection: 'row',
    gap: 8,
  },
  providerCard: {
    flex: 1,
    minHeight: 54,
    borderRadius: 14,
    borderCurve: 'continuous',
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  qrImage: {
    width: 210,
    height: 210,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
  },
  orderNoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  proofInput: {
    borderRadius: 12,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
  },
  modalHeader: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
  },
  modalHeaderBtn: {
    minWidth: 56,
    justifyContent: 'center',
  },
  modalHeaderBtnRight: {
    alignItems: 'flex-end',
  },
  webLoadingOverlay: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
