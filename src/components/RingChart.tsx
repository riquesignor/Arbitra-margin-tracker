import type { ReactNode } from "react";
import styles from "./RingChart.module.css";

export interface RingSegment {
  key: string;
  label: string;
  value: number;
  /** Classe que define a cor (stroke) do segmento. */
  className: string;
}

interface Props {
  segments: RingSegment[];
  /** Total do anel. Omitido = soma dos segmentos (rosca). Maior que a soma = anel de progresso, o resto fica como trilho. */
  total?: number;
  size?: number;
  thickness?: number;
  /** Texto pro leitor de tela — o gráfico em si é aria-hidden; a legenda/tabela ao lado carrega os números. */
  label: string;
  children?: ReactNode;
}

/** Espaço entre segmentos, em px de arco — o "2px de superfície" entre fatias. */
const GAP = 2;

/**
 * Rosca/anel em SVG puro. Cada segmento é um círculo com dasharray, a
 * partir do topo, sentido horário. O número principal vai no centro via
 * `children`; os valores exatos ficam na legenda de quem usa.
 */
export default function RingChart({ segments, total, size = 148, thickness = 16, label, children }: Props) {
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const sum = segments.reduce((s, seg) => s + Math.max(0, seg.value), 0);
  const whole = Math.max(total ?? sum, sum, 1);
  const visible = segments.filter((seg) => seg.value > 0);
  const gap = visible.length > 1 || (total != null && sum < whole) ? GAP : 0;

  let offset = 0;
  const arcs = visible.map((seg) => {
    const length = (seg.value / whole) * c;
    const arc = { seg, dash: Math.max(0.01, length - gap), offset };
    offset += length;
    return arc;
  });

  return (
    <div className={styles.ring} style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className={styles.track} cx={size / 2} cy={size / 2} r={r} strokeWidth={thickness} />
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          {arcs.map(({ seg, dash, offset: start }) => (
            <circle
              key={seg.key}
              className={`${styles.segment} ${seg.className}`}
              cx={size / 2}
              cy={size / 2}
              r={r}
              strokeWidth={thickness}
              strokeDasharray={`${dash} ${c - dash}`}
              strokeDashoffset={-start}
            >
              <title>{`${seg.label}: ${seg.value.toLocaleString("pt-BR")}`}</title>
            </circle>
          ))}
        </g>
      </svg>
      {children && <div className={styles.center}>{children}</div>}
    </div>
  );
}
