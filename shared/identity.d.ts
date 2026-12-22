export const apiBase: string
type Project = 'home' | 'checktasks' | 'sleep-tracker'
export function isValidUID(uid: unknown): uid is string
export function getUserUID(): string
export function initProject(project: Project): void
export function switchProfile(uid: string, project: Project): Promise<void>
