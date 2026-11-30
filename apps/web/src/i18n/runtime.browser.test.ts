import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { writeBrowserClientSettings } from "../clientPersistenceStorage";
import {
  __resetClientSettingsPersistenceForTests,
  ensureClientSettingsHydrated,
  updateClientSettings,
} from "../hooks/useSettings";
import { getI18nSnapshot, startI18n, whenLocaleReady } from "./runtime";

it("updates the Chinese boot document for saved English, then switches back to the default", async () => {
  const key = "t3code:client-settings:v1";
  const stored = localStorage.getItem(key);
  const originalLang = document.documentElement.lang;
  const languages = vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-US"]);
  try {
    document.documentElement.lang = "zh-CN";
    writeBrowserClientSettings({ ...DEFAULT_CLIENT_SETTINGS, language: "en" });
    await ensureClientSettingsHydrated();
    startI18n();
    await whenLocaleReady();
    expect(getI18nSnapshot().locale).toBe("en");
    expect(document.documentElement.lang).toBe("en");

    await updateClientSettings({ language: DEFAULT_CLIENT_SETTINGS.language });
    await whenLocaleReady();
    expect(getI18nSnapshot().locale).toBe("zh");
    expect(document.documentElement.lang).toBe("zh");
  } finally {
    __resetClientSettingsPersistenceForTests();
    if (stored === null) localStorage.removeItem(key);
    else localStorage.setItem(key, stored);
    document.documentElement.lang = originalLang;
    languages.mockRestore();
  }
});
