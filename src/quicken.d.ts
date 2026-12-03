export interface AgendaItem { title: string; minutes: number | null }
export interface MeetingConfig { goal: string; minutes: number; agenda: AgendaItem[] }
export interface MeetingInfo { config: MeetingConfig; micId: string; startedAt: number }
/** The finished meeting, ready to show (built by notesReport in core/moderator.mjs). */
export interface Report {
  goal: string; when: string; minutes: number; headline: string; summary: string;
  insights: { title: string; detail: string }[];
  decisions: string[];
  actions: { task: string; owner: string; due: string }[];
  openQuestions: string[];
  spoke: { at: string; text: string }[];
  transcript: { at: string; quicken: boolean; text: string }[];
}
export interface SavedNotes { file: string; markdown: string; report?: Report }

declare global {
  interface Window {
    quicken: {
      status(): Promise<{ hasKey: boolean }>;
      start(input: { goal: string; minutes: number; agendaText: string; micId: string }): Promise<void>;
      meeting(): Promise<MeetingInfo | null>;
      secret(): Promise<string>;
      heard(text: string): Promise<void>;
      spoke(line: { text: string; kind: string }): Promise<void>;
      mute(muted: boolean): Promise<void>;
      end(): Promise<{ recap: string }>;
      finished(): Promise<void>;
      reveal(file: string): Promise<void>;
      open(link: 'microphone' | 'systemAudio' | 'blackhole' | 'openaiKeys'): Promise<void>;
      saveKey(key: string): Promise<boolean>;
      onSay(handler: (line: { text: string; kind: 'steer' | 'answer' }) => void): () => void;
      onState(handler: (state: { agendaIndex: number }) => void): () => void;
      onNotes(handler: (notes: SavedNotes) => void): () => void;
    };
  }
}
