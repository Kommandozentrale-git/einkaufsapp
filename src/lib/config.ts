// Firebase-Zugangsdaten stehen in firebase-config.json (nicht geheim, Absicherung über firestore.rules).
// null = lokaler Modus ohne Abgleich zwischen Geräten.
import type { FirebaseConfig } from './firebaseBackend';
import raw from './firebase-config.json';

export const firebaseConfig: FirebaseConfig | null = (raw as FirebaseConfig | null) ?? null;
