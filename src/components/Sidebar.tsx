import { useEffect, useState } from "react";
import {
  Home as HomeIcon,
  LayoutDashboard,
  SlidersHorizontal,
  BarChart3,
  PackageSearch,
  Truck,
  Sparkles,
  Settings as SettingsIcon,
  ShieldCheck,
  PanelLeftClose,
  X,
  type LucideIcon,
} from "lucide-react";
import type { Screen } from "../types";
import { accountName } from "../lib/format";
import styles from "./Sidebar.module.css";

const COLLAPSED_KEY = "arbitra:sidebarCollapsed";
/** Mesmo corte do CSS (Sidebar.module.css) em que a barra vira gaveta. */
const MOBILE_QUERY = "(max-width: 860px)";

const NAV_ITEMS: { screen: Screen; icon: LucideIcon; label: string }[] = [
  { screen: "home", icon: HomeIcon, label: "Início" },
  { screen: "dashboard", icon: LayoutDashboard, label: "Nova busca" },
  { screen: "pricing", icon: SlidersHorizontal, label: "Precificação" },
  { screen: "results", icon: BarChart3, label: "Resultados" },
  { screen: "portfolio", icon: PackageSearch, label: "Meus produtos" },
  { screen: "assistant", icon: Sparkles, label: "Assistente" },
  { screen: "suppliers", icon: Truck, label: "Fornecedores" },
];

function initials(email?: string | null): string {
  const local = (email?.split("@")[0] ?? "").replace(/[^a-zA-ZÀ-ÿ0-9]+/g, " ").trim();
  const parts = local.split(" ").filter(Boolean);
  if (parts.length === 0) return "?";
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : local.slice(0, 2);
  return letters.toUpperCase();
}

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

/** Mesmo "A" do favicon, nas cores do tema. */
function LogoMark() {
  return (
    <svg className={styles.logoMark} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" className={styles.logoMarkBg} />
      <path
        d="M32 14 L47 46 H39.5 L36.5 39 H27.5 L24.5 46 H17 Z M32 24.5 L28.2 33 H35.8 Z"
        className={styles.logoMarkFg}
      />
      <rect x="14" y="50" width="36" height="4" rx="2" className={styles.logoMarkFg} />
    </svg>
  );
}

interface Props {
  active: Screen;
  onChange: (screen: Screen) => void;
  resultsCount?: number;
  isAdmin?: boolean;
  userEmail?: string | null;
  /** Gaveta aberta no celular (o botão de menu fica na barra de cima, ver TopNav). */
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export default function Sidebar({
  active,
  onChange,
  resultsCount,
  isAdmin,
  userEmail,
  mobileOpen,
  onCloseMobile,
}: Props) {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [isMobile, setIsMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const onChange = () => setIsMobile(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  // A gaveta do celular abre sempre com os nomes, mesmo se o desktop estiver recolhido.
  const compact = collapsed && !isMobile;

  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
    } catch {
      // sem storage — o estado vale só nesta sessão
    }
  }, [collapsed]);

  // Esc fecha a gaveta no celular.
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseMobile();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen, onCloseMobile]);

  function go(screen: Screen) {
    onChange(screen);
    onCloseMobile();
  }

  function navButton(screen: Screen, Icon: LucideIcon, label: string, badge?: number) {
    const isActive = active === screen;
    return (
      <button
        key={screen}
        type="button"
        className={isActive ? styles.itemActive : styles.item}
        onClick={() => go(screen)}
        aria-current={isActive ? "page" : undefined}
        aria-label={compact ? label : undefined}
      >
        <Icon size={18} strokeWidth={2} className={styles.itemIcon} />
        <span className={styles.itemLabel}>{label}</span>
        {!!badge && <span className={styles.badge}>{badge}</span>}
        {compact && (
          <span className={styles.tooltip} role="tooltip">
            {label}
          </span>
        )}
      </button>
    );
  }

  const name = accountName(userEmail);

  return (
    <>
      {mobileOpen && <div className={styles.backdrop} onClick={onCloseMobile} aria-hidden="true" />}
      <aside
        className={`${styles.sidebar} ${compact ? styles.collapsed : ""} ${mobileOpen ? styles.mobileOpen : ""}`}
        aria-label="Navegação principal"
      >
        <div className={styles.brandRow}>
          {compact ? (
            <button
              type="button"
              className={styles.brandButton}
              onClick={() => setCollapsed(false)}
              aria-label="Expandir menu"
              title="Expandir menu"
            >
              <LogoMark />
            </button>
          ) : (
            <>
              <span className={styles.brand}>
                <LogoMark />
                <span className={styles.brandName}>Arbitra</span>
              </span>
              <button
                type="button"
                className={styles.collapseButton}
                onClick={() => setCollapsed(true)}
                aria-label="Recolher menu"
                title="Recolher menu"
              >
                <PanelLeftClose size={18} />
              </button>
              <button
                type="button"
                className={styles.closeMobile}
                onClick={onCloseMobile}
                aria-label="Fechar menu"
              >
                <X size={18} />
              </button>
            </>
          )}
        </div>

        <nav className={styles.nav}>
          {NAV_ITEMS.map((item) =>
            navButton(item.screen, item.icon, item.label, item.screen === "results" ? resultsCount : undefined)
          )}
        </nav>

        <div className={styles.footer}>
          {isAdmin && navButton("admin", ShieldCheck, "Admin")}
          {navButton("settings", SettingsIcon, "Configurações")}
          <button
            type="button"
            className={active === "account" ? styles.userActive : styles.user}
            onClick={() => go("account")}
            aria-current={active === "account" ? "page" : undefined}
            aria-label={compact ? `Conta de ${name}` : undefined}
          >
            <span className={styles.avatar}>{initials(userEmail)}</span>
            <span className={styles.userText}>
              <span className={styles.userName}>{name}</span>
              {userEmail && <span className={styles.userEmail}>{userEmail}</span>}
            </span>
            {compact && (
              <span className={styles.tooltip} role="tooltip">
                Conta
              </span>
            )}
          </button>
        </div>
      </aside>
    </>
  );
}
