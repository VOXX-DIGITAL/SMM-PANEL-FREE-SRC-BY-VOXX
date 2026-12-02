import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Activity, ArrowRight, Bell, Boxes, BriefcaseBusiness, ChartNoAxesCombined,
  CircleDollarSign, Code2, CreditCard, FileClock, Gauge, LayoutDashboard, LifeBuoy,
  Menu, Moon, Network, PackageSearch, PanelLeftClose, PanelLeftOpen, RotateCcw, Settings, ShieldCheck, ShoppingBag,
  BookOpen, CalendarClock, Droplets, FileStack, Layers, ListOrdered, Orbit, Sparkles, BookMarked, ShoppingCart, Sun, Users, Wallet, X,
} from "lucide-react";
import { useAccount, Account } from "./Account";
import { AuthPage, type AuthView } from "./AuthPage";
import { FeatureBanner, Landing, ParticleField } from "./Landing";
import { Services } from "./Services";
import { Orders } from "./Orders";
import { Campaigns, Rules } from "./Controls";
import { WalletDisplayProvider, WalletLabel } from "./WalletDisplay";
import { Workspace } from "./Workspace";
import { Partner, StoreBanner } from "./Partner";
import { PartnerAdmin } from "./PartnerAdmin";
import { ResellerApiGuide } from "./ResellerApiGuide";
import { OverviewMetrics } from "./OverviewMetrics";
import { MassOrder } from "./MassOrder";
import { RefillPage } from "./RefillPage";
import { WorkspaceInfo } from "./WorkspaceInfo";
import { AdminKeyword } from "./AdminKeyword";
import { AdminBulkOrders } from "./AdminBulkOrders";
import { Bundles } from "./Bundles";
import { WorkerHealth } from "./WorkerHealth";
import { db } from "./catalogue";
import "./ultra-glass.css";
import "./workspace-layout.css";
import "./redesign.css";

type NavItem = { label: string; href: string; icon: typeof LayoutDashboard };
function navGroup(item: NavItem, admin: boolean) {
  if (admin) {
    if (["/admin", "/admin/analytics"].includes(item.href)) return "OVERVIEW";
    if (["/admin/orders", "/admin/new-order", "/admin/campaigns", "/admin/bulk-orders", "/admin/bundles"].includes(item.href)) return "ORDERS & DRIP FEED";
    if (["/admin/services", "/admin/providers", "/admin/pricing", "/admin/sync-history", "/admin/worker"].includes(item.href)) return "CATALOGUE & OPERATIONS";
    if (item.href === "/admin/scheduler") return "ORDERS & DRIP FEED";
    if (["/admin/users", "/admin/reseller-keys", "/admin/storefronts"].includes(item.href)) return "ACCOUNTS";
    if (["/admin/transactions", "/admin/payments"].includes(item.href)) return "MONEY";
    if (["/admin/tickets", "/admin/notifications"].includes(item.href)) return "SUPPORT";
    return "SETTINGS";
  }
  if (item.href === "/dashboard") return "OVERVIEW";
  if (["/services", "/new-order", "/drip-feed"].includes(item.href)) return "NEW ORDER";
  if (["/orders", "/mass-order", "/refill", "/campaigns"].includes(item.href)) return "ORDERS";
  if (["/add-funds", "/transactions", "/affiliates"].includes(item.href)) return "MONEY";
  if (["/tickets", "/api", "/updates", "/blog"].includes(item.href)) return "SUPPORT";
  if (["/tutorials", "/faq", "/terms"].includes(item.href)) return "HELP";
  if (item.href === "/account") return "ACCOUNT";
  if (item.href === "/admin") return "ADMIN CONTROLS";
  return "RESELLER TOOLS";
}

const customerNav: NavItem[] = [
  { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
  { label: "Service catalogue", href: "/services", icon: PackageSearch },
  { label: "New order", href: "/new-order", icon: ShoppingCart },
  { label: "Drip Feed", href: "/drip-feed", icon: Droplets },
  { label: "My orders", href: "/orders", icon: Boxes },
  { label: "Mass order", href: "/mass-order", icon: FileStack },
  { label: "Refill", href: "/refill", icon: RotateCcw },
  { label: "Drip Feed history", href: "/campaigns", icon: CalendarClock },
  { label: "Add funds", href: "/add-funds", icon: Wallet },
  { label: "Transactions", href: "/transactions", icon: CreditCard },
  { label: "Affiliates", href: "/affiliates", icon: Users },
  { label: "Support", href: "/tickets", icon: LifeBuoy },
  { label: "API", href: "/api", icon: Code2 },
  { label: "Updates", href: "/updates", icon: Bell },
  { label: "Blog", href: "/blog", icon: BookMarked },
  { label: "Tutorials", href: "/tutorials", icon: BookOpen },
  { label: "FAQ", href: "/faq", icon: LifeBuoy },
  { label: "Terms", href: "/terms", icon: FileClock },
  { label: "Account", href: "/account", icon: Settings },
];

const resellerNav: NavItem[] = [
  { label: "Reseller storefront", href: "/reseller", icon: BriefcaseBusiness },
  { label: "My customers", href: "/customers", icon: Users },
];

const adminNav: NavItem[] = [
  { label: "Overview", href: "/admin", icon: LayoutDashboard },
  { label: "Orders", href: "/admin/orders", icon: ShoppingCart },
  { label: "New order", href: "/admin/new-order", icon: ShoppingCart },
  { label: "Bulk order scheduler", href: "/admin/bulk-orders", icon: Layers },
  { label: "Bundle services", href: "/admin/bundles", icon: Boxes },
  { label: "Services", href: "/admin/services", icon: PackageSearch },
  { label: "Customers", href: "/admin/users", icon: Users },
  { label: "Providers", href: "/admin/providers", icon: Network },
  { label: "Reseller keys", href: "/admin/reseller-keys", icon: ShieldCheck },
  { label: "Wallet ledger", href: "/admin/transactions", icon: Wallet },
  { label: "Storefronts", href: "/admin/storefronts", icon: ShoppingBag },
  { label: "Analytics", href: "/admin/analytics", icon: ChartNoAxesCombined },
  { label: "Pricing", href: "/admin/pricing", icon: CircleDollarSign },
  { label: "Drip Feed settings", href: "/admin/scheduler", icon: Droplets },
  { label: "Sync history", href: "/admin/sync-history", icon: FileClock },
  { label: "Worker health", href: "/admin/worker", icon: Activity },
  { label: "Currency", href: "/admin/currency", icon: CircleDollarSign },
  { label: "Website settings", href: "/admin/settings", icon: Settings },
  { label: "Payment bypass", href: "/admin/payment-bypass", icon: ShieldCheck },
  { label: "Payments", href: "/admin/payments", icon: CreditCard },
  { label: "Support", href: "/admin/tickets", icon: LifeBuoy },
  { label: "Drip Feed history", href: "/admin/campaigns", icon: CalendarClock },
  { label: "Notifications", href: "/admin/notifications", icon: Bell },
  { label: "Audit", href: "/admin/audit", icon: ShieldCheck },
];

const routeLabels: Record<string, string> = {
  "/dashboard": "Overview", "/admin": "Overview", "/services": "Service catalogue",
  "/new-order": "New order", "/admin/new-order": "New order",
  "/orders": "My orders", "/admin/orders": "Orders", "/mass-order": "Mass order",
  "/drip-feed": "Drip Feed", "/refill": "Refill", "/campaigns": "Drip Feed history",
  "/admin/campaigns": "Drip Feed history", "/add-funds": "Wallet",
  "/admin/bulk-orders": "Bulk order scheduler",
  "/admin/bundles": "Bundle services",
  "/transactions": "Payments", "/admin/transactions": "Wallet ledger",
  "/tickets": "Support", "/admin/tickets": "Support", "/account": "Account",
  "/admin/account": "Settings", "/notifications": "Notifications",
  "/admin/notifications": "Notifications", "/reseller": "Reseller",
  "/customers": "My customers", "/api": "API", "/affiliates": "Affiliates",
  "/child-panel": "Child Panel", "/updates": "Updates", "/blog": "Blog",
  "/tutorials": "Tutorials", "/faq": "FAQ", "/terms": "Terms", "/admin/users": "Customers",
  "/admin/services": "Services", "/admin/providers": "Providers",
  "/admin/reseller-keys": "Reseller keys", "/admin/storefronts": "Storefronts",
  "/admin/analytics": "Analytics", "/admin/pricing": "Pricing",
  "/admin/scheduler": "Drip Feed settings", "/admin/sync-history": "Sync history",
  "/admin/worker": "Worker health", "/admin/currency": "Currency",
  "/admin/settings": "Website settings", "/admin/payments": "Payments",
  "/admin/payment-bypass": "Payment bypass",
  "/admin/audit": "Audit",
};

const protectedRoots = [
  "/dashboard", "/new-order", "/orders", "/mass-order", "/campaigns", "/drip-feed", "/refill", "/affiliates", "/child-panel", "/updates", "/blog", "/tutorials", "/faq", "/terms", "/add-funds",
  "/transactions", "/tickets", "/account", "/customers", "/reseller", "/api",
  "/notifications", "/admin",
];

function pathHasRoot(path: string, root: string) {
  return path === root || path.startsWith(root + "/");
}

function isProtectedPath(path: string) {
  return protectedRoots.some((root) => pathHasRoot(path, root));
}

function pathPage(path: string) {
  if (/^\/admin\/orders\/[^/]+$/.test(path)) return "Orders";
  if (/^\/orders\/[^/]+$/.test(path)) return "My orders";
  return routeLabels[path] ?? "";
}

function pathForPage(label: string, admin: boolean) {
  const source = admin ? adminNav : [...customerNav, ...resellerNav];
  return source.find((item) => item.label.toLowerCase() === label.toLowerCase())?.href
    ?? (admin ? "/admin" : "/dashboard");
}

function safeNextPath() {
  const next = new URLSearchParams(location.search).get("next");
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}

function PublicShell({ children, signedIn }: { children: ReactNode; signedIn: boolean }) {
  return <div className="public-shell">
    <header className="public-header"><a href="/" className="public-logo"><img src="/brand/voxx-wordmark-navy-orange.png" alt="VOXX" /></a>
      <nav aria-label="Public navigation"><a href="/services">Services</a><a href="/#how-it-works">How it works</a></nav>
      <div className="public-actions"><a className="button-quiet" href={signedIn ? "/dashboard" : "/login"}>{signedIn ? "Workspace" : "Sign in"}</a><a className="button-primary" href={signedIn ? "/dashboard" : "/register"}>{signedIn ? "Open dashboard" : "Create account"}<ArrowRight size={15} /></a></div>
    </header>
    <main className="public-main">{children}</main>
    <footer className="public-footer"><a href="/" className="public-logo"><img src="/brand/voxx-wordmark-navy-orange.png" alt="VOXX" /></a><span>VOXX SMM social growth workspace</span><a href={signedIn ? "/tickets" : "/login?next=%2Ftickets"}>Support</a></footer>
  </div>;
}

function PublicContact({ signedIn }: { signedIn: boolean }) {
  return <PublicShell signedIn={signedIn}><section className="public-info-card"><span className="public-eyebrow">VOXX SUPPORT</span><h1>How can we help?</h1><p>Sign in to open a support ticket and review the replies attached to your account.</p><a className="button-primary" href={signedIn ? "/tickets" : "/login?next=%2Ftickets"}>{signedIn ? "Open support" : "Sign in to contact support"}<ArrowRight size={16} /></a></section></PublicShell>;
}

function MissingPage({ signedIn }: { signedIn: boolean }) {
  return <PublicShell signedIn={signedIn}><section className="public-info-card"><span className="public-eyebrow">404 · PAGE NOT FOUND</span><h1>This page isn’t available.</h1><p>Return to VOXX and choose a page from the current workspace navigation.</p><a className="button-primary" href={signedIn ? "/dashboard" : "/"}>Go back<ArrowRight size={16} /></a></section></PublicShell>;
}

function Overview({ admin, user, welcome, navigate }: { admin: boolean; user: string; welcome: string; navigate: (label: string) => void }) {
  return <div className="workspace-overview">
    <div className="workspace-overview-top"><section className="hero glass-hero"><div><span className="eyebrow">{admin ? "ADMIN WORKSPACE" : "YOUR VOXX SMM WORKSPACE"}</span><h2>{admin ? "Operations, in one view." : welcome}</h2><p>{admin ? "Review customer orders and manage the VOXX services connected to this workspace." : "Browse the live service catalogue, place orders, and follow verified delivery updates."}</p><a className="glass-action" href={admin ? "/admin/orders" : "/new-order"}>{admin ? "Review orders" : "Place a new order"}<ArrowRight size={15} /></a></div><img className="glass-hero-mark" src="/brand/voxx-mark-light-orange.png" alt="" /></section><OverviewMetrics user={user} admin={admin} navigate={navigate} /></div>
    <FeatureBanner browse={() => navigate("Service catalogue")} />
    <section className="panel"><div className="panel-title"><h3>{admin ? "Latest order activity" : "Your latest orders"}</h3><a href={admin ? "/admin/orders" : "/orders"}>View all <ArrowRight size={14} /></a></div><Orders manage={admin} user={user} compact /></section>
  </div>;
}

export function RedesignedApp() {
  const { session, isAdmin, accountRole, ready, roleReady } = useAccount();
  const [mobile, setMobile] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("voxx-sidebar-collapsed") === "true");
  const [space, setSpace] = useState(() => localStorage.getItem("voxx-space") !== "off");
  const [light, setLight] = useState(() => localStorage.getItem("voxx-theme") === "light");
  const [welcome, setWelcome] = useState("Your VOXX orders, clearly organized.");
  const [route, setRoute] = useState(() => `${location.pathname}${location.search}`);
  const path = route.split(/[?#]/, 1)[0].replace(/\/+$/, "") || "/";
  const navigateTo = (href: string, replace = false) => {
    if (replace) history.replaceState(null, "", href);
    else if (href !== `${location.pathname}${location.search}`) history.pushState(null, "", href);
    setRoute(`${location.pathname}${location.search}`);
    setMobile(false);
    window.scrollTo({ top: 0, behavior: "auto" });
  };
  const adminArea = pathHasRoot(path, "/admin");
  const authRoute = ["/login", "/register", "/forgot-password", "/reset-password"].includes(path);
  const authView = (path.slice(1) || "login") as AuthView;
  const publicRoute = path === "/" || path === "/services" || path === "/contact";
  const protectedRoute = isProtectedPath(path);
  const detailId = path.match(/^\/(?:admin\/)?orders\/([^/]+)$/)?.[1] ?? "";
  const page = pathPage(path);
  const routeKnown = publicRoute || authRoute || !!page;

  useEffect(() => {
    const onPopState = () => { setRoute(`${location.pathname}${location.search}`); setMobile(false); };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    db?.from("voxx_site").select("welcome").single().then(({ data }) => {
      if (data?.welcome) setWelcome(data.welcome);
    });
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (authRoute && session && path !== "/reset-password") {
      navigateTo(safeNextPath(), true);
      return;
    }
    if (!protectedRoute) return;
    if (!session) {
      // Use the route captured for this render. In Strict Mode the effect may
      // run twice after the first replaceState; reading location again would
      // nest the login URL inside its own `next` parameter.
      navigateTo(`/login?next=${encodeURIComponent(route)}`, true);
      return;
    }
  }, [ready, roleReady, session, isAdmin, authRoute, path, protectedRoute, adminArea, route]);

  const navigation = useMemo(() => {
    const base = adminArea ? adminNav : customerNav;
    return adminArea ? base : [
      ...base,
      ...(accountRole === "reseller" ? resellerNav : []),
      ...(isAdmin ? [{ label: "Admin controls", href: "/admin", icon: ShieldCheck }] : []),
    ];
  }, [adminArea, accountRole, isAdmin]);

  if (authRoute) return <AuthPage view={authView} onSignedIn={() => navigateTo(safeNextPath(), true)} />;
  if (path === "/contact") return <PublicContact signedIn={!!session} />;
  if (path === "/") return <><Landing browse={(platform, serviceId) => { const params = new URLSearchParams(); if (platform) params.set("platform", platform); if (serviceId) params.set("service", String(serviceId)); const query = params.toString(); navigateTo(query ? `/services?${query}` : "/services"); }} signIn={() => navigateTo("/login")} register={() => navigateTo("/register")} support={() => navigateTo(session ? "/tickets" : "/login?next=%2Ftickets")} forgotPassword={() => navigateTo("/forgot-password")} onSignedIn={() => navigateTo("/dashboard")} />{new URLSearchParams(location.search).has("store") && <div className="landing-store"><StoreBanner user={session?.user.id ?? ""} /></div>}</>;
  if (path === "/services" && !session) return <PublicShell signedIn={false}><section className="public-services"><span className="public-eyebrow">LIVE VOXX CATALOGUE</span><h1>Find a service</h1><p>Search the current VOXX catalogue. Service availability, limits, and prices come from VOXX.</p><Services browseOnly onOrder={(serviceId) => navigateTo(`/new-order?service=${serviceId}`)} /></section></PublicShell>;
  if (!routeKnown) return <MissingPage signedIn={!!session} />;
  if (protectedRoute && (!ready || !session || (adminArea && !roleReady))) return <div className="route-loading"><img src="/brand/voxx-mark-light-orange.png" alt="" /><span>Opening your secure workspace…</span></div>;
  if (protectedRoute && adminArea && !isAdmin) return <PublicShell signedIn><section className="public-info-card"><span className="public-eyebrow">ADMIN ACCESS</span><h1>Admin access isn’t enabled for this session.</h1><p>The signed-in account is currently recognized as “{accountRole || "customer"}”. Confirm its role in the VOXX profile, then sign out and back in. If multi-factor authentication is enabled, complete MFA so the session receives the required elevated assurance level.</p><a className="button-primary" href="/dashboard">Return to customer workspace<ArrowRight size={16} /></a></section></PublicShell>;

  const destination = detailId ? adminArea ? "Orders" : "My orders" : page;
  const SectionIcon = detailId ? ListOrdered : navigation.find((item) => item.href === path)?.icon ?? Layers;
  const sidebarItems = navigation;
  const go = (label: string) => navigateTo(pathForPage(label, adminArea));
  const renderPage = () => {
    if (destination === "Overview") return <Overview admin={adminArea} user={session?.user.id ?? ""} welcome={welcome} navigate={go} />;
    if (destination === "Service catalogue") return <Services key={`catalogue-${session?.user.id}`} browseOnly onOrder={(serviceId) => navigateTo(`/new-order?service=${serviceId}`)} />;
    if (destination === "New order") return <Services key={`new-order-${session?.user.id}`} campaign canWaive={isAdmin} onDripFeed={(serviceId) => navigateTo(`/drip-feed?service=${serviceId}`)} />;
    if (destination === "Drip Feed") return <Services key={`drip-feed-${session?.user.id}-${location.search}`} campaign dripFeed canWaive={isAdmin} />;
    if (destination === "Mass order") return <MassOrder />;
    if (destination === "Refill") return <RefillPage user={session?.user.id ?? ""} />;
    if (destination === "My orders" || destination === "Orders") return <section className="panel"><div className="panel-title"><h2>{detailId ? "Order details" : "Order history"}</h2>{detailId && <a href={adminArea ? "/admin/orders" : "/orders"}>All orders</a>}</div><Orders key={[detailId, session?.user.id, isAdmin].join("-")} detail={detailId || undefined} manage={adminArea} user={session?.user.id} /></section>;
    if (destination === "Drip Feed history") return <Campaigns admin={adminArea} user={session?.user.id ?? ""} />;
    if (destination === "Bulk order scheduler" && adminArea) return <AdminBulkOrders />;
    if (destination === "Bundle services" && adminArea) return <Bundles manage user={session?.user.id} />;
    if (destination === "Reseller keys") return <PartnerAdmin />;
    if (destination === "Payment bypass" && adminArea) return <AdminKeyword />;
    if (destination === "Drip Feed settings" || destination === "Pricing") return <Rules schedule={destination === "Drip Feed settings"} />;
    if (destination === "Worker health" && adminArea) return <WorkerHealth />;
    if (destination === "Reseller") return <Partner key={session?.user.id} user={session?.user.id ?? ""} />;
    if (destination === "API guide") return <section className="panel reseller-api"><ResellerApiGuide endpoint={`${location.origin}/api/reseller`} /></section>;
    if (destination === "API") return <section className="panel reseller-api"><ResellerApiGuide endpoint={`${location.origin}/api/reseller`} /></section>;
    if (destination === "Affiliates") return <WorkspaceInfo page="Affiliates" />;
    if (destination === "Child Panel") return <Partner key={session?.user.id} user={session?.user.id ?? ""} />;
    if (destination === "Blog") return <WorkspaceInfo page="Blog" />;
    if (destination === "Tutorials") return <WorkspaceInfo page="Tutorials" />;
    if (destination === "FAQ") return <WorkspaceInfo page="FAQ" />;
    if (destination === "Terms") return <WorkspaceInfo page="Terms" />;
    if (destination === "Account" || destination === "Settings") return <Account session={session} />;
    if (destination === "Services" || destination === "Providers") return <Services manage canWaive={isAdmin} />;
    if (destination === "Transactions") return <Workspace page="Payments" user={session?.user.id ?? ""} />;
    if (destination === "Updates") return <Workspace page="Notifications" user={session?.user.id ?? ""} canPublishNotifications={false} />;
    if (destination === "Wallet") return <Workspace page="Wallet" user={session?.user.id ?? ""} />;
    if (destination === "Wallet ledger") return <Workspace page="Wallet ledger" user={session?.user.id ?? ""} />;
    if (destination === "My customers") return <Workspace page="My customers" user={session?.user.id ?? ""} />;
    return <Workspace page={destination} user={session?.user.id ?? ""} canPublishNotifications={adminArea && destination === "Notifications"} />;
  };

  return <WalletDisplayProvider key={session?.user.id} route={path}><div className={`app nexus redesigned-app${light ? " light" : ""}${collapsed ? " sidebar-collapsed" : ""}`}>
    {space && <ParticleField stars className="workspace-particles" />}
    {mobile && <button className="glass-backdrop" aria-label="Close navigation" onClick={() => setMobile(false)} />}
    <aside className={`sidebar redesigned-sidebar${mobile ? " open" : ""}`}>
      <div className="brand redesigned-brand"><a href="/dashboard" onClick={(event) => { event.preventDefault(); navigateTo("/dashboard"); }}><img className="sidebar-wordmark" src={light ? "/brand/voxx-wordmark-navy-orange.png" : "/brand/voxx-wordmark-light-orange.png"} alt="VOXX" /><img className="sidebar-mark" src={light ? "/brand/voxx-mark-navy-orange.png" : "/brand/voxx-mark-light-orange.png"} alt="" /></a><button className="mobile-close" aria-label="Close navigation" onClick={() => setMobile(false)}><X size={18} /></button></div>
      <nav aria-label={adminArea ? "Admin navigation" : "Customer navigation"}>
        {[...new Set(sidebarItems.map((item) => navGroup(item, adminArea)))].map((group) => <div className="workspace-nav-group" key={group}>
          <div className="nav-label">{group}</div>
          {sidebarItems.filter((item) => navGroup(item, adminArea) === group).map(({ label, href, icon: Icon }) => {
            const active = path === href || (label === "Orders" && path.startsWith("/admin/orders/")) || (label === "My orders" && path.startsWith("/orders/"));
            return <a key={href} href={href} onClick={(event) => { event.preventDefault(); navigateTo(href); }} className={`nav${active ? " active" : ""}`} aria-current={active ? "page" : undefined} title={label}><Icon size={18} /><span>{label}</span></a>;
          })}
        </div>)}
      </nav>
      <a className="workspace-wallet" href="/add-funds" aria-label="Wallet balance and add funds"><Wallet size={17} /><span><WalletLabel /><small>Add funds</small></span></a>
      <div className="sidebar-bottom redesigned-identity"><span className="user-avatar">{(session?.user.email?.[0] ?? "V").toUpperCase()}</span><div><strong>{session?.user.email ?? "VOXX member"}</strong><small>{adminArea ? "Administrator" : accountRole === "reseller" ? "Reseller workspace" : "Customer workspace"}</small></div></div>
    </aside>

    <main className="glass-main redesigned-main">
      <header className="redesigned-topbar"><div className="head-left"><button aria-label="Open navigation" className="mobile-menu" onClick={() => setMobile(true)}><Menu size={20} /></button><button className="glass-sidebar-toggle glass-action" aria-label={collapsed ? "Expand navigation" : "Collapse navigation"} title={collapsed ? "Expand navigation" : "Collapse navigation"} aria-expanded={!collapsed} onClick={() => { const next = !collapsed; setCollapsed(next); localStorage.setItem("voxx-sidebar-collapsed", String(next)); }}>{collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}</button><SectionIcon className="workspace-section-icon" size={23} aria-hidden="true" /><div><small>VOXX SMM <span>/</span> {adminArea ? "ADMIN" : "WORKSPACE"}</small><h1>{destination === "My orders" && detailId ? "Order details" : destination}</h1></div></div>
        <div className="glass-top-actions">
          <a href="/add-funds" className="glass-action" aria-label="Open wallet"><Wallet size={16} /><span><WalletLabel /></span></a>
          <a href={adminArea ? "/admin/notifications" : "/updates"} className="glass-action" aria-label="Workspace updates"><Bell size={16} /></a>
          <button className="glass-action" aria-label="Particle background" title={space ? "Turn particles off" : "Turn particles on"} aria-pressed={space} onClick={() => { setSpace(!space); localStorage.setItem("voxx-space", space ? "off" : "on"); }}>{space ? <Orbit size={17} /> : <Sparkles size={17} />}</button>
          <button className="glass-action theme-action" aria-label={light ? "Switch to dark theme" : "Switch to light theme"} onClick={() => { const next = !light; setLight(next); localStorage.setItem("voxx-theme", next ? "light" : "dark"); }}>{light ? <Moon size={16} /> : <Sun size={16} />}<span>{light ? "Dark" : "Light"}</span></button>
          {isAdmin && <a className="glass-action admin-controls-action" href={adminArea ? "/dashboard" : "/admin"} onClick={(event) => { event.preventDefault(); navigateTo(adminArea ? "/dashboard" : "/admin"); }}><ShieldCheck size={16} /><span>{adminArea ? "Customer view" : "Admin controls"}</span></a>}
          <details className="workspace-account-menu" key={path}>
            <summary className="glass-action" aria-label="Account menu"><Settings size={16} /><span>Account</span></summary>
            <nav aria-label="Account options">
              <a href="/account" onClick={(event) => { event.preventDefault(); navigateTo("/account"); }}>Account settings</a>
              <a href="/add-funds" onClick={(event) => { event.preventDefault(); navigateTo("/add-funds"); }}>My wallet</a>
              <a href="/tickets" onClick={(event) => { event.preventDefault(); navigateTo("/tickets"); }}>Support tickets</a>
              {isAdmin && <a href={adminArea ? "/dashboard" : "/admin"} onClick={(event) => { event.preventDefault(); navigateTo(adminArea ? "/dashboard" : "/admin"); }}>{adminArea ? "Customer workspace" : "Admin controls"}</a>}
            </nav>
          </details>
        </div>
      </header>
      <div className="content redesigned-content">
        <StoreBanner user={session?.user.id ?? ""} />
        {renderPage()}
        <footer className="redesigned-footer"><span>© {new Date().getFullYear()} VOXX</span><a href="/contact">Support</a><span>Progress reflects verified order events.</span></footer>
      </div>
    </main>
  </div></WalletDisplayProvider>;
}
