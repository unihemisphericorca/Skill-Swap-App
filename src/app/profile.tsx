import { MaterialCommunityIcons } from '@expo/vector-icons';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/auth_context';
import { supabase } from '../lib/supabase';
import Navigation from './navbar';

// Alert.alert does nothing on the web build, so show a browser alert there.
function showMessage(title: string, message: string) {
  if (Platform.OS === 'web') {
    window.alert(message);
  } else {
    Alert.alert(title, message);
  }
}

interface UserProfile {
  full_name: string;
  email: string;
  bio: string | null;
  coin_balance: number;
  trust_rating: number;
  avatar_url?: string | null;
}

interface UserSkillItem {
  id: number;
  skill_id: number;
  type: 'OFFERED' | 'WANTED';
  proficiency_level: string | null;
  coin_request: number | null;
  skill?: {
    name: string;
  } | null;
}

interface CatalogSkill {
  id: number;
  name: string;
}

const PROFICIENCY_LEVELS = ['Beginner', 'Intermediate', 'Advanced'];

function getAvatarUri(name?: string, avatarUrl?: string | null): string {
  if (avatarUrl && avatarUrl.trim().length > 0) return avatarUrl;
  const encoded = encodeURIComponent(name || 'User');
  return `https://ui-avatars.com/api/?name=${encoded}&background=7C3AED&color=FFFFFF&bold=true&size=200`;
}

export default function Profile() {
  const { userId, session } = useAuth();
  const router = useRouter();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [skills, setSkills] = useState<UserSkillItem[]>([]);
  const [catalogSkills, setCatalogSkills] = useState<CatalogSkill[]>([]);
  const [loading, setLoading] = useState(true);

  // Bio editing state
  const [isEditingBio, setIsEditingBio] = useState(false);
  const [bioDraft, setBioDraft] = useState('');
  const [savingBio, setSavingBio] = useState(false);

  // Skill modal state ('OFFERED' | 'WANTED' | null)
  const [editingSkillType, setEditingSkillType] = useState<'OFFERED' | 'WANTED' | null>(null);
  const [selectedSkillId, setSelectedSkillId] = useState<number | null>(null);
  const [skillSearchText, setSkillSearchText] = useState('');
  const [selectedLevel, setSelectedLevel] = useState<string>('Intermediate');
  const [coinRequestDraft, setCoinRequestDraft] = useState('20');
  const [savingSkill, setSavingSkill] = useState(false);

  useEffect(() => {
    if (!userId) return;

    async function retrieveProfileAndSkills() {
      setLoading(true);
      const [profileRes, skillsRes, catalogRes] = await Promise.all([
        supabase
          .from('users')
          // Emails are private in the database; your own comes from your login.
          .select('full_name, bio, coin_balance, trust_rating, avatar_url')
          .eq('id', userId)
          .maybeSingle(),
        supabase
          .from('offered_skills')
          .select(
            'id, skill_id, type, proficiency_level, coin_request, skill:skills!skill_id(name)'
          )
          .eq('user_id', userId)
          .order('id', { ascending: false }),
        supabase
          .from('skills')
          .select('id, name')
          .order('name', { ascending: true }),
      ]);

      if (profileRes.error) {
        console.error('Failed to retrieve profile:', profileRes.error.message);
      } else {
        setProfile(
          profileRes.data
            ? ({ ...profileRes.data, email: session?.user.email ?? '' } as UserProfile)
            : null
        );
        setBioDraft(profileRes.data?.bio ?? '');
      }

      if (skillsRes.error) {
        console.error('Failed to retrieve user skills:', skillsRes.error.message);
      } else {
        setSkills((skillsRes.data as unknown as UserSkillItem[]) || []);
      }

      if (!catalogRes.error && catalogRes.data) {
        setCatalogSkills(catalogRes.data);
      }

      setLoading(false);
    }

    retrieveProfileAndSkills();
  }, [userId, session?.user.email]);

  async function handleSaveBio() {
    if (!userId) return;
    setSavingBio(true);
    const trimmedBio = bioDraft.trim();

    const { error } = await supabase
      .from('users')
      .update({ bio: trimmedBio })
      .eq('id', userId);

    setSavingBio(false);

    if (error) {
      showMessage('Update Failed', error.message);
      return;
    }

    setProfile((prev) => (prev ? { ...prev, bio: trimmedBio } : prev));
    setIsEditingBio(false);
  }

  function openSkillModal(type: 'OFFERED' | 'WANTED') {
    setEditingSkillType(type);
    setSelectedSkillId(null);
    setSkillSearchText('');
    setSelectedLevel('Intermediate');
    setCoinRequestDraft('20');
  }

  async function handleAddSkill() {
    if (!userId || !editingSkillType) return;

    const cleanName = skillSearchText.trim();
    if (!selectedSkillId && cleanName.length === 0) {
      showMessage('Enter a Skill', 'Please type or select a skill name.');
      return;
    }

    let targetSkillId = selectedSkillId;
    let targetSkillName =
      catalogSkills.find((s) => s.id === selectedSkillId)?.name ?? cleanName;

    setSavingSkill(true);

    // If no suggestion chip was tapped, match existing catalog case-insensitively or create a new skill
    if (!targetSkillId) {
      const existing = catalogSkills.find(
        (s) => s.name.toLowerCase() === cleanName.toLowerCase()
      );

      if (existing) {
        targetSkillId = existing.id;
        targetSkillName = existing.name;
      } else {
        const { data: insertedSkill, error: insertSkillErr } = await supabase
          .from('skills')
          .insert({ name: cleanName })
          .select('id, name')
          .single();

        if (insertSkillErr || !insertedSkill) {
          setSavingSkill(false);
          showMessage('Error', insertSkillErr?.message || 'Could not create skill.');
          return;
        }

        targetSkillId = insertedSkill.id;
        targetSkillName = insertedSkill.name;
        setCatalogSkills((prev) => [...prev, insertedSkill]);
      }
    }

    const coinValue =
      editingSkillType === 'OFFERED' ? Math.max(0, Math.floor(Number(coinRequestDraft) || 0)) : null;

    const { data: newRow, error: linkErr } = await supabase
      .from('offered_skills')
      .insert({
        user_id: userId,
        skill_id: targetSkillId,
        type: editingSkillType,
        proficiency_level: selectedLevel,
        coin_request: coinValue,
      })
      .select('id, skill_id, type, proficiency_level, coin_request')
      .single();

    setSavingSkill(false);

    if (linkErr || !newRow) {
      showMessage('Save Failed', linkErr?.message || 'Could not save skill.');
      return;
    }

    const hydratedRow: UserSkillItem = {
      ...(newRow as UserSkillItem),
      skill: { name: targetSkillName },
    };

    setSkills((prev) => [hydratedRow, ...prev]);
    setSelectedSkillId(null);
    setSkillSearchText('');
  }

  async function handleRemoveSkill(rowId: number) {
    const { error } = await supabase
      .from('offered_skills')
      .delete()
      .eq('id', rowId);

    if (error) {
      showMessage('Remove Failed', error.message);
      return;
    }

    setSkills((prev) => prev.filter((item) => item.id !== rowId));
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
    router.replace('/');
  }

  const offeredSkills = skills.filter(
    (s) => s.type?.toUpperCase() === 'OFFERED'
  );
  const wantedSkills = skills.filter(
    (s) => s.type?.toUpperCase() === 'WANTED'
  );

  const modalSkillsList =
    editingSkillType === 'OFFERED' ? offeredSkills : wantedSkills;

  // Live autocomplete matches as user types
  const normalizedQuery = skillSearchText.trim().toLowerCase();
  const matchingCatalogSkills =
    normalizedQuery.length === 0
      ? []
      : catalogSkills
          .filter((cat) => cat.name.toLowerCase().includes(normalizedQuery))
          .slice(0, 6);

  const hasExactCatalogMatch = catalogSkills.some(
    (cat) => cat.name.toLowerCase() === normalizedQuery
  );

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      {/* Centered Header */}
      <View style={styles.header}>
        <Text style={styles.title}>Profile</Text>
        <Pressable
          style={styles.iconButton}
          onPress={() => router.push('/notifications')}>
          <Ionicons name="notifications-outline" size={22} color="#4C1D95" />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        {loading ? (
          <ActivityIndicator
            size="large"
            color="#7C3AED"
            style={{ marginTop: 40 }}
          />
        ) : !profile ? (
          <View style={styles.card}>
            <Text style={styles.emptyText}>Profile information not found.</Text>
          </View>
        ) : (
          <>
            {/* Profile Hero Card */}
            <View style={styles.profileHeroCard}>
              <View style={styles.coverBanner}>
                <Image
                  source={{
                    uri: 'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=800&q=80',
                  }}
                  style={styles.coverImage}
                />
                <View style={styles.coverOverlay} />
                <View style={styles.memberBadge}>
                  <Ionicons name="shield-checkmark" size={13} color="#FFFFFF" />
                  <Text style={styles.memberBadgeText}>Verified Member</Text>
                </View>
              </View>

              <View style={styles.avatarWrapper}>
                <Image
                  source={{
                    uri: getAvatarUri(profile.full_name, profile.avatar_url),
                  }}
                  style={styles.avatarImage}
                />
                <View style={styles.onlineDot} />
              </View>

              <Text style={styles.name}>{profile.full_name}</Text>
              <Text style={styles.email}>{profile.email}</Text>
            </View>

            {/* Stats Row */}
            <View style={styles.statsRow}>
              <View style={styles.coinStatCard}>
                <MaterialCommunityIcons
                  name="circle-multiple"
                  size={68}
                  color="rgba(255, 255, 255, 0.08)"
                  style={styles.cardWatermark}
                />
                <View style={styles.coinIconCircle}>
                  <MaterialCommunityIcons
                    name="circle-multiple"
                    size={22}
                    color="#FACC15"
                  />
                </View>
                <Text style={styles.coinStatValue}>
                  {profile.coin_balance ?? 0}
                </Text>
                <Text style={styles.coinStatLabel}>Skill Coins</Text>
              </View>

              <View style={styles.ratingStatCard}>
                <View style={styles.ratingIconCircle}>
                  <Ionicons name="star" size={22} color="#7C3AED" />
                </View>
                <Text style={styles.ratingStatValue}>
                  {Number(profile.trust_rating ?? 5).toFixed(2)}
                </Text>
                <Text style={styles.ratingStatLabel}>Trust Rating</Text>
              </View>
            </View>

            {/* Illustrated SkillSwap Community Banner */}
            <View style={styles.journeyCard}>
              <Image
                source={{
                  uri: 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=300&q=80',
                }}
                style={styles.journeyImage}
              />
              <View style={styles.journeyTextCol}>
                <Text style={styles.journeyTag}>SKILLSWAP MENTOR</Text>
                <Text style={styles.journeyTitle}>
                  Share Skills & Build Trust
                </Text>
                <Text style={styles.journeySubtitle}>
                  Complete sessions on time to grow your rating and earn coins.
                </Text>
              </View>
            </View>

            {/* Editable Bio Card */}
            <View style={styles.card}>
              <View style={styles.skillSectionHeader}>
                <View style={styles.bioHeaderRowNoMargin}>
                  <View style={styles.bioIconCircle}>
                    <Ionicons
                      name="person-circle-outline"
                      size={18}
                      color="#7C3AED"
                    />
                  </View>
                  <Text style={styles.sectionLabel}>About Me</Text>
                </View>

                {!isEditingBio && (
                  <Pressable
                    style={styles.cardEditBtn}
                    onPress={() => {
                      setBioDraft(profile.bio ?? '');
                      setIsEditingBio(true);
                    }}
                    hitSlop={6}>
                    <Ionicons name="pencil-outline" size={15} color="#7C3AED" />
                  </Pressable>
                )}
              </View>

              {isEditingBio ? (
                <View style={styles.editBioContainer}>
                  <TextInput
                    style={styles.bioInput}
                    multiline
                    numberOfLines={3}
                    placeholder="Write a short bio about your skills and learning goals..."
                    placeholderTextColor="#94A3B8"
                    value={bioDraft}
                    onChangeText={setBioDraft}
                  />
                  <View style={styles.editActionRow}>
                    <Pressable
                      style={styles.cancelEditBtn}
                      onPress={() => setIsEditingBio(false)}
                      disabled={savingBio}>
                      <Text style={styles.cancelEditText}>Cancel</Text>
                    </Pressable>
                    <Pressable
                      style={styles.saveEditBtn}
                      onPress={handleSaveBio}
                      disabled={savingBio}>
                      <Text style={styles.saveEditText}>
                        {savingBio ? 'Saving...' : 'Save'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <Text style={styles.bioText}>
                  {profile.bio && profile.bio.trim().length > 0
                    ? profile.bio
                    : 'No bio added yet.'}
                </Text>
              )}
            </View>

            {/* Skills Offered Card */}
            <View style={styles.card}>
              <View style={styles.skillSectionHeader}>
                <View style={styles.bioHeaderRowNoMargin}>
                  <View style={styles.bioIconCircle}>
                    <Ionicons name="school-outline" size={17} color="#7C3AED" />
                  </View>
                  <Text style={styles.sectionLabel}>
                    Skills Offered ({offeredSkills.length})
                  </Text>
                </View>

                <Pressable
                  style={styles.cardEditBtn}
                  onPress={() => openSkillModal('OFFERED')}
                  hitSlop={6}>
                  <Ionicons name="pencil-outline" size={15} color="#7C3AED" />
                </Pressable>
              </View>

              {offeredSkills.length === 0 ? (
                <Text style={styles.emptySkillText}>
                  No offered skills listed yet.
                </Text>
              ) : (
                <View style={styles.skillChipWrap}>
                  {offeredSkills.map((item) => (
                    <View key={item.id} style={styles.offeredSkillChip}>
                      <Text style={styles.offeredSkillName}>
                        {item.skill?.name ?? 'Skill'}
                      </Text>
                      {item.proficiency_level ? (
                        <View style={styles.levelTag}>
                          <Text style={styles.levelTagText}>
                            {item.proficiency_level}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* Skills Wanted Card */}
            <View style={styles.card}>
              <View style={styles.skillSectionHeader}>
                <View style={styles.bioHeaderRowNoMargin}>
                  <View style={styles.wantedIconCircle}>
                    <Ionicons
                      name="sparkles-outline"
                      size={17}
                      color="#B45309"
                    />
                  </View>
                  <Text style={styles.wantedSectionLabel}>
                    Skills Wanted ({wantedSkills.length})
                  </Text>
                </View>

                <Pressable
                  style={styles.cardEditWantedBtn}
                  onPress={() => openSkillModal('WANTED')}
                  hitSlop={6}>
                  <Ionicons name="pencil-outline" size={15} color="#B45309" />
                </Pressable>
              </View>

              {wantedSkills.length === 0 ? (
                <Text style={styles.emptySkillText}>
                  No wanted skills listed yet.
                </Text>
              ) : (
                <View style={styles.skillChipWrap}>
                  {wantedSkills.map((item) => (
                    <View key={item.id} style={styles.wantedSkillChip}>
                      <Ionicons
                        name="bookmark-outline"
                        size={13}
                        color="#B45309"
                      />
                      <Text style={styles.wantedSkillName}>
                        {item.skill?.name ?? 'Skill'}
                      </Text>
                      {item.proficiency_level ? (
                        <Text style={styles.wantedLevelText}>
                          · {item.proficiency_level}
                        </Text>
                      ) : null}
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* Sign Out Button */}
            <Pressable style={styles.signOutButton} onPress={handleSignOut}>
              <Ionicons name="log-out-outline" size={20} color="#DC2626" />
              <Text style={styles.signOutText}>Sign Out</Text>
            </Pressable>
          </>
        )}
      </ScrollView>

      {/* Edit Skills Modal with Live Autocomplete */}
      <Modal
        visible={editingSkillType !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setEditingSkillType(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingSkillType === 'OFFERED'
                  ? 'Edit Skills Offered'
                  : 'Edit Skills Wanted'}
              </Text>
              <Pressable onPress={() => setEditingSkillType(null)}>
                <Ionicons name="close" size={24} color="#4C1D95" />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled">
              {/* Current Skills List with Remove Button */}
              <Text style={styles.modalSubLabel}>Current Skills</Text>
              {modalSkillsList.length === 0 ? (
                <Text style={styles.emptySkillText}>None added yet.</Text>
              ) : (
                <View style={styles.modalChipList}>
                  {modalSkillsList.map((item) => (
                    <View key={item.id} style={styles.modalRemovableChip}>
                      <Text style={styles.offeredSkillName}>
                        {item.skill?.name ?? 'Skill'}
                        {item.proficiency_level ? ` (${item.proficiency_level})` : ''}
                      </Text>
                      <Pressable
                        onPress={() => handleRemoveSkill(item.id)}
                        hitSlop={6}>
                        <Ionicons name="close-circle" size={18} color="#DC2626" />
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}

              {/* Search / Type Skill Input */}
              <Text style={[styles.modalSubLabel, { marginTop: 16 }]}>
                Search or Type a Skill
              </Text>
              <View style={styles.searchInputWrap}>
                <Ionicons name="search-outline" size={18} color="#7C3AED" />
                <TextInput
                  style={styles.modalSearchInput}
                  placeholder="Type a skill (e.g. Python, Guitar, UI Design)..."
                  placeholderTextColor="#94A3B8"
                  value={skillSearchText}
                  onChangeText={(txt) => {
                    setSkillSearchText(txt);
                    setSelectedSkillId(null);
                  }}
                />
                {skillSearchText.length > 0 && (
                  <Pressable
                    onPress={() => {
                      setSkillSearchText('');
                      setSelectedSkillId(null);
                    }}>
                    <Ionicons name="close-circle" size={18} color="#94A3B8" />
                  </Pressable>
                )}
              </View>

              {/* Live Relevant Suggestions Dropdown */}
              {normalizedQuery.length > 0 && (
                <View style={styles.suggestionsBox}>
                  {matchingCatalogSkills.map((cat) => {
                    const isSelected = selectedSkillId === cat.id;
                    return (
                      <Pressable
                        key={cat.id}
                        onPress={() => {
                          setSelectedSkillId(cat.id);
                          setSkillSearchText(cat.name);
                        }}
                        style={[
                          styles.suggestionRow,
                          isSelected && styles.suggestionRowActive,
                        ]}>
                        <Ionicons
                          name={isSelected ? 'checkmark-circle' : 'sparkles-outline'}
                          size={16}
                          color="#7C3AED"
                        />
                        <Text style={styles.suggestionText}>{cat.name}</Text>
                      </Pressable>
                    );
                  })}

                  {!hasExactCatalogMatch && (
                    <View style={styles.newSkillHintRow}>
                      <Ionicons name="add-circle-outline" size={16} color="#5B21B6" />
                      <Text style={styles.newSkillHintText}>
                        Will add &quot;{skillSearchText.trim()}&quot; as a new skill
                      </Text>
                    </View>
                  )}
                </View>
              )}

              {/* Proficiency Level */}
              <Text style={[styles.modalSubLabel, { marginTop: 14 }]}>
                Proficiency Level
              </Text>
              <View style={styles.levelRow}>
                {PROFICIENCY_LEVELS.map((lvl) => {
                  const active = selectedLevel === lvl;
                  return (
                    <Pressable
                      key={lvl}
                      onPress={() => setSelectedLevel(lvl)}
                      style={[
                        styles.levelSelectBtn,
                        active && styles.levelSelectBtnActive,
                      ]}>
                      <Text
                        style={[
                          styles.levelSelectText,
                          active && styles.levelSelectTextActive,
                        ]}>
                        {lvl}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Optional Coin Rate for Offered Skills */}
              {editingSkillType === 'OFFERED' && (
                <>
                  <Text style={[styles.modalSubLabel, { marginTop: 14 }]}>
                    Skill Coins per Session
                  </Text>
                  <TextInput
                    style={styles.modalInput}
                    keyboardType="numeric"
                    placeholder="20"
                    placeholderTextColor="#94A3B8"
                    value={coinRequestDraft}
                    onChangeText={setCoinRequestDraft}
                  />
                </>
              )}

              <Pressable
                style={[styles.addSkillBtn, savingSkill && { opacity: 0.6 }]}
                onPress={handleAddSkill}
                disabled={savingSkill}>
                <Ionicons name="add-circle-outline" size={20} color="#FFFFFF" />
                <Text style={styles.addSkillBtnText}>
                  {savingSkill ? 'Adding...' : 'Add Skill'}
                </Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>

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
    position: 'relative',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#1E1B4B',
  },
  iconButton: {
    position: 'absolute',
    right: 20,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E9D5FF',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 100,
    gap: 16,
  },
  profileHeroCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingBottom: 22,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E9D5FF',
    overflow: 'hidden',
  },
  coverBanner: {
    width: '100%',
    height: 104,
    position: 'relative',
    backgroundColor: '#7C3AED',
  },
  coverImage: {
    width: '100%',
    height: '100%',
  },
  coverOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(109, 40, 217, 0.55)',
  },
  memberBadge: {
    position: 'absolute',
    top: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(30, 27, 75, 0.65)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  memberBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  avatarWrapper: {
    marginTop: -44,
    position: 'relative',
    marginBottom: 10,
  },
  avatarImage: {
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    backgroundColor: '#7C3AED',
  },
  onlineDot: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#22C55E',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
  },
  name: {
    fontSize: 21,
    fontWeight: '800',
    color: '#1E1B4B',
  },
  email: {
    fontSize: 13,
    color: '#6B7280',
    marginTop: 3,
    fontWeight: '500',
  },
  statsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  coinStatCard: {
    flex: 1,
    backgroundColor: '#4C1D95',
    borderRadius: 18,
    padding: 16,
    alignItems: 'center',
    overflow: 'hidden',
    position: 'relative',
    gap: 4,
  },
  cardWatermark: {
    position: 'absolute',
    right: -12,
    top: -10,
  },
  coinIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(250, 204, 21, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(250, 204, 21, 0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coinStatValue: {
    fontSize: 24,
    fontWeight: '800',
    color: '#FFFFFF',
    marginTop: 4,
  },
  coinStatLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#DDD6FE',
  },
  ratingStatCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E9D5FF',
    gap: 4,
  },
  ratingIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#F3E8FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ratingStatValue: {
    fontSize: 24,
    fontWeight: '800',
    color: '#1E1B4B',
    marginTop: 4,
  },
  ratingStatLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
  },
  journeyCard: {
    backgroundColor: '#EDE9FE',
    borderRadius: 18,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: '#DDD6FE',
  },
  journeyImage: {
    width: 68,
    height: 68,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#C4B5FD',
  },
  journeyTextCol: {
    flex: 1,
  },
  journeyTag: {
    fontSize: 10,
    fontWeight: '800',
    color: '#7C3AED',
    letterSpacing: 0.6,
    marginBottom: 3,
  },
  journeyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1E1B4B',
    marginBottom: 3,
  },
  journeySubtitle: {
    fontSize: 12,
    color: '#5B21B6',
    lineHeight: 16,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E9D5FF',
  },
  bioHeaderRowNoMargin: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bioIconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#F3E8FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  wantedIconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#5B21B6',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  wantedSectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#92400E',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  skillSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  cardEditBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#F3E8FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardEditWantedBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  editBioContainer: {
    gap: 10,
  },
  bioInput: {
    backgroundColor: '#FAF5FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    color: '#1E1B4B',
    minHeight: 80,
    textAlignVertical: 'top',
  },
  editActionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  cancelEditBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#F3F4F6',
  },
  cancelEditText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#4B5563',
  },
  saveEditBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#7C3AED',
  },
  saveEditText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  skillChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  offeredSkillChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FAF5FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 12,
  },
  offeredSkillName: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#1E1B4B',
  },
  levelTag: {
    backgroundColor: '#EDE9FE',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  levelTagText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#6D28D9',
    textTransform: 'capitalize',
  },
  wantedSkillChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 12,
  },
  wantedSkillName: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#78350F',
  },
  wantedLevelText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#B45309',
    textTransform: 'capitalize',
  },
  emptySkillText: {
    fontSize: 13.5,
    color: '#6B7280',
  },
  bioText: {
    fontSize: 15,
    lineHeight: 22,
    color: '#1E1B4B',
  },
  emptyText: {
    fontSize: 14,
    color: '#6B7280',
    textAlign: 'center',
  },
  signOutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 14,
    paddingVertical: 14,
    marginTop: 4,
  },
  signOutText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#DC2626',
  },
  // Modal Styles
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(30, 27, 75, 0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#1E1B4B',
  },
  modalSubLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#5B21B6',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 8,
  },
  modalChipList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  modalRemovableChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FAF5FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
  },
  searchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FAF5FF',
    borderWidth: 1,
    borderColor: '#E9D5FF',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 46,
  },
  modalSearchInput: {
    flex: 1,
    fontSize: 14,
    color: '#1E1B4B',
  },
  suggestionsBox: {
    marginTop: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    borderRadius: 12,
    overflow: 'hidden',
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: '#F3E8FF',
  },
  suggestionRowActive: {
    backgroundColor: '#F3E8FF',
  },
  suggestionText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1E1B4B',
  },
  newSkillHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#FAF5FF',
  },
  newSkillHintText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#5B21B6',
  },
  modalInput: {
    backgroundColor: '#FAF5FF',
    borderWidth: 1,
    borderColor: '#E9D5FF',
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 44,
    fontSize: 14,
    color: '#1E1B4B',
  },
  levelRow: {
    flexDirection: 'row',
    gap: 8,
  },
  levelSelectBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#FAF5FF',
    borderWidth: 1,
    borderColor: '#E9D5FF',
    alignItems: 'center',
  },
  levelSelectBtnActive: {
    backgroundColor: '#7C3AED',
    borderColor: '#7C3AED',
  },
  levelSelectText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#4C1D95',
  },
  levelSelectTextActive: {
    color: '#FFFFFF',
  },
  addSkillBtn: {
    marginTop: 18,
    marginBottom: 12,
    backgroundColor: '#7C3AED',
    borderRadius: 14,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  addSkillBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});