import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import type { uploadPaperFile } from '@/api/tpaper';
import { normalizeUploadFileName } from '@/api/upload-helpers';

export type PickedWorkbenchFile = Parameters<typeof uploadPaperFile>[0];
export type WorkbenchSelection = Promise<PickedWorkbenchFile[]>;

const documentTypes = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/*',
  'text/plain',
  'text/html',
  'application/xhtml+xml',
];

export async function pickWorkbenchFiles(kind: 'file' | 'camera' | 'photos'): WorkbenchSelection {
  if (kind === 'file') {
    const result = await DocumentPicker.getDocumentAsync({
      type: documentTypes,
      multiple: true,
      copyToCacheDirectory: true,
    });
    if (result.canceled || !result.assets?.length) return [];
    return result.assets.map(({ uri, name, mimeType }, index) => ({
      uri,
      name: normalizeUploadFileName(name, mimeType, `试卷_${index + 1}`),
      mimeType,
    }));
  }

  if (kind === 'camera' && Platform.OS !== 'web') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error('请在系统设置中允许相机权限');
  }
  // Full quality selects Expo's raw exporter on Android.
  const result = kind === 'camera'
    ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 })
    : await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        orderedSelection: true,
        selectionLimit: 20,
        quality: 1,
      });
  if (result.canceled || !result.assets?.length) return [];
  return result.assets.map(({ uri, fileName, mimeType }, index) => {
    const uriName = uri.startsWith('data:') ? undefined : uri.split(/[?#]/, 1)[0].split('/').pop();
    return {
      uri,
      name: normalizeUploadFileName(fileName?.trim() || uriName, mimeType, `试卷_${index + 1}`),
      mimeType,
    };
  });
}
