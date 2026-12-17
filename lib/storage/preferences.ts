type Preferences = {
  dark?: boolean;
  view?: "continuous" | "single" | "spread";
  zoom?: "fitPage" | "fitWidth" | number;
};

const key = "pdfkit-workspace";
const activeKey = "pdfkit-active";

function themeCookie() {
  try {
    return document.cookie.split("; ").includes("pdfkit-theme=dark");
  } catch {
    return false;
  }
}

export function readPreferences(): Preferences {
  const fallback = themeCookie();
  try {
    const raw = localStorage.getItem(key);
    const preferences: Preferences | null = raw ? JSON.parse(raw) : null;
    const { dark, view, zoom } = preferences ?? {};
    const legacy = localStorage.getItem("pdfkit-theme");
    return {
      dark:
        typeof dark === "boolean"
          ? dark
          : legacy
            ? legacy === "dark"
            : fallback,
      view:
        view === "continuous" || view === "single" || view === "spread"
          ? view
          : undefined,
      zoom:
        zoom === "fitPage" ||
        zoom === "fitWidth" ||
        (typeof zoom === "number" && zoom >= 0.25 && zoom <= 4)
          ? zoom
          : undefined,
    };
  } catch {
    return { dark: fallback };
  }
}

export function savePreferences(preferences: Preferences) {
  attemptWrite(() => localStorage.setItem(key, JSON.stringify(preferences)));
  attemptWrite(() => {
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `pdfkit-theme=${preferences.dark ? "dark" : "light"}; Path=/; Max-Age=31536000; SameSite=Strict${secure}`;
  });
}

function attemptWrite(write: () => void) {
  try {
    write();
  } catch {
    return;
  }
}

export function readActiveCopy() {
  try {
    return localStorage.getItem(activeKey);
  } catch {
    return null;
  }
}

export function saveActiveCopy(id?: string) {
  attemptWrite(() => {
    if (id) localStorage.setItem(activeKey, id);
    else localStorage.removeItem(activeKey);
  });
}
