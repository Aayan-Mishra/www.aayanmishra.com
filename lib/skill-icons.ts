// Brand logos for skills.
// Most come from Simple Icons (CC0). Azure's mark is from Devicon (MIT). Vertex AI uses the Google Cloud
// mark (it's part of Google Cloud).
// AWS, Unsloth and OpenAI are traced from the logo images Aayan supplied (lib/skill-icons-traced.ts).
import {
  siAnthropic,
  siCloudflare,
  siCodesignal,
  siDocker,
  siGooglecloud,
  siHuggingface,
  siJupyter,
  siKeras,
  siNumpy,
  siPandas,
  siPython,
  siPytorch,
  siScikitlearn,
  siSololearn,
  siSupabase,
  siTensorflow,
  siVercel,
} from "simple-icons";
import { AWS, DOFE_EMBLEM, NSW_WARATAH, OPENAI, UNSLOTH } from "./skill-icons-traced";

export type SkillIcon =
  | { kind: "svg"; path: string; viewBox: string; hex: string; fillRule?: "evenodd" }
  | { kind: "text"; label: string; hex?: string };

const si = (icon: { path: string; hex: string }): SkillIcon => ({
  kind: "svg",
  path: icon.path,
  viewBox: "0 0 24 24",
  hex: icon.hex,
});

const AZURE_PATH =
  "M43.983 4.653a5.911 5.911 0 015.6 4.022l35.91 106.396a5.911 5.911 0 01-5.603 7.802h41.38a5.917 5.917 0 004.8-2.465 5.909 5.909 0 00.798-5.34L90.961 8.672a5.91 5.91 0 00-5.602-4.022zm-1.336.478a5.92 5.92 0 00-5.61 4.029L1.132 115.55a5.91 5.91 0 005.6 7.8h28.893c1.239 0 2.446-.41 3.452-1.113a5.923 5.923 0 002.157-2.916l7.019-20.71-13.411-12.857c-.246-.273-1.353-2.274-.369-4.002 1.108-1.659 2.955-1.659 2.955-1.659h17.285l9.074-26.145L48.274 8.321c-.042-.205-.914-1.365-2.281-2.28-1.37-.915-3.345-.909-3.345-.909zm-4.88 75.74a2.724 2.724 0 00-1.86 4.718l37.83 35.31c1.101 1.03 2.502 1.631 4.007 1.631 0 0 1.282.068 2.055-.033 1.817-.273 3.525-1.768 4.09-2.39 1.457-1.939.794-4.95.794-4.95l-11.45-34.28z";

export const skillIcons: Record<string, SkillIcon> = {
  PyTorch: si(siPytorch),
  TensorFlow: si(siTensorflow),
  Keras: si(siKeras),
  "scikit-learn": si(siScikitlearn),
  Transformers: si(siHuggingface),
  Diffusers: si(siHuggingface),
  PEFT: si(siHuggingface),
  OpenAI: { kind: "svg", path: OPENAI.path, viewBox: OPENAI.viewBox, hex: "000000", fillRule: "evenodd" },
  Anthropic: si(siAnthropic),
  "Vertex AI": si(siGooglecloud),
  Unsloth: { kind: "svg", path: UNSLOTH.path, viewBox: UNSLOTH.viewBox, hex: "16B88A", fillRule: "evenodd" },
  Python: si(siPython),
  NumPy: si(siNumpy),
  Pandas: si(siPandas),
  Jupyter: si(siJupyter),
  Docker: si(siDocker),
  GCP: si(siGooglecloud),
  AWS: { kind: "svg", path: AWS.path, viewBox: AWS.viewBox, hex: "FF9900", fillRule: "evenodd" },
  Azure: { kind: "svg", path: AZURE_PATH, viewBox: "0 0 128 128", hex: "0078D4" },
  Vercel: si(siVercel),
  Supabase: si(siSupabase),
  Cloudflare: si(siCloudflare),
};

// Harvard's shield with its three open books (VE RI TAS), drawn by hand from the seal Aayan supplied:
// the full seal's wreath and ribbon turn to mush at icon size.
const HARVARD_SHIELD =
  "M3 2.5H21V11c0 5.5-4.2 9.4-9 11.5C7.2 20.4 3 16.5 3 11Z" +
  "M5 5h2.35v4.2H5ZM8.25 5h2.35v4.2H8.25ZM13.4 5h2.35v4.2H13.4ZM16.65 5h2.35v4.2h-2.35Z" +
  "M9.2 12h2.35v4.2H9.2ZM12.45 12h2.35v4.2h-2.35Z";

/**
 * Logos for the organisations behind each certificate, keyed by `org` in lib/portfolio.ts.
 * TAFE NSW shows the NSW Government waratah, as on its certificates.
 */
export const issuerIcons: Record<string, SkillIcon> = {
  "Harvard University": { kind: "svg", path: HARVARD_SHIELD, viewBox: "0 0 24 24", hex: "A51C30", fillRule: "evenodd" },
  Anthropic: si(siAnthropic),
  "Hugging Face": si(siHuggingface),
  "TAFE NSW": { kind: "svg", path: NSW_WARATAH.path, viewBox: NSW_WARATAH.viewBox, hex: "D7153A", fillRule: "evenodd" },
  // bronze, sampled from the award's title on the certificate
  "The Duke of Edinburgh's International Award": { kind: "svg", path: DOFE_EMBLEM.path, viewBox: DOFE_EMBLEM.viewBox, hex: "BA8748", fillRule: "evenodd" },
  CodeSignal: si(siCodesignal),
  Sololearn: si(siSololearn),
};

const luminance = (hex: string) => {
  const n = parseInt(hex, 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
};

/** WCAG relative luminance, for contrast against the dark background (#09090b). */
const relativeLuminance = (hex: string) => {
  const n = parseInt(hex, 16);
  const lin = (c: number) => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
};
const DARK_BG = relativeLuminance("09090b");

/**
 * Hover colours for a skill. Brands that would vanish on the background
 * (NumPy's navy in dark mode, Hugging Face yellow in light mode) fall back to the text colour.
 * Dark mode checks real contrast, so deep reds like Harvard crimson and the NSW waratah keep their colour.
 */
export function brandColors(name: string) {
  return brandColorsOf(skillIcons[name]);
}

export function brandColorsOf(icon: SkillIcon | undefined) {
  const hex = icon?.hex;
  if (!hex) return { light: "var(--foreground)", dark: "var(--foreground)" };
  const l = luminance(hex);
  return {
    light: l > 0.75 ? "var(--foreground)" : `#${hex}`,
    dark: (relativeLuminance(hex) + 0.05) / (DARK_BG + 0.05) < 2 ? "var(--foreground)" : `#${hex}`,
  };
}
