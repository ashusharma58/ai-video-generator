/** The cover is taken near the end of a scene, when everything in it has been drawn. Null for a scene that is not there. */
export function coverSeconds({scenes, seconds}: {scenes: {id: string; start: number}[]; seconds: number}, sceneId: string): number | null {
  const at = scenes.findIndex((s) => s.id === sceneId);
  return at < 0 ? null : Math.max(scenes[at].start, (scenes[at + 1]?.start ?? seconds) - 0.6);
}
