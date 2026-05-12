"use client";

import { Toast } from "@heroui/react";
import type { ThemeProviderProps } from "next-themes";

import * as React from "react";
import { ThemeProvider as NextThemesProvider } from "next-themes";

import { ConfirmProvider } from "@/components/ConfirmDialog";

export interface ProvidersProps {
  children: React.ReactNode;
  themeProps?: ThemeProviderProps;
}

export function Providers({ children, themeProps }: ProvidersProps) {
  return (
    <NextThemesProvider {...themeProps}>
      <ConfirmProvider>{children}</ConfirmProvider>
      <Toast.Provider placement="bottom end" />
    </NextThemesProvider>
  );
}
