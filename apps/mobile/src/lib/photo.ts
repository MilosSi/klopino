import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import type { PickedPhoto } from './disputes';

/** Long-edge cap before upload — dispute photos are evidence, not wallpapers. */
const MAX_WIDTH = 1600;

/**
 * Pick a photo (library) and downscale it client-side (shrink BEFORE the
 * presigned upload). null = the buyer cancelled the picker or denied access.
 */
export async function pickPhoto(fileName: string): Promise<PickedPhoto | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: 'images',
    quality: 1,
  });
  const asset = result.assets?.[0];
  if (result.canceled || !asset) return null;

  const context = ImageManipulator.manipulate(asset.uri);
  if (asset.width > MAX_WIDTH) {
    context.resize({ width: MAX_WIDTH });
  }
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
  return {
    uri: saved.uri,
    fileName: `${fileName}.jpg`,
    contentType: 'image/jpeg',
    ext: 'jpg',
  };
}
