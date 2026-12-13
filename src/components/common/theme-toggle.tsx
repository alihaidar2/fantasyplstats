"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "@/hooks/use-theme";
import type { Theme } from "@/lib/theme";
import { cn } from "@/lib/utils";

const OPTIONS: { value: Theme; label: string; Icon: typeof Sun }[] = [
  { value: "system", label: "System", Icon: Monitor },
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
];

/**
 * Light, dark or the system setting, as three toggle buttons. "System" is the
 * default: the site then follows the operating system.
 */
export function ThemeToggle({ className, large = false }: { className?: string; /** 44 px buttons (the phone menu). */ large?: boolean }) {
  const { theme, setTheme } = useTheme();
  return (
    <div role="group" aria-label="Colour theme" className={cn("flex rounded-lg border border-line bg-canvas p-0.5", className)}>
      {OPTIONS.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          aria-pressed={theme === value}
          onClick={() => setTheme(value)}
          className={cn(
            "flex flex-1 items-center justify-center gap-1.5 rounded-md text-xs text-nav-fg hover:text-fg aria-pressed:bg-panel aria-pressed:text-fg aria-pressed:shadow-sm",
            large ? "h-11" : "h-8",
          )}
        >
          <Icon className="size-3.5" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  );
}
