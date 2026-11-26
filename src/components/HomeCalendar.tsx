import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { CatalogUploadRecord } from "../lib/catalogHistory";
import { listAlertsSince, type WatchAlert } from "../lib/watchlist";
import styles from "./HomeCalendar.module.css";

const WEEKDAYS = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];

interface Props {
  userId: string | null;
  history: CatalogUploadRecord[];
  /** Clique num dia com catálogo: abre o mais recente daquele dia em Resultados. */
  onOpenRecord: (id: string) => void;
}

function dayKey(ts: number | Date): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * Calendário do mês no Início: marca os dias em que um catálogo foi
 * processado (ponto cheio) e em que chegou alerta de preço (anel). Forma
 * diferente pra cada marca, pra não depender só de cor.
 */
export default function HomeCalendar({ userId, history, onOpenRecord }: Props) {
  const today = new Date();
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [alerts, setAlerts] = useState<WatchAlert[]>([]);

  useEffect(() => {
    void listAlertsSince(userId, month.getTime()).then(setAlerts);
  }, [userId, month]);

  const catalogsByDay = useMemo(() => {
    const map = new Map<string, CatalogUploadRecord[]>();
    for (const record of history) {
      const key = dayKey(record.uploadedAt);
      map.set(key, [...(map.get(key) ?? []), record]);
    }
    return map;
  }, [history]);

  const alertsByDay = useMemo(() => {
    const map = new Map<string, number>();
    for (const alert of alerts) {
      const key = dayKey(alert.createdAt);
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [alerts]);

  // Grade de 6 semanas começando na segunda-feira, com dias do mês vizinho apagados.
  const days = useMemo(() => {
    const firstWeekday = (month.getDay() + 6) % 7;
    const start = new Date(month.getFullYear(), month.getMonth(), 1 - firstWeekday);
    return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  }, [month]);

  // "novembro de 2026" → "Novembro de 2026" (text-transform: capitalize subiria o "De" também).
  const rawMonth = month.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  const monthLabel = rawMonth.charAt(0).toUpperCase() + rawMonth.slice(1);
  const todayKey = dayKey(today);

  function shift(delta: number) {
    setMonth((m) => new Date(m.getFullYear(), m.getMonth() + delta, 1));
  }

  return (
    <section className={styles.calendar} aria-label="Calendário de atividade">
      <div className={styles.header}>
        <button type="button" className={styles.navButton} onClick={() => shift(-1)} aria-label="Mês anterior">
          <ChevronLeft size={18} />
        </button>
        <h2 className={styles.month}>{monthLabel}</h2>
        <button type="button" className={styles.navButton} onClick={() => shift(1)} aria-label="Próximo mês">
          <ChevronRight size={18} />
        </button>
      </div>

      <div className={styles.grid} role="grid">
        {WEEKDAYS.map((d) => (
          <span key={d} className={styles.weekday} role="columnheader">
            {d}
          </span>
        ))}
        {days.map((date) => {
          const key = dayKey(date);
          const catalogs = catalogsByDay.get(key) ?? [];
          const alertCount = alertsByDay.get(key) ?? 0;
          const outside = date.getMonth() !== month.getMonth();
          const isToday = key === todayKey;
          const parts = [
            catalogs.length > 0 ? plural(catalogs.length, "catálogo processado", "catálogos processados") : "",
            alertCount > 0 ? plural(alertCount, "alerta de preço", "alertas de preço") : "",
          ].filter(Boolean);
          const dateLabel = date.toLocaleDateString("pt-BR", { day: "numeric", month: "long" });
          const className = [styles.day, outside ? styles.outside : "", isToday ? styles.today : ""].join(" ");
          const content = (
            <>
              <span className={styles.dayNumber}>{date.getDate()}</span>
              <span className={styles.marks} aria-hidden="true">
                {catalogs.length > 0 && <span className={styles.markCatalog} />}
                {alertCount > 0 && <span className={styles.markAlert} />}
              </span>
            </>
          );
          const title = parts.length > 0 ? `${dateLabel}: ${parts.join(", ")}` : dateLabel;
          return catalogs.length > 0 ? (
            <button
              key={key}
              type="button"
              className={`${className} ${styles.dayActive}`}
              onClick={() => onOpenRecord(catalogs[0].id)}
              title={`${title} — abrir em Resultados`}
              aria-label={`${title}. Abrir o catálogo em Resultados`}
            >
              {content}
            </button>
          ) : (
            <span key={key} className={className} title={title} aria-label={title} role="gridcell">
              {content}
            </span>
          );
        })}
      </div>

      <div className={styles.legend}>
        <span className={styles.legendItem}>
          <span className={styles.markCatalog} aria-hidden="true" /> catálogo processado
        </span>
        <span className={styles.legendItem}>
          <span className={styles.markAlert} aria-hidden="true" /> alerta de preço
        </span>
      </div>
    </section>
  );
}
