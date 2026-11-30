export interface AgendaItem { title: string; minutes: number | null }
export interface MeetingConfig { goal: string; minutes: number; agenda: AgendaItem[] }
export interface MeetingInfo { config: MeetingConfig; micId: string; startedAt: number; opening: string }
export interface SavedNotes { file: string; markdown: string }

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
      onSay(handler: (line: { text: string; kind: 'steer' }) => void): () => void;
      onState(handler: (state: { agendaIndex: number }) => void): () => void;
      onNotes(handler: (notes: SavedNotes) => void): () => void;
    };
  }
}
