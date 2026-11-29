import { ArrowRight, BookOpen, CircleHelp, ExternalLink, FileText, LifeBuoy, Newspaper } from "lucide-react";

const pages = {
  Affiliates: {
    eyebrow: "VOXX PARTNERS", title: "Partner and referral tools", icon: ExternalLink,
    body: "VOXX currently connects reseller storefronts and API keys. Referral commissions are not configured in the connected VOXX backend, so no referral earnings or balances are shown here.",
    action: "Open reseller tools", href: "/reseller",
  },
  "Child Panel": {
    eyebrow: "VOXX PARTNERS", title: "Reseller storefront", icon: ExternalLink,
    body: "Eligible reseller accounts can manage a VOXX storefront and API keys. Storefront access follows the reseller role assigned to this VOXX account.",
    action: "Open reseller tools", href: "/reseller",
  },
  Blog: {
    eyebrow: "VOXX JOURNAL", title: "VOXX updates and guides", icon: Newspaper,
    body: "Product announcements are published in Updates. For help with a campaign or account, open a VOXX support ticket.",
    action: "View updates", href: "/updates",
  },
  Tutorials: {
    eyebrow: "GETTING STARTED", title: "VOXX workspace guide", icon: BookOpen,
    body: "Choose a service from the live catalogue, review its limits, then submit an order. Eligible services can use VOXX Smart Drip-Feed, which quotes a delivery schedule before it is created.",
    action: "Browse services", href: "/services",
  },
  FAQ: {
    eyebrow: "HELP CENTER", title: "Frequently asked questions", icon: CircleHelp,
    body: "Only services marked live and approved by VOXX accept new order requests. Schedule availability, refill, and cancellation depend on each service’s live rules. Orders and delivery progress appear in your order history.",
    action: "Contact support", href: "/tickets",
  },
  Terms: {
    eyebrow: "VOXX POLICIES", title: "Terms of service", icon: FileText,
    body: "Review the current terms shown in the order flow before submitting an order. If you need the published policy URL for your VOXX deployment, contact support.",
    action: "Open support", href: "/tickets",
  },
} as const;

export function WorkspaceInfo({ page }: { page: keyof typeof pages }) {
  const entry = pages[page];
  const Icon = entry.icon;
  return <section className="panel workspace-info-card"><span className="workspace-info-icon"><Icon size={20} /></span><small className="eyebrow">{entry.eyebrow}</small><h2>{entry.title}</h2><p>{entry.body}</p><a className="glass-action" href={entry.href}>{entry.action}<ArrowRight size={15} /></a></section>;
}
