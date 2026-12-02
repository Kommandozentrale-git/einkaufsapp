// Karte „Bausteine“ unter Mehr: Funktionen ein- und ausschalten, mit ehrlichem Stand (stabil / Versuch).
import { useEffect, useState } from 'preact/hooks';
import { FEATURES, isOn, onFeatures, setOn } from '../lib/features';

export function useFeature(id: string): boolean {
  const [on, set] = useState(isOn(id));
  useEffect(() => onFeatures(() => set(isOn(id))), [id]);
  return on;
}

export function BausteineCard() {
  const [, force] = useState(0);
  useEffect(() => onFeatures(() => force((n) => n + 1)), []);
  return (
    <section class="card stack" aria-label="Bausteine">
      <h2>Bausteine</h2>
      <p class="muted small">Schaltet ein, was ihr nutzen wollt. „Versuch“ heißt: funktioniert, aber noch nicht immer zuverlässig.</p>
      <ul class="places">
        {FEATURES.map((f) => (
          <li key={f.id}>
            <label class="switch-row feature">
              <input type="checkbox" class="switch" checked={isOn(f.id)} onChange={(e) => setOn(f.id, e.currentTarget.checked)} aria-label={f.name} />
              <span class="feature-text">
                <span>{f.name} <span class={`tag ${f.status === 'Versuch' ? 'try' : ''}`}>{f.status}</span></span>
                <span class="muted small">{f.desc}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
