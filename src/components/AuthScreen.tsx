import { useState, type FormEvent } from "react";
import { Calculator, Eye, EyeOff, Library, Search } from "lucide-react";
import { sendPasswordReset, signIn, signInWithGoogle, signUp } from "../lib/auth";
import styles from "./AuthScreen.module.css";

/** Marca no navegador que já houve login aqui — a próxima visita abre em "Entrar", não em "Criar conta". */
export const RETURNING_USER_KEY = "arbitra:hasAccount";

function isReturningUser(): boolean {
  try {
    return localStorage.getItem(RETURNING_USER_KEY) === "1";
  } catch {
    return false;
  }
}

const BENEFITS = [
  {
    icon: Search,
    title: "Busca de preço real",
    text: "compara seu catálogo com Mercado Livre e Amazon usando a sua própria chave de busca",
  },
  {
    icon: Calculator,
    title: "Margem calculada",
    text: "suas regras de custo, frete e taxa aplicadas em cada produto do catálogo",
  },
  {
    icon: Library,
    title: "Histórico e biblioteca",
    text: "catálogos já processados voltam sem gastar busca, e o plano libera catálogos prontos",
  },
];

/** Logo oficial do Google (4 cores), padrão pra botão "Continuar com Google". */
function GoogleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84c-.21 1.13-.84 2.09-1.8 2.73v2.27h2.92c1.7-1.57 2.68-3.88 2.68-6.64z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.27c-.81.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.34C2.44 15.98 5.48 18 9 18z"
      />
      <path
        fill="#FBBC05"
        d="M3.97 10.71c-.18-.54-.28-1.11-.28-1.71s.1-1.17.28-1.71V4.95H.96A8.997 8.997 0 000 9c0 1.45.35 2.83.96 4.05l3.01-2.34z"
      />
      <path
        fill="#EA4335"
        d="M9 3.58c1.32 0 2.51.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0 5.48 0 2.44 2.02.96 4.95l3.01 2.34C4.68 5.16 6.66 3.58 9 3.58z"
      />
    </svg>
  );
}

/** Firebase devolve só o código ("auth/invalid-credential") — traduz o que o usuário consegue resolver. `null` = não mostrar nada (ex.: fechou o popup). */
function authErrorMessage(err: unknown): string | null {
  const code = (err as { code?: string } | null)?.code ?? "";
  switch (code) {
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return null;
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Email ou senha incorretos.";
    case "auth/email-already-in-use":
      return "Já existe uma conta com esse email. Use \"Entrar\".";
    case "auth/weak-password":
      return "A senha precisa de pelo menos 6 caracteres.";
    case "auth/invalid-email":
    case "auth/missing-email":
      return "Confira o email digitado.";
    case "auth/too-many-requests":
      return "Muitas tentativas seguidas. Espere alguns minutos e tente de novo.";
    case "auth/network-request-failed":
      return "Sem conexão com a internet. Confira a rede e tente de novo.";
    case "auth/popup-blocked":
      return "O navegador bloqueou a janela do Google. Permita pop-ups pra este site e tente de novo.";
    default:
      console.warn("Falha de autenticação:", err);
      return "Não foi possível entrar agora. Tente de novo em instantes.";
  }
}

/** Linha de conexão do painel: catálogo do fornecedor → marketplaces → margem. */
function FlowIllustration() {
  return (
    <svg className={styles.flow} viewBox="0 0 600 720" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <path
        className={styles.flowLine}
        d="M-10 610 H70 a24 24 0 0 0 24 -24 V420 a24 24 0 0 1 24 -24 H190"
      />
      <path
        className={styles.flowLine}
        d="M410 300 H470 a24 24 0 0 0 24 -24 V120 a24 24 0 0 1 24 -24 H610"
      />
      <path className={styles.flowNode} d="M94 470 l10 14 l-10 14 l-10 -14 Z" />
      <path className={styles.flowNode} d="M494 176 l10 14 l-10 14 l-10 -14 Z" />
    </svg>
  );
}

interface Props {
  onOpenFaq: () => void;
}

export default function AuthScreen({ onOpenFaq }: Props) {
  const [mode, setMode] = useState<"signIn" | "signUp">(() => (isReturningUser() ? "signIn" : "signUp"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isSignUp = mode === "signUp";

  async function run(action: () => Promise<void>) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await action();
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void run(() => (isSignUp ? signUp(email, password) : signIn(email, password)));
  }

  function handleForgotPassword() {
    if (!email.trim()) {
      setNotice(null);
      setError("Digite seu email acima e clique de novo pra receber o link.");
      return;
    }
    void run(async () => {
      await sendPasswordReset(email.trim());
      setNotice(`Se houver uma conta com ${email.trim()}, o link pra criar uma senha nova chega em instantes.`);
    });
  }

  function switchMode() {
    setMode(isSignUp ? "signIn" : "signUp");
    setError(null);
    setNotice(null);
  }

  return (
    <div className={styles.screen}>
      <aside className={styles.panel}>
        <FlowIllustration />
        <div className={styles.panelCard}>
          <p className={styles.panelCardTitle}>Do catálogo do fornecedor até a margem real de cada produto.</p>
          <ul className={styles.benefits}>
            {BENEFITS.map((b) => (
              <li key={b.title} className={styles.benefit}>
                <span className={styles.benefitIcon}>
                  <b.icon size={15} />
                </span>
                <span>
                  <span className={styles.benefitTitle}>{b.title}</span>
                  <span className={styles.benefitText}>{b.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <main className={styles.formSide}>
        <div className={styles.formColumn}>
          <span className={styles.logo}>Arbitra</span>
          <h1 className={styles.title}>{isSignUp ? "Crie sua conta" : "Entre na sua conta"}</h1>
          <p className={styles.subtitle}>
            {isSignUp
              ? "Comece no plano gratuito. Só precisa de um email."
              : "Suas regras de margem e o histórico de catálogos estão salvos."}
          </p>

          <button
            type="button"
            className={styles.googleButton}
            onClick={() => void run(signInWithGoogle)}
            disabled={busy}
          >
            <GoogleIcon />
            Continuar com Google
          </button>

          <div className={styles.divider}>
            <span>ou</span>
          </div>

          <form className={styles.form} onSubmit={handleSubmit}>
            <label className={styles.field}>
              <span className={styles.label}>Email</span>
              <input
                className={styles.input}
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>

            <label className={styles.field}>
              <span className={styles.label}>{isSignUp ? "Crie uma senha" : "Senha"}</span>
              <span className={styles.passwordWrap}>
                <input
                  className={styles.input}
                  type={showPassword ? "text" : "password"}
                  autoComplete={isSignUp ? "new-password" : "current-password"}
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className={styles.eyeButton}
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </span>
            </label>

            {!isSignUp && (
              <button type="button" className={styles.forgot} onClick={handleForgotPassword} disabled={busy}>
                Esqueci minha senha
              </button>
            )}

            <button type="submit" className={styles.primaryButton} disabled={busy}>
              {busy ? "Aguarde…" : isSignUp ? "Criar conta" : "Entrar"}
            </button>

            <div aria-live="polite">
              {error && <p className={styles.error}>{error}</p>}
              {notice && <p className={styles.notice}>{notice}</p>}
            </div>
          </form>

          <p className={styles.switchRow}>
            {isSignUp ? "Já tem conta?" : "Ainda não tem conta?"}{" "}
            <button type="button" className={styles.linkButton} onClick={switchMode}>
              {isSignUp ? "Entrar" : "Criar conta"}
            </button>
          </p>

          <p className={styles.help}>
            <button type="button" className={styles.linkButton} onClick={onOpenFaq}>
              Dúvidas sobre o Arbitra
            </button>
          </p>
        </div>
      </main>
    </div>
  );
}
