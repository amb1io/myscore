export interface PlaybackHandle {
  stop: () => void;
}

function midiNoteOn(bytes: Uint8Array): { time: number; midi: number; duration: number }[] {
  const events: { time: number; midi: number; duration: number }[] = [];
  if (bytes.length < 14) return events;
  let offset = 14;
  let tempo = 500000;
  const ticksPerQuarter = (bytes[12] << 8) | bytes[13] || 480;
  const active = new Map<number, number>();
  let tick = 0;

  const readVar = () => {
    let value = 0;
    while (offset < bytes.length) {
      const b = bytes[offset++];
      value = (value << 7) | (b & 0x7f);
      if ((b & 0x80) === 0) break;
    }
    return value;
  };

  while (offset < bytes.length) {
    if (bytes[offset] === 0x4d && bytes[offset + 1] === 0x54 && bytes[offset + 2] === 0x72 && bytes[offset + 3] === 0x6b) {
      offset += 8;
      tick = 0;
      continue;
    }
    tick += readVar();
    const status = bytes[offset++];
    if (status === 0xff) {
      const type = bytes[offset++];
      const len = readVar();
      if (type === 0x51 && len === 3) {
        tempo = (bytes[offset] << 16) | (bytes[offset + 1] << 8) | bytes[offset + 2];
      }
      offset += len;
      continue;
    }
    const command = status & 0xf0;
    if (command === 0x90 || command === 0x80) {
      const midi = bytes[offset++];
      const velocity = bytes[offset++];
      const ms = (tick * tempo) / ticksPerQuarter / 1000;
      if (command === 0x90 && velocity > 0) active.set(midi, ms);
      else {
        const start = active.get(midi);
        if (start !== undefined) {
          events.push({ time: start, midi, duration: Math.max(80, ms - start) });
          active.delete(midi);
        }
      }
    } else if (command === 0xc0 || command === 0xd0) {
      offset += 1;
    } else {
      offset += 2;
    }
  }
  return events;
}

export async function playMidi(
  midi: Uint8Array,
  options: { tempoScale: number; metronome: boolean; onTick?: (ms: number) => void },
): Promise<PlaybackHandle> {
  const context = new AudioContext();
  await context.resume();
  const notes = midiNoteOn(midi);
  const started = context.currentTime;
  const oscillators: OscillatorNode[] = [];

  for (const note of notes) {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = "triangle";
    osc.frequency.value = 440 * 2 ** ((note.midi - 69) / 12);
    const start = started + note.time / 1000 / options.tempoScale;
    const end = start + note.duration / 1000 / options.tempoScale;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(gain).connect(context.destination);
    osc.start(start);
    osc.stop(end + 0.02);
    oscillators.push(osc);
  }

  let raf = 0;
  const loop = () => {
    options.onTick?.((context.currentTime - started) * 1000 * options.tempoScale);
    raf = requestAnimationFrame(loop);
  };
  loop();

  let metro: number | undefined;
  if (options.metronome) {
    metro = window.setInterval(() => {
      const osc = context.createOscillator();
      const gain = context.createGain();
      osc.frequency.value = 1000;
      gain.gain.value = 0.05;
      osc.connect(gain).connect(context.destination);
      osc.start();
      osc.stop(context.currentTime + 0.04);
    }, 500 / options.tempoScale);
  }

  return {
    stop: () => {
      cancelAnimationFrame(raf);
      if (metro) window.clearInterval(metro);
      oscillators.forEach((osc) => {
        try {
          osc.stop();
        } catch {
          /* already stopped */
        }
      });
      void context.close();
    },
  };
}
