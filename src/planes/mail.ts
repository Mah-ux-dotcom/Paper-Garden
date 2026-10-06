// Paper plane post. Planes travel through a small Supabase table when the app
// is built with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY; without them the
// game still works offline (planes fly away, and a welcome plane arrives).
//
// Messages are chosen from a fixed list, never typed, so strangers can only
// ever send each other these friendly notes.

export const MESSAGES = [
  "Hello from my garden!",
  "Have a lovely day!",
  "My creatures say hi!",
  "Keep folding!",
  "Thank you, friend!",
  "Sending you a smile.",
];

/** Shown in the welcome plane every new player receives. */
export const WELCOME_TEXT = "Welcome to Paper Garden! Fold creatures, grant their wishes, and send planes to friends.";

export interface Plane {
  id: number;
  from: string;
  /** Index into MESSAGES, or -1 for the welcome note. */
  message: number;
  creature: string;
  color: number;
}

interface Row {
  id: number;
  from_code: string;
  to_code: string | null;
  message: number;
  creature: string;
  color: number;
}

const URL_BASE = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, "");
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const online = !!(URL_BASE && KEY);

/** A random 6-digit garden code. */
export function newGardenCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function isGardenCode(code: string): boolean {
  return /^[0-9]{6}$/.test(code);
}

async function rest(path: string, init: RequestInit = {}): Promise<Row[]> {
  const res = await fetch(`${URL_BASE}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: KEY!,
      Authorization: `Bearer ${KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) throw new Error(`Plane post ${res.status}`);
  const text = await res.text();
  return text ? (JSON.parse(text) as Row[]) : [];
}

const toPlane = (r: Row): Plane => ({ id: r.id, from: r.from_code, message: r.message, creature: r.creature, color: r.color });

/** Sends a plane. `to` is a friend's garden code, or null for anyone in the world. */
export async function sendPlane(from: string, to: string | null, message: number, creature: string, color: number): Promise<boolean> {
  if (!online) return false;
  try {
    await rest("planes", {
      method: "POST",
      body: JSON.stringify({ from_code: from, to_code: to, message, creature, color }),
    });
    return true;
  } catch {
    return false;
  }
}

/** Planes addressed to this garden that arrived after `afterId`. */
export async function fetchFriendPlanes(code: string, afterId: number): Promise<Plane[]> {
  if (!online) return [];
  try {
    const rows = await rest(`planes?to_code=eq.${code}&id=gt.${afterId}&order=id.asc&limit=5`);
    return rows.map(toPlane);
  } catch {
    return [];
  }
}

/** Catches one plane thrown "to anyone" by another gardener, if there is one. */
export async function catchRandomPlane(code: string): Promise<Plane | null> {
  if (!online) return null;
  try {
    const free = await rest(`planes?to_code=is.null&claimed_by=is.null&from_code=neq.${code}&order=id.desc&limit=3`);
    for (const row of free) {
      // Only one gardener can catch each plane: the update matches only while unclaimed.
      const caught = await rest(`planes?id=eq.${row.id}&claimed_by=is.null`, {
        method: "PATCH",
        body: JSON.stringify({ claimed_by: code }),
      });
      if (caught.length) return toPlane(caught[0]);
    }
  } catch {
    // Offline or blocked: try again later.
  }
  return null;
}
