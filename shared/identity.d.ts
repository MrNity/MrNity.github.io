export const apiBase: string
type Project = 'home' | 'checktasks' | 'sleep-tracker' | 'prices'
export function isValidUID(uid: unknown): uid is string
export function getUserUID(): string
export function storedUID(): string | null
export function hasLocalProfile(): boolean
export function register(project: Project, uid?: string): Promise<unknown>
export interface AccountProfile {
  discordUsername?: string | null
}
export function accountRequest(path: 'me', method: 'PATCH', data: { discordUsername: string }, uid: string): Promise<AccountProfile>
export function initProject(project: Project): Promise<AccountProfile | undefined>
export function switchProfile(uid: string, project: Project): Promise<void>
export const sleepDevice: 'mobile' | 'desktop'
export const sleepPath: string
export function sleepSnapshot(backup: { data: Record<string, string>; device?: string }): Record<string, string>
export interface PricesState {
  cart: Record<string, number>
  selectedGame: string | null
  chartDays?: number
  revision: number
}
export type PricesChanges = Partial<Omit<PricesState, 'revision'>> & { replaceCart?: boolean }
export function pricesRequest(uid: string, changes?: PricesChanges): Promise<PricesState>
