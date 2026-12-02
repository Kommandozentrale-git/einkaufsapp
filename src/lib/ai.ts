// KI-Erkennung (Baustein „Gemini“): Kassenbon und Produktfoto über Firebase AI Logic auswerten.
import type { Backend } from './backend';
import type { Receipt } from './receipt';

/** Verkleinertes JPEG, spart Datenvolumen und Kontingent. */
export async function shrink(file: Blob, max = 1600): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s);
  c.height = Math.round(bmp.height * s);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob((b) => ok(b!), 'image/jpeg', 0.85));
}

const RECEIPT_PROMPT = `Das Bild zeigt einen deutschen Kassenbon. Antworte nur mit JSON:
{"chain": Name der Supermarktkette oder null, "total": Endsumme als Zahl oder null,
 "lines": [{"text": Artikelname ausgeschrieben und gut lesbar (Abkürzungen auflösen), "price": Zeilenpreis als Zahl, "qty": Anzahl als Zahl}]}
Pfand, Leergut, Rabatte, Zwischensummen, Steuer- und Zahlungszeilen weglassen.`;

export async function aiReadReceipt(backend: Backend, file: Blob): Promise<Receipt> {
  if (!backend.askGemini) throw new Error('KI nur mit Firebase');
  const j = JSON.parse(await backend.askGemini(RECEIPT_PROMPT, await shrink(file)));
  const lines = Array.isArray(j.lines) ? j.lines : [];
  return {
    chain: typeof j.chain === 'string' ? j.chain : null,
    total: typeof j.total === 'number' ? j.total : null,
    lines: lines
      .filter((l: { text?: unknown; price?: unknown }) => typeof l.text === 'string' && typeof l.price === 'number' && l.price > 0)
      .map((l: { text: string; price: number; qty?: number }) => ({ text: l.text, price: Math.round(l.price * 100) / 100, qty: Math.max(1, Math.round(l.qty ?? 1)) })),
  };
}

const PRODUCT_PROMPT = `Welches Supermarkt-Produkt ist auf dem Foto? Antworte nur mit JSON:
{"name": Produktname auf Deutsch (ohne Marke), "brand": Marke oder null, "quantity": Packungsgröße wie "1 l" oder null}
Wenn kein Produkt erkennbar ist: {"name": null}`;

export async function aiRecognizeProduct(backend: Backend, file: Blob): Promise<{ name: string; brand?: string; quantity?: string } | null> {
  if (!backend.askGemini) return null;
  const j = JSON.parse(await backend.askGemini(PRODUCT_PROMPT, await shrink(file, 1024)));
  if (!j || typeof j.name !== 'string' || !j.name.trim()) return null;
  return { name: j.name.trim(), brand: typeof j.brand === 'string' ? j.brand : undefined, quantity: typeof j.quantity === 'string' ? j.quantity : undefined };
}
