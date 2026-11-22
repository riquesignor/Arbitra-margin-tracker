import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, LayoutGrid, Plus } from "lucide-react";
import type { MarketplaceId, Recommendation, Screen } from "../types";
import type { CatalogUploadRecord } from "../lib/catalogHistory";
import { listSharedCatalogsForPlan, type SharedCatalog } from "../lib/sharedCatalogs";
import { getUserApiKeys } from "../lib/userSecrets";
import { getTodayUsage } from "../lib/usageQuota";
import { median } from "../lib/marginCalculator";
import { accountName, marginTone, pct } from "../lib/format";
import { getEffectivePlan, getPlan } from "../config/plans";
import { BILLING_ENABLED } from "../config/billing";
import {
  MARKETPLACE_NAME,
  bestOfferPerSku,
  joinPt,
  shortDate,
  signedPct,
  summarizeCatalog,
  type CatalogSummary,
} from "../lib/catalogSummary";
import { HOME_MODULE_IDS, type HomeModuleId, type UserPreferences } from "../lib/userPreferences";
import type { UserProfile } from "../lib/userProfile";
import HomeCalendar from "./HomeCalendar";
import RingChart from "./RingChart";
import RollingNumber from "./RollingNumber";
import styles from "./Home.module.css";

interface Props {
  userId: string | null;
  userEmail?: string | null;
  profile: UserProfile | null;
  /** Histórico completo (já carregado em App.tsx pro seletor de Precificação/Resultados) — Home só lê, não refaz a consulta. */
  history: CatalogUploadRecord[];
  onNavigate: (screen: Screen) => void;
  /** Abre um registro do histórico direto na tela de Resultados (ver handleOpenHistoryRecord em App.tsx). */
  onOpenRecord: (id: string) => void;
  /** "Rodar" num catálogo da biblioteca (ver handleUseSharedCatalog em App.tsx). */
  onUseSharedCatalog: (catalog: SharedCatalog) => void;
  /** Margem-alvo das regras de Precificação — posição da linha "meta" na régua e régua das cores. */
  targetMarginPct: number;
  /** Abre Configurações direto na seção de planos/pagamento. */
  onOpenPlans: () => void;
  /** Ordem e visibilidade dos cards ("Personalizar página"). */
  preferences: UserPreferences;
  onUpdatePreferences: (partial: Partial<UserPreferences>) => void;
}

const MODULE_TITLE: Record<HomeModuleId, string> = {
  status: "Produtos por status",
  quota: "Buscas de hoje",
  marketplaces: "Preço encontrado por marketplace",
  ruler: "Margem dos catálogos rodados",
  catalogs: "Catálogos rodados",
  library: "Prontos para rodar",
};

/** Escala fixa da régua (fração): −100% a +120%. Valor fora disso encosta na borda, com o número real no rótulo. */
const RULER_MIN = -1;
const RULER_MAX = 1.2;
/** Quantos catálogos recentes entram na régua e na tabela — além disso a régua vira um borrão de rótulos sobrepostos. */
const RECENT_LIMIT = 6;
/** Largura de cada rótulo de catálogo embaixo da régua (mesmo valor do CSS). */
const LABEL_WIDTH_PX = 128;
const LABEL_LANES = 2;

const TONE_CLASS = { good: styles.toneGood, warn: styles.toneWarn, bad: styles.toneBad } as const;

const MARKETPLACE_IN: Record<MarketplaceId, string> = {
  mercadolivre: "no Mercado Livre",
  amazon: "na Amazon",
  shopee: "na Shopee",
  geral: "em lojas gerais",
};

type StatusKey = Recommendation | "sem_preco";
const STATUS_ORDER: { key: StatusKey; label: string; className: string }[] = [
  { key: "recomendado", label: "Recomendado", className: styles.ringGood },
  { key: "revisar", label: "Revisar", className: styles.ringWarn },
  { key: "evitar", label: "Evitar", className: styles.ringBad },
  { key: "sem_custo", label: "Sem preço de custo", className: styles.ringMuted },
  { key: "sem_preco", label: "Preço não encontrado", className: styles.ringEmpty },
];

function rulerPos(fraction: number): number {
  const clamped = Math.min(Math.max(fraction, RULER_MIN), RULER_MAX);
  return ((clamped - RULER_MIN) / (RULER_MAX - RULER_MIN)) * 100;
}

/** Frase do "fecha acima da meta" — conta catálogos, não produtos. */
function metaSentence(withMargin: CatalogSummary[], target: number): string {
  if (withMargin.length === 0) return "";
  const above = withMargin.filter((c) => (c.margin ?? -Infinity) >= target);
  const meta = pct(target, 0);
  if (above.length === 0) return `Nenhum fecha acima da meta de ${meta}.`;
  if (above.length === withMargin.length) {
    return withMargin.length === 1 ? `Fecha acima da meta de ${meta}.` : `Todos fecham acima da meta de ${meta}.`;
  }
  if (above.length === 1) return `Só o ${above[0].shortName} fecha acima da meta.`;
  return `${above.length} de ${withMargin.length} fecham acima da meta.`;
}

/** Posição horizontal de um rótulo centrado num ponto, sem vazar pelas bordas da régua. */
function edgeAlign(pos: number): "start" | "center" | "end" {
  if (pos < 8) return "start";
  if (pos > 92) return "end";
  return "center";
}

/** Largura de um elemento que pode aparecer e sumir (card escondido, régua sem dados) — por isso callback ref. */
function useElementWidth<T extends HTMLElement>() {
  const [width, setWidth] = useState(0);
  const observerRef = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: T | null) => {
    observerRef.current?.disconnect();
    if (!el) return;
    setWidth(el.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    observerRef.current = observer;
  }, []);
  return [ref, width] as const;
}

/** Ordem salva, sem ids desconhecidos, com card novo (que o usuário ainda não viu) no fim. */
function resolveOrder(saved: HomeModuleId[] | undefined): HomeModuleId[] {
  const known = (saved ?? []).filter((id) => HOME_MODULE_IDS.includes(id));
  return [...known, ...HOME_MODULE_IDS.filter((id) => !known.includes(id))];
}

function ModuleCard({ id, children, meta }: { id: HomeModuleId; children: ReactNode; meta?: ReactNode }) {
  return (
    <section className={styles.card} aria-labelledby={`home-${id}`}>
      <div className={styles.cardHeader}>
        <h2 id={`home-${id}`} className={styles.cardTitle}>
          {MODULE_TITLE[id]}
        </h2>
        {meta && <span className={styles.cardMeta}>{meta}</span>}
      </div>
      {children}
    </section>
  );
}

export default function Home({
  userId,
  userEmail,
  profile,
  history,
  onNavigate,
  onOpenRecord,
  onUseSharedCatalog,
  targetMarginPct,
  onOpenPlans,
  preferences,
  onUpdatePreferences,
}: Props) {
  const [libraryCatalogs, setLibraryCatalogs] = useState<SharedCatalog[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [hasSerpKey, setHasSerpKey] = useState<boolean | null>(null);
  const [todayUsage, setTodayUsage] = useState<number | null>(null);
  const [customizing, setCustomizing] = useState(false);
  const [rulerRef, rulerWidth] = useElementWidth<HTMLDivElement>();

  useEffect(() => {
    if (!profile) {
      setLibraryCatalogs([]);
      return;
    }
    setLibraryLoading(true);
    void listSharedCatalogsForPlan(profile.plan)
      .then(setLibraryCatalogs)
      .finally(() => setLibraryLoading(false));
  }, [profile]);

  useEffect(() => {
    if (!userId) {
      setHasSerpKey(null);
      setTodayUsage(null);
      return;
    }
    void getUserApiKeys(userId).then((keys) => setHasSerpKey(Boolean(keys.serpApiKey)));
    void getTodayUsage(userId).then(setTodayUsage);
  }, [userId]);

  const plan = getPlan(profile?.plan);
  const dailyLimit = getEffectivePlan(profile?.plan).dailySearchLimit;
  const recent = useMemo(() => history.slice(0, RECENT_LIMIT).map(summarizeCatalog), [history]);
  const withMargin = useMemo(() => recent.filter((c) => c.margin != null), [recent]);
  const allMargins = withMargin.flatMap((c) => c.margins);
  const overallMedian = allMargins.length > 0 ? median(allMargins) : null;
  const totalProducts = recent.reduce((s, c) => s + c.productCount, 0);
  const totalPriced = recent.reduce((s, c) => s + c.pricedCount, 0);
  const marketplacesUsed = [...new Set(recent.flatMap((c) => c.marketplaces))];
  const truncated = history.length > recent.length;
  const isNewUser = history.length === 0;

  const latest = history[0] ?? null;
  const latestSummary = recent[0] ?? null;

  // Status do último catálogo: melhor oferta por SKU (a mesma que a régua usa) + os que ficaram sem preço.
  const statusSegments = useMemo(() => {
    if (!latest) return [];
    const best = bestOfferPerSku(latest.results);
    const counts: Record<StatusKey, number> = { recomendado: 0, revisar: 0, evitar: 0, sem_custo: 0, sem_preco: 0 };
    for (const r of best) counts[r.recommendation]++;
    counts.sem_preco = Math.max(0, latest.rows.length - best.length);
    return STATUS_ORDER.map((s) => ({ ...s, value: counts[s.key] }));
  }, [latest]);

  // Por marketplace: em quantos produtos do último catálogo cada loja trouxe preço.
  const marketplaceBars = useMemo(() => {
    if (!latest) return [];
    return (latest.marketplaces ?? []).map((m) => {
      const skus = new Set(latest.results.filter((r) => r.marketplace === m).map((r) => r.sku));
      return { marketplace: m, found: skus.size, total: latest.rows.length };
    });
  }, [latest]);

  const zeroPos = rulerPos(0);
  const metaPos = rulerPos(targetMarginPct);
  // Meta colada no zero (ex.: 5%): rótulo "zero" vai pro lado esquerdo da linha pra não encavalar com "meta".
  const zeroLabelLeft = Math.abs(metaPos - zeroPos) < 7;

  // Rótulos dos catálogos em até 2 faixas; o que não couber fica só com o marcador (dado completo na tabela).
  const labelLanes = useMemo(() => {
    const minGapPct = rulerWidth > 0 ? ((LABEL_WIDTH_PX + 8) / rulerWidth) * 100 : 12;
    const lastPos: number[] = [];
    const lanes = new Map<string, number>();
    const sorted = [...withMargin].sort((a, b) => (a.margin ?? 0) - (b.margin ?? 0));
    for (const c of sorted) {
      const pos = rulerPos(c.margin!);
      for (let lane = 0; lane < LABEL_LANES; lane++) {
        if (lastPos[lane] == null || pos - lastPos[lane] >= minGapPct) {
          lanes.set(c.id, lane);
          lastPos[lane] = pos;
          break;
        }
      }
    }
    return lanes;
  }, [withMargin, rulerWidth]);
  const lanesUsed = labelLanes.size === 0 ? 1 : Math.max(...labelLanes.values()) + 1;

  const rulerDescription = [
    `Régua de margem de ${signedPct(RULER_MIN)} a ${signedPct(RULER_MAX)}.`,
    overallMedian != null ? `Mediana geral em ${signedPct(overallMedian)}.` : "",
    `Meta em ${pct(targetMarginPct, 0)}.`,
    ...withMargin.map((c) => `${c.shortName} em ${signedPct(c.margin!)}.`),
  ]
    .filter(Boolean)
    .join(" ");

  const medianPos = overallMedian != null ? rulerPos(overallMedian) : null;
  const libraryProducts = libraryCatalogs.reduce((s, c) => s + c.rows.length, 0);

  const order = resolveOrder(preferences.homeModuleOrder);
  const hidden = new Set(preferences.homeModulesHidden ?? []);

  function moveModule(id: HomeModuleId, delta: -1 | 1) {
    const next = [...order];
    const i = next.indexOf(id);
    const j = i + delta;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    onUpdatePreferences({ homeModuleOrder: next });
  }

  function toggleModule(id: HomeModuleId) {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onUpdatePreferences({ homeModulesHidden: [...next] });
  }

  const emptyCatalogText = (
    <p className={styles.emptyText}>Aparece aqui depois do primeiro catálogo processado na Nova busca.</p>
  );

  const modules: Record<HomeModuleId, ReactNode> = {
    status: (
      <ModuleCard id="status" meta={latestSummary ? latestSummary.shortName : undefined}>
        {latest ? (
          <div className={styles.ringRow}>
            <RingChart
              segments={statusSegments.map((s) => ({ key: s.key, label: s.label, value: s.value, className: s.className }))}
              label={`Status dos ${latest.rows.length} produtos do último catálogo: ${statusSegments
                .filter((s) => s.value > 0)
                .map((s) => `${s.label} ${s.value}`)
                .join(", ")}.`}
            >
              <span className={styles.ringValue}>{latest.rows.length.toLocaleString("pt-BR")}</span>
              <span className={styles.ringLabel}>produtos</span>
            </RingChart>
            <ul className={styles.legendList}>
              {statusSegments.map((s) => (
                <li key={s.key} className={s.value === 0 ? styles.legendRowEmpty : styles.legendRow}>
                  <span className={`${styles.legendSwatch} ${s.className}`} aria-hidden="true" />
                  <span className={styles.legendName}>{s.label}</span>
                  <span className={styles.legendValue}>{s.value.toLocaleString("pt-BR")}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          emptyCatalogText
        )}
      </ModuleCard>
    ),
    quota: (
      <ModuleCard id="quota">
        <div className={styles.ringRow}>
          <RingChart
            segments={[
              {
                key: "used",
                label: "Buscas usadas hoje",
                value: todayUsage ?? 0,
                className: (todayUsage ?? 0) >= dailyLimit * 0.8 ? styles.ringWarn : styles.ringAccent,
              },
            ]}
            total={dailyLimit}
            label={`${todayUsage ?? 0} de ${dailyLimit} buscas usadas hoje.`}
          >
            <span className={styles.ringValue}>
              <RollingNumber value={todayUsage ?? 0} format={(n) => Math.round(n).toLocaleString("pt-BR")} />
            </span>
            <span className={styles.ringLabel}>de {dailyLimit.toLocaleString("pt-BR")}</span>
          </RingChart>
          <div className={styles.quotaText}>
            <p className={styles.quotaLead}>
              {pct(Math.min(1, (todayUsage ?? 0) / Math.max(1, dailyLimit)), 0)} da cota diária usada.
            </p>
            <p className={styles.quotaHint}>
              Cada produto buscado em cada marketplace conta 1. A cota volta à meia-noite.
            </p>
          </div>
        </div>
      </ModuleCard>
    ),
    marketplaces: (
      <ModuleCard id="marketplaces" meta={latestSummary ? latestSummary.shortName : undefined}>
        {marketplaceBars.length > 0 ? (
          <ul className={styles.barList}>
            {marketplaceBars.map((b) => (
              <li key={b.marketplace} className={styles.barRow} title={`${b.found} de ${b.total} produtos com preço`}>
                <span className={styles.barName}>{MARKETPLACE_NAME[b.marketplace]}</span>
                <span className={styles.barTrack}>
                  <span
                    className={styles.barFill}
                    style={{ width: `${b.total > 0 ? Math.max(2, (b.found / b.total) * 100) : 0}%` }}
                  />
                </span>
                <span className={styles.barValue}>
                  {b.found.toLocaleString("pt-BR")} de {b.total.toLocaleString("pt-BR")}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          emptyCatalogText
        )}
      </ModuleCard>
    ),
    ruler: (
      <ModuleCard id="ruler">
        <p className={styles.lead}>
          Cada catálogo entra na régua pela margem mediana dos produtos em que o preço foi encontrado.
        </p>
        {recent.length === 0 ? (
          emptyCatalogText
        ) : (
          <>
            <figure className={styles.figure} role="img" aria-label={rulerDescription}>
              <div ref={rulerRef} className={styles.ruler} aria-hidden="true">
                <div className={styles.rulerTop}>
                  {medianPos != null && (
                    <>
                      <div
                        className={`${styles.median} ${styles[`align_${edgeAlign(medianPos)}`]}`}
                        style={{ left: `${medianPos}%` }}
                        title={`Mediana da margem de ${allMargins.length} produto(s) dos ${withMargin.length} catálogo(s) acima.`}
                      >
                        <span className={styles.medianLabel}>mediana geral</span>
                        <span className={styles.medianValue}>{signedPct(overallMedian!)}</span>
                      </div>
                      <div className={styles.medianTick} style={{ left: `${medianPos}%` }} />
                    </>
                  )}
                  <div
                    className={`${styles.refLabel} ${zeroLabelLeft ? styles.refLabelLeft : ""}`}
                    style={{ left: `${zeroPos}%` }}
                  >
                    zero
                  </div>
                  <div className={styles.refLabel} style={{ left: `${metaPos}%` }}>
                    meta {pct(targetMarginPct, 0)}
                  </div>
                </div>

                <div className={styles.bar}>
                  <div className={styles.zoneBad} style={{ width: `${zeroPos}%` }} />
                  <div className={styles.zoneGood} style={{ left: `${zeroPos}%` }} />
                  <div className={styles.baseline} />
                  <div className={styles.zeroLine} style={{ left: `${zeroPos}%` }} />
                  <div className={styles.metaLine} style={{ left: `${metaPos}%` }} />
                  {withMargin.map((c) => (
                    <div
                      key={c.id}
                      className={`${styles.marker} ${TONE_CLASS[marginTone(c.margin!, targetMarginPct)]}`}
                      style={{ left: `${rulerPos(c.margin!)}%` }}
                      title={`${c.fileName}, ${shortDate(c.uploadedAt)}: ${signedPct(c.margin!)}`}
                    />
                  ))}
                </div>

                <div className={styles.labels} style={{ height: `${lanesUsed * 42}px` }}>
                  {withMargin.map((c) => {
                    const lane = labelLanes.get(c.id);
                    if (lane == null) return null;
                    const pos = rulerPos(c.margin!);
                    return (
                      <div
                        key={c.id}
                        className={`${styles.catLabel} ${styles[`align_${edgeAlign(pos)}`]}`}
                        style={{ left: `${pos}%`, top: `${lane * 42}px` }}
                      >
                        <span className={styles.catName}>{c.shortName}</span>
                        <span className={`${styles.catValue} ${TONE_CLASS[marginTone(c.margin!, targetMarginPct)]}`}>
                          {signedPct(c.margin!)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </figure>
            <p className={styles.summary}>
              {totalProducts.toLocaleString("pt-BR")} produtos{" "}
              {recent.length === 1 ? "no catálogo" : `nos ${recent.length} catálogos`}
              {truncated ? " mais recentes" : ""}, {totalPriced.toLocaleString("pt-BR")} com preço encontrado
              {marketplacesUsed.length > 0 ? ` ${joinPt(marketplacesUsed.map((m) => MARKETPLACE_IN[m]))}` : ""}.{" "}
              {withMargin.length === 0
                ? "Nenhum deles tem preço de custo, então não há margem pra posicionar."
                : metaSentence(withMargin, targetMarginPct)}{" "}
              <a className={styles.mutedLink} href="#faq/como-calcula-margem">
                Como a margem é calculada
              </a>
            </p>
          </>
        )}
      </ModuleCard>
    ),
    catalogs: (
      <ModuleCard
        id="catalogs"
        meta={recent.length > 0 ? `${recent.length}${truncated ? ` de ${history.length}` : ""}` : undefined}
      >
        {recent.length === 0 ? (
          <p className={styles.emptyText}>Nenhum ainda. O resultado de cada Nova busca fica guardado aqui.</p>
        ) : (
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <caption className={styles.caption}>
                {recent.length} {recent.length === 1 ? "catálogo" : "catálogos"}
                {truncated ? ` mais recentes de ${history.length}` : ""}, {totalProducts.toLocaleString("pt-BR")} produtos
              </caption>
              <thead>
                <tr>
                  <th scope="col">Catálogo</th>
                  <th scope="col" className={styles.num}>Produtos</th>
                  <th scope="col" className={styles.num}>Com preço</th>
                  <th scope="col" className={styles.colMarkets}>Marketplaces</th>
                  <th scope="col" className={styles.num}>Margem</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <button
                        type="button"
                        className={styles.catalogLink}
                        onClick={() => onOpenRecord(c.id)}
                        title={`Abrir ${c.fileName} em Resultados`}
                      >
                        {c.fileName}
                      </button>
                      <span className={styles.rowDate}>{shortDate(c.uploadedAt)}</span>
                    </td>
                    <td className={styles.num}>{c.productCount.toLocaleString("pt-BR")}</td>
                    <td className={styles.num}>{c.pricedCount.toLocaleString("pt-BR")}</td>
                    <td className={styles.colMarkets}>{c.marketplaces.map((m) => MARKETPLACE_NAME[m]).join(", ")}</td>
                    <td
                      className={`${styles.num} ${styles.marginCell} ${
                        c.margin != null ? TONE_CLASS[marginTone(c.margin, targetMarginPct)] : ""
                      }`}
                      title={c.margin == null ? "Catálogo sem preço de custo — margem não calculada" : undefined}
                    >
                      {c.margin != null ? signedPct(c.margin) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className={styles.footnote}>
          Reabrir um catálogo salvo não consome busca.
          {truncated && (
            <>
              {" "}
              <button type="button" className={styles.inlineLink} onClick={() => onNavigate("dashboard")}>
                Ver todos ({history.length})
              </button>
            </>
          )}
        </p>
      </ModuleCard>
    ),
    library: (
      <ModuleCard
        id="library"
        meta={libraryCatalogs.length > 0 ? `${libraryProducts.toLocaleString("pt-BR")} produtos` : undefined}
      >
        {libraryLoading ? (
          <p className={styles.caption}>Carregando biblioteca…</p>
        ) : libraryCatalogs.length === 0 ? (
          <div className={styles.listEmpty}>
            <p className={styles.emptyText}>
              {BILLING_ENABLED ? `Nenhum catálogo liberado pro plano ${plan.name} ainda.` : "Nenhum catálogo na biblioteca ainda."}{" "}
              A Nova busca funciona com qualquer catálogo seu.
            </p>
            <div className={styles.inlineActions}>
              <button type="button" className={styles.inlineLink} onClick={() => onNavigate("dashboard")}>
                Subir meu catálogo
              </button>
              {BILLING_ENABLED && (
                <button type="button" className={styles.inlineLink} onClick={onOpenPlans}>
                  Ver planos
                </button>
              )}
            </div>
          </div>
        ) : (
          <ul className={styles.readyList}>
            {libraryCatalogs.map((c) => (
              <li key={c.id} className={styles.readyRow}>
                <span className={styles.readyName} title={c.fileName}>
                  {c.fileName}
                </span>
                <span className={styles.readyMeta}>{c.rows.length} produtos</span>
                <button
                  type="button"
                  className={styles.runButton}
                  onClick={() => onUseSharedCatalog(c)}
                  aria-label={`Rodar ${c.fileName}`}
                >
                  Rodar
                </button>
              </li>
            ))}
          </ul>
        )}
      </ModuleCard>
    ),
  };

  return (
    <div className={styles.container}>
      <header className={styles.pageHeader}>
        <h1 className={styles.greeting}>Olá, {accountName(userEmail)}</h1>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={customizing ? styles.ghostButtonActive : styles.ghostButton}
            onClick={() => setCustomizing((v) => !v)}
            aria-expanded={customizing}
            aria-controls="home-customize"
          >
            <LayoutGrid size={16} aria-hidden="true" /> Personalizar página
          </button>
          <button type="button" className={styles.primaryButton} onClick={() => onNavigate("dashboard")}>
            <Plus size={15} strokeWidth={2.5} aria-hidden="true" /> Nova busca
          </button>
        </div>
      </header>

      {customizing && (
        <section id="home-customize" className={styles.customize} aria-label="Personalizar página">
          <p className={styles.customizeLead}>Escolha quais cards aparecem e em que ordem.</p>
          <ul className={styles.customizeList}>
            {order.map((id, i) => (
              <li key={id} className={styles.customizeRow}>
                <label className={styles.customizeCheck}>
                  <input type="checkbox" checked={!hidden.has(id)} onChange={() => toggleModule(id)} />
                  {MODULE_TITLE[id]}
                </label>
                <span className={styles.customizeMove}>
                  <button
                    type="button"
                    className={styles.moveButton}
                    onClick={() => moveModule(id, -1)}
                    disabled={i === 0}
                    aria-label={`Subir ${MODULE_TITLE[id]}`}
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    className={styles.moveButton}
                    onClick={() => moveModule(id, 1)}
                    disabled={i === order.length - 1}
                    aria-label={`Descer ${MODULE_TITLE[id]}`}
                  >
                    <ArrowDown size={14} />
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <button type="button" className={styles.inlineLink} onClick={() => setCustomizing(false)}>
            Pronto
          </button>
        </section>
      )}

      <div className={styles.topRow}>
        <div className={styles.card}>
          <HomeCalendar userId={userId} history={history} onOpenRecord={onOpenRecord} />
        </div>

        {isNewUser ? (
          <section className={`${styles.card} ${styles.startCard}`} aria-labelledby="home-start">
            <h2 id="home-start" className={styles.startTitle}>
              Começar com o Arbitra
            </h2>
            <ol className={styles.startSteps}>
              <li className={styles.startStep}>
                <span className={styles.startNumber} aria-hidden="true">1</span>
                <span className={styles.startBody}>
                  <span className={styles.startStepTitle}>Envie seu primeiro catálogo</span>
                  <span className={styles.startStepText}>
                    Planilha, CSV ou PDF do fornecedor com nome do produto e preço de custo.
                  </span>
                  <button type="button" className={styles.startLink} onClick={() => onNavigate("dashboard")}>
                    Abrir Nova busca
                  </button>
                </span>
              </li>
              <li className={styles.startStep}>
                <span className={styles.startNumber} aria-hidden="true">2</span>
                <span className={styles.startBody}>
                  <span className={styles.startStepTitle}>Veja seu primeiro resultado</span>
                  <span className={styles.startStepText}>
                    Quando a busca termina, Resultados mostra a margem de cada produto e o que vale revender.
                  </span>
                </span>
              </li>
            </ol>
            {hasSerpKey === false && (
              <p className={styles.startHint}>
                Antes da primeira busca, cadastre uma chave de busca em{" "}
                <button type="button" className={styles.inlineLink} onClick={() => onNavigate("account")}>
                  Conta
                </button>
                .
              </p>
            )}
          </section>
        ) : (
          <section className={`${styles.card} ${styles.continueCard}`} aria-labelledby="home-continue">
            <h2 id="home-continue" className={styles.cardTitle}>
              Continuar de onde parou
            </h2>
            {latestSummary && (
              <div className={styles.continueBody}>
                <span className={styles.continueName}>{latestSummary.fileName}</span>
                <span className={styles.continueMeta}>
                  {shortDate(latestSummary.uploadedAt)}, {latestSummary.pricedCount.toLocaleString("pt-BR")} de{" "}
                  {latestSummary.productCount.toLocaleString("pt-BR")} produtos com preço
                  {latestSummary.margin != null ? `, margem mediana ${signedPct(latestSummary.margin)}` : ""}
                </span>
                <div className={styles.continueActions}>
                  <button type="button" className={styles.primaryButton} onClick={() => onOpenRecord(latestSummary.id)}>
                    Ver resultado
                  </button>
                  <button type="button" className={styles.ghostButton} onClick={() => onNavigate("pricing")}>
                    Ajustar precificação
                  </button>
                </div>
              </div>
            )}
            {hasSerpKey !== null && (
              <p className={styles.keyText}>
                {hasSerpKey
                  ? "Chave SerpApi ativa: as buscas usam a cota da sua conta. "
                  : "Chave SerpApi não configurada: sem ela, a busca de preço fica limitada. "}
                <button type="button" className={styles.inlineLink} onClick={() => onNavigate("account")}>
                  {hasSerpKey ? "Gerenciar chaves" : "Configurar chave"}
                </button>
              </p>
            )}
          </section>
        )}
      </div>

      <div className={styles.moduleGrid}>
        {order.filter((id) => !hidden.has(id)).map((id) => (
          <div key={id} className={styles[`slot_${id}`]}>
            {modules[id]}
          </div>
        ))}
      </div>
    </div>
  );
}
