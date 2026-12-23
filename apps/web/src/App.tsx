import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

type ApiState = "checking" | "online" | "offline";
type SocketState = "connecting" | "live" | "reconnecting" | "offline";
type PanelTab = "fans" | "intelligence";
type AuthMode = "login" | "signup";

interface Team {
  name: string;
  shortName: string;
}

interface Score {
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: number;
  runRate: number;
  overs: string;
}

interface MatchSummary {
  id: string;
  title: string;
  format: string;
  status: "scheduled" | "live" | "completed";
  teams: Team[];
  innings: number;
  battingTeamIndex: number;
  cycle: number;
  score: Score;
  predictionOver: number;
  predictionOpen: boolean;
  latestSeq: number;
  startedAt: string | null;
  source?: "demo" | "cricketdata";
  hasBallByBall?: boolean;
  predictionsEnabled?: boolean;
  providerFantasyEnabled?: boolean;
  providerSnapshotSeq?: number | null;
}

interface ExternalScore {
  runs: number | null;
  wickets: number | null;
  overs: string | null;
  inning: string | null;
}

interface ExternalCricketMatch {
  id: string;
  internalMatchId: string | null;
  name: string;
  matchType: string | null;
  status: string | null;
  venue: string | null;
  date: string | null;
  dateTimeGMT: string | null;
  teams: string[];
  teamInfo: Array<{
    name: string | null;
    shortName: string | null;
    image: string | null;
  }>;
  score: ExternalScore[];
  matchStarted: boolean | null;
  matchEnded: boolean | null;
  fantasyEnabled: boolean;
  featureSupport: {
    scoreboard: boolean;
    fanChat: boolean;
    askMatch: boolean;
    leaderboard: boolean;
    verifiedBallByBall: boolean;
    overPredictions: boolean;
  };
}

interface ExternalFeedResponse {
  source: "cricketdata.org";
  lastUpdatedAt: string;
  stale: boolean;
  cacheTtlMs: number;
  quota: { hitsToday: number | null; hitsLimit: number | null };
  matches: ExternalCricketMatch[];
}

interface BallEvent {
  type: "ball";
  matchId: string;
  cycle: number;
  seq: number;
  innings: number;
  overIndex: number;
  legalBallNumber: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  batterRuns: number;
  extras: {
    byes: number;
    legByes: number;
    wides: number;
    noBalls: number;
    penalty: number;
  };
  extraRuns: number;
  totalRuns: number;
  isLegalDelivery: boolean;
  wicket: { kind: string; playerOut: string; countsAsWicket: boolean } | null;
  occurredAt: string;
}

interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

interface Commentary {
  id: string;
  matchId: string;
  text: string;
  sourceSeq: number;
  innings: number;
  createdAt: string;
}

interface LeaderboardEntry {
  userId: string;
  name: string;
  points: number;
  predictions: number;
  exactPredictions: number;
}

interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: "fan" | "admin";
}

interface ApiErrorPayload {
  error?: { message?: string; code?: string };
}

type RealtimeMessage =
  | BallEvent
  | { type: "chat"; message: ChatMessage }
  | { type: "commentary"; commentary: Commentary }
  | { type: "leaderboard"; leaderboard: LeaderboardEntry[] }
  | { type: "sync" };

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string,
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");

  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) headers.set("Authorization", "Bearer " + token);

  const response = await fetch(apiBaseUrl + path, {
    ...options,
    headers,
    credentials: "omit",
  });

  const payload = (await response.json().catch(() => ({}))) as T &
    ApiErrorPayload;
  if (!response.ok) {
    throw new Error(
      payload.error?.message ?? "The request could not be completed.",
    );
  }
  return payload;
}

function makeSocketUrl(matchId: string, since: number): string {
  const base = apiBaseUrl
    ? new URL(apiBaseUrl, window.location.href)
    : window.location;
  const protocol = base.protocol === "https:" ? "wss:" : "ws:";
  const url = new URL(protocol + "//" + base.host + "/ws");
  url.searchParams.set("matchId", matchId);
  url.searchParams.set("since", String(since));
  return url.toString();
}

function overLabel(legalBalls: number): string {
  return Math.floor(legalBalls / 6) + "." + (legalBalls % 6);
}

function ballLabel(ball: BallEvent): string {
  if (ball.wicket?.countsAsWicket) return "W";
  if (ball.totalRuns === 0) return "·";
  if (ball.batterRuns === 4 && ball.extraRuns === 0) return "4";
  if (ball.batterRuns === 6 && ball.extraRuns === 0) return "6";
  if (ball.extras.wides > 0) return String(ball.totalRuns) + " WD";
  if (ball.extras.noBalls > 0) return String(ball.totalRuns) + " NB";
  if (ball.extras.byes > 0 || ball.extras.legByes > 0)
    return String(ball.totalRuns) + " B";
  return String(ball.totalRuns);
}

function ballDescription(ball: BallEvent): string {
  if (ball.wicket?.countsAsWicket) {
    return (
      ball.wicket.playerOut +
      " dismissed by " +
      ball.wicket.kind.replaceAll("_", " ") +
      "."
    );
  }
  if (ball.totalRuns === 0) return "Dot ball from " + ball.bowler + ".";
  if (ball.batterRuns === 4)
    return ball.batter + " finds the boundary for four.";
  if (ball.batterRuns === 6) return ball.batter + " launches it for six.";
  return (
    String(ball.totalRuns) +
    " run" +
    (ball.totalRuns === 1 ? "" : "s") +
    " added to the total."
  );
}

function formatTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function externalMatchState(
  match: ExternalCricketMatch,
): "LIVE" | "UPCOMING" | "COMPLETED" {
  // A final result takes precedence over matchStarted: providers can leave that
  // flag true after play has begun, including when the match is already over.
  if (match.matchEnded === true) return "COMPLETED";

  const status = (match.status ?? "").toLowerCase();
  if (
    /\b(?:won|drawn?|tied|tie|no result|match ended|match finished|abandoned|cancelled|complet(?:e|ed))\b/.test(
      status,
    )
  )
    return "COMPLETED";
  if (
    match.matchStarted === true ||
    /\b(?:live|in progress|innings|batting|day \d)\b/.test(status)
  )
    return "LIVE";
  return "UPCOMING";
}

function externalScoreLabel(score: ExternalScore): string {
  if (score.runs === null) return "Score pending";
  return score.wickets === null
    ? String(score.runs)
    : String(score.runs) + "/" + String(score.wickets);
}

function cleanProviderText(value: string): string {
  return value.replace(/--+/g, " ").replace(/\s+/g, " ").trim();
}

function providerUpdatedLabel(value: string | null): string {
  if (!value) return "Update time unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Update time unavailable";
  return (
    "Updated " +
    new Intl.DateTimeFormat(undefined, {
      hour: "2-digit",
      minute: "2-digit",
    }).format(date)
  );
}

export default function App() {
  const [apiState, setApiState] = useState<ApiState>("checking");
  const [socketState, setSocketState] = useState<SocketState>("connecting");
  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [commentary, setCommentary] = useState<Commentary[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [tab, setTab] = useState<PanelTab>("fans");
  const [token, setToken] = useState("");
  const [user, setUser] = useState<SessionUser | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [chatText, setChatText] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [answerSeq, setAnswerSeq] = useState<number | null>(null);
  const [askBusy, setAskBusy] = useState(false);
  const [predictionBucket, setPredictionBucket] = useState("6-10");
  const [predictionBusy, setPredictionBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [externalMatches, setExternalMatches] = useState<
    ExternalCricketMatch[]
  >([]);
  const [selectedExternalMatchId, setSelectedExternalMatchId] = useState("");
  const [expandedCompletedMatchId, setExpandedCompletedMatchId] = useState<
    string | null
  >(null);
  const [experienceMode, setExperienceMode] = useState<"auto" | "demo">("auto");
  const [externalLastUpdatedAt, setExternalLastUpdatedAt] = useState<
    string | null
  >(null);
  const [externalFeedStale, setExternalFeedStale] = useState(false);
  const [externalFeedLoading, setExternalFeedLoading] = useState(true);
  const [externalFeedError, setExternalFeedError] = useState("");
  const [providerRefreshNonce, setProviderRefreshNonce] = useState(0);
  const [externalChat, setExternalChat] = useState<ChatMessage[]>([]);
  const [externalLeaderboard, setExternalLeaderboard] = useState<
    LeaderboardEntry[]
  >([]);
  const [externalCommentary, setExternalCommentary] = useState<Commentary[]>(
    [],
  );
  const [externalChatText, setExternalChatText] = useState("");
  const [externalChatBusy, setExternalChatBusy] = useState(false);
  const [externalQuestion, setExternalQuestion] = useState("");
  const [externalAnswer, setExternalAnswer] = useState("");
  const [externalAnswerSeq, setExternalAnswerSeq] = useState<number | null>(
    null,
  );
  const [externalAskBusy, setExternalAskBusy] = useState(false);
  const [externalFanError, setExternalFanError] = useState("");
  const [externalMatchSummary, setExternalMatchSummary] =
    useState<MatchSummary | null>(null);
  const [externalBalls, setExternalBalls] = useState<BallEvent[]>([]);
  const [externalPredictionBucket, setExternalPredictionBucket] =
    useState("6-10");
  const [externalPredictionBusy, setExternalPredictionBusy] = useState(false);
  const [externalPredictionNotice, setExternalPredictionNotice] = useState("");
  const externalLastSeqRef = useRef(0);
  const lastSeqRef = useRef(0);

  const liveExternalMatches = externalMatches.filter(
    (item) => item.internalMatchId && externalMatchState(item) === "LIVE",
  );
  // Keep provider-confirmed completed results visible regardless of Demo/Live mode.
  const completedExternalMatches = externalMatches.filter(
    (item) => externalMatchState(item) === "COMPLETED",
  );
  // Stale provider snapshots remain labelled and available for results, but
  // must not be presented as an active live match.
  const hasLiveExternalMatches =
    !externalFeedError && !externalFeedStale && liveExternalMatches.length > 0;
  const showLiveMode = experienceMode === "auto" && hasLiveExternalMatches;
  const showDemoMode =
    experienceMode === "demo" || (!externalFeedLoading && !showLiveMode);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;

    async function loadExternalMatches() {
      let nextPollMs = 180_000;
      try {
        const result =
          await apiRequest<ExternalFeedResponse>("/api/cricket/live");
        if (!active) return;
        nextPollMs = Math.max(60_000, result.cacheTtlMs + 1_000);
        setExternalMatches(result.matches);
        setExternalLastUpdatedAt(result.lastUpdatedAt);
        setExternalFeedStale(result.stale);
        setExternalFeedError("");
        setSelectedExternalMatchId((current) => {
          if (result.matches.some((item) => item.id === current))
            return current;
          return (
            result.matches.find(
              (item) =>
                item.internalMatchId && externalMatchState(item) === "LIVE",
            )?.id ??
            result.matches[0]?.id ??
            ""
          );
        });
      } catch (error) {
        if (!active) return;
        setExternalFeedError(
          error instanceof Error
            ? error.message
            : "The external cricket feed is unavailable.",
        );
      } finally {
        if (active) {
          setExternalFeedLoading(false);
          timer = window.setTimeout(
            () => void loadExternalMatches(),
            nextPollMs,
          );
        }
      }
    }

    void loadExternalMatches();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [providerRefreshNonce]);

  useEffect(() => {
    let active = true;

    async function loadMatchCentre() {
      setLoading(true);
      setApiState("checking");

      try {
        const matchResult = await apiRequest<{ matches: MatchSummary[] }>(
          "/api/matches",
        );
        const selected =
          matchResult.matches.find((item) => item.id === "demo") ??
          matchResult.matches[0];

        if (!selected) throw new Error("No match is available yet.");

        const startingSequence = selected.latestSeq;
        const replayCursor = Math.max(0, startingSequence - 12);
        const [ballResult, chatResult, leaderboardResult, commentaryResult] =
          await Promise.all([
            apiRequest<{ balls: BallEvent[] }>(
              "/api/matches/" + selected.id + "/balls?since=" + replayCursor,
            ),
            apiRequest<{ messages: ChatMessage[] }>(
              "/api/matches/" + selected.id + "/chat",
            ),
            apiRequest<{ leaderboard: LeaderboardEntry[] }>(
              "/api/matches/" + selected.id + "/leaderboard",
            ),
            apiRequest<{ commentary: Commentary[] }>(
              "/api/matches/" + selected.id + "/commentary",
            ),
          ]);

        if (!active) return;

        lastSeqRef.current = startingSequence;
        setMatch(selected);
        setBalls(ballResult.balls.slice(-16));
        setChat(chatResult.messages);
        setLeaderboard(leaderboardResult.leaderboard);
        setCommentary(commentaryResult.commentary);
        setApiState("online");
        setNotice("");
      } catch (error) {
        if (!active) return;
        setApiState("offline");
        setNotice(
          error instanceof Error
            ? error.message
            : "The match centre could not be loaded.",
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadMatchCentre();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!match) return;

    let stopped = false;
    let socket: WebSocket | null = null;
    let retryTimer: number | undefined;
    let retryDelay = 750;
    let hasOpenedBefore = false;

    const refreshFanPanels = async () => {
      const [chatResult, leaderboardResult, commentaryResult] =
        await Promise.all([
          apiRequest<{ messages: ChatMessage[] }>(
            "/api/matches/" + match.id + "/chat",
          ),
          apiRequest<{ leaderboard: LeaderboardEntry[] }>(
            "/api/matches/" + match.id + "/leaderboard",
          ),
          apiRequest<{ commentary: Commentary[] }>(
            "/api/matches/" + match.id + "/commentary",
          ),
        ]);

      if (stopped) return;
      setChat(chatResult.messages);
      setLeaderboard(leaderboardResult.leaderboard);
      setCommentary(commentaryResult.commentary);
    };

    const connect = () => {
      if (stopped) return;
      setSocketState(retryDelay > 750 ? "reconnecting" : "connecting");

      try {
        socket = new WebSocket(makeSocketUrl(match.id, lastSeqRef.current));
      } catch {
        setSocketState("offline");
        retryTimer = window.setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 8_000);
        return;
      }

      socket.onopen = () => {
        const isReconnect = hasOpenedBefore;
        hasOpenedBefore = true;
        retryDelay = 750;
        setSocketState("live");

        // Redis pub/sub is transient, so reload persisted fan panels after a reconnect.
        if (isReconnect) {
          void refreshFanPanels().catch(() => {
            // Keep the last known fan data visible during a temporary API outage.
          });
        }
      };

      socket.onmessage = (messageEvent: MessageEvent<string>) => {
        let message: RealtimeMessage;

        try {
          message = JSON.parse(messageEvent.data) as RealtimeMessage;
        } catch {
          return;
        }

        if (message.type === "sync") {
          // Redis pub/sub is transient, so reconnect and replay missed balls from MongoDB.
          socket?.close(
            1012,
            "Realtime stream recovered. Reconnecting to synchronize.",
          );
          return;
        }

        if (message.type === "ball") {
          const event = message;
          if (event.seq <= lastSeqRef.current) return;
          lastSeqRef.current = event.seq;

          setMatch((current) => {
            if (!current || event.seq <= current.latestSeq) return current;

            const inningsChanged = event.innings !== current.innings;
            const baseScore = inningsChanged
              ? {
                  runs: 0,
                  wickets: 0,
                  legalBalls: 0,
                  extras: 0,
                  runRate: 0,
                  overs: "0.0",
                }
              : current.score;
            const nextLegalBalls =
              baseScore.legalBalls + (event.isLegalDelivery ? 1 : 0);
            const nextRuns = baseScore.runs + event.totalRuns;
            const nextWickets =
              baseScore.wickets + (event.wicket?.countsAsWicket ? 1 : 0);

            return {
              ...current,
              innings: event.innings,
              cycle: event.cycle,
              battingTeamIndex: inningsChanged
                ? (current.battingTeamIndex + 1) % current.teams.length
                : current.battingTeamIndex,
              score: {
                runs: nextRuns,
                wickets: nextWickets,
                legalBalls: nextLegalBalls,
                extras: baseScore.extras + event.extraRuns,
                runRate:
                  nextLegalBalls > 0
                    ? Number((nextRuns / (nextLegalBalls / 6)).toFixed(2))
                    : 0,
                overs: overLabel(nextLegalBalls),
              },
              predictionOver: Math.floor(nextLegalBalls / 6) + 1,
              predictionOpen:
                nextLegalBalls < 120 &&
                nextWickets < 10 &&
                event.overIndex < Math.floor(nextLegalBalls / 6) &&
                Math.floor(nextLegalBalls / 6) + 1 <= 20,
              latestSeq: event.seq,
            };
          });

          setBalls((current) =>
            [...current.filter((item) => item.seq !== event.seq), event].slice(
              -16,
            ),
          );
          return;
        }

        if (message.type === "chat") {
          const incomingMessage = message.message;
          setChat((current) => {
            const next = [
              ...current.filter((item) => item.id !== incomingMessage.id),
              incomingMessage,
            ];
            return next.slice(-50);
          });
          return;
        }

        if (message.type === "commentary") {
          const incomingCommentary = message.commentary;
          setCommentary((current) =>
            [
              ...current.filter((item) => item.id !== incomingCommentary.id),
              incomingCommentary,
            ].slice(-20),
          );
          return;
        }

        if (message.type === "leaderboard") {
          setLeaderboard(message.leaderboard);
        }
      };

      socket.onclose = () => {
        if (stopped) return;
        setSocketState("reconnecting");
        retryTimer = window.setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 8_000);
      };

      socket.onerror = () => {
        setSocketState("offline");
        socket?.close();
      };
    };

    connect();
    return () => {
      stopped = true;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      socket?.close();
    };
  }, [match?.id]);

  const requireSession = (): boolean => {
    if (token && user) return true;
    setAuthMode("login");
    setAuthError(
      "Sign in to take part in predictions, chat and match questions.",
    );
    setAuthOpen(true);
    return false;
  };

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthBusy(true);
    setAuthError("");

    try {
      const path =
        authMode === "signup" ? "/api/auth/signup" : "/api/auth/login";
      const body =
        authMode === "signup"
          ? { name: authName, email: authEmail, password: authPassword }
          : { email: authEmail, password: authPassword };
      const result = await apiRequest<{ token: string; user: SessionUser }>(
        path,
        {
          method: "POST",
          body: JSON.stringify(body),
        },
      );

      setToken(result.token);
      setUser(result.user);
      setAuthOpen(false);
      setAuthPassword("");
      setNotice("You are signed in as " + result.user.name + ".");
    } catch (error) {
      setAuthError(
        error instanceof Error ? error.message : "Unable to sign in.",
      );
    } finally {
      setAuthBusy(false);
    }
  }

  async function submitChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!requireSession() || !match || !chatText.trim()) return;

    setChatBusy(true);
    setNotice("");
    try {
      const result = await apiRequest<{ message: ChatMessage }>(
        "/api/matches/" + match.id + "/chat",
        { method: "POST", body: JSON.stringify({ text: chatText.trim() }) },
        token,
      );
      setChat((current) =>
        [
          ...current.filter((item) => item.id !== result.message.id),
          result.message,
        ].slice(-50),
      );
      setChatText("");
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "Your message could not be sent.",
      );
    } finally {
      setChatBusy(false);
    }
  }

  async function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!requireSession() || !match || !question.trim()) return;

    setAskBusy(true);
    setAnswer("");
    setAnswerSeq(null);
    setNotice("");
    try {
      const result = await apiRequest<{ answer: string; asOfSeq: number }>(
        "/api/matches/" + match.id + "/ask",
        { method: "POST", body: JSON.stringify({ question: question.trim() }) },
        token,
      );
      setAnswer(result.answer);
      setAnswerSeq(result.asOfSeq);
      setQuestion("");
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "The match question could not be answered.",
      );
    } finally {
      setAskBusy(false);
    }
  }

  async function submitPrediction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!requireSession() || !match) return;

    setPredictionBusy(true);
    setNotice("");
    try {
      await apiRequest(
        "/api/matches/" + match.id + "/predictions",
        {
          method: "POST",
          body: JSON.stringify({
            innings: match.innings,
            over: match.predictionOver,
            bucket: predictionBucket,
          }),
        },
        token,
      );
      setNotice("Prediction locked in for over " + match.predictionOver + ".");
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "Your prediction could not be saved.",
      );
    } finally {
      setPredictionBusy(false);
    }
  }

  async function submitExternalChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !requireSession() ||
      !selectedExternalMatch?.internalMatchId ||
      !externalChatText.trim()
    )
      return;

    setExternalChatBusy(true);
    setExternalFanError("");
    try {
      const result = await apiRequest<{ message: ChatMessage }>(
        "/api/matches/" + selectedExternalMatch.internalMatchId + "/chat",
        {
          method: "POST",
          body: JSON.stringify({ text: externalChatText.trim() }),
        },
        token,
      );
      setExternalChat((current) =>
        [
          ...current.filter((item) => item.id !== result.message.id),
          result.message,
        ].slice(-50),
      );
      setExternalChatText("");
    } catch (error) {
      setExternalFanError(
        error instanceof Error
          ? error.message
          : "Your message could not be sent.",
      );
    } finally {
      setExternalChatBusy(false);
    }
  }

  async function submitExternalQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !requireSession() ||
      !selectedExternalMatch?.internalMatchId ||
      !externalQuestion.trim()
    )
      return;

    setExternalAskBusy(true);
    setExternalFanError("");
    setExternalAnswer("");
    setExternalAnswerSeq(null);
    try {
      const result = await apiRequest<{ answer: string; asOfSeq: number }>(
        "/api/matches/" + selectedExternalMatch.internalMatchId + "/ask",
        {
          method: "POST",
          body: JSON.stringify({ question: externalQuestion.trim() }),
        },
        token,
      );
      setExternalAnswer(result.answer);
      setExternalAnswerSeq(result.asOfSeq);
      setExternalQuestion("");
    } catch (error) {
      setExternalFanError(
        error instanceof Error
          ? error.message
          : "The match question could not be answered.",
      );
    } finally {
      setExternalAskBusy(false);
    }
  }

  async function submitExternalPrediction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !requireSession() ||
      !selectedExternalMatch?.internalMatchId ||
      !externalMatchSummary
    )
      return;

    setExternalPredictionBusy(true);
    setExternalPredictionNotice("");
    setExternalFanError("");
    try {
      await apiRequest(
        "/api/matches/" +
          selectedExternalMatch.internalMatchId +
          "/predictions",
        {
          method: "POST",
          body: JSON.stringify({
            innings: externalMatchSummary.innings,
            over: externalMatchSummary.predictionOver,
            bucket: externalPredictionBucket,
          }),
        },
        token,
      );
      setExternalPredictionNotice(
        "Prediction locked for over " +
          externalMatchSummary.predictionOver +
          ".",
      );
    } catch (error) {
      setExternalFanError(
        error instanceof Error
          ? error.message
          : "Your real-match prediction could not be saved.",
      );
    } finally {
      setExternalPredictionBusy(false);
    }
  }

  const selectedExternalMatch =
    externalMatches.find((item) => item.id === selectedExternalMatchId) ??
    liveExternalMatches[0] ??
    externalMatches[0] ??
    null;
  const externalFeatureMatchId = selectedExternalMatch?.internalMatchId ?? "";

  useEffect(() => {
    if (!externalFeatureMatchId) {
      setExternalChat([]);
      setExternalLeaderboard([]);
      setExternalCommentary([]);
      setExternalMatchSummary(null);
      setExternalBalls([]);
      externalLastSeqRef.current = 0;
      return;
    }

    let active = true;
    let timer: number | undefined;
    externalLastSeqRef.current = 0;
    setExternalMatchSummary(null);
    setExternalBalls([]);

    async function refreshExternalFanPanels() {
      try {
        const [chatResult, leaderboardResult, commentaryResult, matchesResult] =
          await Promise.all([
            apiRequest<{ messages: ChatMessage[] }>(
              "/api/matches/" + externalFeatureMatchId + "/chat",
            ),
            apiRequest<{ leaderboard: LeaderboardEntry[] }>(
              "/api/matches/" + externalFeatureMatchId + "/leaderboard",
            ),
            apiRequest<{ commentary: Commentary[] }>(
              "/api/matches/" + externalFeatureMatchId + "/commentary",
            ),
            apiRequest<{ matches: MatchSummary[] }>("/api/matches"),
          ]);
        if (!active) return;

        const summary =
          matchesResult.matches.find(
            (item) => item.id === externalFeatureMatchId,
          ) ?? null;
        setExternalMatchSummary(summary);
        if (summary?.hasBallByBall) {
          const ballResult = await apiRequest<{
            balls: BallEvent[];
            ballByBallAvailable: boolean;
          }>(
            "/api/matches/" +
              externalFeatureMatchId +
              "/balls?since=" +
              externalLastSeqRef.current,
          );
          if (!active) return;
          if (ballResult.ballByBallAvailable && ballResult.balls.length > 0) {
            const newEvents = ballResult.balls.filter(
              (item) => item.seq > externalLastSeqRef.current,
            );
            if (newEvents.length > 0) {
              externalLastSeqRef.current = Math.max(
                externalLastSeqRef.current,
                ...newEvents.map((item) => item.seq),
              );
              setExternalBalls((current) =>
                [...current, ...newEvents].slice(-48),
              );
            }
          }
        } else {
          externalLastSeqRef.current = 0;
          setExternalBalls([]);
        }

        setExternalChat(chatResult.messages);
        setExternalLeaderboard(leaderboardResult.leaderboard);
        setExternalCommentary(commentaryResult.commentary);
        setExternalFanError("");
      } catch (error) {
        if (!active) return;
        setExternalFanError(
          error instanceof Error
            ? error.message
            : "External match fan features are unavailable.",
        );
      } finally {
        if (active)
          timer = window.setTimeout(
            () => void refreshExternalFanPanels(),
            15_000,
          );
      }
    }

    void refreshExternalFanPanels();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [externalFeatureMatchId]);

  const externalLatestBall = externalBalls.at(-1);
  const externalCurrentInnings =
    externalMatchSummary?.innings ?? externalLatestBall?.innings ?? 1;
  const externalCurrentOverIndex =
    externalLatestBall?.innings === externalCurrentInnings
      ? externalLatestBall.overIndex
      : Math.max(
          0,
          Math.floor(((externalMatchSummary?.score.legalBalls ?? 0) - 1) / 6),
        );
  const externalRecentOver = externalBalls
    .filter(
      (ball) =>
        ball.innings === externalCurrentInnings &&
        ball.overIndex === externalCurrentOverIndex,
    )
    .slice(-12);
  useEffect(() => {
    if (!externalFeatureMatchId || !externalMatchSummary?.hasBallByBall) return;

    let stopped = false;
    let socket: WebSocket | null = null;
    let retryTimer: number | undefined;
    let retryDelay = 750;

    const connect = () => {
      if (stopped) return;
      try {
        socket = new WebSocket(
          makeSocketUrl(externalFeatureMatchId, externalLastSeqRef.current),
        );
      } catch {
        retryTimer = window.setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 8_000);
        return;
      }

      socket.onopen = () => {
        retryDelay = 750;
      };

      socket.onmessage = (event: MessageEvent<string>) => {
        let message: RealtimeMessage;
        try {
          message = JSON.parse(event.data) as RealtimeMessage;
        } catch {
          return;
        }
        if (message.type === "sync") {
          socket?.close(
            1012,
            "Realtime stream recovered. Reconnecting to synchronize.",
          );
          return;
        }
        if (
          message.type !== "ball" ||
          message.matchId !== externalFeatureMatchId
        )
          return;
        if (message.seq <= externalLastSeqRef.current) return;

        externalLastSeqRef.current = message.seq;
        setExternalBalls((current) =>
          [
            ...current.filter((item) => item.seq !== message.seq),
            message,
          ].slice(-48),
        );
      };

      socket.onclose = () => {
        if (stopped) return;
        retryTimer = window.setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 8_000);
      };

      socket.onerror = () => socket?.close();
    };

    connect();
    return () => {
      stopped = true;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      socket?.close();
    };
  }, [externalFeatureMatchId, externalMatchSummary?.hasBallByBall]);

  const currentExternalScore = selectedExternalMatch?.score.at(-1) ?? null;
  const externalTeamNames = selectedExternalMatch
    ? selectedExternalMatch.teams.length >= 2
      ? selectedExternalMatch.teams.slice(0, 2)
      : selectedExternalMatch.teamInfo
          .map((team) => team.name)
          .filter((name): name is string => Boolean(name))
          .slice(0, 2)
    : [];
  const externalTeamScore = (teamIndex: number): ExternalScore | null => {
    if (!selectedExternalMatch || !externalTeamNames[teamIndex]) return null;
    const teamName = externalTeamNames[teamIndex].toLowerCase();
    return (
      selectedExternalMatch.score.find((score) =>
        (score.inning ?? "").toLowerCase().includes(teamName),
      ) ??
      selectedExternalMatch.score[teamIndex] ??
      null
    );
  };
  const externalBattingTeamIndex = currentExternalScore?.inning
    ? externalTeamNames.findIndex((team) =>
        currentExternalScore.inning!.toLowerCase().includes(team.toLowerCase()),
      )
    : -1;
  const battingTeam = match?.teams[match.battingTeamIndex];
  const bowlingTeam = match?.teams[1 - match.battingTeamIndex];
  const latestBall = match
    ? [...balls]
        .reverse()
        .find(
          (ball) =>
            ball.cycle === match.cycle && ball.innings === match.innings,
        )
    : undefined;
  const focusedOverIndex = match
    ? latestBall
      ? latestBall.overIndex
      : Math.max(0, Math.floor((match.score.legalBalls - 1) / 6))
    : 0;
  const recentOver = match
    ? balls.filter(
        (ball) =>
          ball.cycle === match.cycle &&
          ball.innings === match.innings &&
          ball.overIndex === focusedOverIndex,
      )
    : [];

  return (
    <div className="app-shell">
      <div className="ambient-glow glow-left" aria-hidden="true" />
      <div className="ambient-glow glow-right" aria-hidden="true" />

      <header className="topbar">
        <a className="brand" href="/" aria-label="KrikBuzz Live home">
          <span className="brand-icon" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="brand-word">
            KRIKBUZZ<span>LIVE</span>
          </span>
        </a>

        <div className="topbar-middle">
          <span className="topbar-label">THE LIVE CRICKET NETWORK</span>
          <span className="topbar-divider" />
          <span className="topbar-time">BALL BY BALL · FAN POWERED</span>
        </div>

        <div className="topbar-actions">
          <div
            className={
              "connection-pill " +
              (showLiveMode || socketState === "live" ? "connection-live" : "")
            }
            role="status"
            aria-live="polite"
          >
            <span className="connection-dot" />
            {showLiveMode
              ? "CRICKETDATA MODE"
              : socketState === "live"
                ? "DEMO SYNC"
                : socketState === "offline"
                  ? "DEMO OFFLINE"
                  : "DEMO CONNECTING"}
          </div>
          {user ? (
            <button
              className="account-button"
              type="button"
              onClick={() => {
                setToken("");
                setUser(null);
                setNotice("You have been signed out.");
              }}
            >
              <span className="avatar">{initials(user.name)}</span>
              <span className="account-name">{user.name}</span>
              <span className="logout-label">SIGN OUT</span>
            </button>
          ) : (
            <button
              className="signin-button"
              type="button"
              onClick={() => {
                setAuthError("");
                setAuthOpen(true);
              }}
            >
              SIGN IN <span>↗</span>
            </button>
          )}
        </div>
      </header>

      <main className="dashboard">
        <section className="welcome-row">
          <div>
            <p className="eyebrow">
              <span className="eyebrow-marker" /> THE MATCH, WITHOUT THE WAIT
            </p>
            <h1>
              Feel every <span>moment.</span>
            </h1>
            <p className="welcome-subtitle">
              Your front-row seat to every run, wicket and turning point.
            </p>
          </div>
          <div className="welcome-meta">
            <span className="meta-label">
              {showLiveMode ? "LIVE MATCH CENTRE" : "MATCH CENTRE"}
            </span>
            <strong>
              {showLiveMode
                ? String(liveExternalMatches.length).padStart(2, "0")
                : "DEMO"}
              <span>{showLiveMode ? " / LIVE" : " MODE"}</span>
            </strong>
            <span className="meta-caption">
              {showLiveMode
                ? "CRICKETDATA PROVIDER"
                : externalFeedLoading
                  ? "CHECKING LIVE FIXTURES"
                  : hasLiveExternalMatches
                    ? "OPTIONAL DEMO PREVIEW"
                    : externalFeedError
                      ? "LIVE FEED UNAVAILABLE"
                      : "NO ACTIVE LIVE MATCH"}
            </span>
            {hasLiveExternalMatches && (
              <button
                className="experience-mode-button"
                type="button"
                onClick={() => {
                  if (showLiveMode) {
                    setExperienceMode("demo");
                  } else {
                    const nextLiveMatch = liveExternalMatches[0];
                    if (nextLiveMatch)
                      setSelectedExternalMatchId(nextLiveMatch.id);
                    setExperienceMode("auto");
                  }
                }}
              >
                {showLiveMode ? "TRY DEMO MODE" : "BACK TO LIVE MODE"}
                <span>↗</span>
              </button>
            )}
          </div>
        </section>

        {showLiveMode && (
          <>
            <section
              className="external-feed-section"
              aria-labelledby="external-feed-title"
            >
              <div className="external-feed-heading">
                <div>
                  <p className="section-label">
                    REAL-WORLD CRICKET · CRICKETDATA FEED
                  </p>
                  <h2 id="external-feed-title">Live match selector</h2>
                  <p className="external-feed-subtitle">
                    Choose a real match and follow its score, fan conversation
                    and AI match context. Verified delivery tracking and over
                    predictions activate automatically when the provider's
                    delivery feed is connected.
                  </p>
                </div>
                <div className="external-feed-actions">
                  <span
                    className={
                      "external-feed-status " +
                      (externalFeedError
                        ? "feed-unavailable"
                        : externalFeedStale
                          ? "feed-stale"
                          : "feed-available")
                    }
                  >
                    <i />{" "}
                    {externalFeedError
                      ? "FEED UNAVAILABLE"
                      : externalFeedStale
                        ? "CACHED DATA"
                        : "PROVIDER CONNECTED"}
                  </span>
                  <button
                    className="external-refresh-button"
                    type="button"
                    onClick={() =>
                      setProviderRefreshNonce((value) => value + 1)
                    }
                  >
                    REFRESH <span>↻</span>
                  </button>
                  <small>{providerUpdatedLabel(externalLastUpdatedAt)}</small>
                </div>
              </div>

              {externalFeedLoading ? (
                <div className="external-feed-message">
                  Loading current matches from the cricket provider…
                </div>
              ) : externalMatches.length === 0 ? (
                <div className="external-feed-message">
                  {externalFeedError
                    ? externalFeedError
                    : "The provider returned no current matches. The demo arena below is still available."}
                </div>
              ) : (
                <div className="external-match-layout">
                  <div
                    className="external-match-list"
                    aria-label="Available external cricket matches"
                  >
                    {externalMatches.map((item) => {
                      const state = externalMatchState(item);
                      const isSelected = selectedExternalMatch?.id === item.id;
                      return (
                        <button
                          className={
                            "external-match-option " +
                            (isSelected ? "external-match-selected" : "")
                          }
                          type="button"
                          key={item.id}
                          aria-pressed={isSelected}
                          onClick={() => setSelectedExternalMatchId(item.id)}
                        >
                          <span
                            className={
                              "external-state-tag state-" + state.toLowerCase()
                            }
                          >
                            {state}
                          </span>
                          <strong>{cleanProviderText(item.name)}</strong>
                          <span className="external-match-meta">
                            {cleanProviderText(
                              item.matchType?.toUpperCase() ?? "CRICKET",
                            )}{" "}
                            ·{" "}
                            {item.teams.map(cleanProviderText).join(" vs ") ||
                              "Teams to be announced"}
                          </span>
                          <span className="external-match-capability">
                            {item.fantasyEnabled
                              ? "FANTASY BALL FEED LISTED · PAID API ACCESS"
                              : "SCORE SNAPSHOTS ONLY"}
                          </span>
                          <span className="external-match-scoreline">
                            {item.score.length > 0
                              ? item.score
                                  .map((score) => externalScoreLabel(score))
                                  .join("  ·  ")
                              : "Score not available yet"}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {selectedExternalMatch && (
                    <article
                      className="external-match-detail"
                      aria-live="polite"
                    >
                      <div className="external-detail-top">
                        <span
                          className={
                            "external-state-tag state-" +
                            externalMatchState(
                              selectedExternalMatch,
                            ).toLowerCase()
                          }
                        >
                          {externalMatchState(selectedExternalMatch)}
                        </span>
                        <span>
                          {cleanProviderText(
                            selectedExternalMatch.matchType?.toUpperCase() ??
                              "CRICKET",
                          )}
                        </span>
                      </div>
                      <h3>{cleanProviderText(selectedExternalMatch.name)}</h3>
                      <p className="external-detail-status">
                        {cleanProviderText(
                          selectedExternalMatch.status ??
                            "Match status not supplied",
                        )}
                      </p>
                      <div className="external-team-row">
                        {(selectedExternalMatch.teams.length > 0
                          ? selectedExternalMatch.teams
                          : selectedExternalMatch.teamInfo
                              .map((team) => team.name)
                              .filter((name): name is string => Boolean(name))
                        ).map((team, index) => (
                          <span key={team}>
                            <b>
                              {cleanProviderText(
                                selectedExternalMatch.teamInfo[index]
                                  ?.shortName ?? initials(team),
                              )}
                            </b>
                            {cleanProviderText(team)}
                          </span>
                        ))}
                      </div>
                      <div className="external-score-list">
                        {selectedExternalMatch.score.length > 0 ? (
                          selectedExternalMatch.score.map((score, index) => (
                            <div
                              className="external-score-row"
                              key={score.inning ?? String(index)}
                            >
                              <span>
                                {cleanProviderText(
                                  score.inning ??
                                    "INNINGS " + String(index + 1),
                                )}
                              </span>
                              <strong>{externalScoreLabel(score)}</strong>
                              <small>
                                {score.overs
                                  ? score.overs + " OVERS"
                                  : "OVERS N/A"}
                              </small>
                            </div>
                          ))
                        ) : (
                          <div className="external-score-empty">
                            No innings score has been published yet.
                          </div>
                        )}
                      </div>
                      <div className="external-detail-footer">
                        <span>
                          {cleanProviderText(
                            selectedExternalMatch.venue ?? "Venue not supplied",
                          )}
                        </span>
                      </div>
                      <p className="external-provider-note">
                        Source: CricketData.org · Provider snapshots are cached
                        and may be delayed.
                      </p>
                    </article>
                  )}
                </div>
              )}
            </section>

            {selectedExternalMatch && (
              <section
                className="external-live-score-card"
                aria-labelledby="external-live-score-title"
              >
                <div className="external-live-score-top">
                  <div>
                    <span
                      className={
                        "external-state-tag state-" +
                        externalMatchState(selectedExternalMatch).toLowerCase()
                      }
                    >
                      {externalMatchState(selectedExternalMatch)}
                    </span>
                    <span className="external-score-source">
                      CRICKETDATA.ORG · EXTERNAL LIVE SCORE
                    </span>
                  </div>
                  <span className="external-live-updated">
                    {providerUpdatedLabel(externalLastUpdatedAt)}
                  </span>
                </div>

                <div className="external-live-score-body">
                  <div className="external-live-team">
                    <span className="external-live-kicker">
                      {externalBattingTeamIndex === 0 ? "BATTING" : "TEAM 1"}
                    </span>
                    <span className="external-live-crest">
                      {initials(externalTeamNames[0] ?? "Team 1")}
                    </span>
                    <strong>
                      {cleanProviderText(externalTeamNames[0] ?? "Team 1")}
                    </strong>
                    <b>
                      {externalScoreLabel(
                        externalTeamScore(0) ?? {
                          runs: null,
                          wickets: null,
                          overs: null,
                          inning: null,
                        },
                      )}
                    </b>
                    <small>
                      {externalTeamScore(0)?.overs
                        ? externalTeamScore(0)!.overs + " OVERS"
                        : "OVERS N/A"}
                    </small>
                  </div>

                  <div className="external-live-score-centre">
                    <p id="external-live-score-title">
                      {cleanProviderText(selectedExternalMatch.name)}
                    </p>
                    <strong>
                      {currentExternalScore
                        ? externalScoreLabel(currentExternalScore)
                        : "Score unavailable"}
                    </strong>
                    <span>
                      {currentExternalScore?.overs
                        ? currentExternalScore.overs + " OVERS"
                        : "SCORE NOT AVAILABLE"}
                    </span>
                    <small>
                      {cleanProviderText(
                        currentExternalScore?.inning ??
                          selectedExternalMatch.status ??
                          "Match score",
                      )}
                    </small>
                  </div>

                  <div className="external-live-team external-live-team-right">
                    <span className="external-live-kicker">
                      {externalBattingTeamIndex === 1 ? "BATTING" : "TEAM 2"}
                    </span>
                    <span className="external-live-crest">
                      {initials(externalTeamNames[1] ?? "Team 2")}
                    </span>
                    <strong>
                      {cleanProviderText(externalTeamNames[1] ?? "Team 2")}
                    </strong>
                    <b>
                      {externalScoreLabel(
                        externalTeamScore(1) ?? {
                          runs: null,
                          wickets: null,
                          overs: null,
                          inning: null,
                        },
                      )}
                    </b>
                    <small>
                      {externalTeamScore(1)?.overs
                        ? externalTeamScore(1)!.overs + " OVERS"
                        : "OVERS N/A"}
                    </small>
                  </div>
                </div>

                <div className="external-live-score-footer">
                  <span>
                    {cleanProviderText(
                      selectedExternalMatch.venue ?? "Venue not supplied",
                    )}
                  </span>
                  <span>
                    {cleanProviderText(
                      selectedExternalMatch.matchType?.toUpperCase() ??
                        "CRICKET",
                    )}{" "}
                    ·{" "}
                    {cleanProviderText(
                      selectedExternalMatch.status ?? "Status unavailable",
                    )}
                  </span>
                  <span>
                    {externalFeedStale
                      ? "SHOWING LAST CACHED DATA"
                      : "PROVIDER DATA SNAPSHOT"}
                  </span>
                </div>
                <p className="external-live-disclaimer">
                  {externalMatchSummary?.hasBallByBall
                    ? "Verified provider deliveries are connected for this match. The ball tracker and over predictions use the imported delivery feed."
                    : "This provider feed currently supplies score snapshots. Match chat, Ask the Match, leaderboard and AI match-state notes are linked to this real match; ball tracking and over predictions need verified provider deliveries."}
                </p>
              </section>
            )}

            {selectedExternalMatch?.internalMatchId && (
              <section
                className="external-fan-zone"
                aria-labelledby="external-fan-zone-title"
              >
                <div className="external-fan-zone-heading">
                  <div>
                    <p className="section-label">REAL MATCH · FAN EXPERIENCE</p>
                    <h2 id="external-fan-zone-title">Join this match</h2>
                    <p>
                      Chat, ask match questions and follow this match's
                      community leaderboard.
                    </p>
                  </div>
                  <span className="external-match-context">
                    {cleanProviderText(selectedExternalMatch.name)}
                  </span>
                </div>

                {externalFanError && (
                  <div className="external-fan-error" role="status">
                    {externalFanError}
                  </div>
                )}

                <div className="external-live-features">
                  <section className="external-fan-panel">
                    <div className="panel-heading">
                      <div>
                        <p className="section-label">
                          VERIFIED PROVIDER DELIVERIES
                        </p>
                        <h3>Real-match ball tracker</h3>
                      </div>
                      <span className="feed-count">
                        {externalBalls.length} RECENT
                      </span>
                    </div>
                    {externalMatchSummary?.hasBallByBall ? (
                      <>
                        <div
                          className="over-track"
                          aria-label="Real match deliveries in current over"
                        >
                          {externalRecentOver.length > 0 ? (
                            externalRecentOver.map((ball) => (
                              <div className="delivery-item" key={ball.seq}>
                                <span
                                  className={
                                    "delivery-chip " +
                                    (ball.wicket?.countsAsWicket
                                      ? "chip-wicket"
                                      : ball.batterRuns === 6
                                        ? "chip-six"
                                        : ball.batterRuns === 4
                                          ? "chip-four"
                                          : "")
                                  }
                                >
                                  {ballLabel(ball)}
                                </span>
                                <small>
                                  {ball.overIndex + 1}.{ball.legalBallNumber}
                                </small>
                              </div>
                            ))
                          ) : (
                            <div className="empty-track">
                              <span className="track-pulse" />
                              <span>
                                Waiting for verified deliveries from the
                                provider.
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="ball-feed external-provider-ball-feed">
                          {[...externalBalls]
                            .reverse()
                            .slice(0, 12)
                            .map((ball) => (
                              <article className="feed-row" key={ball.seq}>
                                <span className="feed-over">
                                  {ball.overIndex + 1}.{ball.legalBallNumber}
                                </span>
                                <span
                                  className={
                                    "feed-result " +
                                    (ball.wicket?.countsAsWicket
                                      ? "result-wicket"
                                      : ball.batterRuns === 6
                                        ? "result-six"
                                        : ball.batterRuns === 4
                                          ? "result-four"
                                          : "")
                                  }
                                >
                                  {ballLabel(ball)}
                                </span>
                                <div className="feed-description">
                                  <strong>
                                    {ball.wicket?.countsAsWicket
                                      ? ball.wicket.playerOut
                                      : ball.batter}
                                  </strong>
                                  <span>{ballDescription(ball)}</span>
                                </div>
                                <span className="feed-total">
                                  +{ball.totalRuns}
                                </span>
                              </article>
                            ))}
                        </div>
                      </>
                    ) : (
                      <div className="external-score-empty">
                        Verified ball-by-ball ingestion is not active for this
                        match yet. The provider's Fantasy endpoint must be
                        enabled and its delivery format validated first.
                      </div>
                    )}
                  </section>

                  <section className="external-fan-panel">
                    <div className="prediction-heading">
                      <div>
                        <p className="section-label">
                          PREDICT REAL MATCH OVERS
                        </p>
                        <h3>Predict the next over</h3>
                      </div>
                      <span className="prediction-flag">+10 PTS</span>
                    </div>
                    {externalMatchSummary?.hasBallByBall ? (
                      <>
                        <p className="prediction-copy">
                          {externalMatchSummary.predictionOpen
                            ? "Predict how many runs the batting team will score in over " +
                              externalMatchSummary.predictionOver +
                              "."
                            : "Predictions open after the current over is complete."}
                        </p>
                        <form onSubmit={submitExternalPrediction}>
                          <div
                            className="bucket-options"
                            role="group"
                            aria-label="Choose the real-match runs range"
                          >
                            {["0-5", "6-10", "11+"].map((bucket) => (
                              <button
                                type="button"
                                key={bucket}
                                className={
                                  externalPredictionBucket === bucket
                                    ? "bucket-selected"
                                    : ""
                                }
                                aria-pressed={
                                  externalPredictionBucket === bucket
                                }
                                onClick={() =>
                                  setExternalPredictionBucket(bucket)
                                }
                              >
                                {bucket}
                                <small>RUNS</small>
                              </button>
                            ))}
                          </div>
                          <button
                            className="button-primary full-button"
                            type="submit"
                            disabled={
                              !user ||
                              externalPredictionBusy ||
                              !externalMatchSummary.predictionsEnabled ||
                              !externalMatchSummary.predictionOpen ||
                              externalMatchSummary.status !== "live"
                            }
                          >
                            {externalPredictionBusy
                              ? "SAVING…"
                              : externalMatchSummary.predictionOpen
                                ? "LOCK REAL-MATCH PREDICTION"
                                : "WINDOW LOCKED"}{" "}
                            <span>↗</span>
                          </button>
                        </form>
                        {externalPredictionNotice && (
                          <p className="microcopy">
                            {externalPredictionNotice}
                          </p>
                        )}
                        {!user && (
                          <p className="microcopy">
                            Sign in to predict this match.
                          </p>
                        )}
                      </>
                    ) : (
                      <div className="external-score-empty">
                        Over predictions are disabled until verified delivery
                        data is connected. Score snapshots alone cannot
                        determine each over's actual runs.
                      </div>
                    )}
                  </section>
                </div>

                <div className="external-fan-grid">
                  <section className="external-fan-panel">
                    <div className="chat-heading">
                      <div>
                        <p className="section-label">
                          MATCH-SPECIFIC DISCUSSION
                        </p>
                        <h3>Fan conversation</h3>
                      </div>
                      <span className="online-count">
                        <i /> {externalChat.length} MESSAGES
                      </span>
                    </div>
                    <div
                      className="chat-list external-chat-list"
                      aria-live="polite"
                      aria-relevant="additions"
                    >
                      {externalChat.length > 0 ? (
                        externalChat.slice(-14).map((message) => (
                          <article className="chat-message" key={message.id}>
                            <span className="chat-avatar">
                              {initials(message.userName)}
                            </span>
                            <div className="chat-message-body">
                              <div className="chat-message-meta">
                                <strong>{message.userName}</strong>
                                <time>{formatTime(message.createdAt)}</time>
                              </div>
                              <p>{message.text}</p>
                            </div>
                          </article>
                        ))
                      ) : (
                        <div className="chat-empty">
                          <span>✦</span>
                          <p>
                            Be the first to start this match's conversation.
                          </p>
                        </div>
                      )}
                    </div>
                    <form className="chat-form" onSubmit={submitExternalChat}>
                      <label
                        className="visually-hidden"
                        htmlFor="external-chat-input"
                      >
                        Write a message for this match
                      </label>
                      <input
                        id="external-chat-input"
                        value={externalChatText}
                        onChange={(event) =>
                          setExternalChatText(event.target.value)
                        }
                        maxLength={400}
                        placeholder={
                          user
                            ? "Share your match reaction…"
                            : "Sign in to join the crowd"
                        }
                        disabled={!user || externalChatBusy}
                      />
                      <button
                        type="submit"
                        aria-label="Send match message"
                        disabled={
                          !user || externalChatBusy || !externalChatText.trim()
                        }
                      >
                        {externalChatBusy ? "…" : "↑"}
                      </button>
                    </form>
                    <p className="microcopy">
                      Messages are scoped to this match and checked by Gemini
                      moderation.
                    </p>
                  </section>

                  <section className="external-fan-panel">
                    <div className="chat-heading">
                      <div>
                        <p className="section-label">
                          GROUNDED IN PROVIDER SCORE DATA
                        </p>
                        <h3>Ask this match</h3>
                      </div>
                      <span className="ai-live-tag">GEMINI</span>
                    </div>
                    <p className="external-ask-description">
                      Ask about the supplied teams, score, wickets, overs or
                      match status. The current free score feed does not include
                      verified delivery detail.
                    </p>
                    <form
                      className="ask-form"
                      onSubmit={submitExternalQuestion}
                    >
                      <label
                        className="visually-hidden"
                        htmlFor="external-ask-input"
                      >
                        Ask a question about this real match
                      </label>
                      <textarea
                        id="external-ask-input"
                        value={externalQuestion}
                        onChange={(event) =>
                          setExternalQuestion(event.target.value)
                        }
                        maxLength={500}
                        minLength={8}
                        rows={3}
                        placeholder="Summarise the current match situation."
                        disabled={!user || externalAskBusy}
                      />
                      <button
                        className="button-primary full-button"
                        type="submit"
                        disabled={
                          !user ||
                          externalAskBusy ||
                          externalQuestion.trim().length < 8
                        }
                      >
                        {externalAskBusy ? "THINKING…" : "ASK ABOUT THIS MATCH"}{" "}
                        <span>✧</span>
                      </button>
                    </form>
                    {externalAnswer && (
                      <div className="answer-card" aria-live="polite">
                        <span className="answer-label">
                          MATCH ANSWER <b>· SNAPSHOT #{externalAnswerSeq}</b>
                        </span>
                        <p>{externalAnswer}</p>
                      </div>
                    )}
                    {!user && (
                      <p className="microcopy">
                        Sign in to ask this match a question.
                      </p>
                    )}
                  </section>
                </div>

                <div className="external-fan-grid external-fan-grid-lower">
                  <section className="external-fan-panel">
                    <div className="leaderboard-heading">
                      <div>
                        <p className="section-label">THIS MATCH ONLY</p>
                        <h3>Fan leaderboard</h3>
                      </div>
                      <span className="leaderboard-crown">♛</span>
                    </div>
                    {externalLeaderboard.length > 0 ? (
                      <div className="leaderboard-list">
                        {externalLeaderboard.slice(0, 8).map((entry, index) => (
                          <div className="leaderboard-row" key={entry.userId}>
                            <span
                              className={
                                "leader-rank " +
                                (index === 0 ? "rank-first" : "")
                              }
                            >
                              {String(index + 1).padStart(2, "0")}
                            </span>
                            <span className="leader-avatar">
                              {initials(entry.name)}
                            </span>
                            <strong>{entry.name}</strong>
                            <span className="leader-points">
                              {entry.points} <small>PTS</small>
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="leaderboard-empty">
                        The real-match leaderboard will populate once verified
                        delivery data enables scored prediction rounds.
                      </p>
                    )}
                  </section>

                  <section className="external-fan-panel">
                    <div className="commentary-heading">
                      <div>
                        <p className="section-label">SCORE-SNAPSHOT CONTEXT</p>
                        <h3>AI match updates</h3>
                      </div>
                      <span className="ai-live-tag">GEMINI</span>
                    </div>
                    {externalCommentary.length > 0 ? (
                      <div className="commentary-list" aria-live="polite">
                        {[...externalCommentary]
                          .reverse()
                          .slice(0, 6)
                          .map((item) => (
                            <article className="commentary-item" key={item.id}>
                              <span className="commentary-spark">✧</span>
                              <div>
                                <p>{item.text}</p>
                                <span>
                                  INNINGS {item.innings} · SNAPSHOT #
                                  {item.sourceSeq}
                                </span>
                              </div>
                            </article>
                          ))}
                      </div>
                    ) : (
                      <div className="commentary-empty">
                        <span>✧</span>
                        <p>
                          AI match-state notes appear after meaningful score
                          changes.
                        </p>
                        <small>
                          Requires GEMINI_API_KEY and GEMINI_MODEL on the API
                          server.
                        </small>
                      </div>
                    )}
                  </section>
                </div>

                <div className="external-feature-limit">
                  <div>
                    <strong>
                      {externalMatchSummary?.hasBallByBall
                        ? "Verified delivery tracking is active for this match."
                        : "Ball tracker and over predictions are safely locked for this match."}
                    </strong>
                    <span>
                      {externalMatchSummary?.hasBallByBall
                        ? "Genuine provider deliveries are persisted and streamed. Prediction points are scored from the completed delivery record for each over."
                        : "The currentMatches API supplies score snapshots, not verified deliveries. These features activate only after the provider's Fantasy Ball-by-Ball feed is configured and validated."}
                    </span>
                  </div>
                  <span className="external-feature-lock">
                    {externalMatchSummary?.hasBallByBall
                      ? "DELIVERY FEED ACTIVE"
                      : "VERIFIED BALL FEED REQUIRED"}
                  </span>
                </div>
              </section>
            )}
          </>
        )}

        {!externalFeedLoading && !externalFeedError && (
          <section
            className="external-feed-section completed-results-section"
            aria-labelledby="completed-results-title"
          >
            <div className="external-feed-heading">
              <div>
                <p className="section-label">
                  REAL-WORLD CRICKET · FINAL RESULTS
                </p>
                <h2 id="completed-results-title">
                  Recent completed real matches
                </h2>
                <p className="external-feed-subtitle">
                  {externalFeedStale
                    ? "Showing the last cached CricketData results. They may be out of date."
                    : "Completed results from CricketData stay available whether you are exploring live cricket or the demo simulator."}
                </p>
              </div>
              <span className="external-feed-status feed-available">
                <i /> {completedExternalMatches.length} COMPLETED
                {externalFeedStale ? " · CACHED" : ""}
              </span>
            </div>
            <div
              className="external-match-list completed-match-list"
              aria-label="Recent completed real cricket matches"
            >
              {completedExternalMatches.length === 0 ? (
                <div className="external-score-empty">
                  No completed matches are included in the provider's current
                  feed yet.
                </div>
              ) : (
                completedExternalMatches.map((item) => {
                  const isExpanded = expandedCompletedMatchId === item.id;

                  return (
                    <article
                      className={
                        "external-match-option completed-match-card" +
                        (isExpanded ? " completed-match-expanded" : "")
                      }
                      key={item.id}
                    >
                      <button
                        className="completed-match-trigger"
                        type="button"
                        aria-expanded={isExpanded}
                        aria-controls={"completed-match-details-" + item.id}
                        onClick={() =>
                          setExpandedCompletedMatchId(
                            isExpanded ? null : item.id,
                          )
                        }
                      >
                        <span className="external-state-tag state-completed">
                          COMPLETED
                        </span>
                        <strong>{cleanProviderText(item.name)}</strong>
                        <span className="external-match-meta">
                          {cleanProviderText(
                            item.matchType?.toUpperCase() ?? "CRICKET",
                          )}{" "}
                          ·{" "}
                          {item.teams.map(cleanProviderText).join(" vs ") ||
                            "Teams not supplied"}
                        </span>
                        <span className="external-match-scoreline">
                          {item.score.length > 0
                            ? item.score
                                .map(
                                  (score) =>
                                    (score.inning
                                      ? cleanProviderText(score.inning) + ": "
                                      : "") +
                                    externalScoreLabel(score) +
                                    (score.overs
                                      ? " (" + score.overs + " ov)"
                                      : ""),
                                )
                                .join("  ·  ")
                            : "Final score not supplied"}
                        </span>
                        <span className="external-match-capability">
                          {cleanProviderText(item.status ?? "Match completed")}
                        </span>
                        <span className="completed-match-action">
                          {isExpanded ? "HIDE DETAILS" : "VIEW DETAILS"}
                        </span>
                      </button>
                      {isExpanded && (
                        <div
                          className="completed-match-details"
                          id={"completed-match-details-" + item.id}
                        >
                          <div className="completed-match-detail-row">
                            <span>Result</span>
                            <strong>
                              {cleanProviderText(
                                item.status ?? "Match completed",
                              )}
                            </strong>
                          </div>
                          <div className="completed-match-detail-row">
                            <span>Venue</span>
                            <strong>
                              {cleanProviderText(
                                item.venue ?? "Venue not supplied",
                              )}
                            </strong>
                          </div>
                          <div className="completed-match-detail-row">
                            <span>Format</span>
                            <strong>
                              {item.matchType?.toUpperCase() ?? "CRICKET"}
                            </strong>
                          </div>
                          {item.score.length > 0 && (
                            <div className="completed-match-innings">
                              <span>INNINGS SCORECARD</span>
                              {item.score.map((score, index) => (
                                <div
                                  className="completed-match-innings-row"
                                  key={score.inning ?? index}
                                >
                                  <span>
                                    {cleanProviderText(
                                      score.inning ?? "Innings " + (index + 1),
                                    )}
                                  </span>
                                  <strong>
                                    {externalScoreLabel(score)}
                                    {score.overs
                                      ? " (" + score.overs + " ov)"
                                      : ""}
                                  </strong>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>
            <p className="external-provider-note">
              Source: CricketData.org · This section shows completed matches
              included in the provider's current feed.
            </p>
          </section>
        )}

        {notice && (
          <div className="notice-banner" role="status">
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice("")}
              aria-label="Dismiss message"
            >
              ×
            </button>
          </div>
        )}

        {!showLiveMode &&
        (loading || (!showDemoMode && externalFeedLoading)) ? (
          <section className="loading-card" aria-live="polite">
            <div className="loading-orbit" />
            <p>
              {externalFeedLoading && !showLiveMode
                ? "Checking for an active real match…"
                : "Connecting to the demo match engine…"}
            </p>
          </section>
        ) : !showLiveMode && (apiState === "offline" || !match) ? (
          <section className="error-card" role="alert">
            <span className="error-icon">!</span>
            <h2>Match centre unavailable</h2>
            <p>
              {notice ||
                "The API is not responding. Start the API and database, then refresh this page."}
            </p>
            <button
              className="button-primary"
              type="button"
              onClick={() => window.location.reload()}
            >
              TRY AGAIN <span>↻</span>
            </button>
          </section>
        ) : showDemoMode && match ? (
          <>
            <div className="demo-mode-banner">
              <span>
                {experienceMode === "demo"
                  ? "OPTIONAL DEMO MODE"
                  : "AUTOMATIC DEMO FALLBACK"}
              </span>
              <strong>Simulator-powered practice match</strong>
              <small>
                {experienceMode === "demo"
                  ? "You switched to the simulator to explore ball tracking, predictions, chat and AI features. Real-match data remains separate."
                  : externalFeedError
                    ? "The live cricket provider is unavailable. The simulator is active so the match centre remains demonstrable."
                    : "No active external live match is available right now. The simulator is active until a real match appears."}
              </small>
            </div>
            <section
              className="match-card demo-match-card"
              aria-labelledby="match-title"
            >
              <div className="match-card-top">
                <div className="match-badge">
                  <span className="live-dot" /> DEMO SIMULATOR
                </div>
                <div className="match-meta">
                  {match.format} <span>•</span> DEMO INNINGS {match.innings}{" "}
                  <span>•</span> CYCLE {match.cycle + 1}
                </div>
                <div className="match-seq">
                  FEED #{String(match.latestSeq).padStart(4, "0")}
                </div>
              </div>

              <div className="match-card-body">
                <div className="team-side team-batting">
                  <span className="team-kicker">BATTING NOW</span>
                  <div className="team-identity">
                    <span className="team-crest crest-indigo">
                      {battingTeam?.shortName.slice(0, 3) ?? "BAT"}
                    </span>
                    <div>
                      <h2>{battingTeam?.name ?? "Batting team"}</h2>
                      <span className="team-caption">ON THE CREASE</span>
                    </div>
                  </div>
                </div>

                <div className="score-centre">
                  <div className="score-ball" aria-hidden="true">
                    <span className="score-ball-seam" />
                  </div>
                  <div className="score-line">
                    <strong aria-live="polite" aria-atomic="true">
                      {match.score.runs}
                      <span>/</span>
                      {match.score.wickets}
                    </strong>
                    <span className="innings-marker">
                      {match.score.overs} <small>OV</small>
                    </span>
                  </div>
                  <div className="score-detail-row">
                    <span>
                      RUN RATE <b>{match.score.runRate.toFixed(2)}</b>
                    </span>
                    <span>
                      EXTRAS <b>{match.score.extras}</b>
                    </span>
                    <span>
                      LEGAL BALLS <b>{match.score.legalBalls}</b>
                    </span>
                  </div>
                </div>

                <div className="team-side team-bowling">
                  <span className="team-kicker">BOWLING NOW</span>
                  <div className="team-identity">
                    <span className="team-crest crest-coral">
                      {bowlingTeam?.shortName.slice(0, 3) ?? "BWL"}
                    </span>
                    <div>
                      <h2>{bowlingTeam?.name ?? "Bowling team"}</h2>
                      <span className="team-caption">UNDER PRESSURE</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="match-card-bottom">
                <span id="match-title">{match.title}</span>
                <span className="match-bottom-right">
                  NEXT PREDICTION WINDOW{" "}
                  <b>
                    {match.predictionOpen
                      ? "OVER " + match.predictionOver
                      : "AFTER OVER " + match.predictionOver}
                  </b>
                </span>
              </div>
            </section>

            <div className="content-grid">
              <div className="primary-column">
                <section
                  className="panel over-panel"
                  aria-labelledby="over-title"
                >
                  <div className="panel-heading">
                    <div>
                      <p className="section-label">THE CURRENT SPELL</p>
                      <h2 id="over-title">
                        Over in focus{" "}
                        <span>
                          {recentOver.length > 0
                            ? String(recentOver[0].overIndex + 1).padStart(
                                2,
                                "0",
                              )
                            : "01"}
                        </span>
                      </h2>
                    </div>
                    <span className="panel-live-tag">
                      <i /> BALL TRACKER
                    </span>
                  </div>

                  <div
                    className="over-track"
                    aria-label="Recent deliveries in the current over"
                  >
                    {recentOver.length > 0 ? (
                      recentOver.map((ball) => (
                        <div className="delivery-item" key={ball.seq}>
                          <span
                            className={
                              "delivery-chip " +
                              (ball.wicket?.countsAsWicket
                                ? "chip-wicket"
                                : ball.batterRuns === 6
                                  ? "chip-six"
                                  : ball.batterRuns === 4
                                    ? "chip-four"
                                    : "")
                            }
                          >
                            {ballLabel(ball)}
                          </span>
                          <small>
                            {ball.overIndex + 1}.{ball.legalBallNumber}
                          </small>
                        </div>
                      ))
                    ) : (
                      <div className="empty-track">
                        <span className="track-pulse" />
                        <span>Waiting for the first delivery of this over</span>
                      </div>
                    )}
                  </div>

                  {latestBall && (
                    <div className="last-delivery">
                      <span className="last-delivery-icon">
                        {ballLabel(latestBall)}
                      </span>
                      <div>
                        <span className="last-delivery-label">
                          LATEST DELIVERY · #{latestBall.seq}
                        </span>
                        <p>{ballDescription(latestBall)}</p>
                      </div>
                      <span className="delivery-time">
                        {formatTime(latestBall.occurredAt)}
                      </span>
                    </div>
                  )}
                </section>

                <section
                  className="panel feed-panel"
                  aria-labelledby="feed-title"
                >
                  <div className="panel-heading">
                    <div>
                      <p className="section-label">EVERY DELIVERY COUNTS</p>
                      <h2 id="feed-title">
                        Ball-by-ball <span>feed</span>
                      </h2>
                    </div>
                    <span className="feed-count">{balls.length} RECENT</span>
                  </div>

                  {balls.length > 0 ? (
                    <div className="ball-feed">
                      {[...balls].reverse().map((ball) => (
                        <article className="feed-row" key={ball.seq}>
                          <span className="feed-over">
                            {ball.overIndex + 1}.{ball.legalBallNumber}
                          </span>
                          <span
                            className={
                              "feed-result " +
                              (ball.wicket?.countsAsWicket
                                ? "result-wicket"
                                : ball.batterRuns === 6
                                  ? "result-six"
                                  : ball.batterRuns === 4
                                    ? "result-four"
                                    : "")
                            }
                          >
                            {ballLabel(ball)}
                          </span>
                          <div className="feed-description">
                            <strong>
                              {ball.wicket?.countsAsWicket
                                ? ball.wicket.playerOut
                                : ball.batter}
                            </strong>
                            <span>{ballDescription(ball)}</span>
                          </div>
                          <span className="feed-total">+{ball.totalRuns}</span>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <div className="empty-state">
                      <span>◌</span>
                      <p>The first delivery will appear here.</p>
                    </div>
                  )}
                </section>

                <section
                  className="mini-stats-grid"
                  aria-label="Live match information"
                >
                  <div className="mini-stat-card">
                    <span className="mini-stat-icon">◎</span>
                    <span className="mini-stat-label">CURRENT INNINGS</span>
                    <strong>
                      {match.innings}
                      <small> / 2</small>
                    </strong>
                    <span className="mini-stat-note">T20 match format</span>
                  </div>
                  <div className="mini-stat-card">
                    <span className="mini-stat-icon">↗</span>
                    <span className="mini-stat-label">SCORING PACE</span>
                    <strong>
                      {match.score.runRate.toFixed(2)}
                      <small> RPO</small>
                    </strong>
                    <span className="mini-stat-note">Runs per over</span>
                  </div>
                  <div className="mini-stat-card">
                    <span className="mini-stat-icon">◷</span>
                    <span className="mini-stat-label">BALL SEQUENCE</span>
                    <strong>{match.latestSeq.toLocaleString()}</strong>
                    <span className="mini-stat-note">Persisted deliveries</span>
                  </div>
                </section>
              </div>

              <aside className="secondary-column">
                <section className="panel side-panel">
                  <div
                    className="tab-switch"
                    role="tablist"
                    aria-label="Fan and AI panels"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={tab === "fans"}
                      className={tab === "fans" ? "tab-active" : ""}
                      onClick={() => setTab("fans")}
                    >
                      <span>✦</span> FAN ZONE
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={tab === "intelligence"}
                      className={tab === "intelligence" ? "tab-active" : ""}
                      onClick={() => setTab("intelligence")}
                    >
                      <span>✧</span> AI DESK
                    </button>
                  </div>

                  {tab === "fans" ? (
                    <div className="tab-content">
                      <section
                        className="prediction-box"
                        aria-labelledby="prediction-title"
                      >
                        <div className="prediction-heading">
                          <div>
                            <p className="section-label">MAKE YOUR CALL</p>
                            <h3 id="prediction-title">Predict the over</h3>
                          </div>
                          <span className="prediction-flag">+10 PTS</span>
                        </div>
                        <p className="prediction-copy">
                          {match.predictionOpen
                            ? "How many runs will " +
                              (battingTeam?.shortName ?? "the batting side") +
                              " score in over " +
                              match.predictionOver +
                              "?"
                            : "Prediction window opens after over " +
                              match.predictionOver +
                              " is complete."}
                        </p>
                        <form onSubmit={submitPrediction}>
                          <div
                            className="bucket-options"
                            role="group"
                            aria-label="Choose a runs range"
                          >
                            {["0-5", "6-10", "11+"].map((bucket) => (
                              <button
                                type="button"
                                key={bucket}
                                className={
                                  predictionBucket === bucket
                                    ? "bucket-selected"
                                    : ""
                                }
                                aria-pressed={predictionBucket === bucket}
                                onClick={() => setPredictionBucket(bucket)}
                              >
                                {bucket}
                                <small>RUNS</small>
                              </button>
                            ))}
                          </div>
                          <button
                            className="button-primary full-button"
                            type="submit"
                            disabled={
                              predictionBusy ||
                              match.status !== "live" ||
                              !match.predictionOpen
                            }
                          >
                            {predictionBusy
                              ? "SAVING…"
                              : match.predictionOpen
                                ? "LOCK MY PREDICTION"
                                : "WINDOW LOCKED"}{" "}
                            <span>↗</span>
                          </button>
                        </form>
                        <p className="microcopy">
                          One prediction per fan per over. Locks on the first
                          delivery.
                        </p>
                      </section>

                      <section
                        className="chat-section"
                        aria-labelledby="chat-title"
                      >
                        <div className="chat-heading">
                          <div>
                            <p className="section-label">THE CROWD IS HERE</p>
                            <h3 id="chat-title">Fan conversation</h3>
                          </div>
                          <span className="online-count">
                            <i /> {chat.length} MESSAGES
                          </span>
                        </div>
                        <div
                          className="chat-list"
                          aria-live="polite"
                          aria-relevant="additions"
                        >
                          {chat.length > 0 ? (
                            chat.slice(-12).map((message) => (
                              <article
                                className="chat-message"
                                key={message.id}
                              >
                                <span className="chat-avatar">
                                  {initials(message.userName)}
                                </span>
                                <div className="chat-message-body">
                                  <div className="chat-message-meta">
                                    <strong>{message.userName}</strong>
                                    <time>{formatTime(message.createdAt)}</time>
                                  </div>
                                  <p>{message.text}</p>
                                </div>
                              </article>
                            ))
                          ) : (
                            <div className="chat-empty">
                              <span>✦</span>
                              <p>
                                Quiet before the roar. Start the conversation.
                              </p>
                            </div>
                          )}
                        </div>
                        <form className="chat-form" onSubmit={submitChat}>
                          <label
                            className="visually-hidden"
                            htmlFor="chat-input"
                          >
                            Write a fan message
                          </label>
                          <input
                            id="chat-input"
                            value={chatText}
                            onChange={(event) =>
                              setChatText(event.target.value)
                            }
                            maxLength={400}
                            placeholder={
                              user
                                ? "Share your match reaction…"
                                : "Sign in to join the crowd"
                            }
                            disabled={!user || chatBusy}
                          />
                          <button
                            type="submit"
                            aria-label="Send message"
                            disabled={!user || chatBusy || !chatText.trim()}
                          >
                            {chatBusy ? "…" : "↑"}
                          </button>
                        </form>
                        <p className="microcopy">
                          Community chat is checked by AI moderation.
                        </p>
                      </section>

                      <section
                        className="leaderboard-section"
                        aria-labelledby="leaderboard-title"
                      >
                        <div className="leaderboard-heading">
                          <div>
                            <p className="section-label">PLAY THE MOMENTS</p>
                            <h3 id="leaderboard-title">Fan leaderboard</h3>
                          </div>
                          <span className="leaderboard-crown">♛</span>
                        </div>
                        {leaderboard.length > 0 ? (
                          <div className="leaderboard-list">
                            {leaderboard.slice(0, 5).map((entry, index) => (
                              <div
                                className="leaderboard-row"
                                key={entry.userId}
                              >
                                <span
                                  className={
                                    "leader-rank " +
                                    (index === 0 ? "rank-first" : "")
                                  }
                                >
                                  {String(index + 1).padStart(2, "0")}
                                </span>
                                <span className="leader-avatar">
                                  {initials(entry.name)}
                                </span>
                                <strong>{entry.name}</strong>
                                <span className="leader-points">
                                  {entry.points} <small>PTS</small>
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="leaderboard-empty">
                            Your first prediction can put you on the board.
                          </p>
                        )}
                      </section>
                    </div>
                  ) : (
                    <div className="tab-content ai-tab-content">
                      <section className="ask-box" aria-labelledby="ask-title">
                        <div className="ai-orb" aria-hidden="true">
                          <span>✧</span>
                        </div>
                        <p className="section-label">GROUNDED IN THIS MATCH</p>
                        <h3 id="ask-title">Ask the match.</h3>
                        <p className="ask-description">
                          Ask about the score, recent deliveries or current
                          match situation. Answers use saved match data, not
                          guesswork.
                        </p>
                        <form className="ask-form" onSubmit={submitQuestion}>
                          <label
                            className="visually-hidden"
                            htmlFor="ask-input"
                          >
                            Ask a question about the match
                          </label>
                          <textarea
                            id="ask-input"
                            value={question}
                            onChange={(event) =>
                              setQuestion(event.target.value)
                            }
                            maxLength={500}
                            minLength={8}
                            rows={3}
                            placeholder="What has changed in the last over?"
                            disabled={!user || askBusy}
                          />
                          <button
                            className="button-primary full-button"
                            type="submit"
                            disabled={
                              !user || askBusy || question.trim().length < 8
                            }
                          >
                            {askBusy ? "THINKING…" : "ASK KRIKBUZZ AI"}{" "}
                            <span>✧</span>
                          </button>
                        </form>
                        {answer && (
                          <div className="answer-card" aria-live="polite">
                            <span className="answer-label">
                              MATCH ANSWER <b>· DATA SEQ #{answerSeq}</b>
                            </span>
                            <p>{answer}</p>
                          </div>
                        )}
                        {!user && (
                          <p className="microcopy">
                            Sign in to ask the match a question.
                          </p>
                        )}
                      </section>

                      <section
                        className="commentary-section"
                        aria-labelledby="commentary-title"
                      >
                        <div className="commentary-heading">
                          <div>
                            <p className="section-label">
                              THE GAME, IN CONTEXT
                            </p>
                            <h3 id="commentary-title">AI commentary</h3>
                          </div>
                          <span className="ai-live-tag">GEMINI</span>
                        </div>
                        {commentary.length > 0 ? (
                          <div className="commentary-list" aria-live="polite">
                            {[...commentary]
                              .reverse()
                              .slice(0, 8)
                              .map((item) => (
                                <article
                                  className="commentary-item"
                                  key={item.id}
                                >
                                  <span className="commentary-spark">✧</span>
                                  <div>
                                    <p>{item.text}</p>
                                    <span>
                                      INNINGS {item.innings} · BALL #
                                      {item.sourceSeq}
                                    </span>
                                  </div>
                                </article>
                              ))}
                          </div>
                        ) : (
                          <div className="commentary-empty">
                            <span>✧</span>
                            <p>
                              AI commentary appears for boundaries, wickets and
                              completed overs.
                            </p>
                            <small>
                              Requires GEMINI_API_KEY and GEMINI_MODEL on the
                              API server.
                            </small>
                          </div>
                        )}
                      </section>
                    </div>
                  )}
                </section>
              </aside>
            </div>
          </>
        ) : null}
      </main>

      <footer className="app-footer">
        <a className="footer-brand" href="/">
          KRIKBUZZ<span>LIVE</span>
        </a>
        <span>
          BUILT FOR THE LOVE OF CRICKET <i>•</i> EVERY BALL HAS A STORY
        </span>
        <span className="footer-secure">◈ SECURE MATCH CENTRE</span>
      </footer>

      {authOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setAuthOpen(false);
          }}
        >
          <section
            className="auth-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="auth-title"
          >
            <button
              className="modal-close"
              type="button"
              onClick={() => setAuthOpen(false)}
              aria-label="Close sign in"
            >
              ×
            </button>
            <div className="modal-mark">
              <span>✦</span>
            </div>
            <p className="section-label">JOIN THE MATCH</p>
            <h2 id="auth-title">
              {authMode === "login" ? "Welcome back." : "Get in the game."}
            </h2>
            <p className="auth-subtitle">
              {authMode === "login"
                ? "Sign in to predict, chat and ask the match."
                : "Create your fan account and join the live crowd."}
            </p>
            <div className="auth-mode-switch">
              <button
                className={authMode === "login" ? "mode-active" : ""}
                type="button"
                onClick={() => {
                  setAuthMode("login");
                  setAuthError("");
                }}
              >
                SIGN IN
              </button>
              <button
                className={authMode === "signup" ? "mode-active" : ""}
                type="button"
                onClick={() => {
                  setAuthMode("signup");
                  setAuthError("");
                }}
              >
                CREATE ACCOUNT
              </button>
            </div>
            <form className="auth-form" onSubmit={submitAuth}>
              {authMode === "signup" && (
                <label>
                  YOUR NAME
                  <input
                    value={authName}
                    onChange={(event) => setAuthName(event.target.value)}
                    minLength={2}
                    maxLength={60}
                    required
                    autoComplete="name"
                  />
                </label>
              )}
              <label>
                EMAIL ADDRESS
                <input
                  type="email"
                  value={authEmail}
                  onChange={(event) => setAuthEmail(event.target.value)}
                  maxLength={254}
                  required
                  autoComplete="email"
                />
              </label>
              <label>
                PASSWORD
                <input
                  type="password"
                  value={authPassword}
                  onChange={(event) => setAuthPassword(event.target.value)}
                  minLength={authMode === "signup" ? 8 : 1}
                  maxLength={72}
                  required
                  autoComplete={
                    authMode === "signup" ? "new-password" : "current-password"
                  }
                />
              </label>
              <button
                className="button-primary full-button"
                type="submit"
                disabled={authBusy}
              >
                {authBusy
                  ? "PLEASE WAIT…"
                  : authMode === "login"
                    ? "SIGN IN TO KRIKBUZZ"
                    : "CREATE FAN ACCOUNT"}{" "}
                <span>↗</span>
              </button>
            </form>
            {authError && (
              <p className="auth-error" role="alert">
                {authError}
              </p>
            )}
            <p className="auth-footnote">
              Your sign-in token is kept in this page session and is not written
              to browser storage.
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
