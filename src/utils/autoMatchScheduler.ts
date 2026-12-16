import {
  collection,
  deleteDoc,
  doc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { AutoMatchSchedule, Game, Tournament } from '../types';

export function sanitizeScheduleId(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  return cleaned || `sched_${Date.now()}`;
}

export function generateScheduleId(prefix = 'sched'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeScheduleId(`${prefix}_${Date.now()}_${rand}`);
}

export function parseLocalDateTime(timeStr: string): Date | null {
  if (!timeStr || typeof timeStr !== 'string') return null;
  const trimmed = timeStr.trim();

  // Preferred HTML datetime-local format: YYYY-MM-DDTHH:mm (or with seconds)
  const localMatch = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (localMatch) {
    const year = Number(localMatch[1]);
    const month = Number(localMatch[2]);
    const day = Number(localMatch[3]);
    const hour = Number(localMatch[4]);
    const minute = Number(localMatch[5]);
    const second = localMatch[6] ? Number(localMatch[6]) : 0;
    const d = new Date(year, month - 1, day, hour, minute, second, 0);
    if (
      !Number.isNaN(d.getTime()) &&
      d.getFullYear() === year &&
      d.getMonth() === month - 1 &&
      d.getDate() === day
    ) {
      return d;
    }
    return null;
  }

  // Date-only format: YYYY-MM-DD
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const d = new Date(year, month - 1, day, 20, 0, 0, 0);
    if (
      !Number.isNaN(d.getTime()) &&
      d.getFullYear() === year &&
      d.getMonth() === month - 1 &&
      d.getDate() === day
    ) {
      return d;
    }
    return null;
  }

  // Legacy Indian DD/MM/YYYY format (with optional time)
  const dmyMatch = /^(\d{2})\/(\d{2})\/(\d{4})(?:.*?\b(\d{1,2}):(\d{2})\s*(AM|PM)?)?$/i.exec(trimmed);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    let hour = dmyMatch[4] ? Number(dmyMatch[4]) : 20;
    const minute = dmyMatch[5] ? Number(dmyMatch[5]) : 0;
    const ampm = (dmyMatch[6] || '').toUpperCase();
    if (ampm === 'PM' && hour < 12) hour += 12;
    if (ampm === 'AM' && hour === 12) hour = 0;
    const d = new Date(year, month - 1, day, hour, minute, 0, 0);
    if (
      !Number.isNaN(d.getTime()) &&
      d.getFullYear() === year &&
      d.getMonth() === month - 1 &&
      d.getDate() === day
    ) {
      return d;
    }
    return null;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatLocalDateTime(date: Date): string {
  const y = date.getFullYear().toString().padStart(4, '0');
  const m = (date.getMonth() + 1).toString().padStart(2, '0');
  const d = date.getDate().toString().padStart(2, '0');
  const hh = date.getHours().toString().padStart(2, '0');
  const mm = date.getMinutes().toString().padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

export function getLocalDateKey(input: Date | string): string {
  const d = typeof input === 'string' ? parseLocalDateTime(input) : input;
  if (!d || Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear().toString().padStart(4, '0');
  const m = (d.getMonth() + 1).toString().padStart(2, '0');
  const day = d.getDate().toString().padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getDefaultTodayMatchDateTime(now = new Date()): string {
  // Default to 20:00 today, or next full hour if 19:00–22:59; never overflow past 23:55 today
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 20, 0, 0, 0);
  const currentHour = now.getHours();
  if (currentHour >= 23) {
    target.setHours(23, 55, 0, 0);
  } else if (currentHour >= 19) {
    target.setHours(currentHour + 1, 0, 0, 0);
  }
  return formatLocalDateTime(target);
}

/**
 * Returns milliseconds remaining until 5 seconds after next 12:00 AM midnight (`00:00:05`),
 * so daily next-date auto-matches fire immediately after 12:00 AM.
 */
export function getMsUntilNextMidnight(nowMs = Date.now()): number {
  const now = new Date(nowMs);
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    5,
    0
  );
  return Math.max(1000, nextMidnight.getTime() - nowMs);
}

export function extractClockTime(timeStr: string): string {
  const parsed = parseLocalDateTime(timeStr);
  if (!parsed) return '20:00';
  const hh = parsed.getHours().toString().padStart(2, '0');
  const mm = parsed.getMinutes().toString().padStart(2, '0');
  return `${hh}:${mm}`;
}

export function combineDateKeyAndClock(dateKey: string, clockHHMM: string): string {
  const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  const timeParts = /^(\d{2}):(\d{2})$/.exec(clockHHMM);
  if (!dateParts) return formatLocalDateTime(new Date());
  const y = Number(dateParts[1]);
  const m = Number(dateParts[2]);
  const d = Number(dateParts[3]);
  const hh = timeParts ? Number(timeParts[1]) : 20;
  const mm = timeParts ? Number(timeParts[2]) : 0;
  return formatLocalDateTime(new Date(y, m - 1, d, hh, mm, 0, 0));
}

export function shiftLocalDateTime(timeStr: string, daysToAdd = 1): string {
  const base = parseLocalDateTime(timeStr) || new Date();
  const safeDays = Math.max(1, Math.round(daysToAdd || 1));
  const shifted = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + safeDays,
    base.getHours(),
    base.getMinutes(),
    0,
    0
  );
  return formatLocalDateTime(shifted);
}

/**
 * Computes the next date-wise match timestamp (`YYYY-MM-DDTHH:mm`):
 * - Example: If latest match is 14 Dec and today is 14 Dec -> returns 15 Dec (exact +1 day).
 * - Example: If latest match is 15 Dec and today becomes 15 Dec -> returns 16 Dec (exact +1 day).
 * - If multiple days were missed offline (latestDateKey < todayKey), jumps safely to today's slot (if upcoming) or tomorrow's slot.
 */
export function computeNextScheduleDateTime(
  baseTimeStr: string,
  intervalDays = 1,
  nowMs = Date.now()
): string {
  const stepDays = Math.max(1, Math.round(intervalDays || 1));
  const parsedBase = parseLocalDateTime(baseTimeStr);
  const now = new Date(nowMs);
  const todayKey = getLocalDateKey(now);

  if (!parsedBase) {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + stepDays, 20, 0, 0, 0);
    return formatLocalDateTime(tomorrow);
  }

  const baseKey = getLocalDateKey(parsedBase);
  const candidate = new Date(
    parsedBase.getFullYear(),
    parsedBase.getMonth(),
    parsedBase.getDate() + stepDays,
    parsedBase.getHours(),
    parsedBase.getMinutes(),
    0,
    0
  );
  const candidateKey = getLocalDateKey(candidate);

  // Normal day-to-day flow (14 Dec -> 15 Dec on 14 Dec, 15 Dec -> 16 Dec on 15 Dec)
  if (candidateKey >= todayKey && baseKey >= todayKey) {
    return formatLocalDateTime(candidate);
  }

  // If base was yesterday (e.g. 14 Dec) and today is 15 Dec, candidate is 15 Dec;
  // or if older missed days occurred: ensure at least today's upcoming slot or tomorrow's slot
  if (candidateKey < todayKey) {
    const todayAtClock = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      parsedBase.getHours(),
      parsedBase.getMinutes(),
      0,
      0
    );
    if (todayAtClock.getTime() > nowMs) {
      return formatLocalDateTime(todayAtClock);
    }
    const tomorrowAtClock = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + stepDays,
      parsedBase.getHours(),
      parsedBase.getMinutes(),
      0,
      0
    );
    return formatLocalDateTime(tomorrowAtClock);
  }

  return formatLocalDateTime(candidate);
}

/**
 * Computes the target time for a newly spawned match when an Admin edits
 * a match's date/time:
 * - Always adds +intervalDays (+1 day) directly to the updated date/time (or uses updatedTimeStr directly if completed/cancelled in the future).
 */
export function computeDateChangeSpawnTime(
  updatedTimeStr: string,
  matchStatus?: string,
  intervalDays = 1,
  nowMs = Date.now()
): string {
  const status = String(matchStatus || 'upcoming').toLowerCase();
  if (status === 'completed' || status === 'cancelled') {
    const parsed = parseLocalDateTime(updatedTimeStr);
    if (parsed && parsed.getTime() > nowMs) {
      return formatLocalDateTime(parsed);
    }
  }
  return shiftLocalDateTime(updatedTimeStr, Math.max(1, Math.round(intervalDays || 1)));
}

export interface AutoMatchTemplateInput {
  id?: string;
  title: string;
  gameId: string;
  gameName?: string;
  modeDocId?: string;
  modeId?: string;
  mode: string;
  section: string;
  map: string;
  image?: string;
  entryFee: number;
  prize?: string;
  prizePool?: number;
  maxPlayers?: number;
  totalSlots: number;
  prizeType?: 'perKill' | 'survival';
  perKillAmount?: number;
  winnersCount?: number;
  prizeDistribution?: Record<number, number>;
  positionWinnersCount?: number;
  positionPrizeDistribution?: Record<number, number>;
}

function buildPrizeFields(template: AutoMatchTemplateInput) {
  const prizeType: 'perKill' | 'survival' =
    template.prizeType === 'survival' ? 'survival' : 'perKill';

  if (prizeType === 'survival') {
    const dist = template.prizeDistribution || {};
    const sumDist = Object.values(dist).reduce(
      (sum, v) => sum + (Number(v) || 0),
      0
    );
    const prizePool =
      sumDist > 0 ? sumDist : Math.max(0, Number(template.prizePool) || 0);
    const rawPrize = template.prize ? String(template.prize).trim() : '';
    const prize = rawPrize
      ? rawPrize.startsWith('₹')
        ? rawPrize
        : `₹${rawPrize}`
      : `₹${prizePool}`;

    return {
      prizeType,
      perKillAmount: 0,
      winnersCount: Math.max(1, Number(template.winnersCount) || 1),
      prizeDistribution: dist,
      prizePool,
      prize,
      positionWinnersCount: 0,
      positionPrizeDistribution: {},
    };
  }

  const prizePool = Math.max(0, Number(template.prizePool) || 0);
  return {
    prizeType,
    perKillAmount: Math.max(0, Number(template.perKillAmount) || 0),
    prizePool,
    prize: `₹${prizePool}`,
    positionWinnersCount: Math.max(0, Number(template.positionWinnersCount) || 0),
    positionPrizeDistribution: template.positionPrizeDistribution || {},
    winnersCount: 0,
    prizeDistribution: {},
  };
}

export function buildAutoSchedulePayload(
  scheduleId: string,
  template: AutoMatchTemplateInput,
  lastScheduledTime: string,
  isActive: boolean,
  intervalDays = 1,
  gamesList: Game[] = []
): Record<string, any> {
  const safeId = sanitizeScheduleId(scheduleId);
  const gameObj = gamesList.find((g) => g.id === template.gameId);
  const prizeFields = buildPrizeFields(template);
  const totalSlots = Math.max(2, Number(template.totalSlots || template.maxPlayers || 48));

  return {
    id: safeId,
    title: String(template.title || 'Tournament Match').slice(0, 140),
    gameId: String(template.gameId || 'freefire').slice(0, 64),
    gameName: String(template.gameName || gameObj?.title || template.gameId || 'Free Fire').slice(0, 80),
    modeDocId: String(template.modeDocId || `${template.gameId || 'freefire'}_${template.modeId || 'classic'}`).slice(0, 120),
    modeId: String(template.modeId || 'classic').slice(0, 100),
    mode: String(template.mode || 'Solo').slice(0, 60),
    section: String(template.section || 'Battle Royale').slice(0, 80),
    map: String(template.map || 'Bermuda').slice(0, 80),
    image: String(template.image || ''),
    entryFee: Math.max(0, Number(template.entryFee) || 0),
    maxPlayers: totalSlots,
    totalSlots,
    ...prizeFields,
    scheduleTime: extractClockTime(lastScheduledTime),
    lastScheduledTime: String(lastScheduledTime || '').slice(0, 40),
    intervalDays: Math.max(1, Math.round(intervalDays || 1)),
    isActive: Boolean(isActive),
    createdBy: String(auth.currentUser?.uid || ''),
    updatedAt: serverTimestamp(),
  };
}

export function buildMatchPayload(
  template: AutoMatchTemplateInput,
  targetTime: string,
  matchNumber: number,
  options: {
    scheduleId?: string;
    autoRepeatEnabled?: boolean;
    intervalDays?: number;
    sourceMatchId?: string;
    gamesList?: Game[];
  } = {}
): Record<string, any> {
  const gameObj = (options.gamesList || []).find((g) => g.id === template.gameId);
  const prizeFields = buildPrizeFields(template);
  const totalSlots = Math.max(2, Number(template.totalSlots || template.maxPlayers || 48));
  const displayId = `#${matchNumber.toString().padStart(3, '0')}`;

  const payload: Record<string, any> = {
    title: String(template.title || 'Tournament Match').slice(0, 140),
    gameId: String(template.gameId || 'freefire').slice(0, 64),
    gameName: String(template.gameName || gameObj?.title || template.gameId || 'Free Fire').slice(0, 80),
    modeDocId: String(template.modeDocId || `${template.gameId || 'freefire'}_${template.modeId || 'classic'}`).slice(0, 120),
    modeId: String(template.modeId || 'classic').slice(0, 100),
    image: String(template.image || ''),
    entryFee: Math.max(0, Number(template.entryFee) || 0),
    maxPlayers: totalSlots,
    totalSlots,
    time: String(targetTime || '').slice(0, 40),
    map: String(template.map || 'Bermuda').slice(0, 80),
    mode: String(template.mode || 'Solo').slice(0, 60),
    section: String(template.section || 'Battle Royale').slice(0, 80),
    matchNumber,
    displayId,
    playersCount: 0,
    players: [],
    status: 'upcoming',
    ...prizeFields,
    autoRepeatEnabled: Boolean(options.autoRepeatEnabled),
    autoRepeatIntervalDays: Math.max(1, Math.round(options.intervalDays || 1)),
    createdAt: serverTimestamp(),
  };

  if (options.scheduleId) {
    payload.autoRepeatScheduleId = sanitizeScheduleId(options.scheduleId);
  }
  if (options.sourceMatchId) {
    payload.sourceMatchId = String(options.sourceMatchId).slice(0, 128);
  }

  return payload;
}

export async function spawnNextDateMatch(params: {
  template: AutoMatchTemplateInput;
  targetTime: string;
  scheduleId?: string;
  intervalDays?: number;
  autoRepeatEnabled?: boolean;
  sourceMatchId?: string;
  gamesList?: Game[];
  existingMatches?: Tournament[];
  requireActiveSchedule?: boolean;
}): Promise<{ created: boolean; matchId?: string; displayId?: string; targetTime: string; skippedReason?: string }> {
  const {
    template,
    targetTime,
    scheduleId,
    intervalDays = 1,
    autoRepeatEnabled = true,
    sourceMatchId,
    gamesList = [],
    existingMatches = [],
    requireActiveSchedule = false,
  } = params;

  const cleanScheduleId = scheduleId ? sanitizeScheduleId(scheduleId) : '';
  const targetDateKey = getLocalDateKey(targetTime);

  // Pre-flight duplicate check against already-loaded non-cancelled matches
  const duplicateExists = existingMatches.some((m) => {
    if (m.status === 'cancelled') return false;
    if (cleanScheduleId && m.autoRepeatScheduleId === cleanScheduleId) {
      return m.time === targetTime || (targetDateKey && getLocalDateKey(m.time) === targetDateKey);
    }
    if (m.time !== targetTime) return false;
    return (
      (m.gameId || 'freefire') === (template.gameId || 'freefire') &&
      (m.modeId || 'classic') === (template.modeId || 'classic') &&
      (m.title || '').trim().toLowerCase() === (template.title || '').trim().toLowerCase()
    );
  });

  if (duplicateExists) {
    return { created: false, targetTime, skippedReason: 'duplicate_exists' };
  }

  try {
    let createdMatchId = '';
    let createdDisplayId = '';
    let skippedReason = '';

    await runTransaction(db, async (tx) => {
      const counterRef = doc(db, 'meta', 'counters');
      const schedRef = cleanScheduleId ? doc(db, 'autoMatchSchedules', cleanScheduleId) : null;

      // ALL READS BEFORE WRITES
      const counterSnap = await tx.get(counterRef);
      const schedSnap = schedRef ? await tx.get(schedRef) : null;

      if (schedSnap && schedSnap.exists()) {
        const sData = schedSnap.data() as AutoMatchSchedule;
        if (requireActiveSchedule && sData.isActive === false) {
          skippedReason = 'schedule_paused';
          return;
        }
        if (sData.lastScheduledTime === targetTime) {
          skippedReason = 'already_scheduled';
          return;
        }
      }

      const prevCount = counterSnap.exists() ? Number(counterSnap.data()?.matchCount || 0) : 0;
      const newMatchNumber = prevCount + 1;
      createdDisplayId = `#${newMatchNumber.toString().padStart(3, '0')}`;

      const newMatchRef = doc(collection(db, 'matches'));
      createdMatchId = newMatchRef.id;

      const matchPayload = buildMatchPayload(template, targetTime, newMatchNumber, {
        scheduleId: cleanScheduleId || undefined,
        autoRepeatEnabled,
        intervalDays,
        sourceMatchId,
        gamesList,
      });

      tx.set(newMatchRef, matchPayload);
      tx.set(counterRef, { matchCount: newMatchNumber }, { merge: true });

      if (schedRef) {
        const schedPayload = buildAutoSchedulePayload(
          cleanScheduleId,
          template,
          targetTime,
          autoRepeatEnabled,
          intervalDays,
          gamesList
        );
        if (!schedSnap?.exists()) {
          schedPayload.createdAt = serverTimestamp();
        }
        schedPayload.lastSpawnedMatchId = createdMatchId;
        tx.set(schedRef, schedPayload, { merge: true });
      }
    });

    if (skippedReason) {
      return { created: false, targetTime, skippedReason };
    }

    return {
      created: true,
      matchId: createdMatchId,
      displayId: createdDisplayId,
      targetTime,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'matches');
  }
}

export async function toggleAutoRepeatForMatch(params: {
  match: Tournament;
  enable: boolean;
  gamesList?: Game[];
  existingMatches?: Tournament[];
}): Promise<{ scheduleId: string; spawnedNext?: boolean; nextTime?: string }> {
  const { match, enable, gamesList = [], existingMatches = [] } = params;
  if (!match.id) {
    throw new Error('Match ID missing');
  }

  const scheduleId = sanitizeScheduleId(
    match.autoRepeatScheduleId || `sched_${match.id}`
  );
  const intervalDays = Math.max(1, Math.round(match.autoRepeatIntervalDays || 1));

  try {
    await updateDoc(doc(db, 'matches', match.id), {
      autoRepeatEnabled: enable,
      autoRepeatScheduleId: scheduleId,
      autoRepeatIntervalDays: intervalDays,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `matches/${match.id}`);
  }

  try {
    const schedPayload = buildAutoSchedulePayload(
      scheduleId,
      match,
      match.time || getDefaultTodayMatchDateTime(),
      enable,
      intervalDays,
      gamesList
    );
    await setDoc(doc(db, 'autoMatchSchedules', scheduleId), schedPayload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `autoMatchSchedules/${scheduleId}`);
  }

  // Whenever Admin turns Auto ON for a match (e.g., 14 Dec), immediately ensure
  // the next calendar day match (15 Dec, exact +1 day) exists if not already created.
  if (enable) {
    const nowMs = Date.now();
    const baseTime = match.time || getDefaultTodayMatchDateTime(new Date(nowMs));
    const nextTime = computeNextScheduleDateTime(baseTime, intervalDays, nowMs);
    const nextDateKey = getLocalDateKey(nextTime);

    const alreadyHasNext = existingMatches.some((m) => {
      if (m.status === 'cancelled') return false;
      if (m.autoRepeatScheduleId !== scheduleId) return false;
      const mKey = getLocalDateKey(m.time);
      return mKey >= nextDateKey;
    });

    if (!alreadyHasNext) {
      const res = await spawnNextDateMatch({
        template: match,
        targetTime: nextTime,
        scheduleId,
        intervalDays,
        autoRepeatEnabled: true,
        sourceMatchId: match.id,
        gamesList,
        existingMatches,
        requireActiveSchedule: true,
      });
      return { scheduleId, spawnedNext: res.created, nextTime };
    }
  }

  return { scheduleId, spawnedNext: false };
}

export async function toggleScheduleStatus(
  schedule: AutoMatchSchedule,
  nextActive: boolean,
  matches: Tournament[] = []
): Promise<void> {
  const scheduleId = sanitizeScheduleId(schedule.id);
  try {
    await updateDoc(doc(db, 'autoMatchSchedules', scheduleId), {
      isActive: nextActive,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `autoMatchSchedules/${scheduleId}`);
  }

  // Keep linked matches flag in sync where applicable
  const linkedMatches = matches.filter((m) => m.autoRepeatScheduleId === scheduleId);
  for (const m of linkedMatches.slice(0, 10)) {
    if (!m.id) continue;
    try {
      await updateDoc(doc(db, 'matches', m.id), {
        autoRepeatEnabled: nextActive,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal sync update
    }
  }
}

export async function deleteAutoSchedule(scheduleId: string): Promise<void> {
  const safeId = sanitizeScheduleId(scheduleId);
  try {
    await deleteDoc(doc(db, 'autoMatchSchedules', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `autoMatchSchedules/${safeId}`);
  }
}

/**
 * Date-wise Auto Scheduler:
 * - Suppose today is 14 Dec and 14 Dec + 15 Dec exist -> tomorrowKey is 15 Dec -> latestDateKey (15 Dec) >= tomorrowKey -> wait.
 * - As soon as calendar turns 15 Dec -> todayKey is 15 Dec, tomorrowKey is 16 Dec ->
 *   latestDateKey (15 Dec) < tomorrowKey (16 Dec) -> automatically creates 16 Dec (exact +1 day, same time)!
 */
export async function syncDueAutoMatchSchedules(params: {
  schedules: AutoMatchSchedule[];
  matches: Tournament[];
  gamesList?: Game[];
  nowMs?: number;
}): Promise<{ createdCount: number; createdTitles: string[] }> {
  const { schedules, matches, gamesList = [], nowMs = Date.now() } = params;
  const activeSchedules = schedules.filter((s) => s.isActive === true);
  if (activeSchedules.length === 0) {
    return { createdCount: 0, createdTitles: [] };
  }

  const now = new Date(nowMs);
  const tomorrowDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  const tomorrowKey = getLocalDateKey(tomorrowDate);

  const workingMatches = [...matches];
  let createdCount = 0;
  const createdTitles: string[] = [];

  for (const sched of activeSchedules) {
    const stepDays = Math.max(1, Math.round(sched.intervalDays || 1));
    const related = workingMatches.filter(
      (m) => m.autoRepeatScheduleId === sched.id && m.status !== 'cancelled'
    );

    let latestTimeStr = sched.lastScheduledTime || '';
    let latestDateKey = getLocalDateKey(latestTimeStr);

    for (const m of related) {
      const mKey = getLocalDateKey(m.time);
      if (mKey && (!latestDateKey || mKey > latestDateKey)) {
        latestDateKey = mKey;
        latestTimeStr = m.time;
      }
    }

    // Check if the next day (tomorrowKey = today + 1 day) or later is already created
    if (latestDateKey && latestDateKey >= tomorrowKey) {
      continue;
    }

    const nextTime = computeNextScheduleDateTime(latestTimeStr, stepDays, nowMs);

    const res = await spawnNextDateMatch({
      template: sched,
      targetTime: nextTime,
      scheduleId: sched.id,
      intervalDays: stepDays,
      autoRepeatEnabled: true,
      sourceMatchId: sched.lastSpawnedMatchId,
      gamesList,
      existingMatches: workingMatches,
      requireActiveSchedule: true,
    });

    if (res.created && res.matchId) {
      createdCount += 1;
      createdTitles.push(`${sched.title} (${res.displayId || ''})`);
      workingMatches.push({
        ...(sched as unknown as Tournament),
        id: res.matchId,
        displayId: res.displayId,
        time: nextTime,
        status: 'upcoming',
        players: [],
        playersCount: 0,
        autoRepeatEnabled: true,
        autoRepeatScheduleId: sched.id,
      });
    }
  }

  return { createdCount, createdTitles };
}
