import { useEffect, useState } from "react";

type ApiState = "checking" | "online" | "offline";
const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? "";

/**
 * This is a real app shell, not a fake scoreboard.
 * Match information will appear only after the API provides verified data.
 */
export default function App() {
  const [apiState, setApiState] = useState<ApiState>("checking");

  useEffect(() => {
    const controller = new AbortController();

    const checkApi = async () => {
      try {
        const response = await fetch(`${apiBaseUrl}/api/health`, {
          signal: controller.signal,
          headers: { Accept: "application/json" }
        });

        if (!response.ok) {
          throw new Error("The API health check failed.");
        }

        const result: unknown = await response.json();
        if (
          typeof result === "object" &&
          result !== null &&
          "status" in result &&
          result.status === "ok"
        ) {
          setApiState("online");
          return;
        }

        throw new Error("The API returned an unexpected health response.");
      } catch {
        if (!controller.signal.aborted) {
          setApiState("offline");
        }
      }
    };

    void checkApi();
    return () => controller.abort();
  }, []);

  const statusLabel = {
    checking: "Connecting to match centre",
    online: "Match centre systems online",
    offline: "API connection unavailable"
  }[apiState];

  return (
    <main className="page-shell">
      <div className="ambient ambient-one" aria-hidden="true" />
      <div className="ambient ambient-two" aria-hidden="true" />

      <header className="topbar">
        <a className="brand" href="/" aria-label="KrikBuzz Live home">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
          <span className="brand-name">krikbuzz<span>live</span></span>
        </a>
        <div className={`system-status status-${apiState}`} role="status" aria-live="polite">
          <span className="status-dot" />
          {statusLabel}
        </div>
      </header>

      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <p className="eyebrow"><span className="eyebrow-line" /> THE GAME NEVER STANDS STILL</p>
          <h1 id="hero-title">Every ball.<br /><span>One heartbeat.</span></h1>
          <p className="hero-description">
            The match centre built for fans who feel every run, every wicket and every moment.
            Real-time cricket is coming into focus.
          </p>
          <div className="hero-actions">
            <a className="primary-button" href="#match-centre">
              Explore the experience <span aria-hidden="true">↗</span>
            </a>
            <span className="build-note">FOUNDATION BUILD <span>01 / 05</span></span>
          </div>
        </div>

        <div className="visual-stage" aria-label="Decorative cricket ball visual">
          <div className="orbit orbit-outer" />
          <div className="orbit orbit-inner" />
          <div className="orbit orbit-core" />
          <div className="cricket-ball">
            <span className="ball-seam" />
            <span className="ball-highlight" />
          </div>
          <div className="floating-tag tag-top"><span className="tag-pulse" /> LIVE ENGINE</div>
          <div className="floating-tag tag-bottom">BUILT FOR THE NEXT BALL <span>✦</span></div>
          <div className="stage-shadow" />
        </div>
      </section>

      <section className="foundation-panel" id="match-centre" aria-labelledby="foundation-title">
        <div className="panel-heading">
          <div>
            <p className="section-kicker">THE FOUNDATION</p>
            <h2 id="foundation-title">A better way to follow the game.</h2>
          </div>
          <span className="phase-pill">BUILDING IN PUBLIC</span>
        </div>
        <div className="feature-grid">
          <article className="feature-card">
            <span className="feature-index">01</span>
            <h3>Ball by ball</h3>
            <p>A sequenced match feed designed for instant updates and reliable catch-up.</p>
          </article>
          <article className="feature-card">
            <span className="feature-index">02</span>
            <h3>Fan intelligence</h3>
            <p>Predictions, leaderboards and grounded AI insights built around match data.</p>
          </article>
          <article className="feature-card">
            <span className="feature-index">03</span>
            <h3>One live crowd</h3>
            <p>Realtime conversation and match experiences that stay in sync.</p>
          </article>
        </div>
      </section>

      <footer className="footer">
        <span>KRIKBUZZ LIVE <span className="footer-dot">•</span> MADE FOR THE LOVE OF CRICKET</span>
        <span>SEGMENT 01 · FOUNDATION</span>
      </footer>
    </main>
  );
}
