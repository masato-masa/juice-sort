import data from './levels.json';
import { parseTubes, type Tubes } from './sort.ts';

export interface LevelDef {
  id: string;
  tubes: string[];
  par: number;
}
export interface WorldDef {
  id: string;
  name: string;
  colors: number;
  empties: number;
  levels: LevelDef[];
}

export const WORLDS: WorldDef[] = data.map((w, i) => ({
  id: `W${i + 1}`,
  name: w.name,
  colors: w.colors,
  empties: w.empties,
  levels: w.levels as LevelDef[],
}));
export const ALL_LEVELS: LevelDef[] = WORLDS.flatMap((w) => w.levels);
export const getLevel = (id: string): LevelDef | undefined => ALL_LEVELS.find((l) => l.id === id);
export const nextLevelId = (id: string): string | null => {
  const i = ALL_LEVELS.findIndex((l) => l.id === id);
  return i >= 0 && i + 1 < ALL_LEVELS.length ? ALL_LEVELS[i + 1]!.id : null;
};
export const tubesOf = (l: LevelDef): Tubes => parseTubes(l.tubes);
/** ★: par 以内で 3、par+3 以内で 2、ほかは 1 */
export const starsOf = (moves: number, par: number): 1 | 2 | 3 => (moves <= par ? 3 : moves <= par + 3 ? 2 : 1);
