/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MenuItem, SandboxMenuCollectionItem, TKPIItem } from "../types";

const COOKING_STOPWORDS = new Set([
  "goreng",
  "rebus",
  "kukus",
  "tumis",
  "bakar",
  "panggang",
  "ungkep",
  "balado",
  "kecap",
  "saus",
  "saos",
  "asam",
  "manis",
  "pedas",
  "bumbu",
  "kuning",
  "merah",
  "rendang",
  "semur",
  "opor",
  "soto",
  "sop",
  "sup",
  "bening",
  "sayur",
  "sayuran",
  "lauk",
  "buah",
  "menu",
  "makanan",
  "pokok",
  "karbohidrat",
  "hewani",
  "nabati",
  "orek",
  "bacem",
  "mendoan",
  "tepung",
  "krispi",
  "crispy",
  "gr",
  "gram",
  "kg",
  "ml",
  "ltr",
  "liter",
  "porsi",
  "potong",
  "ptg",
  "bh",
  "butir",
  "biji",
  "sdm",
  "sdt",
  "gelas",
  "mangkok",
  "sendok",
  "cangkir",
  "bungkus",
  "kotak",
  "cup",
  "botol",
  "pcs",
  "pak",
  "dan",
  "dengan",
  "tanpa",
  "plus",
  "isi",
  "ala",
  "segar",
  "masak",
  "siang",
  "pagi",
  "sore",
  "spesial",
  "khusus",
  "standar",
  "kecil",
  "besar",
  "uht",
  "full",
  "cream",
  "cair",
  "bubuk",
  "instan",
  "putih",
  "sehat",
  "lezat",
  "enak",
]);

const COMPONENT_FIELD_HINTS: Array<{
  key: keyof Pick<
    MenuItem,
    "karbohidrat" | "laukHewani" | "laukNabati" | "sayur" | "buah" | "susu"
  >;
  defaultBB: number;
  defaultUrt: string;
}> = [
  { key: "karbohidrat", defaultBB: 100, defaultUrt: "1 porsi" },
  { key: "laukHewani", defaultBB: 50, defaultUrt: "1 potong" },
  { key: "laukNabati", defaultBB: 40, defaultUrt: "1 potong" },
  { key: "sayur", defaultBB: 50, defaultUrt: "1 mangkuk" },
  { key: "buah", defaultBB: 80, defaultUrt: "1 potong" },
  { key: "susu", defaultBB: 125, defaultUrt: "1 kotak" },
];

const PHRASE_SYNONYMS: Record<string, string[]> = {
  nasi: ["nasi"],
  beras: ["beras", "nasi"],
  mie: ["mi", "mie"],
  bihun: ["bihun"],
  soun: ["soun"],
  kol: ["kubis", "kol"],
  buncis: ["buncis"],
  wortel: ["wortel"],
  kangkung: ["kangkung"],
  bayam: ["bayam"],
  sawi: ["sawi"],
  toge: ["tauge", "toge"],
  tauge: ["tauge"],
  kecambah: ["tauge"],
  tomat: ["tomat"],
  timun: ["mentimun", "timun"],
  mentimun: ["mentimun"],
  labu: ["labu"],
  oyong: ["gambas", "oyong"],
  terong: ["terong", "terung"],
  jagung: ["jagung"],
  kentang: ["kentang"],
  singkong: ["singkong", "ubi kayu"],
  ubi: ["ubi"],
  ayam: ["ayam"],
  telur: ["telur ayam", "telur"],
  telor: ["telur ayam", "telur"],
  ikan: ["ikan"],
  lele: ["lele", "ikan lele"],
  kembung: ["kembung", "ikan kembung"],
  tongkol: ["tongkol", "ikan tongkol"],
  bandeng: ["bandeng", "ikan bandeng"],
  tuna: ["tuna", "ikan tuna"],
  patin: ["patin", "ikan patin"],
  nila: ["nila", "ikan nila"],
  cakalang: ["cakalang"],
  udang: ["udang"],
  daging: ["daging sapi", "daging"],
  sapi: ["daging sapi", "sapi"],
  hati: ["hati ayam", "hati"],
  tahu: ["tahu"],
  tempe: ["tempe"],
  kacang: ["kacang"],
  edamame: ["kedelai", "edamame"],
  pisang: ["pisang"],
  jeruk: ["jeruk"],
  semangka: ["semangka"],
  melon: ["melon"],
  pepaya: ["pepaya"],
  apel: ["apel"],
  mangga: ["mangga"],
  salak: ["salak"],
  anggur: ["anggur"],
  pir: ["pir"],
  susu: ["susu sapi", "susu segar", "susu"],
  roti: ["roti"],
  bakso: ["bakso"],
};

function normalizeText(raw: string): string {
  return (raw || "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b\d+\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitSubPhrases(raw: string): string[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(/[,+/;&\n]+|\bdan\b|\bwith\b|\bplus\b|\s+-\s+/i)
    .map((p) => p.trim())
    .filter((p) => p.length >= 2 && /[a-zA-Z]/.test(p));
}

export interface ExtractedIngredientPhrase {
  phrase: string;
  hintBB: number;
  hintUrt: string;
}

export function extractMenuIngredientPhrases(
  item: Partial<MenuItem> | undefined | null
): ExtractedIngredientPhrase[] {
  if (!item) return [];
  const results: ExtractedIngredientPhrase[] = [];
  const seen = new Set<string>();

  const pushUnique = (phrase: string, hintBB: number, hintUrt: string) => {
    const clean = phrase.trim();
    if (!clean || clean.length < 2) return;
    const key = normalizeText(clean);
    if (!key || seen.has(key)) return;
    seen.add(key);
    results.push({ phrase: clean, hintBB, hintUrt });
  };

  let hasComponent = false;
  for (const field of COMPONENT_FIELD_HINTS) {
    const val = String(item[field.key] || "").trim();
    if (val) {
      hasComponent = true;
      for (const sub of splitSubPhrases(val)) {
        pushUnique(sub, field.defaultBB, field.defaultUrt);
      }
    }
  }

  if (!hasComponent) {
    const namaMenu = String(item.namaMenu || "").trim();
    if (namaMenu) {
      const parts = splitSubPhrases(namaMenu);
      parts.forEach((sub, idx) => {
        const lower = sub.toLowerCase();
        let hintBB = 50;
        let hintUrt = "1 porsi";
        if (idx === 0 || /\b(nasi|bubur|lontong|ketupat|kentang|roti|mi|mie|bihun|jagung)\b/.test(lower)) {
          hintBB = 100;
          hintUrt = "1 porsi";
        } else if (/\b(susu|uht|yogurt|yoghurt)\b/.test(lower)) {
          hintBB = 125;
          hintUrt = "1 kotak";
        } else if (/\b(pisang|jeruk|semangka|melon|pepaya|apel|mangga|buah|salak|anggur|pir|kelengkeng)\b/.test(lower)) {
          hintBB = 80;
          hintUrt = "1 potong";
        } else if (/\b(telur|telor)\b/.test(lower)) {
          hintBB = 55;
          hintUrt = "1 butir";
        } else if (/\b(tahu|tempe)\b/.test(lower)) {
          hintBB = 40;
          hintUrt = "1 potong";
        } else if (/\b(ayam|ikan|daging|sapi|lele|tongkol|bandeng|kembung|udang|tuna|nila|patin)\b/.test(lower)) {
          hintBB = 50;
          hintUrt = "1 potong";
        } else if (/\b(sayur|bayam|kangkung|wortel|buncis|sawi|kol|kubis|sop|sup|tumis|capcay|labu|brokoli|kacang panjang)\b/.test(lower)) {
          hintBB = 50;
          hintUrt = "1 mangkuk";
        }
        pushUnique(sub, hintBB, hintUrt);
      });
    }
  }

  return results;
}

function getCoreTokens(normalized: string): string[] {
  const all = normalized.split(" ").filter((t) => t.length >= 2);
  const filtered = all.filter((t) => !COOKING_STOPWORDS.has(t));
  return filtered.length > 0 ? filtered : all;
}

export function findBestTkpiMatch(
  phrase: string,
  tkpiList: TKPIItem[]
): TKPIItem | null {
  if (!phrase || !tkpiList || tkpiList.length === 0) return null;
  const normPhrase = normalizeText(phrase);
  if (!normPhrase) return null;

  const coreTokens = getCoreTokens(normPhrase);
  if (coreTokens.length === 0) return null;

  // Expand search tokens with synonym hints for the primary core word
  const primaryWord = coreTokens[0];
  const primarySynonyms = PHRASE_SYNONYMS[primaryWord] || [];
  const phraseMentionsRaw = /\b(mentah|segar|basah)\b/.test(normPhrase);
  const phraseIsNasi = /\bnasi\b/.test(normPhrase);
  const phraseIsSusu = /\bsusu\b/.test(normPhrase);

  let bestItem: TKPIItem | null = null;
  let bestScore = 0;

  for (let i = 0; i < tkpiList.length; i++) {
    const tkpi = tkpiList[i];
    const normName = normalizeText(tkpi.nama || "");
    if (!normName) continue;

    let score = 0;

    // Exact match gets highest score
    if (normName === normPhrase) {
      score += 120;
    } else if (normName.startsWith(normPhrase + " ") || normName.includes(" " + normPhrase)) {
      score += 70;
    }

    const nameTokens = normName.split(" ").filter(Boolean);
    const nameTokenSet = new Set(nameTokens);

    // Core token overlap
    let matchedCore = 0;
    for (const tok of coreTokens) {
      if (nameTokenSet.has(tok)) {
        matchedCore += 1;
        score += 34;
        if (nameTokens[0] === tok) score += 22;
      } else if (tok.length >= 4 && nameTokens.some((nt) => nt.startsWith(tok) || tok.startsWith(nt))) {
        matchedCore += 0.7;
        score += 18;
      }
    }

    // Synonym bonus
    if (matchedCore === 0 && primarySynonyms.length > 0) {
      for (const syn of primarySynonyms) {
        if (normName === syn || normName.startsWith(syn + " ") || normName.includes(" " + syn)) {
          matchedCore += 0.85;
          score += 32;
          if (nameTokens[0] === syn) score += 16;
          break;
        }
      }
    }

    if (matchedCore === 0) continue;

    // Coverage bonus
    const coverage = matchedCore / coreTokens.length;
    score += coverage * 24;

    // Smart Indonesian preference tie-breakers
    if (phraseIsNasi && nameTokens[0] === "nasi") score += 28;
    if (phraseIsSusu && nameTokens[0] === "susu") {
      score += 20;
      if (normName.includes("cair") || normName.includes("sapi") || normName.includes("uht") || normName.includes("segar")) {
        score += 15;
      }
      if (normName.includes("bubuk") && !normPhrase.includes("bubuk")) {
        score -= 12;
      }
    }

    // Mild preference for non-raw/simpler items when not asking for raw
    if (!phraseMentionsRaw) {
      if (/\b(masak|rebus|kukus|goreng|siap)\b/.test(normName) && /\b(goreng|rebus|kukus|tumis)\b/.test(normPhrase)) {
        score += 10;
      }
      if (normName.includes("kering") && !normPhrase.includes("kering")) {
        score -= 6;
      }
      if (normName.includes("tepung") && !normPhrase.includes("tepung")) {
        score -= 10;
      }
    }

    // Mild preference for concise matching names
    score -= Math.min(10, Math.max(0, nameTokens.length - 3) * 2.2);

    if (score > bestScore) {
      bestScore = score;
      bestItem = tkpi;
    }
  }

  return bestScore >= 32 ? bestItem : null;
}

export interface AutoExtractBahanResult {
  items: SandboxMenuCollectionItem[];
  matchedCount: number;
  addedCount: number;
  unmatchedPhrases: string[];
}

export function autoExtractBahanListFromMenuItem(
  item: Partial<MenuItem> | undefined | null,
  tkpiList: TKPIItem[],
  existing: SandboxMenuCollectionItem[] = []
): AutoExtractBahanResult {
  const phrases = extractMenuIngredientPhrases(item);
  const keptExisting = (existing || []).filter((r) => r && r.tkpiId);
  const existingTkpiIds = new Set(keptExisting.map((r) => r.tkpiId));
  const nextItems: SandboxMenuCollectionItem[] = [...keptExisting];
  const unmatchedPhrases: string[] = [];
  let matchedCount = 0;
  let addedCount = 0;
  const stamp = Date.now();

  phrases.forEach((entry, idx) => {
    const match = findBestTkpiMatch(entry.phrase, tkpiList);
    if (!match) {
      unmatchedPhrases.push(entry.phrase);
      return;
    }
    matchedCount += 1;
    if (existingTkpiIds.has(match.id)) return;
    existingTkpiIds.add(match.id);
    addedCount += 1;
    nextItems.push({
      id: `auto_bh_${stamp}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      tkpiId: match.id,
      namaBahan: match.nama || entry.phrase,
      beratBB: entry.hintBB,
      urt: entry.hintUrt,
      hargaSatuan: 0,
      bdd: match.bdd ?? 100,
      formula: "kg",
    });
  });

  return {
    items: nextItems,
    matchedCount,
    addedCount,
    unmatchedPhrases,
  };
}
