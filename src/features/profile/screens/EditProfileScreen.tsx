import { Camera, Mail, MapPin, Phone, User } from 'lucide-react-native';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import type { RootScreenProps } from '@/app/navigation/types';
import { Avatar } from '@/components/common/Avatar';
import { AppText } from '@/components/common/AppText';
import { Button } from '@/components/common/Button';
import { Chip } from '@/components/common/Chip';
import { TextField } from '@/components/common/TextField';
import { Touchable } from '@/components/common/Touchable';
import { ScreenHeader } from '@/components/layouts/ScreenHeader';
import { Screen } from '@/components/layouts/Screen';
import { mimeFor } from '@/services/upload/media';
import { UploadCancelledError, useS3Upload } from '@/services/upload/useS3Upload';
import { useUpdateMyProfileMutation } from '@/store/api/authApi';
import { useAppSelector } from '@/store/hooks';
import { selectProfile } from '@/store/slices/authSlice';
import { getErrorMessage } from '@/utils/apiError';
import { colors, GUTTER } from '@/theme';
import type { Gender } from '@/types/models';
import { pickImage } from '@/utils/pickers';

const GENDERS: { key: Gender; label: string }[] = [
  { key: 'Male', label: 'Male' },
  { key: 'Female', label: 'Female' },
  { key: 'Other', label: 'Other' },
];

const NAME_MAX = 100;

/**
 * Edit profile — live (`/normal-user/update-profile` or `/creator/update-profile` by role).
 * A new photo is uploaded to S3 first (presign, category `profile_image`), then the JSON is saved;
 * the server's saved profile replaces the stored one.
 */
export function EditProfileScreen({ navigation }: RootScreenProps<'EditProfile'>) {
  const profile = useAppSelector(selectProfile);
  const [updateMyProfile] = useUpdateMyProfileMutation();
  const { upload } = useS3Upload();
  const [name, setName] = useState(profile?.name ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [address, setAddress] = useState(profile?.address ?? '');
  const [gender, setGender] = useState<Gender | undefined>(profile?.gender);
  /** Shown photo: the saved URL, or a newly picked local file (uploaded on save). */
  const [image, setImage] = useState(profile?.profile_image);
  const [picked, setPicked] = useState<{ uri: string; mimeType: string } | null>(null);
  const [saving, setSaving] = useState<'idle' | 'uploading' | 'saving'>('idle');
  const [error, setError] = useState<string>();
  const [formError, setFormError] = useState<string>();
  const busy = saving !== 'idle';

  const changePhoto = async () => {
    const file = await pickImage();
    if (!file) return;
    setImage(file.uri);
    setPicked({ uri: file.uri, mimeType: mimeFor(file.uri, file.mimeType, 'image/jpeg') });
    setFormError(undefined);
  };

  const save = async () => {
    if (!name.trim()) {
      setError('Name is required');
      return;
    }
    setFormError(undefined);
    try {
      let profileImage: string | undefined;
      if (picked) {
        setSaving('uploading');
        profileImage = await upload({ uri: picked.uri, mimeType: picked.mimeType, category: 'profile_image' });
      }
      setSaving('saving');
      await updateMyProfile({
        name: name.trim(),
        phone: phone.trim(),
        address: address.trim(),
        ...(gender ? { gender } : {}),
        ...(profileImage ? { profile_image: profileImage } : {}),
      }).unwrap();
      navigation.goBack();
    } catch (e) {
      if (e instanceof UploadCancelledError) return;
      setFormError(getErrorMessage(e, 'Couldn’t save your profile. Please try again.'));
      setSaving('idle');
    }
  };

  return (
    <Screen>
      <ScreenHeader title="Edit profile" />
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: GUTTER, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
          <View className="mb-8 items-center">
            <Touchable onPress={() => void changePhoto()} disabled={busy} accessibilityLabel="Change profile photo">
              <Avatar uri={image} name={name || 'You'} size={112} ring />
              <View className="absolute bottom-1 right-1 h-9 w-9 items-center justify-center rounded-full border-2 border-ink-900 bg-white">
                <Camera size={16} color={colors.black} />
              </View>
            </Touchable>
            <AppText variant="caption" tone="muted" className="mt-3">
              {saving === 'uploading' ? 'Uploading photo…' : 'Tap to change photo'}
            </AppText>
          </View>

          <View className="gap-5">
            <TextField
              label="Full name"
              icon={User}
              value={name}
              onChangeText={(t) => {
                setName(t);
                setError(undefined);
              }}
              error={error}
              autoCapitalize="words"
              maxLength={NAME_MAX}
              editable={!busy}
            />
            <TextField label="Email" icon={Mail} value={profile?.email} editable={false} hint="Email can’t be changed" />
            <TextField label="Phone" icon={Phone} value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={30} editable={!busy} />
            <TextField label="Location" icon={MapPin} value={address} onChangeText={setAddress} placeholder="City, Country" maxLength={200} editable={!busy} />
            <View>
              <AppText variant="label" tone="secondary" className="mb-2">
                Gender
              </AppText>
              <View className="flex-row gap-2">
                {GENDERS.map((g) => (
                  <Chip key={g.key} label={g.label} selected={gender === g.key} onPress={() => !busy && setGender(g.key)} />
                ))}
              </View>
            </View>
          </View>

          {formError ? (
            <AppText variant="caption" tone="live" className="mt-6" accessibilityRole="alert">
              {formError}
            </AppText>
          ) : null}
          <Button label="Save changes" onPress={() => void save()} loading={busy} disabled={busy} size="lg" className={formError ? 'mt-4' : 'mt-10'} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
