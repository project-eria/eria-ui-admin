// The level names kept by auth (display only: the tokens and the rules carry
// the number), read through eria-ui-server; levelLabel (time.ts) shows them.
export interface LevelName {
	level: number;
	name: string;
}

export const levelNames = $state<Record<number, string>>({});

export function setLevelNames(list: LevelName[]) {
	for (const k of Object.keys(levelNames)) delete levelNames[Number(k)];
	for (const l of list) if (l.level > 0) levelNames[l.level] = l.name;
}
