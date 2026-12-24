export type SoundName =
  | 'tap'
  | 'coin'
  | 'jump'
  | 'land'
  | 'boost'
  | 'smash'
  | 'pop'
  | 'good'
  | 'oops'
  | 'countdown'
  | 'go'
  | 'star'
  | 'fanfare'
  | 'buy';

export type MusicTheme = 'hub' | 'race' | 'smash' | 'calm';

interface Note {
  /** Hz at the start and end of the note. */
  from: number;
  to?: number;
  at?: number;
  length: number;
  wave?: OscillatorType;
  gain?: number;
}

const SOUNDS: Record<Exclude<SoundName, 'smash' | 'land'>, Note[]> = {
  tap: [{ from: 520, to: 640, length: 0.06 }],
  coin: [
    { from: 988, length: 0.07, wave: 'square', gain: 0.35 },
    { from: 1319, at: 0.07, length: 0.18, wave: 'square', gain: 0.35 },
  ],
  jump: [{ from: 260, to: 620, length: 0.18 }],
  boost: [{ from: 140, to: 700, length: 0.4, wave: 'sawtooth', gain: 0.35 }],
  pop: [{ from: 420, to: 1100, length: 0.09 }],
  good: [
    { from: 659, length: 0.1 },
    { from: 880, at: 0.1, length: 0.18 },
  ],
  oops: [
    { from: 330, length: 0.13 },
    { from: 262, at: 0.13, length: 0.2 },
  ],
  countdown: [{ from: 440, length: 0.16, wave: 'square', gain: 0.4 }],
  go: [{ from: 880, length: 0.42, wave: 'square', gain: 0.4 }],
  star: [
    { from: 784, length: 0.09 },
    { from: 1047, at: 0.08, length: 0.09 },
    { from: 1568, at: 0.16, length: 0.25 },
  ],
  fanfare: [523, 659, 784, 1047, 784, 1047].map((from, i) => ({
    from,
    at: i * 0.13,
    length: i === 5 ? 0.5 : 0.14,
    wave: 'square' as const,
    gain: 0.35,
  })),
  buy: [
    { from: 523, length: 0.08 },
    { from: 784, at: 0.08, length: 0.08 },
    { from: 1047, at: 0.16, length: 0.22 },
  ],
};

// Pentatonic step patterns (semitones above the root, null = rest), so any overlap stays pleasant.
const MUSIC: Record<MusicTheme, { root: number; stepSeconds: number; lead: Array<number | null>; bass: number[] }> = {
  hub: { root: 262, stepSeconds: 0.24, lead: [0, null, 4, 7, null, 9, 7, null, 4, null, 2, 4, null, 0, null, null], bass: [0, 7, 9, 5] },
  race: { root: 294, stepSeconds: 0.15, lead: [0, 0, 7, null, 9, 7, null, 4, 0, 0, 7, null, 12, 9, 7, 4], bass: [0, 0, 5, 7] },
  smash: { root: 220, stepSeconds: 0.17, lead: [0, null, 0, 3, null, 5, null, 3, 7, null, 5, 3, null, 0, null, null], bass: [0, 3, 5, 0] },
  calm: { root: 330, stepSeconds: 0.32, lead: [0, null, 4, null, 7, null, 4, null, 9, null, 7, null, 4, null, 2, null], bass: [0, 5, 9, 7] },
};

const MUTE_KEY = 'kidz-gamez.muted.v1';

/** Synthesised sound: there are no audio files to download or license. */
export class ArcadeAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicTimer = 0;
  private mutedState = readMuted();

  get muted(): boolean {
    return this.mutedState;
  }

  setMuted(muted: boolean): void {
    this.mutedState = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 1;
    if (muted) window.speechSynthesis?.cancel();
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      // Private browsing can refuse storage; the choice still holds for this visit.
    }
  }

  /** Browsers only allow sound after a tap or key press, so call this from one. */
  unlock(): void {
    if (typeof AudioContext === 'undefined') return;
    if (!this.context) {
      this.context = new AudioContext();
      this.master = this.context.createGain();
      this.master.gain.value = this.mutedState ? 0 : 1;
      this.master.connect(this.context.destination);
    }
    void this.context.resume();
  }

  play(name: SoundName): void {
    if (this.mutedState || !this.context) return;
    if (name === 'smash') {
      this.noise(0.32, 900, 0.5);
      this.tone({ from: 160, to: 50, length: 0.25, gain: 0.8 });
    } else if (name === 'land') {
      this.noise(0.12, 400, 0.35);
    } else {
      SOUNDS[name].forEach((note) => this.tone(note));
    }
  }

  playMusic(theme: MusicTheme): void {
    this.stopMusic();
    const { root, stepSeconds, lead, bass } = MUSIC[theme];
    let step = 0;
    this.musicTimer = window.setInterval(() => {
      if (this.mutedState || !this.context || document.hidden) return;
      const semitone = lead[step % lead.length];
      if (semitone !== null) {
        this.tone({ from: pitch(root, semitone), length: stepSeconds * 0.9, wave: 'triangle', gain: 0.22 });
      }
      if (step % 4 === 0) {
        const note = bass[Math.floor(step / lead.length) % bass.length];
        this.tone({ from: pitch(root / 4, note), length: stepSeconds * 2.5, gain: 0.4 });
      }
      step += 1;
    }, stepSeconds * 1000);
  }

  stopMusic(): void {
    window.clearInterval(this.musicTimer);
  }

  /** Reads a prompt aloud for children who cannot read yet. */
  say(text: string): void {
    const speech = window.speechSynthesis;
    if (this.mutedState || !speech) return;
    // Some browser voices send text to a server; only on-device voices are used.
    const voice = speech.getVoices().find((entry) => entry.localService && entry.lang.startsWith('en'));
    if (!voice) return;
    speech.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.rate = 0.95;
    utterance.pitch = 1.2;
    speech.speak(utterance);
  }

  private tone({ from, to = from, at = 0, length, wave = 'sine', gain = 0.6 }: Note): void {
    if (!this.context || !this.master) return;
    const start = this.context.currentTime + at;
    const oscillator = this.context.createOscillator();
    oscillator.type = wave;
    oscillator.frequency.setValueAtTime(from, start);
    oscillator.frequency.exponentialRampToValueAtTime(to, start + length);
    oscillator.connect(this.envelope(start, length, gain));
    oscillator.start(start);
    oscillator.stop(start + length);
  }

  private noise(length: number, cutoff: number, gain: number): void {
    if (!this.context || !this.master) return;
    const buffer = this.context.createBuffer(1, Math.ceil(this.context.sampleRate * length), this.context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    source.connect(filter).connect(this.envelope(this.context.currentTime, length, gain));
    source.start();
  }

  private envelope(start: number, length: number, gain: number): GainNode {
    const node = this.context!.createGain();
    node.gain.setValueAtTime(0.0001, start);
    node.gain.exponentialRampToValueAtTime(gain * 0.25, start + 0.01);
    node.gain.exponentialRampToValueAtTime(0.0001, start + length);
    node.connect(this.master!);
    return node;
  }
}

function pitch(root: number, semitones: number): number {
  return root * 2 ** (semitones / 12);
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}
