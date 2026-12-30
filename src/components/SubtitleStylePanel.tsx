import { Bold, Palette, RotateCcw, X } from 'lucide-react';
import { subtitleBgClass, subtitleTextShadow } from '../lib/srt';
import { DEFAULT_SUBTITLE_STYLE } from '../types/recap';
import type { SubtitleBgMode, SubtitleStyleConfig } from '../types/recap';

interface SubtitleStylePanelProps {
  style: SubtitleStyleConfig;
  onChange: (next: SubtitleStyleConfig) => void;
  sampleText?: string;
  onClose?: () => void;
  variant?: 'dark' | 'light';
}

const TEXT_COLOR_SWATCHES = [
  { hex: '#FFFFFF', label: 'အဖြူ' },
  { hex: '#F5C542', label: 'ရွှေဝါ' },
  { hex: '#FFEA00', label: 'အဝါတောက်' },
  { hex: '#38BDF8', label: 'အပြာနု' },
  { hex: '#4ADE80', label: 'အစိမ်းနု' },
  { hex: '#FB7185', label: 'ပန်းရောင်' },
  { hex: '#FB923C', label: 'လိမ္မော်' },
  { hex: '#C084FC', label: 'ခရမ်းနု' },
  { hex: '#12110F', label: 'အနက်' },
];

const OUTLINE_SWATCHES = [
  { hex: '#000000', label: 'အနက်' },
  { hex: '#5C3D0E', label: 'ရွှေညို' },
  { hex: '#0F172A', label: 'နီဗီနက်' },
  { hex: '#450A0A', label: 'အနီရင့်' },
  { hex: 'none', label: 'မရှိ' },
];

const BG_MODES: Array<{ id: SubtitleBgMode; label: string }> = [
  { id: 'none', label: 'မရှိ' },
  { id: 'semi', label: 'အမဲအကြည်' },
  { id: 'solid', label: 'အမဲပြည့်' },
  { id: 'gold', label: 'ရွှေညို' },
];

const SIZE_PRESETS = [
  { size: 16, label: 'သေး 16' },
  { size: 20, label: 'ပုံမှန် 20' },
  { size: 24, label: 'ကြီး 24' },
  { size: 28, label: 'အလွန်ကြီး 28' },
];

export function SubtitleStylePanel({
  style,
  onChange,
  sampleText = 'မြန်မာ Recap စာတန်းထိုး နမူနာ စာသားပါ',
  onClose,
  variant = 'dark',
}: SubtitleStylePanelProps) {
  const isDark = variant === 'dark';

  const containerCls = isDark
    ? 'rounded-xl border border-gold/40 bg-obsidian p-4 text-stone-100'
    : 'rounded-xl border border-gold/40 bg-canvas p-4 text-ink';
  const headingCls = isDark ? 'text-gold-bright' : 'text-ink';
  const labelCls = isDark ? 'text-stone-300' : 'text-ink-secondary';
  const inactiveBtnCls = isDark
    ? 'border-white/15 bg-white/5 text-stone-200 hover:bg-white/10'
    : 'border-line-strong bg-surface text-ink hover:bg-surface-muted';
  const activeBtnCls = isDark
    ? 'border-gold bg-gold text-obsidian font-semibold'
    : 'border-gold bg-obsidian text-gold-bright font-semibold';
  const dividerCls = isDark ? 'border-white/10' : 'border-line';

  return (
    <div className={containerCls}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Palette
            className={`h-4 w-4 ${isDark ? 'text-gold-bright' : 'text-gold-ink'}`}
            aria-hidden="true"
          />
          <h3 className={`text-sm font-bold ${headingCls}`}>
            စာလုံးအရောင်နှင့် စာတန်းထိုး ဒီဇိုင်း
          </h3>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="စာလုံးအရောင် panel ပိတ်မယ်"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg cursor-pointer ${
              isDark ? 'text-stone-300 hover:bg-white/10' : 'text-ink-secondary hover:bg-surface-muted'
            }`}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Live Preview Bar */}
      <div className="relative mb-4 flex min-h-[74px] items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-gradient-to-br from-[#1f1c18] via-[#12110f] to-[#2b2418] px-4 py-3 text-center">
        <span
          className={`myanmar-prose inline-block max-w-full rounded-lg px-3 py-1 transition-all ${subtitleBgClass(style.bgMode)}`}
          style={{
            color: style.textColor,
            fontSize: `${style.fontSize}px`,
            fontWeight: style.bold ? 700 : 400,
            textShadow: subtitleTextShadow(style),
            lineHeight: 1.5,
          }}
        >
          {sampleText}
        </span>
      </div>

      <div className="space-y-4 text-xs">
        {/* Text Color */}
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className={labelCls}>စာလုံးအရောင်</span>
            <span className={`font-mono text-[11px] uppercase tabular-nums ${isDark ? 'text-gold-bright' : 'text-gold-ink'}`}>
              {style.textColor}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {TEXT_COLOR_SWATCHES.map((swatch) => {
              const isSelected = style.textColor.toLowerCase() === swatch.hex.toLowerCase();
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  title={swatch.label}
                  aria-label={`စာလုံးအရောင် ${swatch.label}`}
                  onClick={() => onChange({ ...style, textColor: swatch.hex })}
                  style={{ backgroundColor: swatch.hex }}
                  className={`h-9 w-9 rounded-lg border-2 transition-transform cursor-pointer ${
                    isSelected
                      ? 'scale-105 border-gold ring-2 ring-gold/60'
                      : isDark
                        ? 'border-white/25 hover:scale-105'
                        : 'border-line-strong hover:scale-105'
                  }`}
                />
              );
            })}

            <label
              title="စိတ်ကြိုက်အရောင် ရွေးမယ်"
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 font-medium cursor-pointer ${inactiveBtnCls}`}
            >
              <input
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(style.textColor) ? style.textColor : '#F5C542'}
                onChange={(e) => onChange({ ...style, textColor: e.target.value.toUpperCase() })}
                aria-label="စိတ်ကြိုက် စာလုံးအရောင်"
                className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
              />
              <span>စိတ်ကြိုက်</span>
            </label>
          </div>
        </div>

        {/* Outline Color & Width */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <p className={`mb-1.5 ${labelCls}`}>စာလုံးဘောင်အရောင် (Outline)</p>
            <div className="flex flex-wrap items-center gap-1.5">
              {OUTLINE_SWATCHES.map((swatch) => {
                const isSelected =
                  style.outlineColor.toLowerCase() === swatch.hex.toLowerCase();
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    onClick={() => onChange({ ...style, outlineColor: swatch.hex })}
                    className={`min-h-[34px] rounded-lg border px-2.5 text-[11px] font-medium cursor-pointer ${
                      isSelected ? activeBtnCls : inactiveBtnCls
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {swatch.hex !== 'none' ? (
                        <span
                          className="h-3 w-3 rounded-sm border border-white/30"
                          style={{ backgroundColor: swatch.hex }}
                          aria-hidden="true"
                        />
                      ) : null}
                      <span>{swatch.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className={labelCls}>ဘောင်အထူ</span>
              <span className={`font-mono font-semibold tabular-nums ${isDark ? 'text-gold-bright' : 'text-gold-ink'}`}>
                {style.outlineWidth}px
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={4}
              step={1}
              value={style.outlineWidth}
              onChange={(e) =>
                onChange({ ...style, outlineWidth: Number(e.target.value) })
              }
              className="mt-1.5 w-full accent-[#d9a441]"
            />
          </div>
        </div>

        {/* Background Box Mode */}
        <div>
          <p className={`mb-1.5 ${labelCls}`}>စာတန်းနောက်ခံအကွက် (Background)</p>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {BG_MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => onChange({ ...style, bgMode: mode.id })}
                className={`min-h-[36px] rounded-lg border px-2.5 text-xs font-medium cursor-pointer ${
                  style.bgMode === mode.id ? activeBtnCls : inactiveBtnCls
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>

        {/* Font Size */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className={labelCls}>စာလုံးအရွယ်အစား</span>
            <span className={`font-mono font-semibold tabular-nums ${isDark ? 'text-gold-bright' : 'text-gold-ink'}`}>
              {style.fontSize}px
            </span>
          </div>
          <input
            type="range"
            min={14}
            max={32}
            step={1}
            value={style.fontSize}
            onChange={(e) => onChange({ ...style, fontSize: Number(e.target.value) })}
            className="w-full accent-[#d9a441]"
          />
          <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {SIZE_PRESETS.map((preset) => (
              <button
                key={preset.size}
                type="button"
                onClick={() => onChange({ ...style, fontSize: preset.size })}
                className={`min-h-[34px] rounded-lg border px-2 text-[11px] tabular-nums cursor-pointer ${
                  style.fontSize === preset.size ? activeBtnCls : inactiveBtnCls
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Bold & Reset row */}
        <div className={`flex flex-wrap items-center justify-between gap-2 border-t pt-3 ${dividerCls}`}>
          <button
            type="button"
            onClick={() => onChange({ ...style, bold: !style.bold })}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 font-medium cursor-pointer ${
              style.bold ? activeBtnCls : inactiveBtnCls
            }`}
          >
            <Bold className="h-3.5 w-3.5" aria-hidden="true" />
            <span>စာလုံးအထူ (Bold)</span>
          </button>

          <button
            type="button"
            onClick={() => onChange(DEFAULT_SUBTITLE_STYLE)}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 font-medium cursor-pointer ${inactiveBtnCls}`}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>မူလအတိုင်း ပြန်ထား</span>
          </button>
        </div>

        <p className={`text-[11px] leading-relaxed ${isDark ? 'text-stone-400' : 'text-ink-muted'}`}>
          ရွေးထားသော အရောင်နှင့် စာလုံးဒီဇိုင်းသည် Video Preview၊ ရလဒ်၊ SRT Studio နှင့် <code>.ass</code> စာတန်းထိုးဖိုင် ထုတ်ယူရာတွင် တစ်ပြိုင်နက် သက်ရောက်ပါမည်။
        </p>

        {onClose && isDark ? (
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] w-full rounded-xl bg-gold text-sm font-bold text-obsidian hover:bg-gold-bright cursor-pointer"
          >
            သိမ်းမယ်
          </button>
        ) : null}
      </div>
    </div>
  );
}
