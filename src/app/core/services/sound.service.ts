import { Injectable } from '@angular/core';

@Injectable({
  providedIn: 'root',
})
export class SoundService {
  private audioCtx: AudioContext | null = null;

  private getContext(): AudioContext | null {
    if (!this.audioCtx) {
      const AudioCtxClass = resolveAudioContextClass();
      if (AudioCtxClass) {
        this.audioCtx = new AudioCtxClass();
      }
    }
    if (this.audioCtx?.state === 'suspended') {
      // Son décoratif : un refus de reprise (pas de geste utilisateur) laisse juste l'app muette.
      this.audioCtx.resume().catch(() => undefined); // guardrail-allow: son décoratif, échec sans impact métier
    }
    return this.audioCtx;
  }

  /**
   * Joue le son signature synthétisé "TUDUM" inspiré de Netflix
   */
  playTudum(): void {
    try {
      const ctx = this.getContext();
      if (!ctx) return;

      const now = ctx.currentTime;

      // Premier coup : Fréquence basse percutante (Le "TU")
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(80, now);
      osc1.frequency.exponentialRampToValueAtTime(50, now + 0.35);

      gain1.gain.setValueAtTime(0.7, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.4);

      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.4);

      // Deuxième coup : Résonance cinématographique plus éclatante (Le "DUM")
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'sawtooth';
      osc2.frequency.setValueAtTime(110, now + 0.15);
      osc2.frequency.exponentialRampToValueAtTime(65, now + 1.2);

      // Filtre passe-bas pour la texture cinématographique chaude
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(250, now + 0.15);
      filter.frequency.exponentialRampToValueAtTime(80, now + 1.2);

      gain2.gain.setValueAtTime(0.8, now + 0.15);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 1.3);

      osc2.connect(filter);
      filter.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now + 0.15);
      osc2.stop(now + 1.3);
    } catch {
      // Ignorer si les navigateurs bloquent l'audio avant interaction
    }
  }

  /**
   * Bip de minuterie de cuisson
   */
  playTimerAlarm(): void {
    try {
      const ctx = this.getContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      for (let i = 0; i < 3; i++) {
        const time = now + i * 0.25;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, time);

        gain.gain.setValueAtTime(0.3, time);
        gain.gain.exponentialRampToValueAtTime(0.001, time + 0.15);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(time);
        osc.stop(time + 0.15);
      }
    } catch {
      // Ignorer
    }
  }

  /**
   * Clic doux d'action (favori, validation)
   */
  playPop(): void {
    try {
      const ctx = this.getContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(400, now);
      osc.frequency.exponentialRampToValueAtTime(800, now + 0.08);

      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.08);
    } catch {
      // Ignorer
    }
  }
}

/** `undefined` hors navigateur (SSR, tests) ou sur un navigateur sans Web Audio. */
function resolveAudioContextClass(): typeof AudioContext | undefined {
  const scope: { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext } =
    globalThis;
  return scope.AudioContext ?? scope.webkitAudioContext;
}
