type Preferences = {
  dark?: boolean;
  view?: "continuous" | "single" | "spread";
  zoom?: "fitPage" | "fitWidth" | number;
};

const key = "pdfkit-workspace";
const activeKey = "pdfkit-active";

export function readPreferences(): Preferences {
  let fallback = false;
  try { fallback = document.cookie.split("; ").includes("pdfkit-theme=dark"); }
  catch { /* The default theme is light. */ }
  try {
    const raw = localStorage.getItem(key);
    const preferences: Preferences | null = raw ? JSON.parse(raw) : null;
    const { dark, view, zoom } = preferences ?? {};
    const legacy = localStorage.getItem("pdfkit-theme");
    return {
      dark: typeof dark === "boolean" ? dark : legacy ? legacy === "dark" : fallback,
      view: view === "continuous" || view === "single" || view === "spread" ? view : undefined,
      zoom: zoom === "fitPage" || zoom === "fitWidth" || (typeof zoom === "number" && zoom >= .25 && zoom <= 4) ? zoom : undefined,
    };
  } catch { return { dark: fallback }; }
}

export function savePreferences(preferences: Preferences) {
  try { localStorage.setItem(key, JSON.stringify(preferences)); }
  catch { /* The theme can still be remembered when browser settings allow cookies. */ }
  try {
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `pdfkit-theme=${preferences.dark ? "dark" : "light"}; Path=/; Max-Age=31536000; SameSite=Strict${secure}`;
  } catch { /* Keep using the current in-memory preferences. */ }
}

export function readActiveCopy() {
  try { return localStorage.getItem(activeKey); }
  catch { return null; }
}

export function saveActiveCopy(id?: string) {
  try {
    if (id) localStorage.setItem(activeKey, id);
    else localStorage.removeItem(activeKey);
  } catch { /* Copies can still be reopened from Recent files. */ }
}
