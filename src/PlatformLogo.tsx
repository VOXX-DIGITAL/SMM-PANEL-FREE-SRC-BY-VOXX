import {
  siDiscord, siFacebook, siInstagram, siKick, siReddit, siSoundcloud,
  siSpotify, siTelegram, siThreads, siTiktok, siTwitch, siWhatsapp,
  siX, siYoutube, type SimpleIcon,
} from "simple-icons";

const icons: Record<string, SimpleIcon> = {
  instagram: siInstagram,
  youtube: siYoutube,
  tiktok: siTiktok,
  facebook: siFacebook,
  "twitter/x": siX,
  "twitter / x": siX,
  "x / twitter": siX,
  "x/twitter": siX,
  twitter: siX,
  spotify: siSpotify,
  telegram: siTelegram,
  twitch: siTwitch,
  discord: siDiscord,
  reddit: siReddit,
  soundcloud: siSoundcloud,
  threads: siThreads,
  whatsapp: siWhatsapp,
  kick: siKick,
};

export function PlatformLogo({ name, className = "" }: { name: string; className?: string }) {
  const icon = icons[name.toLowerCase()];
  if (["website", "website traffic", "web traffic"].includes(name.toLowerCase())) return <svg className={`platform-logo ${className}`} viewBox="0 0 24 24" role="img" aria-label="Website traffic" style={{ color: "#2768a8" }}><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" fill="none" stroke="currentColor" strokeWidth="1.7"/></svg>;
  if (name.toLowerCase() === "linkedin") return <svg className={`platform-logo ${className}`} viewBox="0 0 24 24" role="img" aria-label="LinkedIn logo" style={{ color: "#0a66c2" }}><path fill="currentColor" d="M20.45 20.45h-3.55v-5.57c0-1.33-.03-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.12 2.06 2.06 0 0 1 0 4.12zM7.12 20.45H3.55V9h3.57v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z" /></svg>;
  if (!icon) return <span className={`platform-logo-fallback ${className}`} aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>;
  return <svg className={`platform-logo ${className}`} viewBox="0 0 24 24" role="img" aria-label={`${icon.title} logo`} style={{ color: `#${icon.hex}` }}>
    <path d={icon.path} fill="currentColor" />
  </svg>;
}
