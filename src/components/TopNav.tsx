import { useEffect, useState } from "react";
import { Sun, Moon, HelpCircle, Bell, Menu } from "lucide-react";
import type { Screen } from "../types";
import type { Theme } from "../lib/theme";
import { listUnreadAlerts, markAlertRead, type WatchAlert } from "../lib/watchlist";
import styles from "./TopNav.module.css";

const ALERT_KIND_LABEL: Record<WatchAlert["kind"], string> = {
  price_down: "preço caiu",
  price_up: "preço subiu",
  out_of_stock: "esgotou",
  back_in_stock: "voltou ao estoque",
};

interface Props {
  active: Screen;
  onChange: (screen: Screen) => void;
  theme: Theme;
  onToggleTheme: () => void;
  /** Sino de alertas de monitoramento (ver src/lib/watchlist.ts). */
  userId?: string | null;
  /** Abre a barra lateral em modo gaveta — o botão só aparece no celular. */
  onOpenMenu: () => void;
}

/** Estado real da conexão. */
function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return online;
}

/**
 * Faixa fina no topo da área de conteúdo (a navegação mora na barra
 * lateral, ver Sidebar.tsx): avisos e atalhos globais — conexão, alertas,
 * tema e ajuda.
 */
export default function TopNav({ active, onChange, theme, onToggleTheme, userId = null, onOpenMenu }: Props) {
  const online = useOnlineStatus();
  const [alerts, setAlerts] = useState<WatchAlert[]>([]);
  const [alertsOpen, setAlertsOpen] = useState(false);
  useEffect(() => {
    void listUnreadAlerts(userId).then(setAlerts);
    // Recarrega a cada troca de tela — jeito barato de refletir um alerta
    // novo sem polling nem canal de evento entre telas.
  }, [userId, active]);

  async function handleOpenAlert(alert: WatchAlert) {
    if (!userId) return;
    setAlerts((prev) => prev.filter((a) => a.id !== alert.id));
    await markAlertRead(userId, alert.id);
  }

  return (
    <header className={styles.topbar}>
      <button type="button" className={styles.menuButton} onClick={onOpenMenu} aria-label="Abrir menu">
        <Menu size={20} />
      </button>

      <div className={styles.rightCluster}>
        <span
          className={styles.statusRow}
          title={
            online
              ? "Conectado à internet — buscas e salvamento funcionando"
              : "Sem conexão — buscas e salvamento ficam indisponíveis até voltar"
          }
        >
          <span className={online ? styles.statusDot : styles.statusDotOffline} />
          {online ? "online" : "offline"}
        </span>

        {userId && (
          <span className={styles.alertWrap}>
            <button
              type="button"
              className={alerts.length > 0 ? styles.iconButtonActive : styles.iconButton}
              onClick={() => setAlertsOpen((v) => !v)}
              aria-label="Alertas de monitoramento"
              aria-expanded={alertsOpen}
              title={alerts.length > 0 ? `${alerts.length} alerta(s) não lido(s)` : "Nenhum alerta novo"}
            >
              <Bell size={17} strokeWidth={2} />
              {alerts.length > 0 && <span className={styles.alertDot}>{alerts.length}</span>}
            </button>
            {alertsOpen && (
              <>
                <div className={styles.alertBackdrop} onClick={() => setAlertsOpen(false)} />
                <div className={styles.alertPanel}>
                  {alerts.length === 0 ? (
                    <p className={styles.alertEmpty}>Nenhum alerta novo — produtos monitorados sem mudança.</p>
                  ) : (
                    alerts.map((alert) => (
                      <button
                        key={alert.id}
                        type="button"
                        className={styles.alertItem}
                        onClick={() => void handleOpenAlert(alert)}
                      >
                        <span className={styles.alertItemKind}>{ALERT_KIND_LABEL[alert.kind]}</span>
                        <span className={styles.alertItemName}>{alert.name}</span>
                        {alert.oldPrice != null && alert.newPrice != null && (
                          <span className={styles.alertItemPrice}>
                            R$ {alert.oldPrice.toFixed(2)} → R$ {alert.newPrice.toFixed(2)}
                          </span>
                        )}
                      </button>
                    ))
                  )}
                </div>
              </>
            )}
          </span>
        )}

        <button
          type="button"
          className={styles.iconButton}
          onClick={onToggleTheme}
          aria-label={theme === "dark" ? "Mudar pro modo claro" : "Mudar pro modo escuro"}
          title={theme === "dark" ? "Modo claro" : "Modo escuro"}
        >
          {theme === "dark" ? <Sun size={17} strokeWidth={2} /> : <Moon size={17} strokeWidth={2} />}
        </button>

        <button
          type="button"
          className={active === "faq" ? styles.iconButtonActive : styles.iconButton}
          onClick={() => onChange("faq")}
          aria-label="Central de dúvidas"
          title="Central de dúvidas"
        >
          <HelpCircle size={17} strokeWidth={2} />
        </button>
      </div>
    </header>
  );
}
