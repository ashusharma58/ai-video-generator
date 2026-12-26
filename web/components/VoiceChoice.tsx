import {VOICES, type Voice} from '@/lib/records';

export function VoiceChoice({value, onChange}: {value: Voice; onChange: (voice: Voice) => void}) {
  return (
    <fieldset className="voices">
      <legend>Narrator</legend>
      {VOICES.map((v) => (
        <label key={v.id}><input type="radio" name="voice" value={v.id} checked={value === v.id} onChange={() => onChange(v.id)} />{v.label}</label>
      ))}
      <p className="muted small">AI voices speaking English. Samples to listen to will appear here once the voices are connected.</p>
    </fieldset>
  );
}
