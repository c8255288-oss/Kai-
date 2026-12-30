import { useMemo } from 'react';
import { RotateCcw, ShieldAlert, ShieldCheck, ShieldHalf, Sparkles } from 'lucide-react';
import { evaluateCopyrightRisk } from '../lib/copyrightRisk';
import { DEFAULT_COPYRIGHT_EFFECT } from '../types/recap';
import type { CopyrightEffectConfig } from '../types/recap';

interface CopyrightShieldPanelProps {
  value: CopyrightEffectConfig;
  onChange: (next: CopyrightEffectConfig) => void;
  durationSec: number;
  originalVolume: number;
  hasDubAudio: boolean;
  hasBgm: boolean;
  hasWatermark: boolean;
  hasSubtitles: boolean;
  speed: number;
}

const HARDCORE_PRESET: CopyrightEffectConfig = {
  enabled: true,
  zoomPercent: 108,
  mirror: true,
  contrast: 108,
  saturate: 112,
  brightness: 103,
  hueRotate: 4,
  vignette: true,
  freezeJitter: false,
  audioPitchShift: 2,
  audioEqShield: true,
  autoDuckOriginal: true,
  ambientLayer: true,
  ambientLevel: 4,
  microDrift: true,
  filmGrain: 5,
  microTiltDeg: 1.0,
  cinemaBorder: true,
  dynamicZoom: true,
  stripMetadata: true,
};

export function CopyrightShieldPanel({
  value,
  onChange,
  durationSec,
  originalVolume,
  hasDubAudio,
  hasBgm,
  hasWatermark,
  hasSubtitles,
  speed,
}: CopyrightShieldPanelProps) {
  const risk = useMemo(
    () =>
      evaluateCopyrightRisk({
        durationSec,
        originalVolume,
        hasDubAudio,
        hasBgm,
        hasWatermark,
        hasSubtitles,
        speed,
        effect: value,
      }),
    [durationSec, originalVolume, hasDubAudio, hasBgm, hasWatermark, hasSubtitles, speed, value]
  );

  const patch = (partial: Partial<CopyrightEffectConfig>) => {
    onChange({ ...DEFAULT_COPYRIGHT_EFFECT, ...value, ...partial });
  };

  const badgeClass =
    risk.level === 'low'
      ? 'border-emerald-500/40 bg-emerald-950/50 text-emerald-300'
      : risk.level === 'medium'
        ? 'border-amber-400/40 bg-amber-950/45 text-amber-200'
        : 'border-rose-500/40 bg-rose-950/45 text-rose-200';

  const RiskIcon =
    risk.level === 'low' ? ShieldCheck : risk.level === 'medium' ? ShieldHalf : ShieldAlert;

  return (
    <div className="space-y-3 rounded-xl border border-gold/40 bg-surface-raised/80 p-3.5 text-xs text-ink">
      {/* Header + Master Toggle */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 text-gold-bright" aria-hidden="true" />
          <h4 className="text-xs font-bold text-gold-bright sm:text-sm">
            Copyright Shield Pro
          </h4>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1.5">
          <span className="text-[11px] font-semibold text-ink-secondary">
            {value.enabled ? 'ဖွင့်ထား' : 'ပိတ်ထား'}
          </span>
          <input
            type="checkbox"
            checked={value.enabled}
            onChange={(e) => patch({ enabled: e.target.checked })}
            className="h-4 w-4 accent-[#e6b348]"
          />
        </label>
      </div>

      {/* Live Risk Meter */}
      <div className={`space-y-1.5 rounded-lg border px-3 py-2 ${badgeClass}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-bold">
            <RiskIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{risk.label}</span>
          </span>
          <span className="font-mono text-[11px] tabular-nums">
            {risk.activeLayers} layers · Risk {risk.score}%
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/35">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              risk.level === 'low'
                ? 'bg-emerald-400'
                : risk.level === 'medium'
                  ? 'bg-amber-400'
                  : 'bg-rose-400'
            }`}
            style={{ width: `${risk.score}%` }}
          />
        </div>
        {risk.tips.length > 0 ? (
          <ul className="space-y-0.5 pt-0.5 text-[11px] leading-snug opacity-90">
            {risk.tips.map((tip, i) => (
              <li key={i}>• {tip}</li>
            ))}
          </ul>
        ) : null}
      </div>

      {/* Quick Presets */}
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={() => onChange({ ...DEFAULT_COPYRIGHT_EFFECT, enabled: true, mirror: true })}
          className="min-h-[34px] rounded-lg border border-line-strong bg-canvas px-2 text-[11px] font-bold text-ink hover:border-gold/60 cursor-pointer"
        >
          Standard
        </button>
        <button
          type="button"
          onClick={() => onChange(HARDCORE_PRESET)}
          className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-gold bg-gold/20 px-2 text-[11px] font-bold text-gold-bright hover:bg-gold/30 cursor-pointer"
        >
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          <span>အကြမ်းစား Shield</span>
        </button>
        <button
          type="button"
          onClick={() => onChange({ ...DEFAULT_COPYRIGHT_EFFECT, enabled: false })}
          className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-line-strong bg-canvas px-2 text-[11px] font-semibold text-ink-muted hover:text-ink cursor-pointer"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          <span>မူလ</span>
        </button>
      </div>

      {/* Visual Sliders */}
      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
        <label className="space-y-0.5">
          <span className="flex justify-between text-[11px] text-ink-secondary">
            <span>Zoom</span>
            <span className="font-mono text-ink tabular-nums">{value.zoomPercent}%</span>
          </span>
          <input
            type="range"
            min={100}
            max={120}
            value={value.zoomPercent}
            onChange={(e) => patch({ zoomPercent: Number(e.target.value), enabled: true })}
            className="w-full accent-[#e6b348]"
          />
        </label>
        <label className="space-y-0.5">
          <span className="flex justify-between text-[11px] text-ink-secondary">
            <span>Film Grain</span>
            <span className="font-mono text-ink tabular-nums">{value.filmGrain ?? 0}</span>
          </span>
          <input
            type="range"
            min={0}
            max={12}
            value={value.filmGrain ?? 0}
            onChange={(e) => patch({ filmGrain: Number(e.target.value), enabled: true })}
            className="w-full accent-[#e6b348]"
          />
        </label>
        <label className="space-y-0.5">
          <span className="flex justify-between text-[11px] text-ink-secondary">
            <span>Micro Tilt</span>
            <span className="font-mono text-ink tabular-nums">
              {(value.microTiltDeg ?? 0).toFixed(1)}°
            </span>
          </span>
          <input
            type="range"
            min={-2.5}
            max={2.5}
            step={0.5}
            value={value.microTiltDeg ?? 0}
            onChange={(e) => patch({ microTiltDeg: Number(e.target.value), enabled: true })}
            className="w-full accent-[#e6b348]"
          />
        </label>
        <label className="space-y-0.5">
          <span className="flex justify-between text-[11px] text-ink-secondary">
            <span>Audio Pitch</span>
            <span className="font-mono text-ink tabular-nums">
              {(value.audioPitchShift ?? 0) > 0 ? `+${value.audioPitchShift}` : value.audioPitchShift ?? 0} st
            </span>
          </span>
          <input
            type="range"
            min={-6}
            max={6}
            step={0.5}
            value={value.audioPitchShift ?? 0}
            onChange={(e) => patch({ audioPitchShift: Number(e.target.value), enabled: true })}
            className="w-full accent-[#e6b348]"
          />
        </label>
        <label className="space-y-0.5">
          <span className="flex justify-between text-[11px] text-ink-secondary">
            <span>Contrast</span>
            <span className="font-mono text-ink tabular-nums">{value.contrast}%</span>
          </span>
          <input
            type="range"
            min={85}
            max={135}
            value={value.contrast}
            onChange={(e) => patch({ contrast: Number(e.target.value), enabled: true })}
            className="w-full accent-[#e6b348]"
          />
        </label>
        <label className="space-y-0.5">
          <span className="flex justify-between text-[11px] text-ink-secondary">
            <span>Saturate</span>
            <span className="font-mono text-ink tabular-nums">{value.saturate}%</span>
          </span>
          <input
            type="range"
            min={75}
            max={145}
            value={value.saturate}
            onChange={(e) => patch({ saturate: Number(e.target.value), enabled: true })}
            className="w-full accent-[#e6b348]"
          />
        </label>
        <label className="space-y-0.5 col-span-2">
          <span className="flex justify-between text-[11px] text-ink-secondary">
            <span>Hue Shift</span>
            <span className="font-mono text-ink tabular-nums">{value.hueRotate}°</span>
          </span>
          <input
            type="range"
            min={-20}
            max={20}
            value={value.hueRotate}
            onChange={(e) => patch({ hueRotate: Number(e.target.value), enabled: true })}
            className="w-full accent-[#e6b348]"
          />
        </label>
      </div>

      {/* Audio & Visual Fingerprint Switches */}
      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
        <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-canvas px-2 py-1.5">
          <input
            type="checkbox"
            checked={Boolean(value.mirror)}
            onChange={(e) => patch({ mirror: e.target.checked, enabled: true })}
            className="accent-[#e6b348]"
          />
          <span>Mirror (လှန်)</span>
        </label>
        <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-canvas px-2 py-1.5">
          <input
            type="checkbox"
            checked={Boolean(value.dynamicZoom)}
            onChange={(e) => patch({ dynamicZoom: e.target.checked, enabled: true })}
            className="accent-[#e6b348]"
          />
          <span>Dynamic Zoom</span>
        </label>
        <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-canvas px-2 py-1.5">
          <input
            type="checkbox"
            checked={Boolean(value.autoDuckOriginal)}
            onChange={(e) => patch({ autoDuckOriginal: e.target.checked, enabled: true })}
            className="accent-[#e6b348]"
          />
          <span>Auto-Duck အသံ</span>
        </label>
        <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-canvas px-2 py-1.5">
          <input
            type="checkbox"
            checked={Boolean(value.audioEqShield)}
            onChange={(e) => patch({ audioEqShield: e.target.checked, enabled: true })}
            className="accent-[#e6b348]"
          />
          <span>EQ Shield</span>
        </label>
        <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-canvas px-2 py-1.5">
          <input
            type="checkbox"
            checked={Boolean(value.vignette)}
            onChange={(e) => patch({ vignette: e.target.checked, enabled: true })}
            className="accent-[#e6b348]"
          />
          <span>Vignette</span>
        </label>
        <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-canvas px-2 py-1.5">
          <input
            type="checkbox"
            checked={Boolean(value.cinemaBorder)}
            onChange={(e) => patch({ cinemaBorder: e.target.checked, enabled: true })}
            className="accent-[#e6b348]"
          />
          <span>Cinema Border</span>
        </label>
        <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-canvas px-2 py-1.5">
          <input
            type="checkbox"
            checked={Boolean(value.ambientLayer)}
            onChange={(e) => patch({ ambientLayer: e.target.checked, enabled: true })}
            className="accent-[#e6b348]"
          />
          <span>Ambience Layer</span>
        </label>
        <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-canvas px-2 py-1.5">
          <input
            type="checkbox"
            checked={Boolean(value.microDrift)}
            onChange={(e) => patch({ microDrift: e.target.checked, enabled: true })}
            className="accent-[#e6b348]"
          />
          <span>Micro-Drift Wave</span>
        </label>
        {value.ambientLayer ? (
          <label className="col-span-2 space-y-0.5 rounded-lg border border-line bg-canvas px-2.5 py-1.5">
            <span className="flex justify-between text-[11px] text-ink-secondary">
              <span>Ambience အသံအနည်း/အများ</span>
              <span className="font-mono text-ink tabular-nums">{value.ambientLevel ?? 3}/10</span>
            </span>
            <input
              type="range"
              min={1}
              max={10}
              value={value.ambientLevel ?? 3}
              onChange={(e) => patch({ ambientLevel: Number(e.target.value), enabled: true })}
              className="w-full accent-[#e6b348]"
            />
          </label>
        ) : null}
        <label className="col-span-2 flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-canvas px-2 py-1.5">
          <input
            type="checkbox"
            checked={value.stripMetadata !== false}
            onChange={(e) => patch({ stripMetadata: e.target.checked, enabled: true })}
            className="accent-[#e6b348]"
          />
          <span>Strip Metadata (မူရင်းဖိုင်အချက်အလက် ဖျက်ထုတ်မယ်)</span>
        </label>
      </div>

      <p className="text-[10px] leading-relaxed text-ink-muted">
        * Transformative / Fair-Use Recap အတွက် Content ID match risk ကို လျှော့ချပေးသည့် စနစ်များဖြစ်ပါသည်။
      </p>
    </div>
  );
}
