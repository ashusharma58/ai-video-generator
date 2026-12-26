import {Composition, registerRoot} from 'remotion';
import {FPS, HEIGHT, WIDTH} from '../timeline';
import {SceneView, type SceneProps} from './Scene';

// Scenes are rendered one at a time so a revision only redraws what changed.
registerRoot(() => (
  <Composition
    id="scene" component={SceneView} width={WIDTH} height={HEIGHT} fps={FPS} durationInFrames={1}
    defaultProps={{} as SceneProps}
    calculateMetadata={({props}) => ({durationInFrames: props.timed?.frames ?? 1})}
  />
));
