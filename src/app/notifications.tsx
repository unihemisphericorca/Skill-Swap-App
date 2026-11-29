import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/auth_context';
import { supabase } from '../lib/supabase';
import Navigation from './navbar';

type NotificationCategory = 'SWAP' | 'COIN' | 'SYSTEM';

interface AppNotification {
  id: string;
  category: NotificationCategory;
  title: string;
  body: string;
  timestamp: string;
  unread: boolean;
  route: '/session' | '/wallet' | '/messages';
}

function formatRelativeTime(isoDate?: string | null): string {
  if (!isoDate) return 'Recently';
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function NotificationsPage() {
  const { userId } = useAuth();
  const router = useRouter();

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [activeFilter, setActiveFilter] = useState<'ALL' | 'UNREAD' | 'SWAP' | 'COIN'>('ALL');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userId) return;

    async function loadActivityFeed() {
      setLoading(true);
      const items: AppNotification[] = [];

      // 1. Fetch recent swap requests involving this user
      const { data: requests } = await supabase
        .from('swap_requests')
        .select(`
          id,
          status,
          created_at,
          requester_id,
          receiver_id,
          requester:users!requester_id ( full_name ),
          receiver:users!receiver_id ( full_name ),
          skill:skills!requested_skill_id ( name )
        `)
        .or(`requester_id.eq.${userId},receiver_id.eq.${userId}`)
        .order('id', { ascending: false })
        .limit(10);

      (requests || []).forEach((req: any, index: number) => {
        const isIncoming = req.receiver_id === userId;
        const partnerName = isIncoming
          ? req.requester?.full_name ?? 'A member'
          : req.receiver?.full_name ?? 'A mentor';
        const skillName = req.skill?.name ?? 'a skill swap';

        if (isIncoming && req.status === 'PENDING') {
          items.push({
            id: `req-${req.id}`,
            category: 'SWAP',
            title: 'New Swap Request',
            body: `${partnerName} requested to learn ${skillName} from you.`,
            timestamp: formatRelativeTime(req.created_at),
            unread: index < 2,
            route: '/session',
          });
        } else if (req.status === 'ACCEPTED') {
          items.push({
            id: `acc-${req.id}`,
            category: 'SWAP',
            title: 'Session Confirmed',
            body: `Your ${skillName} session with ${partnerName} is confirmed. Tap to view or join.`,
            timestamp: formatRelativeTime(req.created_at),
            unread: index === 0,
            route: '/session',
          });
        }
      });

      // 2. Fetch recent SkillCoin wallet activity
      const { data: txns } = await supabase
        .from('wallet_transactions')
        .select('id, amount, transaction_type, status, created_at')
        .eq('user_id', userId)
        .order('id', { ascending: false })
        .limit(8);

      (txns || []).forEach((tx: any) => {
        const coins = Math.abs(tx.amount ?? 0);
        const status = String(tx.status ?? '').toUpperCase();
        const isEarned = status === 'EARNED';
        const isRefund = status === 'REFUNDED';
        const isHeld = status === 'PENDING' && (tx.amount ?? 0) < 0;
        const title = isEarned
          ? 'SkillCoins Earned'
          : isRefund
          ? 'SkillCoins Refunded'
          : isHeld
          ? 'SkillCoins Held'
          : status === 'SPENT'
          ? 'SkillCoins Spent'
          : status === 'CANCELLED'
          ? 'Payout Cancelled'
          : 'SkillCoin Escrow Update';
        items.push({
          id: `tx-${tx.id}`,
          category: 'COIN',
          title,
          body: isEarned
            ? `+${coins} SkillCoins were credited to your wallet.`
            : isRefund
            ? `${coins} held SkillCoins were returned to your wallet.`
            : isHeld
            ? `${coins} SkillCoins are held until your session is completed.`
            : status === 'CANCELLED'
            ? `The ${coins}-coin payout was called off because the session was cancelled.`
            : status === 'SPENT'
            ? `${coins} SkillCoins were paid for a completed session.`
            : `${coins} SkillCoins (${status || 'HELD'}) updated in your wallet ledger.`,
          timestamp: formatRelativeTime(tx.created_at),
          unread: false,
          route: '/wallet',
        });
      });

      // Fallback welcome notification for brand-new accounts
      if (items.length === 0) {
        items.push({
          id: 'welcome-1',
          category: 'SYSTEM',
          title: 'Welcome to SkillSwap!',
          body: 'Explore courses or offer a skill to earn your first SkillCoins.',
          timestamp: 'Today',
          unread: true,
          route: '/wallet',
        });
      }

      setNotifications(items);
      setLoading(false);
    }

    loadActivityFeed();
  }, [userId]);

  const unreadCount = notifications.filter((n) => n.unread).length;

  function handleMarkAllRead() {
    setNotifications((prev) => prev.map((n) => ({ ...n, unread: false })));
  }

  function handleOpenNotification(item: AppNotification) {
    setNotifications((prev) =>
      prev.map((n) => (n.id === item.id ? { ...n, unread: false } : n))
    );
    router.push(item.route);
  }

  const filteredList = notifications.filter((n) => {
    if (activeFilter === 'UNREAD') return n.unread;
    if (activeFilter === 'SWAP') return n.category === 'SWAP';
    if (activeFilter === 'COIN') return n.category === 'COIN';
    return true;
  });

  function getCategoryIcon(category: NotificationCategory) {
    if (category === 'SWAP') {
      return { name: 'swap-horizontal' as const, bg: '#EDE9FE', color: '#7C3AED' };
    }
    if (category === 'COIN') {
      return { name: 'wallet-outline' as const, bg: '#FEF3C7', color: '#D97706' };
    }
    return { name: 'sparkles-outline' as const, bg: '#DCFCE7', color: '#16A34A' };
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable style={styles.backButton} onPress={() => router.back()}>
          <Ionicons name="arrow-back-outline" size={22} color="#4C1D95" />
        </Pressable>
        <Text style={styles.title}>Notifications</Text>
        <Pressable
          style={[styles.markAllBtn, unreadCount === 0 && { opacity: 0.45 }]}
          disabled={unreadCount === 0}
          onPress={handleMarkAllRead}>
          <Text style={styles.markAllText}>Mark read</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        {/* Filter Chips */}
        <View style={styles.filterRow}>
          {(['ALL', 'UNREAD', 'SWAP', 'COIN'] as const).map((tab) => {
            const active = activeFilter === tab;
            const label =
              tab === 'ALL'
                ? 'All'
                : tab === 'UNREAD'
                ? `Unread (${unreadCount})`
                : tab === 'SWAP'
                ? 'Swaps'
                : 'Coins';
            return (
              <Pressable
                key={tab}
                onPress={() => setActiveFilter(tab)}
                style={[styles.filterChip, active && styles.filterChipActive]}>
                <Text
                  style={[
                    styles.filterChipText,
                    active && styles.filterChipTextActive,
                  ]}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Notifications List */}
        {loading ? (
          <ActivityIndicator
            size="large"
            color="#7C3AED"
            style={{ marginTop: 48 }}
          />
        ) : filteredList.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="notifications-off-outline" size={28} color="#7C3AED" />
            </View>
            <Text style={styles.emptyTitle}>You&apos;re all caught up</Text>
            <Text style={styles.emptyText}>
              No notifications match this filter right now.
            </Text>
          </View>
        ) : (
          <View style={styles.listContainer}>
            {filteredList.map((item) => {
              const iconCfg = getCategoryIcon(item.category);
              return (
                <Pressable
                  key={item.id}
                  onPress={() => handleOpenNotification(item)}
                  style={[
                    styles.notifCard,
                    item.unread && styles.notifCardUnread,
                  ]}>
                  <View
                    style={[
                      styles.categoryIconBox,
                      { backgroundColor: iconCfg.bg },
                    ]}>
                    <Ionicons
                      name={iconCfg.name}
                      size={20}
                      color={iconCfg.color}
                    />
                  </View>

                  <View style={styles.notifBodyCol}>
                    <View style={styles.notifTopRow}>
                      <Text style={styles.notifTitle} numberOfLines={1}>
                        {item.title}
                      </Text>
                      <Text style={styles.notifTime}>{item.timestamp}</Text>
                    </View>
                    <Text style={styles.notifBody}>{item.body}</Text>
                  </View>

                  {item.unread && <View style={styles.unreadDot} />}
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>

      <Navigation />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#FAF5FF',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E9D5FF',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: '#1E1B4B',
  },
  markAllBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#EDE9FE',
  },
  markAllText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#7C3AED',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 100,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 18,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E9D5FF',
  },
  filterChipActive: {
    backgroundColor: '#7C3AED',
    borderColor: '#7C3AED',
  },
  filterChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#4C1D95',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },
  listContainer: {
    gap: 12,
  },
  notifCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E9D5FF',
  },
  notifCardUnread: {
    backgroundColor: '#F5F3FF',
    borderColor: '#C4B5FD',
  },
  categoryIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifBodyCol: {
    flex: 1,
  },
  notifTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
    gap: 8,
  },
  notifTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1E1B4B',
    flex: 1,
  },
  notifTime: {
    fontSize: 11,
    color: '#6B7280',
    fontWeight: '500',
  },
  notifBody: {
    fontSize: 13,
    color: '#4B5563',
    lineHeight: 18,
  },
  unreadDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#7C3AED',
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E9D5FF',
    marginTop: 12,
  },
  emptyIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#F3E8FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1E1B4B',
    marginBottom: 4,
  },
  emptyText: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
  },
});