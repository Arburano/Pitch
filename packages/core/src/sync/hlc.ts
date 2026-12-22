/**
 * Hybrid Logical Clock — версія запису (`rev`) для Last-Write-Wins.
 *
 * Формат рядка: `<ms:13 цифр>-<counter:4 hex>-<deviceId>`.
 * Рядки порівнюються лексикографічно, тож порівняння = звичайне `<` для рядків
 * (для однакових ms і counter вирішує deviceId — детерміновано на всіх пристроях).
 */
export interface Hlc {
  readonly ms: number;
  readonly counter: number;
  readonly deviceId: string;
}

const MAX_COUNTER = 0xffff;
/** Наскільки чужий годинник може бути попереду, перш ніж ми відмовимось його приймати. */
export const MAX_DRIFT_MS = 24 * 60 * 60 * 1000;

export function formatHlc(h: Hlc): string {
  return `${String(h.ms).padStart(13, "0")}-${h.counter.toString(16).padStart(4, "0")}-${h.deviceId}`;
}

/** Найменша версія: рядок типових даних — будь-яка справжня правка з іншого пристрою новіша. */
export const seedRev = (deviceId: string): string => formatHlc({ ms: 0, counter: 0, deviceId });

export function parseHlc(rev: string): Hlc {
  const m = /^(\d{13})-([0-9a-f]{4})-(.+)$/.exec(rev);
  if (!m?.[1] || !m[2] || !m[3]) throw new Error(`Invalid HLC: ${rev}`);
  return { ms: Number(m[1]), counter: Number.parseInt(m[2], 16), deviceId: m[3] };
}

export function compareRev(a: string, b: string): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0;
}

export class HlcClock {
  private last: Hlc;

  constructor(
    readonly deviceId: string,
    private readonly now: () => number = Date.now,
    lastRev?: string,
  ) {
    if (!/^[A-Za-z0-9_.-]+$/.test(deviceId)) throw new Error(`Invalid deviceId: ${deviceId}`);
    this.last = lastRev ? { ...parseHlc(lastRev), deviceId } : { ms: 0, counter: 0, deviceId };
  }

  /** Нова версія для локальної зміни. */
  tick(): string {
    const wall = this.now();
    if (wall > this.last.ms) {
      this.last = { ms: wall, counter: 0, deviceId: this.deviceId };
    } else {
      this.last = {
        ms: this.last.ms,
        counter: this.bump(this.last.counter),
        deviceId: this.deviceId,
      };
    }
    return formatHlc(this.last);
  }

  /** Врахувати версію, отриману з іншого пристрою (щоб наступні локальні зміни були новішими). */
  receive(remoteRev: string): string {
    const remote = parseHlc(remoteRev);
    const wall = this.now();
    if (remote.ms - wall > MAX_DRIFT_MS) {
      throw new Error(`Remote clock too far ahead: ${remoteRev}`);
    }
    const ms = Math.max(wall, this.last.ms, remote.ms);
    let counter: number;
    if (ms === this.last.ms && ms === remote.ms) {
      counter = this.bump(Math.max(this.last.counter, remote.counter));
    } else if (ms === this.last.ms) {
      counter = this.bump(this.last.counter);
    } else if (ms === remote.ms) {
      counter = this.bump(remote.counter);
    } else {
      counter = 0;
    }
    this.last = { ms, counter, deviceId: this.deviceId };
    return formatHlc(this.last);
  }

  private bump(counter: number): number {
    if (counter >= MAX_COUNTER) throw new Error("HLC counter overflow");
    return counter + 1;
  }
}
