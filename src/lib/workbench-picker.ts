import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import type { uploadPaperFile } from '@/api/tpaper';

export type PickedWorkbenchFile = Parameters<typeof uploadPaperFile>[0];
export type WorkbenchSelection = Promise<PickedWorkbenchFile | null>;

const documentTypes = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/*',
  'text/plain',
];

export async function pickWorkbenchFile(kind: 'file' | 'camera' | 'photos'): WorkbenchSelection {
  if (kind === 'file') {
    const result = await DocumentPicker.getDocumentAsync({ type: documentTypes, copyToCacheDirectory: true });
    const asset = result.assets?.[0];
    return asset ? { uri: asset.uri, name: asset.name, mimeType: asset.mimeType } : null;
  }

  if (kind === 'camera' && Platform.OS !== 'web') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error('请在系统设置中允许相机权限');
  }
  const openPicker = kind === 'camera' ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
  const result = await openPicker({ mediaTypes: ['images'], quality: 0.8 });
  const asset = result.assets?.[0];
  if (!asset) return null;
  const { uri, fileName, mimeType } = asset;
  return { uri, name: fileName || uri.split('/').pop() || '试卷.jpg', mimeType };
}
