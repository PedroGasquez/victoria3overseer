// Fallback display names: tidy a raw game key into Title Case words.
const PREFIX = /^(?:state_|building_|ig_trait_|ig_|law_|ideology_|movement_|pm_|gov_)/i;

export function tidy(key) {
  const k = String(key ?? "").replace(PREFIX, "").toLowerCase();
  return k
    .split("_")
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}
