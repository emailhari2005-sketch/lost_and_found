import { GoogleGenAI } from '@google/genai';
import type { StoredItem, StoredUser } from './db.ts';
import type { CampusItem, MatchCandidate } from '../shared/types.ts';

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function toCampusItem(item: StoredItem, usersMap: Map<string, StoredUser>): CampusItem {
  const owner = usersMap.get(item.ownerId);
  return {
    ...item,
    ownerName: owner?.name || 'Campus Member',
    ownerDepartment: owner?.department || 'Sathyabama Institute',
  };
}

export function computePairMatch(
  source: StoredItem,
  candidate: StoredItem
): { score: number; reasons: string[] } {
  let score = 0;
  const reasons: string[] = [];

  // 1. Category (up to 20 pts)
  if (source.category.toLowerCase() === candidate.category.toLowerCase()) {
    score += 20;
    reasons.push(`Same category (${source.category})`);
  }

  // 2. Item Name similarity (up to 30 pts)
  const titleA = tokenize(source.title);
  const titleB = tokenize(candidate.title);
  const sharedTitleTokens = titleA.filter((t) => titleB.includes(t));
  if (source.title.trim().toLowerCase() === candidate.title.trim().toLowerCase()) {
    score += 30;
    reasons.push('Exact item name match');
  } else if (sharedTitleTokens.length > 0) {
    const unionCount = new Set([...titleA, ...titleB]).size || 1;
    const pts = Math.min(30, Math.round((sharedTitleTokens.length / unionCount) * 35) + 10);
    score += pts;
    reasons.push(`Name keywords match: ${sharedTitleTokens.slice(0, 3).join(', ')}`);
  }

  // 3. Description overlap (up to 20 pts)
  const descA = new Set(tokenize(source.description));
  const descB = new Set(tokenize(candidate.description));
  const sharedDesc = [...descA].filter((w) => descB.has(w) && w.length >= 3);
  if (sharedDesc.length > 0) {
    const pts = Math.min(20, sharedDesc.length * 5);
    score += pts;
    reasons.push(`Shared details: ${sharedDesc.slice(0, 3).join(', ')}`);
  }

  // 4. Color match (up to 10 pts)
  if (
    source.color.trim() &&
    candidate.color.trim() &&
    (source.color.trim().toLowerCase() === candidate.color.trim().toLowerCase() ||
      source.color.toLowerCase().includes(candidate.color.toLowerCase()) ||
      candidate.color.toLowerCase().includes(source.color.toLowerCase()))
  ) {
    score += 10;
    reasons.push(`Matching color (${candidate.color})`);
  }

  // 5. Brand match (up to 10 pts)
  if (
    source.brand.trim() &&
    candidate.brand.trim() &&
    source.brand.trim().toLowerCase() === candidate.brand.trim().toLowerCase()
  ) {
    score += 10;
    reasons.push(`Matching brand (${candidate.brand})`);
  }

  // 6. Campus Location / Proximity (up to 5 pts)
  const dist = haversineMeters(source.lat, source.lng, candidate.lat, candidate.lng);
  if (source.zoneId && candidate.zoneId && source.zoneId === candidate.zoneId) {
    score += 5;
    reasons.push(`Same campus zone (${candidate.locationName})`);
  } else if (dist <= 250) {
    score += 3;
    reasons.push(`Located within ${Math.round(dist)}m on campus`);
  }

  // 7. Date proximity (up to 5 pts)
  const d1 = new Date(source.dateOccurred).getTime();
  const d2 = new Date(candidate.dateOccurred).getTime();
  if (!Number.isNaN(d1) && !Number.isNaN(d2)) {
    const diffDays = Math.abs(d1 - d2) / (1000 * 60 * 60 * 24);
    if (diffDays <= 2) {
      score += 5;
      reasons.push('Reported within 2 days');
    } else if (diffDays <= 7) {
      score += 3;
      reasons.push('Reported within 7 days');
    }
  }

  return { score: Math.min(100, score), reasons };
}

export function findMatchesForItem(
  target: StoredItem,
  allItems: StoredItem[],
  usersMap: Map<string, StoredUser>,
  minScore = 25
): MatchCandidate[] {
  if (target.status === 'Recovered' || target.status === 'Closed') {
    return [];
  }

  const oppositeType = target.type === 'lost' ? 'found' : 'lost';
  const candidates: MatchCandidate[] = [];

  for (const other of allItems) {
    if (other.id === target.id) continue;
    if (other.type !== oppositeType) continue;
    if (other.status === 'Recovered' || other.status === 'Closed') continue;
    if (other.ownerId === target.ownerId) continue;

    const { score, reasons } = computePairMatch(target, other);
    if (score >= minScore && reasons.length > 0) {
      candidates.push({
        item: toCampusItem(target, usersMap),
        oppositeItem: toCampusItem(other, usersMap),
        score,
        reasons,
      });
    }
  }

  return candidates.sort((a, b) => b.score - a.score);
}

export function findAllMatchesForUser(
  userId: string,
  allItems: StoredItem[],
  usersMap: Map<string, StoredUser>
): MatchCandidate[] {
  const userActiveItems = allItems.filter(
    (i) => i.ownerId === userId && i.status !== 'Recovered' && i.status !== 'Closed'
  );
  const results: MatchCandidate[] = [];
  const seenPairs = new Set<string>();

  for (const item of userActiveItems) {
    const matches = findMatchesForItem(item, allItems, usersMap, 25);
    for (const m of matches) {
      const pairKey = [m.item.id, m.oppositeItem.id].sort().join(':');
      if (!seenPairs.has(pairKey)) {
        seenPairs.add(pairKey);
        results.push(m);
      }
    }
  }

  return results.sort((a, b) => b.score - a.score);
}

export async function generateGeminiMatchInsight(
  lostItem: StoredItem,
  foundItem: StoredItem
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const prompt = `Compare these two campus lost-and-found reports at Sathyabama Institute of Science and Technology and provide 2 concise, practical verification questions the finder should ask the claimant to confirm true ownership without assuming ownership automatically.

Lost Report:
- Title: ${lostItem.title}
- Category: ${lostItem.category}
- Color: ${lostItem.color}
- Brand: ${lostItem.brand || 'Not specified'}
- Description: ${lostItem.description}
- Location: ${lostItem.locationName}
- Date: ${lostItem.dateOccurred}

Found Report:
- Title: ${foundItem.title}
- Category: ${foundItem.category}
- Color: ${foundItem.color}
- Brand: ${foundItem.brand || 'Not specified'}
- Description: ${foundItem.description}
- Location: ${foundItem.locationName}
- Date: ${foundItem.dateOccurred}

Respond in 2-3 clear sentences.`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
  });

  return (response.text || '').trim();
}
