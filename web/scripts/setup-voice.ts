/** Installs the open-source stand-in voice into web/.data/voice. Needs Python 3.10 to 3.13. Not needed with ElevenLabs. */
import {execFileSync} from 'node:child_process';
import {createWriteStream, existsSync} from 'node:fs';
import {mkdir, rename} from 'node:fs/promises';
import path from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';

const home = path.resolve(import.meta.dirname, '../.data/voice'), models = path.join(home, 'models'), venv = path.join(home, 'python');
const python = path.join(venv, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const RELEASE = 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0';
await mkdir(models, {recursive: true});
if (!existsSync(python)) execFileSync(process.env.PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3'), ['-m', 'venv', venv], {stdio: 'inherit'});
execFileSync(python, ['-m', 'pip', 'install', '--quiet', 'kokoro-onnx', 'onnx', 'soundfile'], {stdio: 'inherit'});
for (const name of ['kokoro-v1.0.onnx', 'voices-v1.0.bin']) {
  const file = path.join(models, name);
  if (existsSync(file)) continue;
  console.log(`Downloading ${name}${name.endsWith('.onnx') ? ' (about 310 MB)' : ''}…`);
  const response = await fetch(`${RELEASE}/${name}`);
  if (!response.ok || !response.body) throw new Error(`Download failed (HTTP ${response.status})`);
  await pipeline(Readable.fromWeb(response.body as never), createWriteStream(`${file}.partial`));
  await rename(`${file}.partial`, file);
}
console.log('The stand-in voice is installed. Start the video worker with: npm run worker');
