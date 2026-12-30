import { useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  AlertTriangle,
  BookUser,
  Check,
  Download,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  applyGlossaryReplacements,
  CHINA_DRAMA_STARTER_ENTRIES,
  createGlossaryEntry,
  createGlossarySeries,
  exportGlossaryJson,
  findInconsistentNames,
  formatGlossaryPrompt,
  loadGlossarySeries,
  parseGlossaryJson,
  parseQuickBulkEntries,
  saveGlossarySeries,
} from '../lib/glossary';
import type { GlossaryEntry, GlossarySeries } from '../lib/glossary';
import { buildSrtContent } from '../lib/srt';
import type { RecapResult } from '../types/recap';

interface CharacterGlossaryToolProps {
  characterNotes: string;
  onCharacterNotesChange: (val: string) => void;
  result: RecapResult | null;
  onUpdateResult?: (next: RecapResult) => void;
  onDone?: () => void;
}

export function CharacterGlossaryTool({
  characterNotes,
  onCharacterNotesChange,
  result,
  onUpdateResult,
  onDone,
}: CharacterGlossaryToolProps) {
  const importRef = useRef<HTMLInputElement | null>(null);

  const [seriesList, setSeriesList] = useState<GlossarySeries[]>(() => {
    const loaded = loadGlossarySeries();
    if (loaded.length > 0) return loaded;
    const starter = createGlossarySeries('ပင်မ ဇာတ်လမ်း');
    saveGlossarySeries([starter]);
    return [starter];
  });
  const [activeId, setActiveId] = useState<string>(() => seriesList[0]?.id || '');

  const [newSeriesName, setNewSeriesName] = useState('');
  const [showNewSeries, setShowNewSeries] = useState(false);

  const [sourceInput, setSourceInput] = useState('');
  const [burmeseInput, setBurmeseInput] = useState('');
  const [roleInput, setRoleInput] = useState('');
  const [genderInput, setGenderInput] = useState<'male' | 'female' | 'other'>('other');

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [notice, setNotice] = useState('');

  const activeSeries =
    seriesList.find((s) => s.id === activeId) || seriesList[0] || null;

  const commitSeriesList = (next: GlossarySeries[]) => {
    setSeriesList(next);
    saveGlossarySeries(next);
  };

  const patchActiveSeries = (updater: (s: GlossarySeries) => GlossarySeries) => {
    if (!activeSeries) return;
    const next = seriesList.map((s) =>
      s.id === activeSeries.id ? { ...updater(s), updatedAt: Date.now() } : s
    );
    commitSeriesList(next);
  };

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 2600);
  };

  const handleCreateSeries = () => {
    const name = newSeriesName.trim();
    if (!name) return;
    const created = createGlossarySeries(name);
    const next = [created, ...seriesList];
    commitSeriesList(next);
    setActiveId(created.id);
    setNewSeriesName('');
    setShowNewSeries(false);
    flashNotice(`"${created.name}" ဖန်တီးပြီးပါပြီ ✓`);
  };

  const handleDeleteSeries = () => {
    if (!activeSeries || seriesList.length <= 1) return;
    const remaining = seriesList.filter((s) => s.id !== activeSeries.id);
    commitSeriesList(remaining);
    setActiveId(remaining[0]?.id || '');
    flashNotice(`"${activeSeries.name}" ကို ဖျက်ပြီးပါပြီ`);
  };

  const handleAddEntry = () => {
    const src = sourceInput.trim();
    const my = burmeseInput.trim();
    if (!src || !my) return;
    patchActiveSeries((s) => {
      const existsIdx = s.entries.findIndex(
        (e) => e.source.toLowerCase() === src.toLowerCase()
      );
      const entry = createGlossaryEntry(src, my, {
        role: roleInput,
        gender: genderInput,
      });
      if (existsIdx >= 0) {
        const copy = [...s.entries];
        copy[existsIdx] = { ...entry, id: copy[existsIdx].id };
        return { ...s, entries: copy };
      }
      return { ...s, entries: [...s.entries, entry] };
    });
    setSourceInput('');
    setBurmeseInput('');
    setRoleInput('');
    setGenderInput('other');
  };

  const handleBulkAdd = () => {
    const parsed = parseQuickBulkEntries(bulkText);
    if (parsed.length === 0) {
      flashNotice('ပုံစံ: 林凡 = လင်းဖန် လို ရေးထည့်ပေးပါ');
      return;
    }
    patchActiveSeries((s) => {
      const merged = [...s.entries];
      for (const item of parsed) {
        const idx = merged.findIndex(
          (e) => e.source.toLowerCase() === item.source.toLowerCase()
        );
        if (idx >= 0) merged[idx] = { ...item, id: merged[idx].id };
        else merged.push(item);
      }
      return { ...s, entries: merged };
    });
    setBulkText('');
    setBulkOpen(false);
    flashNotice(`ဇာတ်ကောင် ${parsed.length} ခု ထည့်ပြီးပါပြီ ✓`);
  };

  const handleAddStarters = () => {
    patchActiveSeries((s) => {
      const merged = [...s.entries];
      let added = 0;
      for (const item of CHINA_DRAMA_STARTER_ENTRIES) {
        if (!merged.some((e) => e.source === item.source)) {
          merged.push(createGlossaryEntry(item.source, item.burmese, item));
          added++;
        }
      }
      flashNotice(added > 0 ? `China Drama ဂုဏ်ပုဒ် ${added} ခု ထည့်ပြီး ✓` : 'အားလုံး ထည့်ပြီးသားပါ');
      return { ...s, entries: merged };
    });
  };

  const handleRemoveEntry = (entryId: string) => {
    patchActiveSeries((s) => ({
      ...s,
      entries: s.entries.filter((e) => e.id !== entryId),
    }));
  };

  const handleApplyToRecap = () => {
    if (!activeSeries) return;
    const prompt = formatGlossaryPrompt(activeSeries.entries, activeSeries.name);
    onCharacterNotesChange(prompt);
    flashNotice(`"${activeSeries.name}" နာမည် ${activeSeries.entries.length} ခုကို Recap စနစ်ထဲ ချိတ်ပြီးပါပြီ ✓`);
    onDone?.();
  };

  const handleImportJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseGlossaryJson(text);
      if (!imported) {
        flashNotice('Glossary JSON ဖိုင်ပုံစံ မမှန်ပါ');
        return;
      }
      const next = [imported, ...seriesList];
      commitSeriesList(next);
      setActiveId(imported.id);
      flashNotice(`"${imported.name}" (${imported.entries.length} ခု) ပြန်ထည့်ပြီးပါပြီ ✓`);
    } catch {
      flashNotice('JSON ဖိုင် ဖတ်၍မရပါ');
    } finally {
      e.target.value = '';
    }
  };

  const leftoverMatches = useMemo(() => {
    if (!result || !activeSeries || activeSeries.entries.length === 0) return [];
    const combined = [
      result.title,
      ...result.paragraphs,
      ...result.srtCues.map((c) => c.text),
    ].join('\n');
    return findInconsistentNames(combined, activeSeries.entries);
  }, [result, activeSeries]);

  const handleAutoFixResultNames = () => {
    if (!result || !activeSeries || !onUpdateResult) return;
    let totalReplaced = 0;
    const fixedTitle = applyGlossaryReplacements(result.title, activeSeries.entries);
    totalReplaced += fixedTitle.count;
    const fixedParagraphs = result.paragraphs.map((p) => {
      const r = applyGlossaryReplacements(p, activeSeries.entries);
      totalReplaced += r.count;
      return r.text;
    });
    const fixedCues = result.srtCues.map((c) => {
      const r = applyGlossaryReplacements(c.text, activeSeries.entries);
      totalReplaced += r.count;
      return { ...c, text: r.text };
    });
    onUpdateResult({
      ...result,
      title: fixedTitle.text,
      paragraphs: fixedParagraphs,
      srtCues: fixedCues,
      srtContent: buildSrtContent(fixedCues),
    });
    flashNotice(`ကျန်နေသော နာမည် ${totalReplaced} နေရာကို အလိုအလျောက် ပြင်ပြီးပါပြီ ✓`);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-gold/30 bg-gold-soft/30 p-3 text-xs leading-relaxed text-ink-secondary">
        <strong className="text-gold-bright">Character Name Glossary:</strong>{' '}
        ဇာတ်လမ်းရှည် အပိုင်းလိုက် Recap / Sub OCR လုပ်တဲ့အခါ မင်းသား/မင်းသမီး နာမည်တွေ အပိုင်းတိုင်း တစ်မျိုးတည်း မလွဲအောင် သိမ်းထားပေးပါတယ်။
      </div>

      {/* Series Selector + Import / Export */}
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={activeSeries?.id || ''}
          onChange={(e) => setActiveId(e.target.value)}
          className="min-h-[40px] min-w-[160px] flex-1 rounded-xl border border-line-strong bg-canvas px-3 text-xs font-bold text-ink focus:border-gold focus:outline-none"
        >
          {seriesList.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.entries.length} လုံး)
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setShowNewSeries((v) => !v)}
          className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-gold/50 bg-gold-soft px-3 text-xs font-bold text-gold-bright hover:bg-gold/25 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>ဇာတ်လမ်းသစ်</span>
        </button>
        {activeSeries ? (
          <button
            type="button"
            onClick={() => exportGlossaryJson(activeSeries)}
            title="JSON သိမ်းမယ်"
            className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-line-strong bg-surface px-2.5 text-xs font-semibold text-ink hover:border-gold cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Backup</span>
          </button>
        ) : null}
        <input
          ref={importRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={handleImportJson}
        />
        <button
          type="button"
          onClick={() => importRef.current?.click()}
          title="JSON ပြန်တင်မယ်"
          className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-line-strong bg-surface px-2.5 text-xs font-semibold text-ink hover:border-gold cursor-pointer"
        >
          <Upload className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Restore</span>
        </button>
        {seriesList.length > 1 ? (
          <button
            type="button"
            onClick={handleDeleteSeries}
            title="လက်ရှိဇာတ်လမ်း ဖျက်မယ်"
            className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-rose-500/40 bg-rose-500/10 px-2.5 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      {showNewSeries ? (
        <div className="flex items-center gap-2 rounded-xl border border-line bg-surface p-2.5">
          <input
            type="text"
            value={newSeriesName}
            onChange={(e) => setNewSeriesName(e.target.value)}
            placeholder="ဥပမာ — Hidden Billionaire (Season 1)"
            className="min-h-[38px] flex-1 rounded-lg border border-line-strong bg-canvas px-3 text-xs text-ink focus:border-gold focus:outline-none"
          />
          <button
            type="button"
            onClick={handleCreateSeries}
            className="min-h-[38px] rounded-lg bg-gold px-3.5 text-xs font-bold text-obsidian cursor-pointer"
          >
            ဖန်တီးမယ်
          </button>
        </div>
      ) : null}

      {/* Add Single Character Form */}
      <div className="space-y-2 rounded-2xl border border-line-strong bg-surface p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="inline-flex items-center gap-1.5 text-xs font-bold text-gold-bright">
            <BookUser className="h-4 w-4" />
            <span>ဇာတ်ကောင်နာမည် ထည့်မယ်</span>
          </h4>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={handleAddStarters}
              className="rounded-lg border border-line-strong bg-canvas px-2 py-1 text-[11px] font-semibold text-ink-secondary hover:border-gold hover:text-gold-bright cursor-pointer"
            >
              + China Drama ဂုဏ်ပုဒ်
            </button>
            <button
              type="button"
              onClick={() => setBulkOpen((v) => !v)}
              className="rounded-lg border border-line-strong bg-canvas px-2 py-1 text-[11px] font-semibold text-ink-secondary hover:border-gold hover:text-gold-bright cursor-pointer"
            >
              Bulk Paste
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            value={sourceInput}
            onChange={(e) => setSourceInput(e.target.value)}
            placeholder="မူရင်း (ဥပမာ 林凡 / Gu Wei)"
            className="min-h-[38px] rounded-lg border border-line-strong bg-canvas px-2.5 text-xs text-ink focus:border-gold focus:outline-none"
          />
          <input
            type="text"
            value={burmeseInput}
            onChange={(e) => setBurmeseInput(e.target.value)}
            placeholder="မြန်မာ (ဥပမာ လင်းဖန် / ကူးဝေ)"
            className="min-h-[38px] rounded-lg border border-line-strong bg-canvas px-2.5 text-xs text-ink focus:border-gold focus:outline-none"
          />
          <input
            type="text"
            value={roleInput}
            onChange={(e) => setRoleInput(e.target.value)}
            placeholder="Role (မင်းသား/မင်းသမီး/ဗီလိန်)"
            className="min-h-[36px] rounded-lg border border-line bg-canvas px-2.5 text-xs text-ink focus:border-gold focus:outline-none"
          />
          <div className="flex gap-1.5">
            <select
              value={genderInput}
              onChange={(e) => setGenderInput(e.target.value as 'male' | 'female' | 'other')}
              className="min-h-[36px] flex-1 rounded-lg border border-line bg-canvas px-2 text-xs text-ink"
            >
              <option value="other">အမျိုးအစား</option>
              <option value="male">အမျိုးသား</option>
              <option value="female">အမျိုးသမီး</option>
            </select>
            <button
              type="button"
              onClick={handleAddEntry}
              disabled={!sourceInput.trim() || !burmeseInput.trim()}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-gold px-3 text-xs font-bold text-obsidian hover:bg-gold-bright disabled:opacity-45 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>ထည့်</span>
            </button>
          </div>
        </div>

        {bulkOpen ? (
          <div className="space-y-2 border-t border-line pt-2.5">
            <textarea
              rows={4}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={'တစ်ကြောင်းတစ်ခု ရေးထည့်ပါ:\n林凡 = လင်းဖန် (မင်းသား)\n苏晴 -> စုချင်း (မင်းသမီး)'}
              className="w-full rounded-lg border border-line-strong bg-canvas px-3 py-2 text-xs text-ink focus:border-gold focus:outline-none"
            />
            <button
              type="button"
              onClick={handleBulkAdd}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-obsidian px-3 text-xs font-bold text-gold-bright hover:bg-obsidian-soft cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>အကုန် ပေါင်းထည့်မယ်</span>
            </button>
          </div>
        ) : null}
      </div>

      {/* Consistency Checker for Active Recap Result */}
      {result && leftoverMatches.length > 0 && onUpdateResult ? (
        <div className="space-y-2 rounded-xl border border-amber-400/40 bg-amber-950/35 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-bold text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                လက်ရှိ Recap ထဲ မပြန်ရသေးသော မူရင်းနာမည် {leftoverMatches.length} မျိုး တွေ့ပါသည်
              </span>
            </span>
            <button
              type="button"
              onClick={handleAutoFixResultNames}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-amber-400 px-3 text-[11px] font-bold text-obsidian cursor-pointer"
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span>အကုန်ပြင်မယ်</span>
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[11px] text-amber-100/90">
            {leftoverMatches.map((m) => (
              <span
                key={m.entry.id}
                className="rounded-md bg-black/35 px-2 py-0.5 font-mono"
              >
                {m.entry.source} → {m.entry.burmese} ({m.hits}×)
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {/* Character Entries List */}
      {activeSeries ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-ink-secondary">
              {activeSeries.name} — {activeSeries.entries.length} လုံး
            </p>
            {characterNotes.trim() ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                <Check className="h-3 w-3" />
                <span>Recap စနစ်ထဲ ချိတ်ပြီး</span>
              </span>
            ) : null}
          </div>

          {activeSeries.entries.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line-strong bg-canvas/50 p-4 text-center text-xs text-ink-muted">
              ဇာတ်ကောင်နာမည် မထည့်ရသေးပါ။ အပေါ်ကနေ တစ်ခုချင်း သို့မဟုတ် Bulk Paste နဲ့ ထည့်နိုင်ပါတယ်။
            </p>
          ) : (
            <div className="max-h-[240px] space-y-1.5 overflow-y-auto pr-1">
              {activeSeries.entries.map((entry: GlossaryEntry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-line bg-canvas/70 px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-mono font-bold text-gold-bright">{entry.source}</span>
                    <span className="mx-2 text-ink-muted">→</span>
                    <span className="font-bold text-ink">{entry.burmese}</span>
                    {entry.role || entry.gender !== 'other' ? (
                      <span className="ml-2 text-[10px] text-ink-muted">
                        ({[
                          entry.role,
                          entry.gender === 'male' ? '♂' : entry.gender === 'female' ? '♀' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')})
                      </span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveEntry(entry.id)}
                    aria-label="Remove entry"
                    className="rounded-lg p-1 text-ink-muted hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* Apply to Active Recap CTA */}
      <button
        type="button"
        disabled={!activeSeries || activeSeries.entries.length === 0}
        onClick={handleApplyToRecap}
        className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gold px-4 text-sm font-bold text-obsidian hover:bg-gold-bright disabled:opacity-45 cursor-pointer"
      >
        <Check className="h-4 w-4" />
        <span>လက်ရှိ Recap & Sub OCR စနစ်ထဲ အသုံးပြုမယ်</span>
      </button>

      {notice ? (
        <p className="text-center text-xs font-semibold text-emerald-400">{notice}</p>
      ) : null}
    </div>
  );
}
