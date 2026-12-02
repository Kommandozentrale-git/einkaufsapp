import { describe, expect, it } from 'vitest';
import { parseReceipt, prettyName } from '../../src/lib/receipt';

const LIDL = `LIDL
Lidl Dienstleistung GmbH & Co. KG
Industriestr. 3 97437 Haßfurt
EUR
Milsani H-Milch 3,5% 1L 1,09 A
Kerrygold Butter 2,29 A
2 x 0,79
Bananen 1,58 A
Pfand 0,25 0,25 B
Rinderhackfleisch 500g 3,99 A
Toilettenpapier 8x150 3,49 B
Rabatt -0,50 A
zu zahlen 11,94
Kartenzahlung girocard 11,94
MwSt A 7% 0,61
Vielen Dank für Ihren Einkauf`;

describe('Kassenbon lesen', () => {
  it('findet Geschäft, Artikel, Preise, Mengen und Summe', () => {
    const r = parseReceipt(LIDL);
    expect(r.chain).toBe('Lidl');
    expect(r.total).toBe(11.94);
    expect(r.lines.map((l) => `${l.qty}|${l.text}|${l.price}`)).toEqual([
      '1|Milsani H-Milch 3,5% 1L|1.09',
      '1|Kerrygold Butter|2.29',
      '2|Bananen|1.58',
      '1|Rinderhackfleisch 500g|3.99',
      '1|Toilettenpapier 8x150|3.49',
    ]);
  });
  it('kommt mit OCR-Fehlern zurecht (Leerzeichen im Preis, Störzeichen)', () => {
    const r = parseReceipt('REWE Markt GmbH\nJA! Vollmilch 1, 15 A\n| Gouda jung 2,49 B _\nSUMME EUR 3,64');
    expect(r.chain).toBe('Rewe');
    expect(r.lines.map((l) => l.price)).toEqual([1.15, 2.49]);
    expect(parseReceipt('Milsaniı H-Milch 3,5% 1L 1,099 A').lines[0]).toEqual({ text: 'Milsani H-Milch 3,5% 1L', price: 1.09, qty: 1 });
    expect(r.total).toBe(3.64);
  });
  it('macht Namen lesbar', () => {
    expect(prettyName('MILSANI H-MILCH 3,5% 1L')).toBe('Milsani H-Milch 3,5% 1l');
  });
});
