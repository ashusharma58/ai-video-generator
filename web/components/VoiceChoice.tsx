'use client';
import {useEffect, useRef, useState} from 'react';
import {api} from '@/lib/client/api';
import {VOICES, voiceSampleFile, type Voice, type VoiceSampleView} from '@/lib/records';

export function VoiceChoice({value, onChange, disabled}: {value: Voice; onChange: (voice: Voice) => void; disabled?: boolean}) {
  /** Null until the answer arrives, so that nothing is claimed too early. */
  const [samples, setSamples] = useState<VoiceSampleView[] | null>(null);
  const [playing, setPlaying] = useState<Voice | null>(null), [failed, setFailed] = useState(false);
  const player = useRef<HTMLAudioElement>(null);
  // Choosing a narrator works without the samples, so a failure here stays quiet.
  useEffect(() => { api<VoiceSampleView[]>('GET', '/api/voices').then(setSamples).catch(() => {}); }, []);

  function listen({voice, recordedAt}: VoiceSampleView) {
    const audio = player.current!;
    setFailed(false);
    if (playing === voice) { audio.pause(); setPlaying(null); return; }
    audio.src = voiceSampleFile(voice, recordedAt);
    setPlaying(voice);
    // Choosing the other sample interrupts this one, which is not a failure.
    audio.play().catch((e: Error) => { if (e.name !== 'AbortError') { setPlaying(null); setFailed(true); } });
  }
  return (
    <fieldset className="voices" disabled={disabled}>
      <legend>Narrator</legend>
      {VOICES.map((v) => {
        const sample = samples?.find((s) => s.voice === v.id);
        return (
          <div key={v.id} className="voice">
            <label><input type="radio" name="voice" value={v.id} checked={value === v.id} onChange={() => onChange(v.id)} />{v.label}</label>
            {sample && <button type="button" className="secondary small" aria-label={`${playing === v.id ? 'Stop' : 'Listen to'} ${v.label}`} onClick={() => listen(sample)}>{playing === v.id ? 'Stop' : 'Listen'}</button>}
          </div>
        );
      })}
      <audio ref={player} preload="none" onEnded={() => setPlaying(null)} />
      {failed && <p role="alert" className="error-text">The sample could not be played. Try again.</p>}
      <p className="muted small">
        AI voices speaking English.
        {samples?.some((s) => s.standIn) && ' These are stand-in voices. The real narrators replace them once ElevenLabs is connected.'}
        {samples && !samples.length && ' Samples to listen to appear here after the video worker has started once.'}
      </p>
    </fieldset>
  );
}
