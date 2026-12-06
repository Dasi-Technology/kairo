"use client";

import React from "react";
import {
  Zap,
  Send,
  Shield,
  Receipt,
  FileCheck,
  Landmark,
  Bell,
  CreditCard,
  Scale,
  Sparkles,
} from "lucide-react";
import type { ShortcutColor, ShortcutIcon } from "@/lib/automation-shortcuts";

export const SHORTCUT_COLOR_STYLES: Record<
  ShortcutColor,
  {
    tone: string;
    soft: string;
    label: string;
  }
> = {
  blue: {
    tone: "auto-tone-blue",
    soft: "auto-soft-blue",
    label: "Azul",
  },
  emerald: {
    tone: "auto-tone-emerald",
    soft: "auto-soft-emerald",
    label: "Esmeralda",
  },
  amber: {
    tone: "auto-tone-amber",
    soft: "auto-soft-amber",
    label: "Ámbar",
  },
  rose: {
    tone: "auto-tone-rose",
    soft: "auto-soft-rose",
    label: "Rojo",
  },
  cyan: {
    tone: "auto-tone-cyan",
    soft: "auto-soft-cyan",
    label: "Cian",
  },
  slate: {
    tone: "auto-tone-slate",
    soft: "auto-soft-slate",
    label: "Grafito",
  },
};

export const SHORTCUT_ICONS: ShortcutIcon[] = [
  "zap",
  "send",
  "shield",
  "receipt",
  "file-check",
  "landmark",
  "bell",
  "credit-card",
  "scale",
  "sparkles",
];

export const SHORTCUT_COLORS: ShortcutColor[] = [
  "blue",
  "emerald",
  "amber",
  "rose",
  "cyan",
  "slate",
];

export function ShortcutGlyph({
  icon,
  size = 16,
}: {
  icon: ShortcutIcon | string;
  size?: number;
}) {
  switch (icon) {
    case "send":
      return <Send size={size} />;
    case "shield":
      return <Shield size={size} />;
    case "receipt":
      return <Receipt size={size} />;
    case "file-check":
      return <FileCheck size={size} />;
    case "landmark":
      return <Landmark size={size} />;
    case "bell":
      return <Bell size={size} />;
    case "credit-card":
      return <CreditCard size={size} />;
    case "scale":
      return <Scale size={size} />;
    case "sparkles":
      return <Sparkles size={size} />;
    case "zap":
    default:
      return <Zap size={size} />;
  }
}

/** Inline macOS Shortcuts-style select pill embedded directly inside a sentence */
export function InlineSelectPill({
  value,
  options,
  onChange,
  color = "blue",
}: {
  value: string | number;
  options: Array<{ value: string | number; label: string }>;
  onChange: (val: string) => void;
  color?: ShortcutColor;
}) {
  const styles = SHORTCUT_COLOR_STYLES[color] ?? SHORTCUT_COLOR_STYLES.blue;
  return (
    <select
      value={String(value)}
      onChange={(e) => onChange(e.target.value)}
      className={`auto-inline-pill ${styles.soft}`}
    >
      {options.map((opt) => (
        <option key={String(opt.value)} value={String(opt.value)}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}

/** Inline macOS Shortcuts-style numeric pill (days, hours, CLP amount) */
export function InlineNumberPill({
  value,
  onChange,
  prefix,
  suffix,
  min = 0,
  step = 1,
  wide = false,
  color = "blue",
}: {
  value: number;
  onChange: (val: number) => void;
  prefix?: string;
  suffix?: string;
  min?: number;
  step?: number;
  wide?: boolean;
  color?: ShortcutColor;
}) {
  const styles = SHORTCUT_COLOR_STYLES[color] ?? SHORTCUT_COLOR_STYLES.blue;
  return (
    <span className={`auto-inline-pill ${styles.soft}`}>
      {prefix && <span className="auto-pill-affix">{prefix}</span>}
      <input
        type="number"
        min={min}
        step={step}
        value={Number.isFinite(value) ? value : 0}
        onChange={(e) => onChange(Math.max(min, Number(e.target.value) || 0))}
        className={wide ? "is-wide" : undefined}
      />
      {suffix && <span className="auto-pill-affix">{suffix}</span>}
    </span>
  );
}

/** Inline macOS Shortcuts-style text pill */
export function InlineTextPill({
  value,
  onChange,
  placeholder,
  color = "slate",
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  color?: ShortcutColor;
}) {
  const styles = SHORTCUT_COLOR_STYLES[color] ?? SHORTCUT_COLOR_STYLES.slate;
  return (
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={`auto-inline-pill ${styles.soft}`}
    />
  );
}

/** Inline boolean toggle pill */
export function InlineTogglePill({
  checked,
  trueLabel,
  falseLabel,
  onChange,
  color = "rose",
}: {
  checked: boolean;
  trueLabel: string;
  falseLabel: string;
  onChange: (val: boolean) => void;
  color?: ShortcutColor;
}) {
  const styles = SHORTCUT_COLOR_STYLES[color] ?? SHORTCUT_COLOR_STYLES.rose;
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={`auto-inline-pill ${checked ? styles.soft : "auto-soft-slate"}`}
    >
      {checked ? trueLabel : falseLabel}
    </button>
  );
}

/** macOS-style switch toggle */
export function MacSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label ?? (checked ? "Activo" : "Pausado")}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className="auto-switch"
    >
      <span className="auto-switch-thumb" />
    </button>
  );
}
