"use client";

import { ThemeSwitch } from "@/components/theme-switch";
import { siteConfig } from "@/config/site";

export const Navbar = () => {
  return (
    <nav className="sticky top-0 z-40 w-full border-b border-separator bg-background/70 backdrop-blur-lg">
      <header className="mx-auto flex h-14 max-w-[1680px] items-center justify-between gap-4 px-6">
        <div className="flex min-w-0 items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            alt=""
            aria-hidden
            className="h-7 w-7 shrink-0"
            src="/icon.png"
          />
          <p className="gradient-text truncate text-base font-bold tracking-tight sm:text-lg">
            <span className="hidden md:inline">{siteConfig.name}</span>
            <span className="md:hidden">Physics Bench</span>
          </p>
          <span className="hidden text-xs text-muted lg:inline">
            multi-model physics simulator comparison
          </span>
        </div>
        <ThemeSwitch />
      </header>
    </nav>
  );
};
