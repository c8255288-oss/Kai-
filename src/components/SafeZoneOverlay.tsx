import type { SafeZonePlatform } from '../types/recap';

interface SafeZoneOverlayProps {
  platform: SafeZonePlatform;
}

const SPECS: Record<
  Exclude<SafeZonePlatform, 'off'>,
  { label: string; topPct: number; bottomPct: number; rightPct: number }
> = {
  tiktok: { label: 'TikTok Safe Zone', topPct: 11, bottomPct: 24, rightPct: 18 },
  reels: { label: 'FB Reels Safe Zone', topPct: 10, bottomPct: 22, rightPct: 17 },
  shorts: { label: 'YT Shorts Safe Zone', topPct: 11, bottomPct: 20, rightPct: 16 },
};

/**
 * Translucent UI chrome guide showing where TikTok / Reels / Shorts buttons cover the video.
 * Helps keep Burmese subtitles, logos, and titles inside the readable center area.
 */
export function SafeZoneOverlay({ platform }: SafeZoneOverlayProps) {
  if (platform === 'off') return null;
  const spec = SPECS[platform];

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-30 overflow-hidden"
    >
      {/* Top danger zone */}
      <div
        style={{ height: `${spec.topPct}%` }}
        className="absolute inset-x-0 top-0 border-b border-dashed border-rose-400/70 bg-rose-500/12"
      >
        <span className="absolute left-2 top-1 rounded bg-obsidian/80 px-1.5 py-0.5 text-[9px] font-bold text-rose-300">
          {spec.label}
        </span>
      </div>

      {/* Bottom caption/audio danger zone */}
      <div
        style={{ height: `${spec.bottomPct}%` }}
        className="absolute inset-x-0 bottom-0 border-t border-dashed border-rose-400/70 bg-rose-500/15 flex items-end justify-start p-2"
      >
        <span className="rounded bg-obsidian/80 px-1.5 py-0.5 text-[9px] font-semibold text-rose-200">
          Caption / Title အုပ်မယ့်နေရာ
        </span>
      </div>

      {/* Right Like / Comment / Share icon rail */}
      <div
        style={{
          width: `${spec.rightPct}%`,
          top: `${spec.topPct + 20}%`,
          bottom: `${spec.bottomPct}%`,
        }}
        className="absolute right-0 flex flex-col items-center justify-around border-l border-dashed border-amber-400/70 bg-amber-500/12 py-2"
      >
        <div className="h-5 w-5 rounded-full border border-white/50 bg-black/35" />
        <div className="h-5 w-5 rounded-full border border-white/50 bg-black/35" />
        <div className="h-5 w-5 rounded-full border border-white/50 bg-black/35" />
        <div className="h-5 w-5 rounded-full border border-white/50 bg-black/35" />
      </div>

      {/* Safe readable boundary */}
      <div
        style={{
          top: `${spec.topPct}%`,
          bottom: `${spec.bottomPct}%`,
          left: '4%',
          right: `${spec.rightPct}%`,
        }}
        className="absolute border border-dashed border-gold/55"
      />
    </div>
  );
}

interface SafeZoneSelectorProps {
  value: SafeZonePlatform;
  onChange: (next: SafeZonePlatform) => void;
}

export function SafeZoneSelector({ value, onChange }: SafeZoneSelectorProps) {
  const options: Array<{ id: SafeZonePlatform; label: string }> = [
    { id: 'off', label: 'Off' },
    { id: 'tiktok', label: 'TikTok' },
    { id: 'reels', label: 'Reels' },
    { id: 'shorts', label: 'Shorts' },
  ];

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
      <span className="font-semibold text-ink-secondary">Safe Zone:</span>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          className={`min-h-[28px] rounded-lg border px-2 font-bold cursor-pointer ${
            value === o.id
              ? 'border-gold bg-gold/25 text-gold-bright'
              : 'border-line-strong bg-canvas text-ink-muted hover:text-ink'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
