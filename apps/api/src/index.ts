// Public surface of the API package (the container entry point is ./main.ts).
export { buildApp, refreshIndex, type AppDeps } from './server';
export { loadConfig, ConfigError, type Config, type WriteAccess } from './config';
export { NotesRepo, type SaveResult, type SyncResult } from './git/repo';
export { FileConflictStore } from './git/conflicts';
export { ServedIndex, readNotes, readNotesAt, walkOrder, type IndexSnapshot } from './notes';
export { FtsStore } from './search/store';
export { SettingsStore } from './settings';
export type { SearchResponse, SearchGroup, SearchHit } from './search/route';
