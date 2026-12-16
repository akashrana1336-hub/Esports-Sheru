import { AutoMatchSchedule, Game, Tournament } from '../types';
import {
  parseLocalDateTime,
  shiftLocalDateTime,
  toggleAutoRepeatForMatch,
  toggleScheduleStatus,
} from './autoMatchScheduler';

export interface GameModeMeta {
  docId?: string;
  id: string;
  gameId: string;
  title: string;
  subtitle?: string;
  category?: string;
  image?: string;
  order?: number;
}

export const DEFAULT_FREEFIRE_MODES: GameModeMeta[] = [
  { id: 'br_solo', docId: 'freefire_br_solo', gameId: 'freefire', title: 'BR SOLO', subtitle: 'Battle Royale', category: 'Battle Royale', image: '', order: 1 },
  { id: 'br_duo', docId: 'freefire_br_duo', gameId: 'freefire', title: 'BR DUO', subtitle: 'Battle Royale', category: 'Battle Royale', image: '', order: 2 },
  { id: 'br_squad', docId: 'freefire_br_squad', gameId: 'freefire', title: 'BR SQUAD', subtitle: 'Battle Royale', category: 'Battle Royale', image: '', order: 3 },
  { id: 'cs_solo', docId: 'freefire_cs_solo', gameId: 'freefire', title: 'CS SOLO', subtitle: 'Clash Squad', category: 'Clash Squad', image: '', order: 4 },
  { id: 'cs_duo', docId: 'freefire_cs_duo', gameId: 'freefire', title: 'CS DUO', subtitle: 'Clash Squad', category: 'Clash Squad', image: '', order: 5 },
  { id: 'cs_squad', docId: 'freefire_cs_squad', gameId: 'freefire', title: 'CS SQUAD', subtitle: 'Clash Squad', category: 'Clash Squad', image: '', order: 6 },
  { id: 'lone_wolf_solo', docId: 'freefire_lone_wolf_solo', gameId: 'freefire', title: 'LONE WOLF SOLO', subtitle: 'Lone Wolf', category: 'Lone Wolf', image: '', order: 7 },
  { id: 'lone_wolf_duo', docId: 'freefire_lone_wolf_duo', gameId: 'freefire', title: 'LONE WOLF DUO', subtitle: 'Lone Wolf', category: 'Lone Wolf', image: '', order: 8 },
  { id: 'custom_room', docId: 'freefire_custom_room', gameId: 'freefire', title: 'CUSTOM ROOM', subtitle: 'Special Tournament', category: 'Custom Room', image: '', order: 9 },
];

export interface ResolvedModeInfo {
  key: string;
  gameId: string;
  modeDocId: string;
  modeId: string;
  title: string;
  subtitle: string;
  image: string;
  order: number;
}

export interface ModeFolder {
  key: string;
  gameId: string;
  gameTitle: string;
  modeDocId: string;
  modeId: string;
  title: string;
  subtitle: string;
  image: string;
  order: number;
  matches: Tournament[];
  schedules: AutoMatchSchedule[];
  upcomingCount: number;
  ongoingCount: number;
  completedCount: number;
  needRoomCount: number;
  totalCount: number;
  isAutoActive: boolean;
  nextAutoTime: string;
}

function normalizeSlug(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function deriveLegacyModeParts(sectionRaw: string, modeRaw: string): { modeId: string; title: string; subtitle: string } {
  const sec = String(sectionRaw || '').trim();
  const mod = String(modeRaw || '').trim();
  const secL = sec.toLowerCase();
  const modL = mod.toLowerCase();

  if (secL.includes('battle royale') || secL === 'br' || secL.includes('full map')) {
    if (modL.includes('duo')) return { modeId: 'br_duo', title: 'BR DUO', subtitle: 'Battle Royale' };
    if (modL.includes('squad')) return { modeId: 'br_squad', title: 'BR SQUAD', subtitle: 'Battle Royale' };
    if (modL.includes('solo')) return { modeId: 'br_solo', title: 'BR SOLO', subtitle: 'Battle Royale' };
  }

  if (secL.includes('clash squad') || secL === 'cs' || secL.includes('cs ')) {
    if (modL.includes('duo') || secL.includes('2v2')) return { modeId: 'cs_duo', title: 'CS DUO', subtitle: 'Clash Squad' };
    if (modL.includes('squad') || modL.includes('4v4')) return { modeId: 'cs_squad', title: 'CS SQUAD', subtitle: 'Clash Squad' };
    if (modL.includes('solo') || secL.includes('1v1')) return { modeId: 'cs_solo', title: 'CS SOLO', subtitle: 'Clash Squad' };
  }

  if (secL.includes('lone wolf')) {
    if (modL.includes('duo') || modL.includes('2v2')) return { modeId: 'lone_wolf_duo', title: 'LONE WOLF DUO', subtitle: 'Lone Wolf' };
    return { modeId: 'lone_wolf_solo', title: 'LONE WOLF SOLO', subtitle: 'Lone Wolf' };
  }

  if (secL.includes('custom')) {
    return { modeId: 'custom_room', title: 'CUSTOM ROOM', subtitle: 'Custom Room' };
  }

  const combinedTitle = mod && sec && modL !== secL
    ? `${sec} ${mod}`.toUpperCase()
    : (sec || mod || 'CLASSIC').toUpperCase();

  return {
    modeId: normalizeSlug(combinedTitle) || 'classic',
    title: combinedTitle,
    subtitle: sec || 'Tournament',
  };
}

export function resolveModeForRecord(
  item: {
    gameId?: string;
    modeDocId?: string;
    modeId?: string;
    mode?: string;
    section?: string;
    image?: string;
  },
  allModes: GameModeMeta[]
): ResolvedModeInfo {
  const gameId = String(item.gameId || 'freefire').toLowerCase().trim() || 'freefire';
  const docCandidate = String(item.modeDocId || '').trim().toLowerCase();
  const idCandidate = String(item.modeId || '').trim().toLowerCase();

  // 1. Exact modeDocId match
  if (docCandidate) {
    const exact = allModes.find(
      (m) =>
        String(m.docId || `${m.gameId}_${m.id}`).toLowerCase() === docCandidate
    );
    if (exact) {
      const mDocId = exact.docId || `${exact.gameId}_${exact.id}`;
      return {
        key: `${gameId}::${mDocId.toLowerCase()}`,
        gameId,
        modeDocId: mDocId,
        modeId: exact.id,
        title: String(exact.title || exact.id).toUpperCase(),
        subtitle: String(exact.subtitle || exact.category || ''),
        image: String(exact.image || item.image || ''),
        order: Number(exact.order ?? 99),
      };
    }
  }

  // 2. Scoped modeId match within the same game
  if (idCandidate) {
    const strippedId = idCandidate.startsWith(`${gameId}_`)
      ? idCandidate.slice(gameId.length + 1)
      : idCandidate;
    const matchedById = allModes.find((m) => {
      if (String(m.gameId || 'freefire').toLowerCase() !== gameId) return false;
      const mId = String(m.id || '').toLowerCase();
      const mDoc = String(m.docId || `${gameId}_${mId}`).toLowerCase();
      return mId === strippedId || mId === idCandidate || mDoc === idCandidate;
    });
    if (matchedById) {
      const mDocId = matchedById.docId || `${gameId}_${matchedById.id}`;
      return {
        key: `${gameId}::${mDocId.toLowerCase()}`,
        gameId,
        modeDocId: mDocId,
        modeId: matchedById.id,
        title: String(matchedById.title || matchedById.id).toUpperCase(),
        subtitle: String(matchedById.subtitle || matchedById.category || ''),
        image: String(matchedById.image || item.image || ''),
        order: Number(matchedById.order ?? 99),
      };
    }
  }

  // 3. Smart fallback using section + mode (always keeps Solo / Duo / Squad separate!)
  const derived = deriveLegacyModeParts(item.section || '', item.mode || '');
  const matchedByDerived = allModes.find(
    (m) =>
      String(m.gameId || 'freefire').toLowerCase() === gameId &&
      (String(m.id || '').toLowerCase() === derived.modeId ||
        String(m.title || '').toUpperCase() === derived.title)
  );
  if (matchedByDerived) {
    const mDocId = matchedByDerived.docId || `${gameId}_${matchedByDerived.id}`;
    return {
      key: `${gameId}::${mDocId.toLowerCase()}`,
      gameId,
      modeDocId: mDocId,
      modeId: matchedByDerived.id,
      title: String(matchedByDerived.title || derived.title).toUpperCase(),
      subtitle: String(matchedByDerived.subtitle || matchedByDerived.category || derived.subtitle),
      image: String(matchedByDerived.image || item.image || ''),
      order: Number(matchedByDerived.order ?? 99),
    };
  }

  const fallbackModeId =
    idCandidate && idCandidate !== 'classic'
      ? idCandidate.replace(new RegExp(`^${gameId}_`), '')
      : derived.modeId;
  const fallbackDocId = docCandidate || `${gameId}_${fallbackModeId}`;

  return {
    key: `${gameId}::${fallbackDocId.toLowerCase()}`,
    gameId,
    modeDocId: fallbackDocId,
    modeId: fallbackModeId,
    title: derived.title,
    subtitle: derived.subtitle,
    image: String(item.image || ''),
    order: 200,
  };
}

export function sortMatchesInFolder(list: Tournament[]): Tournament[] {
  const rankStatus = (s?: string) => {
    const st = (s || 'upcoming').toLowerCase();
    if (st === 'ongoing') return 0;
    if (st === 'upcoming' || st === 'active') return 1;
    if (st === 'completed') return 2;
    return 3; // cancelled
  };

  return [...list].sort((a, b) => {
    const rA = rankStatus(a.status);
    const rB = rankStatus(b.status);
    if (rA !== rB) return rA - rB;

    const tA = parseLocalDateTime(a.time)?.getTime() || 0;
    const tB = parseLocalDateTime(b.time)?.getTime() || 0;
    // Ongoing/upcoming: soonest first; past: newest first
    if (rA <= 1) {
      if (tA !== tB) return tA - tB;
    } else if (tA !== tB) {
      return tB - tA;
    }
    return Number(b.matchNumber || 0) - Number(a.matchNumber || 0);
  });
}

export function buildModeFolders(params: {
  gamesList: Game[];
  gameModesList: GameModeMeta[];
  matches: Tournament[];
  autoSchedules: AutoMatchSchedule[];
  selectedGameId: string;
}): ModeFolder[] {
  const { gamesList, gameModesList, matches, autoSchedules, selectedGameId } = params;
  const gamesById: Record<string, Game> = {};
  gamesList.forEach((g) => {
    gamesById[g.id.toLowerCase()] = g;
  });

  // Merge Firestore modes with Free Fire fallback presets if needed
  const mergedModesMap = new Map<string, GameModeMeta>();
  if (gameModesList.length === 0) {
    DEFAULT_FREEFIRE_MODES.forEach((m) => {
      const dId = (m.docId || `${m.gameId}_${m.id}`).toLowerCase();
      mergedModesMap.set(dId, { ...m, docId: dId });
    });
  } else {
    gameModesList.forEach((m) => {
      const gId = String(m.gameId || 'freefire').toLowerCase();
      const dId = String(m.docId || `${gId}_${m.id}`).toLowerCase();
      mergedModesMap.set(dId, { ...m, gameId: gId, docId: dId });
    });
  }

  const allModes = Array.from(mergedModesMap.values());
  const folderMap = new Map<string, ModeFolder>();

  const ensureFolder = (info: ResolvedModeInfo) => {
    if (selectedGameId !== 'all' && info.gameId !== selectedGameId.toLowerCase()) {
      return null;
    }
    let existing = folderMap.get(info.key);
    if (!existing) {
      const gameObj = gamesById[info.gameId];
      existing = {
        key: info.key,
        gameId: info.gameId,
        gameTitle: gameObj?.title || info.gameId.toUpperCase(),
        modeDocId: info.modeDocId,
        modeId: info.modeId,
        title: info.title,
        subtitle: info.subtitle,
        image: info.image || gameObj?.image || '',
        order: info.order,
        matches: [],
        schedules: [],
        upcomingCount: 0,
        ongoingCount: 0,
        completedCount: 0,
        needRoomCount: 0,
        totalCount: 0,
        isAutoActive: false,
        nextAutoTime: '',
      };
      folderMap.set(info.key, existing);
    }
    return existing;
  };

  // Seed folders from configured gameModes so Admin sees every mode immediately
  allModes.forEach((m) => {
    const gId = String(m.gameId || 'freefire').toLowerCase();
    const dId = String(m.docId || `${gId}_${m.id}`);
    ensureFolder({
      key: `${gId}::${dId.toLowerCase()}`,
      gameId: gId,
      modeDocId: dId,
      modeId: m.id,
      title: String(m.title || m.id).toUpperCase(),
      subtitle: String(m.subtitle || m.category || ''),
      image: String(m.image || ''),
      order: Number(m.order ?? 99),
    });
  });

  // Bucket matches strictly into their resolved mode folder
  matches.forEach((m) => {
    const info = resolveModeForRecord(m, allModes);
    const folder = ensureFolder(info);
    if (!folder) return;

    folder.matches.push(m);
    folder.totalCount += 1;
    const st = (m.status || 'upcoming').toLowerCase();
    if (st === 'ongoing') {
      folder.ongoingCount += 1;
    } else if (st === 'upcoming' || st === 'active') {
      folder.upcomingCount += 1;
    } else if (st === 'completed') {
      folder.completedCount += 1;
    }
    if ((!m.roomId || !m.roomPassword) && st !== 'completed' && st !== 'cancelled') {
      folder.needRoomCount += 1;
    }
    if (!folder.image && m.image) {
      folder.image = m.image;
    }
  });

  // Bucket autoMatchSchedules strictly into their resolved mode folder
  autoSchedules.forEach((sched) => {
    const info = resolveModeForRecord(sched, allModes);
    const folder = ensureFolder(info);
    if (!folder) return;
    folder.schedules.push(sched);
  });

  const folders = Array.from(folderMap.values()).map((folder) => {
    folder.matches = sortMatchesInFolder(folder.matches);
    const activeSched = folder.schedules.find((s) => s.isActive);
    const hasAutoMatch = folder.matches.some(
      (m) => m.autoRepeatEnabled && m.status !== 'cancelled'
    );
    folder.isAutoActive = Boolean(activeSched || hasAutoMatch);
    if (activeSched?.lastScheduledTime) {
      folder.nextAutoTime = shiftLocalDateTime(
        activeSched.lastScheduledTime,
        activeSched.intervalDays || 1
      );
    }
    return folder;
  });

  folders.sort((a, b) => {
    const activeScoreA = a.ongoingCount + a.upcomingCount > 0 ? 0 : 1;
    const activeScoreB = b.ongoingCount + b.upcomingCount > 0 ? 0 : 1;
    if (activeScoreA !== activeScoreB) return activeScoreA - activeScoreB;
    if (a.order !== b.order) return a.order - b.order;
    return a.title.localeCompare(b.title);
  });

  return folders;
}

export async function toggleModeAutoRepeat(params: {
  folder: ModeFolder;
  enable: boolean;
  gamesList: Game[];
  allMatches: Tournament[];
}): Promise<{ needsFirstMatch?: boolean; spawnedNext?: boolean; nextTime?: string }> {
  const { folder, enable, gamesList, allMatches } = params;

  if (!enable) {
    // Pause every active schedule in this mode folder
    for (const sched of folder.schedules) {
      if (sched.isActive) {
        await toggleScheduleStatus(sched, false, allMatches);
      }
    }
    // Also turn off any standalone autoRepeatEnabled match inside this mode folder
    const autoMatches = folder.matches.filter(
      (m) => m.autoRepeatEnabled && m.status !== 'cancelled'
    );
    for (const m of autoMatches) {
      await toggleAutoRepeatForMatch({
        match: m,
        enable: false,
        gamesList,
        existingMatches: allMatches,
      });
    }
    return { spawnedNext: false };
  }

  // Turning ON for this mode:
  // 1. If there is an existing paused schedule, re-activate the latest one
  if (folder.schedules.length > 0) {
    const primarySched = folder.schedules[0];
    await toggleScheduleStatus(primarySched, true, allMatches);
    // Also make sure next-date match exists using its last spawned or latest match in folder
    const latestMatch =
      folder.matches.find((m) => m.autoRepeatScheduleId === primarySched.id && m.status !== 'cancelled') ||
      folder.matches.find((m) => m.status !== 'cancelled');
    if (latestMatch) {
      const res = await toggleAutoRepeatForMatch({
        match: latestMatch,
        enable: true,
        gamesList,
        existingMatches: allMatches,
      });
      return { spawnedNext: res.spawnedNext, nextTime: res.nextTime };
    }
    return { spawnedNext: false };
  }

  // 2. Otherwise promote the best match in this mode folder to an Auto Schedule
  const candidateMatch =
    folder.matches.find((m) => !m.status || m.status === 'upcoming' || m.status === 'active') ||
    folder.matches.find((m) => m.status === 'ongoing') ||
    folder.matches.find((m) => m.status !== 'cancelled');

  if (!candidateMatch) {
    return { needsFirstMatch: true };
  }

  const res = await toggleAutoRepeatForMatch({
    match: candidateMatch,
    enable: true,
    gamesList,
    existingMatches: allMatches,
  });
  return { spawnedNext: res.spawnedNext, nextTime: res.nextTime };
}
