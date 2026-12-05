import { StyleSheet, View } from 'react-native';

export function WhiteGridBackground() {
  return <View className="bg-canvas" style={StyleSheet.absoluteFill} pointerEvents="none" />;
}
