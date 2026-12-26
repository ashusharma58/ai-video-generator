import {collections} from './db';
import type {VideoJobDoc} from './records';
import {storage} from './storage';

type Owned = Pick<VideoJobDoc, 'ownerId' | 'projectId'>;
export const assetKey = ({ownerId, projectId}: Owned, name: string) => `${ownerId}/${projectId}/${name}`;

/** Stores a file for a project. Returns false, leaving nothing behind, when the project has been deleted. */
export async function saveAsset(owned: Owned, name: string, file: string, type: string): Promise<boolean> {
  const {assets, projects} = collections(), key = assetKey(owned, name);
  await assets.updateOne({_id: key}, {$setOnInsert: {ownerId: owned.ownerId, projectId: owned.projectId, doomed: false, createdAt: new Date()}}, {upsert: true});
  await storage().put(key, file, type);
  // The project may have been deleted before the row was written, or during the upload.
  if (await projects.countDocuments({_id: owned.projectId}) && await assets.countDocuments({_id: key, doomed: false})) return true;
  await storage().remove(key);
  await assets.deleteOne({_id: key});
  return false;
}

/** Removes files whose project has been deleted. Safe to repeat, and to run in several places at once. */
export async function sweepAssets() {
  const {assets} = collections();
  for await (const {_id} of assets.find({doomed: true})) {
    await storage().remove(_id);
    await assets.deleteOne({_id});
  }
}
