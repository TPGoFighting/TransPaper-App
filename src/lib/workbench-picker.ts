import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import type { uploadPaperFile } from '@/api/tpaper';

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
    return result.assets.map((asset) => ({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType }));
  }

  if (kind === 'camera' && Platform.OS !== 'web') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error('请在系统设置中允许相机权限');
  }
  const result = kind === 'camera'
    ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 })
    : await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        orderedSelection: true,
        selectionLimit: 20,
        quality: 0.8,
      });
  if (result.canceled || !result.assets?.length) return [];
  return result.assets.map(({ uri, fileName, mimeType }, index) => ({
    uri,
    name: fileName || uri.split('/').pop() || `试卷_${index + 1}.jpg`,
    mimeType,
  }));
}
