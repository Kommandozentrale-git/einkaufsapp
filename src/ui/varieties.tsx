// Sorten- und Markenvorschläge zum Antippen (z. B. Toast: Sandwich, Vollkorn …; Wasser: still, medium, spritzig).
import { formatQty, type Unit } from '../lib/parser';
import { noteHas, type Variety } from '../lib/varieties';

/** Sorten untereinander und Marken untereinander schließen sich aus; eine Sorte und eine Marke gehen zusammen. */
export function pickWord(note: string, v: Variety, word: string): string {
  const parts = note.split(',').map((x) => x.trim()).filter(Boolean);
  const group = v.sorts.includes(word) ? v.sorts : v.brands ?? [];
  const had = parts.some((x) => x.toLowerCase() === word.toLowerCase());
  const rest = parts.filter((x) => !group.some((g) => g.toLowerCase() === x.toLowerCase()));
  if (!had) rest.push(word);
  return rest.join(', ');
}

export function VarietyChips({ v, note, onNote, qty, unit, onPack }: { v: Variety; note: string; onNote: (n: string) => void; qty?: number; unit?: Unit; onPack?: (qty: number, unit: Unit) => void }) {
  const packOn = v.pack && qty === v.pack.qty && unit === v.pack.unit;
  return (
    <div class="varieties">
      <div class="chips scroll" role="group" aria-label="Sorte">
        {v.sorts.map((s) => <button type="button" key={s} class={`chip ${noteHas(note, s) ? 'on' : ''}`} aria-pressed={noteHas(note, s)} onClick={() => onNote(pickWord(note, v, s))}>{s}</button>)}
      </div>
      {(v.brands?.length || (v.pack && onPack)) && (
        <div class="chips scroll" role="group" aria-label="Marke">
          {v.pack && onPack && <button type="button" class={`chip pack ${packOn ? 'on' : ''}`} aria-pressed={!!packOn} onClick={() => onPack(v.pack!.qty, v.pack!.unit)}>📦 {formatQty(v.pack.qty, v.pack.unit)}</button>}
          {v.brands?.map((b) => <button type="button" key={b} class={`chip brand ${noteHas(note, b) ? 'on' : ''}`} aria-pressed={noteHas(note, b)} onClick={() => onNote(pickWord(note, v, b))}>{b}</button>)}
        </div>
      )}
    </div>
  );
}
