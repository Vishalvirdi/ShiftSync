import { useEffect, useRef, useState } from 'react';

// Loud repeating alarm: Web Audio beeps plus vibration (Android; iPhones can't vibrate from the web).
// Browsers only allow sound after a tap, so unlock() runs from the Start button.
export class AlarmSound {
  ctx = null;
  timer = null;

  unlock() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return false;
      this.ctx ??= new Ctx();
      this.ctx.resume?.();
      // A silent blip so iOS counts the context as started by the tap.
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      g.gain.value = 0;
      o.connect(g).connect(this.ctx.destination);
      o.start();
      o.stop(this.ctx.currentTime + 0.05);
      return true;
    } catch {
      return false;
    }
  }

  #beep() {
    navigator.vibrate?.([400, 150, 400]);
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime;
    [0, 0.25, 0.5].forEach((dt, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'square';
      o.frequency.value = i === 1 ? 1320 : 880;
      g.gain.setValueAtTime(0.0001, t0 + dt);
      g.gain.exponentialRampToValueAtTime(0.9, t0 + dt + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.2);
      o.connect(g).connect(ctx.destination);
      o.start(t0 + dt);
      o.stop(t0 + dt + 0.22);
    });
  }

  start() {
    if (this.timer) return;
    this.#beep();
    this.timer = setInterval(() => this.#beep(), 1200);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    navigator.vibrate?.(0);
  }
}

// Keep the screen on while active. status: 'on' | 'off' (lost, e.g. after switching apps) | 'unsupported'.
export function useWakeLock(active) {
  const [status, setStatus] = useState('off');
  const lock = useRef(null);

  useEffect(() => {
    if (!active) return undefined;
    if (!('wakeLock' in navigator)) {
      setStatus('unsupported');
      return undefined;
    }
    let cancelled = false;
    const acquire = async () => {
      try {
        const l = await navigator.wakeLock.request('screen');
        if (cancelled) return l.release();
        lock.current = l;
        setStatus('on');
        l.addEventListener('release', () => !cancelled && setStatus('off'));
      } catch {
        setStatus('off');
      }
    };
    const onVisible = () => document.visibilityState === 'visible' && acquire();
    acquire();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      lock.current?.release().catch(() => {});
      lock.current = null;
    };
  }, [active]);

  return status;
}

// True once the page has been hidden (locked phone, other app) during the shift.
export function useWasHidden(active) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (!active) return undefined;
    const on = () => document.visibilityState === 'hidden' && setHidden(true);
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [active]);
  return [hidden, () => setHidden(false)];
}
