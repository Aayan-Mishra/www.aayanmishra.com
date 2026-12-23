"use client";

// The panel on the right: how the model should behave in the chats from here on. Left alone, each model uses the
// settings it works best with.

import { X } from "lucide-react";
import { useId } from "react";
import { LIMITS, SETTINGS, usualTokens, type Settings } from "@/lib/pantheon";
import type { Listed } from "@/lib/server/pantheon";

function Slider({ label, note, value, min, max, step, show, onChange }: { label: string; note: string; value: number; min: number; max: number; step: number; show: string; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <span className="font-mono text-xs text-muted-foreground tabular-nums">{show}</span>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={show} onChange={(e) => onChange(Number(e.target.value))} className="mt-2 w-full accent-foreground" />
      <p className="mt-1 text-xs leading-5 text-subtle">{note}</p>
    </div>
  );
}

export function SettingsPanel({ settings, onSettings, model, onClose }: { settings: Settings; onSettings: (s: Settings) => void; model: Listed; onClose: () => void }) {
  const id = useId();
  const set = (more: Partial<Settings>) => onSettings({ ...settings, ...more });
  const changed = JSON.stringify(settings) !== JSON.stringify(SETTINGS);
  return (
    <aside aria-label="Model settings" className="scroll-thin absolute inset-y-0 right-0 z-30 flex w-80 max-w-full flex-col overflow-y-auto border-l border-border bg-background shadow-2xl lg:static lg:shadow-none">
      <div className="flex h-14 shrink-0 items-center justify-between pr-3 pl-5">
        <h2 className="text-sm font-medium">Settings</h2>
        <button type="button" aria-label="Close settings" onClick={onClose} className="grid size-9 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
          <X className="size-4" />
        </button>
      </div>
      <div className="flex flex-col gap-7 px-5 pt-2 pb-8">
        <div>
          <label htmlFor={id} className="text-sm font-medium">
            Instructions
          </label>
          <textarea
            id={id}
            rows={6}
            maxLength={LIMITS.system}
            value={settings.system}
            onChange={(e) => set({ system: e.target.value })}
            placeholder="You're a patient physics tutor. Give a hint before the answer."
            className="scroll-thin mt-2 w-full resize-y rounded-2xl border border-border bg-transparent px-3.5 py-3 text-sm leading-6 outline-none placeholder:text-subtle focus:border-border-strong"
          />
          <p className="mt-1 text-xs leading-5 text-subtle">{model.reasoning ? "Models that think first follow these less closely, and do best without them." : "What the model is told before the chat starts."}</p>
        </div>
        <Slider
          label="Temperature"
          note="Lower keeps to the likeliest words; higher is more varied."
          value={settings.temperature ?? model.temperature}
          min={0}
          max={1.5}
          step={0.05}
          show={settings.temperature === null ? `${model.temperature} (its own)` : settings.temperature.toFixed(2)}
          onChange={(temperature) => set({ temperature })}
        />
        <Slider
          label="Top P"
          note="How much of the range of likely words it picks from."
          value={settings.topP ?? model.topP}
          min={0.05}
          max={1}
          step={0.05}
          show={settings.topP === null ? `${model.topP} (its own)` : settings.topP.toFixed(2)}
          onChange={(topP) => set({ topP })}
        />
        <Slider
          label="Longest reply"
          note="A token is about three quarters of a word. Thinking counts too."
          value={settings.maxTokens ?? usualTokens(model)}
          min={LIMITS.minTokens}
          max={LIMITS.maxTokens}
          step={64}
          show={`${settings.maxTokens ?? usualTokens(model)} tokens`}
          onChange={(maxTokens) => set({ maxTokens })}
        />
        {changed && (
          <button type="button" onClick={() => onSettings(SETTINGS)} className="rounded-full border border-border px-4 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
            Back to the usual settings
          </button>
        )}
      </div>
    </aside>
  );
}
