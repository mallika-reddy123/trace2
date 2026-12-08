import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Activity,
  ArrowDownRight,
  ArrowLeftRight,
  ArrowRight,
  BadgeCheck,
  Bell,
  Boxes,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clock3,
  Eye,
  FilePlus2,
  Fingerprint,
  FlaskConical,
  GitBranch,
  Layers3,
  LockKeyhole,
  MapPin,
  Menu,
  Search,
  ShieldCheck,
  Sparkles,
  WandSparkles,
  X,
} from "lucide-react";

type Report = {
  id: string;
  kind: "lost" | "found";
  category: string;
  color: string;
  description: string;
  location: string;
  occurredAt: string;
  imageUrl: string | null;
  demo: boolean;
};
type Evidence = {
  kind: string;
  label: string;
  weight?: string;
  severity?: string;
};
type Candidate = Report & {
  score: number;
  status: string;
  supporting: Evidence[];
  contradictory: Evidence[];
  missing: Evidence[];
  nextStep: string;
};
type Investigation = {
  lost: Report;
  candidates: Candidate[];
  abstained: boolean;
  threshold: number;
  scoreNote: string;
  suggested: Candidate | null;
};
type Claim = {
  id: string;
  lost_id: string;
  found_id: string;
  status: string;
  created_at: string;
};
type Agent = {
  agent: string;
  status: string;
  summary: string;
  created_at: string;
};
type Metrics = {
  dataset: string;
  sampleCount: number;
  top1: number;
  recallAt3: number;
  precision: number;
  falsePositiveRate: number;
  falseNegativeRate: number;
  abstentionRate: number;
  latencyMs: number;
  geminiRequests: number;
  traceFalsePositives: number;
  pairs: {
    label: string;
    expected: boolean;
    trace: number;
    baseline: number;
    abstained: boolean;
  }[];
  baselineFalsePositives: number;
  note: string;
};
type Page =
  | "overview"
  | "investigation"
  | "reports"
  | "evaluation"
  | "agents"
  | "settings"
  | "recovery";
type ReportForm = {
  kind: "lost" | "found";
  category: string;
  color: string;
  description: string;
  location: string;
  occurredAt: string;
  distinctive: string;
  question: string;
  answer: string;
  imageData: string;
  shareImage: boolean;
};

const api = async <T,>(url: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Something went wrong.");
  return body as T;
};

const navItems: { key: Page; label: string; icon: typeof Layers3 }[] = [
  { key: "overview", label: "Case overview", icon: Layers3 },
  { key: "investigation", label: "Evidence room", icon: GitBranch },
  { key: "reports", label: "Reports", icon: Boxes },
  { key: "evaluation", label: "Calibration lab", icon: FlaskConical },
  { key: "agents", label: "Agent trace", icon: Activity },
];

function App() {
  const [page, setPage] = useState<Page>("overview");
  const [reports, setReports] = useState<Report[]>([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [lostId, setLostId] = useState("demo-lost-wallet");
  const [investigation, setInvestigation] = useState<Investigation | null>(
    null,
  );
  const [selectedId, setSelectedId] = useState("demo-found-match");
  const [config, setConfig] = useState<{
    mode: string;
    model: string;
    privacy: string;
    staffApprovalMode: string;
  } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [reportKind, setReportKind] = useState<"lost" | "found">("lost");
  const [claimLostId, setClaimLostId] = useState("");
  const [claimFoundId, setClaimFoundId] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [staffToken, setStaffToken] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [query, setQuery] = useState("");

  const refresh = async () => {
    const [dashboard, metricData, system] = await Promise.all([
      api<{ reports: Report[]; claims: Claim[]; agents: Agent[] }>(
        "/api/dashboard",
      ),
      api<Metrics>("/api/metrics"),
      api<{
        mode: string;
        model: string;
        privacy: string;
        staffApprovalMode: string;
      }>("/api/config"),
    ]);
    setReports(dashboard.reports);
    setClaims(dashboard.claims);
    setAgents(dashboard.agents);
    setMetrics(metricData);
    setConfig(system);
    if (
      !dashboard.reports.some(
        (report) => report.id === lostId && report.kind === "lost",
      )
    ) {
      const firstLost = dashboard.reports.find(
        (report) => report.kind === "lost",
      );
      if (firstLost) setLostId(firstLost.id);
    }
  };

  useEffect(() => {
    void refresh().catch((reason: Error) => setError(reason.message));
  }, []);
  useEffect(() => {
    let active = true;
    api<Investigation>(`/api/matches?lost_id=${encodeURIComponent(lostId)}`)
      .then((result) => {
        if (active) {
          setInvestigation(result);
          if (
            !result.candidates.some((candidate) => candidate.id === selectedId)
          )
            setSelectedId(result.candidates[0]?.id || "");
        }
      })
      .catch((reason: Error) => {
        if (active) setError(reason.message);
      });
    return () => {
      active = false;
    };
  }, [lostId]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const lostReports = reports.filter((report) => report.kind === "lost");
  const selectedCandidate =
    investigation?.candidates.find(
      (candidate) => candidate.id === selectedId,
    ) || investigation?.candidates[0];
  const featuredLost = investigation?.lost;
  const filteredReports = useMemo(
    () =>
      reports.filter((report) =>
        `${report.category} ${report.description} ${report.location}`
          .toLowerCase()
          .includes(query.toLowerCase()),
      ),
    [reports, query],
  );
  const openReport = (kind?: "lost" | "found") => {
    setReportKind(kind || "lost");
    setClaimLostId(kind === "lost" ? lostId : "");
    setShowReport(true);
  };
  const openVerification = async (lost: string, found: string) => {
    setClaimLostId(lost);
    setClaimFoundId(found);
    setAnswer("");
    setQuestion("");
    try {
      const result = await api<{ question: string }>(
        `/api/challenge?lost_id=${encodeURIComponent(lost)}`,
      );
      setQuestion(result.question);
      setPage("recovery");
    } catch (reason) {
      setError((reason as Error).message);
    }
  };

  const submitClaim = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api<{ claim: Claim; message: string }>(
        "/api/claims",
        {
          method: "POST",
          body: JSON.stringify({
            lostId: claimLostId,
            foundId: claimFoundId,
            answer,
          }),
        },
      );
      setNotice(result.message);
      setAnswer("");
      setQuestion("");
      setClaimLostId("");
      setClaimFoundId("");
      await refresh();
      setPage("recovery");
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const advanceClaim = async (claim: Claim, action: "approve" | "confirm") => {
    setBusy(true);
    setError("");
    try {
      await api(`/api/claims/${claim.id}/${action}`, {
        method: "POST",
        headers:
          action === "approve" && staffToken
            ? { Authorization: `Bearer ${staffToken}` }
            : undefined,
        body: JSON.stringify(
          action === "approve" ? { humanApproval: true } : {},
        ),
      });
      setNotice(
        action === "approve"
          ? "Staff approval recorded. Handover is ready."
          : "Recovery confirmed by both parties.",
      );
      if (action === "approve") setStaffToken("");
      await refresh();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const currentPageLabel =
    navItems.find((item) => item.key === page)?.label ||
    (page === "recovery" ? "Recovery desk" : "New report");
  const selectPage = (next: Page) => {
    setPage(next);
    setMobileMenu(false);
    setError("");
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <aside
        id="workspace-sidebar"
        className={`sidebar ${mobileMenu ? "sidebar-open" : ""}`}
        aria-label="Campus workspace"
      >
        <button
          className="brand"
          onClick={() => selectPage("overview")}
          aria-label="TRACE home"
        >
          <span className="brand-mark">
            <span />
          </span>
          <span className="brand-name">
            trace<span className="brand-period">.</span>
          </span>
        </button>
        <div className="workspace-switch">
          <div className="campus-avatar">N</div>
          <div>
            <strong>Northfield campus</strong>
            <small>Recovery operations</small>
          </div>
          <ChevronDown size={14} />
        </div>
        <div className="nav-caption">WORKSPACE</div>
        <nav className="primary-nav" aria-label="Main navigation">
          {navItems.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              className={`nav-link ${page === key ? "nav-active" : ""}`}
              onClick={() => selectPage(key)}
              aria-current={page === key ? "page" : undefined}
            >
              <Icon size={16} strokeWidth={1.8} />
              <span>{label}</span>
              {key === "investigation" && (
                <span className="nav-count">{lostReports.length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="nav-caption cases-caption">
          OPEN CASES{" "}
          <span>{lostReports.length.toString().padStart(2, "0")}</span>
        </div>
        <nav className="case-links" aria-label="Open lost reports">
          {lostReports.slice(0, 4).map((report, index) => (
            <button
              key={report.id}
              className={`case-link ${lostId === report.id ? "case-link-active" : ""}`}
              onClick={() => {
                setLostId(report.id);
                selectPage("investigation");
              }}
            >
              <span className={`case-dot case-dot-${index % 3}`} />
              <span>
                <strong>{report.category}</strong>
                <small>{report.location}</small>
              </span>
              <ChevronRight size={13} />
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="privacy-status">
            <span className="privacy-pulse" />
            <div>
              <strong>Privacy vault</strong>
              <small>Isolated in local storage</small>
            </div>
            <LockKeyhole size={15} />
          </div>
          <button
            className="nav-link settings-link"
            onClick={() => selectPage("settings")}
            aria-current={page === "settings" ? "page" : undefined}
          >
            <ShieldCheck size={16} />
            <span>System settings</span>
          </button>
          <div className="profile-row">
            <div className="profile-avatar">AM</div>
            <div>
              <strong>Alex Morgan</strong>
              <small>Campus coordinator</small>
            </div>
            <ChevronDown size={14} />
          </div>
        </div>
      </aside>

      <main id="main-content" className="main-panel" tabIndex={-1}>
        <header className="topbar">
          <button
            className="icon-button mobile-menu-button"
            aria-label={mobileMenu ? "Close menu" : "Open menu"}
            aria-expanded={mobileMenu}
            aria-controls="workspace-sidebar"
            onClick={() => setMobileMenu(!mobileMenu)}
          >
            <Menu size={19} />
          </button>
          <div className="breadcrumbs">
            TRACE <ChevronRight size={13} /> <span>{currentPageLabel}</span>
          </div>
          <div className="topbar-right">
            <span className="mode-indicator">
              <span className="mode-dot" />
              {config?.mode === "gemini" ? "GEMINI ACTIVE" : "LOCAL DEMO"}
            </span>
            <button
              className="icon-button notification-button"
              aria-label="Notifications"
            >
              <Bell size={17} />
              <i />
            </button>
            <button className="new-report-button" onClick={() => openReport()}>
              <FilePlus2 size={15} /> New report
            </button>
          </div>
        </header>

        <div className="page-content">
          {error && (
            <div className="alert-banner" role="alert">
              <CircleAlert size={16} />
              <span>{error}</span>
              <button aria-label="Dismiss" onClick={() => setError("")}>
                <X size={15} />
              </button>
            </div>
          )}
          {page === "overview" && (
            <Overview
              reports={reports}
              claims={claims}
              investigation={investigation}
              metrics={metrics}
              onOpen={selectPage}
              onReport={openReport}
              onInvestigate={(id) => {
                setLostId(id);
                selectPage("investigation");
              }}
            />
          )}
          {page === "investigation" && (
            <InvestigationRoom
              lostReports={lostReports}
              lost={featuredLost}
              investigation={investigation}
              selected={selectedCandidate}
              selectedId={selectedId}
              onLost={setLostId}
              onSelect={setSelectedId}
              onVerify={openVerification}
              onReport={openReport}
            />
          )}
          {page === "reports" && (
            <ReportsPage
              reports={filteredReports}
              query={query}
              onQuery={setQuery}
              onReport={openReport}
              onInvestigate={(id) => {
                setLostId(id);
                selectPage("investigation");
              }}
            />
          )}
          {page === "evaluation" && <EvaluationPage metrics={metrics} />}
          {page === "agents" && <AgentsPage agents={agents} />}
          {page === "settings" && (
            <SettingsPage config={config} metrics={metrics} />
          )}
          {page === "recovery" && (
            <RecoveryPage
              claims={claims}
              reports={reports}
              lostId={claimLostId}
              foundId={claimFoundId}
              question={question}
              answer={answer}
              setAnswer={setAnswer}
              submit={submitClaim}
              onAdvance={advanceClaim}
              busy={busy}
              staffApprovalMode={config?.staffApprovalMode || "loopback-only"}
              staffToken={staffToken}
              setStaffToken={setStaffToken}
            />
          )}
        </div>
        <footer className="footer-line">
          <span>TRACE / TRUSTWORTHY RECOVERY</span>
          <span>
            SIMULATED CAMPUS DATA <i /> HUMAN REVIEW REQUIRED
          </span>
        </footer>
      </main>
      {showReport && (
        <ReportModal
          initialKind={reportKind}
          onClose={() => setShowReport(false)}
          onCreated={async (message, report) => {
            setShowReport(false);
            setNotice(message);
            await refresh();
            if (report.kind === "lost") {
              setLostId(report.id);
              setPage("investigation");
            } else setPage("reports");
          }}
        />
      )}
      {notice && (
        <div className="toast" role="status">
          <Check size={16} />
          {notice}
          <button
            onClick={() => setNotice("")}
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

function Overview({
  reports,
  claims,
  investigation,
  metrics,
  onOpen,
  onReport,
  onInvestigate,
}: {
  reports: Report[];
  claims: Claim[];
  investigation: Investigation | null;
  metrics: Metrics | null;
  onOpen: (page: Page) => void;
  onReport: (kind?: "lost" | "found") => void;
  onInvestigate: (id: string) => void;
}) {
  const recovered = claims.filter(
    (claim) => claim.status === "recovered",
  ).length;
  const candidate =
    investigation?.candidates.find((item) => item.id === "demo-found-match") ||
    investigation?.candidates[0];
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-mark" /> MONDAY, DECEMBER 08, 2026{" "}
            <span className="heading-separator" aria-hidden="true">
              /
            </span>{" "}
            NORTHFIELD
          </div>
          <h1>
            Good morning, Alex<span className="heading-comma">.</span>
          </h1>
          <p>
            One detail can change everything. Here’s what deserves a closer
            look.
          </p>
        </div>
        <button className="quiet-button" onClick={() => onOpen("agents")}>
          <Activity size={15} /> Live system <span className="live-dot" />
        </button>
      </div>
      <div className="stats-strip">
        <Metric
          label="OPEN REPORTS"
          value={String(reports.length).padStart(2, "0")}
          detail="Across campus"
          icon={<Boxes size={16} />}
        />
        <Metric
          label="POTENTIAL LINKS"
          value={String(
            investigation?.candidates.filter((item) => item.score >= 48)
              .length || 0,
          ).padStart(2, "0")}
          detail="Above review threshold"
          icon={<GitBranch size={16} />}
        />
        <Metric
          label="SAFELY RETURNED"
          value={String(recovered).padStart(2, "0")}
          detail="Human-approved"
          icon={<BadgeCheck size={16} />}
        />
        <Metric
          label="LAB SAMPLE"
          value={`${metrics?.sampleCount ?? "—"}`}
          detail="Synthetic labeled pairs"
          icon={<FlaskConical size={16} />}
        />
      </div>
      <div className="section-label">
        <span>THE CASEBOARD</span>
        <span className="section-rule" />
        <span aria-hidden="true">01 — 03</span>
      </div>
      <section className="feature-case">
        <div
          className="case-art wallet-art"
          aria-label="Illustration of a green canvas wallet"
        >
          <div className="art-grid" />
          <div className="wallet-object">
            <div className="wallet-seam" />
            <div className="wallet-stamp">
              Nº
              <br />
              048
            </div>
            <div className="wallet-buckle" />
          </div>
          <div className="art-label">FIELD SKETCH / OBJECT 048</div>
          <span className="art-coordinate">
            44°58′N
            <br />
            93°16′W
          </span>
          <span className="art-scribble">
            observed
            <br />
            not assumed
          </span>
        </div>
        <div className="feature-copy">
          <div className="feature-topline">
            <span className="case-number">
              CASE 048 <i /> LOST / WALLET
            </span>
            <span className="synthetic-tag">SYNTHETIC SCENARIO</span>
          </div>
          <h2>
            Two wallets.
            <br />
            <em>One crucial detail.</em>
          </h2>
          <p>
            A near-identical find looked convincing. TRACE caught a
            protected-detail conflict and surfaced a stronger lead instead.
          </p>
          <div className="case-signal">
            <div className="signal-icon">
              <Fingerprint size={19} />
            </div>
            <div>
              <span>INVESTIGATION STATUS</span>
              <strong>
                {candidate
                  ? `${candidate.score}% compatibility · needs human review`
                  : "Investigating candidates"}
              </strong>
            </div>
            <ArrowDownRight size={17} />
          </div>
          <div className="feature-actions">
            <button
              className="primary-button"
              onClick={() => onInvestigate("demo-lost-wallet")}
            >
              Open investigation <ArrowRight size={15} />
            </button>
            <button
              className="text-button"
              onClick={() => onOpen("evaluation")}
            >
              See how it scored <ChevronRight size={14} />
            </button>
          </div>
        </div>
        <div className="feature-index" aria-hidden="true">
          <span>01</span>
          <span className="index-line" />
          <span>03</span>
        </div>
      </section>
      <div className="below-grid">
        <section className="recent-section">
          <div className="block-heading">
            <div>
              <div className="eyebrow">INCOMING SIGNALS</div>
              <h3>Recent reports</h3>
            </div>
            <button className="text-button" onClick={() => onOpen("reports")}>
              All reports <ArrowRight size={14} />
            </button>
          </div>
          <div className="recent-list">
            {reports.slice(0, 4).map((report, index) => (
              <button
                className="recent-row"
                key={report.id}
                onClick={() =>
                  report.kind === "lost"
                    ? onInvestigate(report.id)
                    : onOpen("reports")
                }
              >
                <span className={`item-thumb thumb-${index % 4}`}>
                  <ObjectIcon category={report.category} />
                </span>
                <span className="recent-info">
                  <strong>{report.category}</strong>
                  <small>{report.description}</small>
                </span>
                <span className={`type-pill ${report.kind}`}>
                  {report.kind}
                </span>
                <span className="recent-location">
                  <MapPin size={12} />
                  {report.location}
                </span>
                <ChevronRight size={14} />
              </button>
            ))}
          </div>
        </section>
        <section className="signal-section">
          <div className="block-heading">
            <div>
              <div className="eyebrow">WHY TRACE IS DIFFERENT</div>
              <h3>Similarity isn’t proof.</h3>
            </div>
            <span className="sparkle-mark">
              <Sparkles size={16} />
            </span>
          </div>
          <p>
            Every suggestion is an argument you can inspect: what aligns, what
            conflicts, and what we still don’t know.
          </p>
          <div className="signal-points">
            <div>
              <span className="point-icon support-icon">
                <Check size={13} />
              </span>
              <span>
                <strong>Evidence, not vibes</strong>
                <small>Each score comes with its working.</small>
              </span>
            </div>
            <div>
              <span className="point-icon private-icon">
                <LockKeyhole size={13} />
              </span>
              <span>
                <strong>Secrets stay secret</strong>
                <small>Ownership clues never go public.</small>
              </span>
            </div>
            <div>
              <span className="point-icon human-icon">
                <Eye size={13} />
              </span>
              <span>
                <strong>People make the call</strong>
                <small>No automated release of property.</small>
              </span>
            </div>
          </div>
          <button
            className="text-button lab-link"
            onClick={() => onOpen("evaluation")}
          >
            Explore the calibration lab <ArrowRight size={14} />
          </button>
        </section>
      </div>
      <div className="quick-actions">
        <span>ADD A SIGNAL</span>
        <button onClick={() => onReport("lost")}>
          <span>−</span> I lost something <ArrowRight size={14} />
        </button>
        <button onClick={() => onReport("found")}>
          <span>+</span> I found something <ArrowRight size={14} />
        </button>
      </div>
    </>
  );
}

function Metric({
  label,
  value,
  detail,
  icon,
}: {
  label: string;
  value: string;
  detail: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="metric-cell">
      <span className="metric-icon">{icon}</span>
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value}</div>
      <div className="metric-detail">{detail}</div>
    </div>
  );
}

function ObjectIcon({ category }: { category: string }) {
  const normalized = category.toLowerCase();
  return (
    <span aria-hidden="true">
      {normalized.includes("wallet")
        ? "▰"
        : normalized.includes("book")
          ? "▤"
          : normalized.includes("head")
            ? "⌒"
            : normalized.includes("bottle")
              ? "◍"
              : normalized.includes("bag")
                ? "▧"
                : normalized.includes("id")
                  ? "▭"
                  : "◇"}
    </span>
  );
}

function InvestigationRoom({
  lostReports,
  lost,
  investigation,
  selected,
  selectedId,
  onLost,
  onSelect,
  onVerify,
  onReport,
}: {
  lostReports: Report[];
  lost?: Report;
  investigation: Investigation | null;
  selected?: Candidate;
  selectedId: string;
  onLost: (id: string) => void;
  onSelect: (id: string) => void;
  onVerify: (lost: string, found: string) => void;
  onReport: (kind?: "lost" | "found") => void;
}) {
  return (
    <>
      <div className="page-heading investigation-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-mark" /> INVESTIGATION ROOM{" "}
            <span className="heading-separator" aria-hidden="true">
              /
            </span>{" "}
            CASE FILE
          </div>
          <h1>
            Follow the evidence<span className="heading-comma">.</span>
          </h1>
          <p>
            Every lead comes with its reasoning. Every contradiction stays
            visible.
          </p>
        </div>
        <label className="case-select-label">
          <span>INVESTIGATING</span>
          <select
            value={lost?.id || ""}
            onChange={(event) => onLost(event.target.value)}
            aria-label="Choose lost report"
          >
            {lostReports.map((item) => (
              <option value={item.id} key={item.id}>
                {item.category} / {item.location}
              </option>
            ))}
          </select>
          <ChevronDown size={14} />
        </label>
      </div>
      {!lost ? (
        <EmptyState
          title="No lost reports yet"
          action={() => onReport("lost")}
        />
      ) : (
        <>
          <div className="investigation-layout">
            <section className="evidence-workbench">
              <div className="workbench-top">
                <div>
                  <span className="case-number">
                    CASE / {lost.id.slice(0, 8).toUpperCase()}
                  </span>
                  <span className="type-pill lost">LOST REPORT</span>
                </div>
                <span className="workbench-time">
                  <Clock3 size={12} />
                  {new Date(lost.occurredAt).toLocaleString([], {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </span>
              </div>
              <div className="object-comparison">
                <ObjectPanel
                  report={lost}
                  label="REPORTED LOST"
                  tone="lost-object"
                />
                <div className="compare-connector">
                  <ArrowLeftRight size={15} />
                  <span>COMPARE</span>
                </div>
                <ObjectPanel
                  report={selected}
                  label="CANDIDATE FOUND"
                  tone="found-object"
                />
                <div className="match-score">
                  <div className="score-number">
                    {selected ? selected.score : "—"}
                    <span>%</span>
                  </div>
                  <div className="score-label">
                    COMPATIBILITY
                    <br />
                    <b>NOT A PROBABILITY</b>
                  </div>
                </div>
              </div>
              <div className="evidence-graph-heading">
                <div>
                  <span className="eyebrow">THE EVIDENCE GRAPH</span>
                  <h3>What connects these objects?</h3>
                </div>
                <span className="graph-live">
                  <span /> LIVE ANALYSIS
                </span>
              </div>
              <EvidenceGraph lost={lost} candidate={selected} />
              <div className="evidence-columns">
                <EvidenceColumn
                  label="SUPPORTS"
                  icon={<Check size={13} />}
                  items={selected?.supporting || []}
                  kind="support"
                  empty="Nothing strongly supports this candidate yet."
                />
                <EvidenceColumn
                  label="CONTRADICTS"
                  icon={<CircleAlert size={13} />}
                  items={selected?.contradictory || []}
                  kind="conflict"
                  empty="No direct contradiction found."
                />
                <EvidenceColumn
                  label="STILL UNKNOWN"
                  icon={<Search size={13} />}
                  items={selected?.missing || []}
                  kind="unknown"
                  empty="All key evidence is present."
                />
              </div>
              <div className="next-step">
                <div className="next-step-mark">
                  <WandSparkles size={16} />
                </div>
                <div>
                  <span>RECOMMENDED NEXT STEP</span>
                  <strong>
                    {selected?.nextStep ||
                      "Select a candidate to inspect evidence."}
                  </strong>
                </div>
                <button
                  className="text-button"
                  onClick={() => selected && onVerify(lost.id, selected.id)}
                  disabled={!selected || selected.score < 48}
                >
                  Verify ownership <ArrowRight size={14} />
                </button>
              </div>
            </section>
            <aside className="candidate-rail">
              <div className="rail-heading">
                <div>
                  <span className="eyebrow">CANDIDATE QUEUE</span>
                  <h3>
                    {investigation?.candidates.length || 0} possible finds
                  </h3>
                </div>
                <span className="candidate-count">
                  {investigation?.candidates.filter((item) => item.score >= 48)
                    .length || 0}{" "}
                  REVIEW
                </span>
              </div>
              <div className="candidate-list">
                {investigation?.candidates.map((candidate, index) => (
                  <button
                    key={candidate.id}
                    onClick={() => onSelect(candidate.id)}
                    className={`candidate-card ${selectedId === candidate.id ? "candidate-selected" : ""}`}
                  >
                    <span
                      className={`candidate-art candidate-art-${index % 3}`}
                    >
                      <ObjectIcon category={candidate.category} />
                    </span>
                    <span className="candidate-card-copy">
                      <span className="candidate-card-title">
                        <strong>{candidate.category}</strong>
                        <span>{candidate.score}%</span>
                      </span>
                      <small>
                        {candidate.color} · {candidate.location}
                      </small>
                      <span className="candidate-evidence-line">
                        <i
                          className={
                            candidate.contradictory.length
                              ? "evidence-conflict-dot"
                              : "evidence-support-dot"
                          }
                        />
                        {candidate.contradictory.length
                          ? candidate.contradictory[0].label
                          : candidate.supporting[0]?.label ||
                            "Limited evidence"}
                      </span>
                    </span>
                    <ChevronRight size={14} />
                  </button>
                ))}
              </div>
              <div
                className={`abstain-box ${investigation?.abstained ? "abstain-active" : ""}`}
              >
                <span className="abstain-icon">
                  <CircleAlert size={16} />
                </span>
                <div>
                  <strong>
                    {investigation?.abstained
                      ? "Insufficient evidence"
                      : "Abstention stays on"}
                  </strong>
                  <small>
                    {investigation?.abstained
                      ? "Human review required. No match has been asserted."
                      : `TRACE does not assert a match below ${investigation?.threshold ?? 48}%.`}
                  </small>
                </div>
              </div>
              <button
                className="add-find-button"
                onClick={() => onReport("found")}
              >
                <FilePlus2 size={14} /> Report another found item
              </button>
            </aside>
          </div>
          <div className="privacy-footnote">
            <LockKeyhole size={13} />
            <span>
              Private identifying answers are checked server-side and never
              shown on this board.
            </span>
            <span className="footnote-link">
              Privacy vault active <i />
            </span>
          </div>
        </>
      )}
    </>
  );
}

function ObjectPanel({
  report,
  label,
  tone,
}: {
  report?: Report;
  label: string;
  tone: string;
}) {
  return (
    <div className={`object-panel ${tone}`}>
      <div className="object-panel-label">{label}</div>
      {report ? (
        <>
          <div
            className={`object-illustration ${report.category.toLowerCase().replace(/\s/g, "-")}`}
          >
            <ObjectIcon category={report.category} />
            {report.imageUrl && (
              <img
                src={report.imageUrl}
                alt={`${report.color} ${report.category} photo`}
              />
            )}
          </div>
          <div className="object-panel-title">
            {report.color} {report.category}
          </div>
          <div className="object-panel-description">{report.description}</div>
          <div className="object-panel-location">
            <MapPin size={12} />
            {report.location}
          </div>
        </>
      ) : (
        <div className="candidate-empty">
          <Search size={20} />
          <span>No candidate selected</span>
        </div>
      )}
    </div>
  );
}

function EvidenceGraph({
  lost,
  candidate,
}: {
  lost: Report;
  candidate?: Candidate;
}) {
  const nodes = [
    {
      key: "category",
      label: "CATEGORY",
      x: "13%",
      y: "27%",
      active: Boolean(candidate && candidate.category === lost.category),
      conflict: Boolean(candidate && candidate.category !== lost.category),
    },
    {
      key: "visual",
      label: "VISUAL ATTRIBUTES",
      x: "40%",
      y: "12%",
      active: Boolean(
        candidate?.supporting.some((item) => item.kind === "visual"),
      ),
      conflict: Boolean(
        candidate?.contradictory.some((item) => item.kind === "visual"),
      ),
    },
    {
      key: "description",
      label: "DESCRIPTION",
      x: "72%",
      y: "22%",
      active: Boolean(
        candidate?.supporting.some((item) => item.kind === "description"),
      ),
      conflict: false,
    },
    {
      key: "time",
      label: "TIME",
      x: "26%",
      y: "74%",
      active: Boolean(
        candidate?.supporting.some((item) => item.kind === "time"),
      ),
      conflict: Boolean(
        candidate?.contradictory.some((item) => item.kind === "time"),
      ),
    },
    {
      key: "location",
      label: "LOCATION",
      x: "57%",
      y: "82%",
      active: Boolean(
        candidate?.supporting.some((item) => item.kind === "location"),
      ),
      conflict: false,
    },
    {
      key: "distinctive",
      label: "PROTECTED DETAIL",
      x: "84%",
      y: "69%",
      active: Boolean(
        candidate?.supporting.some((item) => item.kind === "distinctive"),
      ),
      conflict: Boolean(
        candidate?.contradictory.some((item) => item.kind === "distinctive"),
      ),
    },
  ];
  return (
    <div
      className="graph-canvas"
      role="group"
      aria-label="Evidence graph connecting candidate and evidence types"
    >
      <svg
        className="graph-lines"
        viewBox="0 0 1000 300"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {nodes.map((node) => (
          <line
            key={node.key}
            x1={
              node.key === "category"
                ? 100
                : node.key === "visual"
                  ? 400
                  : node.key === "description"
                    ? 720
                    : node.key === "time"
                      ? 260
                      : node.key === "location"
                        ? 570
                        : 840
            }
            y1={
              node.key === "category"
                ? 81
                : node.key === "visual"
                  ? 36
                  : node.key === "description"
                    ? 66
                    : node.key === "time"
                      ? 222
                      : node.key === "location"
                        ? 246
                        : 207
            }
            x2="500"
            y2="150"
            className={
              node.conflict
                ? "edge-conflict"
                : node.active
                  ? "edge-active"
                  : "edge-muted"
            }
          />
        ))}
      </svg>
      <div className="graph-center">
        <span>
          <ObjectIcon category={lost.category} />
        </span>
        <small>LOST OBJECT</small>
      </div>
      {nodes.map((node) => (
        <div
          key={node.key}
          className={`graph-node ${node.active ? "node-active" : ""} ${node.conflict ? "node-conflict" : ""}`}
          style={{ left: node.x, top: node.y }}
        >
          <span className="graph-node-dot">
            {node.conflict ? "!" : node.active ? <Check size={10} /> : ""}
          </span>
          <span>{node.label}</span>
        </div>
      ))}
      <div className="graph-legend">
        <span>
          <i className="legend-agrees" /> agrees
        </span>
        <span>
          <i className="legend-conflict" /> conflict
        </span>
        <span>
          <i className="legend-open" /> unverified
        </span>
      </div>
    </div>
  );
}

function EvidenceColumn({
  label,
  icon,
  items,
  kind,
  empty,
}: {
  label: string;
  icon: React.ReactNode;
  items: Evidence[];
  kind: string;
  empty: string;
}) {
  return (
    <div className={`evidence-column evidence-${kind}`}>
      <div className="evidence-column-title">
        {icon}
        <span>{label}</span>
        <b>{items.length.toString().padStart(2, "0")}</b>
      </div>
      {items.length ? (
        items.map((item, index) => (
          <div className="evidence-item" key={`${item.kind}-${index}`}>
            <i />
            {item.label}
            <small>{item.weight || item.severity || item.kind}</small>
          </div>
        ))
      ) : (
        <div className="evidence-empty">{empty}</div>
      )}
    </div>
  );
}

function ReportsPage({
  reports,
  query,
  onQuery,
  onReport,
  onInvestigate,
}: {
  reports: Report[];
  query: string;
  onQuery: (value: string) => void;
  onReport: (kind?: "lost" | "found") => void;
  onInvestigate: (id: string) => void;
}) {
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-mark" /> CAMPUS INTAKE{" "}
            <span className="heading-separator" aria-hidden="true">
              /
            </span>{" "}
            REPORTS
          </div>
          <h1>
            Every report matters<span className="heading-comma">.</span>
          </h1>
          <p>
            Public descriptions are searchable. Ownership details stay sealed.
          </p>
        </div>
        <button className="primary-button" onClick={() => onReport()}>
          <FilePlus2 size={15} /> New report
        </button>
      </div>
      <div className="report-toolbar">
        <label className="search-box">
          <Search size={16} />
          <input
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="Search item, description, or location"
            aria-label="Search reports"
          />
          {query && (
            <button onClick={() => onQuery("")} aria-label="Clear search">
              <X size={14} />
            </button>
          )}
        </label>
        <span className="report-total" aria-live="polite" aria-atomic="true">
          {reports.length} PUBLIC REPORTS
        </span>
      </div>
      <div
        className="reports-table"
        role="region"
        aria-label="Public reports"
        tabIndex={0}
      >
        <table>
          <caption className="sr-only">Public lost-and-found reports</caption>
          <thead>
            <tr className="table-header">
              <th scope="col">Item / description</th>
              <th scope="col">Status</th>
              <th scope="col">Location</th>
              <th scope="col">Reported</th>
              <th scope="col">Classification</th>
            </tr>
          </thead>
          <tbody>
            {reports.map((report, index) => (
              <tr className="report-row" key={report.id}>
                <th scope="row" className="report-item-cell">
                  <div className="table-item">
                    <span className={`item-thumb thumb-${index % 4}`}>
                      <ObjectIcon category={report.category} />
                    </span>
                    {report.kind === "lost" ? (
                      <button
                        className="table-item-action"
                        type="button"
                        onClick={() => onInvestigate(report.id)}
                      >
                        <strong>
                          {report.color} {report.category}
                        </strong>
                        <small>{report.description}</small>
                      </button>
                    ) : (
                      <span className="table-item-copy">
                        <strong>
                          {report.color} {report.category}
                        </strong>
                        <small>{report.description}</small>
                      </span>
                    )}
                  </div>
                </th>
                <td>
                  <span className="status-label">
                    <i
                      className={`status-mark ${report.kind}`}
                      aria-hidden="true"
                    />
                    {report.kind === "lost" ? "Looking for" : "In custody"}
                  </span>
                </td>
                <td>
                  <span className="location-label">
                    <MapPin size={12} aria-hidden="true" />
                    {report.location}
                  </span>
                </td>
                <td>
                  <time dateTime={report.occurredAt}>
                    {new Date(report.occurredAt).toLocaleDateString()}
                  </time>
                </td>
                <td className="class-tag">
                  {report.demo ? "Demo record" : "Campus report"}
                </td>
              </tr>
            ))}
            {!reports.length && (
              <tr>
                <td className="empty-table" colSpan={5}>
                  No reports match that search.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="privacy-footnote">
        <LockKeyhole size={13} />
        <span>
          Public API responses omit private identifying details and verification
          answers.
        </span>
      </div>
    </>
  );
}

function EvaluationPage({ metrics }: { metrics: Metrics | null }) {
  if (!metrics) return <LoadingState />;
  const metricsList = [
    {
      label: "TOP-1 MATCH",
      value: `${metrics.top1}%`,
      note: "Positive cases ranked first among candidates",
    },
    {
      label: "RECALL @ 3",
      value: `${metrics.recallAt3}%`,
      note: "Ground-truth candidate appears in top three",
    },
    {
      label: "PRECISION",
      value: `${metrics.precision}%`,
      note: "Predicted matches that are labeled positive",
    },
    {
      label: "FALSE-POSITIVE RATE",
      value: `${metrics.falsePositiveRate}%`,
      note: "Negative pairs incorrectly promoted",
    },
    {
      label: "FALSE-NEGATIVE RATE",
      value: `${metrics.falseNegativeRate}%`,
      note: "Positive pairs below review threshold",
    },
    {
      label: "ABSTENTION RATE",
      value: `${metrics.abstentionRate}%`,
      note: "Cases deliberately sent to human review",
    },
    {
      label: "SCORING LATENCY",
      value: `${metrics.latencyMs} ms`,
      note: "Measured fixture ranking time",
    },
    {
      label: "GEMINI REQUESTS",
      value: String(metrics.geminiRequests),
      note: "Image-analysis requests in this API process",
    },
  ];
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-mark" /> MODEL ACCOUNTABILITY{" "}
            <span className="heading-separator" aria-hidden="true">
              /
            </span>{" "}
            LAB 01
          </div>
          <h1>
            Show your working<span className="heading-comma">.</span>
          </h1>
          <p>
            Same labeled records. Same threshold. No made-up benchmark wins.
          </p>
        </div>
        <span className="synthetic-tag prominent-tag">SYNTHETIC FIXTURE</span>
      </div>
      <div className="lab-warning">
        <FlaskConical size={17} />
        <span>
          <strong>{metrics.dataset}</strong>
          <small>{metrics.note}</small>
        </span>
        <span className="fixture-count">
          {metrics.sampleCount} LABELED PAIRS
        </span>
      </div>
      <div className="eval-metrics">
        {metricsList.map((item) => (
          <div className="eval-metric" key={item.label}>
            <span>{item.label}</span>
            <strong>{item.value}</strong>
            <small>{item.note}</small>
          </div>
        ))}
      </div>
      <section className="eval-comparison" aria-labelledby="comparison-title">
        <div className="eval-section-title">
          <div>
            <span className="eyebrow">THE BASELINE CHECK</span>
            <h3 id="comparison-title">Same cases. Different evidence.</h3>
          </div>
          <span className="score-disclaimer">
            Heuristic scores ≠ probabilities
          </span>
        </div>
        <table className="comparison-table">
          <caption className="sr-only">
            Labeled candidate pairs and heuristic scores for the baseline and
            TRACE.
          </caption>
          <thead>
            <tr className="comparison-head">
              <th scope="col">Labeled candidate pair</th>
              <th scope="col">Ground truth</th>
              <th scope="col">Keyword baseline</th>
              <th scope="col">TRACE evidence</th>
            </tr>
          </thead>
          <tbody>
            {metrics.pairs.map((pair, index) => (
              <tr className="comparison-row" key={`${pair.label}-${index}`}>
                <th scope="row">
                  <i
                    className={`pair-mark ${pair.expected ? "pair-positive" : "pair-negative"}`}
                    aria-hidden="true"
                  />
                  {pair.label}
                </th>
                <td
                  className={
                    pair.expected ? "truth-positive" : "truth-negative"
                  }
                >
                  {pair.expected ? "Match" : "Non-match"}
                </td>
                <td>
                  <ScoreBar score={pair.baseline} />
                </td>
                <td>
                  <ScoreBar score={pair.trace} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="baseline-note">
          <ArrowDownRight size={16} />
          <span>
            On this fixture, the keyword baseline promoted{" "}
            <strong>{metrics.baselineFalsePositives}</strong> negative pair(s);
            TRACE promoted <strong>{metrics.traceFalsePositives}</strong> on the
            same labels. Counts are descriptive of this fixture only.
          </span>
        </div>
      </section>
      <div className="calibration-callout">
        <span className="callout-shield">
          <ShieldCheck size={18} />
        </span>
        <div>
          <strong>Abstention is a feature, not a failure.</strong>
          <p>
            When evidence is incomplete or conflicting, TRACE says “Insufficient
            evidence — human review required.” No score authorizes a handover.
          </p>
        </div>
      </div>
    </>
  );
}

function ScoreBar({ score }: { score: number }) {
  return (
    <span className="score-bar-cell">
      <span className="score-bar" aria-hidden="true">
        <i style={{ width: `${score}%` }} />
      </span>
      <b>
        {score}
        <span className="sr-only"> out of 100</span>
      </b>
    </span>
  );
}

function AgentsPage({ agents }: { agents: Agent[] }) {
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-mark" /> ORCHESTRATION{" "}
            <span className="heading-separator" aria-hidden="true">
              /
            </span>{" "}
            RUN LOG
          </div>
          <h1>
            Every agent, accounted for<span className="heading-comma">.</span>
          </h1>
          <p>
            Small, inspectable jobs. Deterministic local agents; Gemini only
            when enabled.
          </p>
        </div>
        <span className="mode-indicator">
          <span className="mode-dot" />{" "}
          {agents.filter((agent) => agent.status === "complete").length}{" "}
          COMPLETED
        </span>
      </div>
      <div className="agent-architecture">
        <span className="eyebrow">INVESTIGATION PIPELINE</span>
        <div className="pipeline-line">
          {[
            "SUPERVISOR",
            "VISION",
            "RETRIEVAL",
            "EVIDENCE",
            "CONTRADICTION",
            "VERIFICATION",
            "RECOVERY",
          ].map((agent, index) => (
            <div className="pipeline-node" key={agent}>
              <span className={index === 0 ? "pipeline-primary" : ""}>
                {String(index + 1).padStart(2, "0")}
              </span>
              <strong>{agent}</strong>
              {index < 6 && <i />}
            </div>
          ))}
        </div>
      </div>
      <div className="run-log-heading">
        <div>
          <span className="eyebrow">EXECUTION TRACE</span>
          <h3>Recent agent runs</h3>
        </div>
        <span>{agents.length} EVENTS</span>
      </div>
      <div className="agent-timeline">
        {agents.map((agent, index) => (
          <div
            className="agent-event"
            key={`${agent.agent}-${agent.created_at}-${index}`}
          >
            <span className={`agent-event-dot ${agent.status}`} />
            <span className="agent-event-time">
              {new Date(agent.created_at).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
            <div className="agent-event-main">
              <strong>{agent.agent}</strong>
              <small>{agent.summary}</small>
            </div>
            <span className={`agent-status status-${agent.status}`}>
              {agent.status.replace("_", " ")}
            </span>
          </div>
        ))}
      </div>
      <div className="agent-note">
        <LockKeyhole size={15} />
        <span>
          Run summaries exclude claimant answers and private identifying
          details.
        </span>
      </div>
    </>
  );
}

function SettingsPage({
  config,
  metrics,
}: {
  config: {
    mode: string;
    model: string;
    privacy: string;
    staffApprovalMode: string;
  } | null;
  metrics: Metrics | null;
}) {
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-mark" /> SYSTEM{" "}
            <span className="heading-separator" aria-hidden="true">
              /
            </span>{" "}
            CONFIGURATION
          </div>
          <h1>
            Honest by design<span className="heading-comma">.</span>
          </h1>
          <p>
            Current configuration, visible at a glance. Service credentials stay
            server-side; staff keys are transient.
          </p>
        </div>
      </div>
      <div className="settings-layout">
        <section className="settings-section">
          <div className="settings-title">
            <Sparkles size={16} />
            <div>
              <strong>Vision analysis</strong>
              <small>Optional multimodal image understanding</small>
            </div>
            <span
              className={`setting-status ${config?.mode === "gemini" ? "enabled" : ""}`}
            >
              {config?.mode === "gemini" ? "ENABLED" : "LOCAL FALLBACK"}
            </span>
          </div>
          <div className="settings-detail">
            <span>Provider</span>
            <strong>
              {config?.mode === "gemini"
                ? "Google Gemini"
                : "Deterministic local analysis"}
            </strong>
          </div>
          <div className="settings-detail">
            <span>Model</span>
            <strong>{config?.model || "gemini-2.5-flash"}</strong>
          </div>
          <div className="settings-note">
            Set <code>GEMINI_API_KEY</code> on the API server to enable Gemini.
            Without a key, reports and matching continue locally. Requests are
            counted only when an image analysis request is attempted.
          </div>
        </section>
        <section className="settings-section">
          <div className="settings-title">
            <LockKeyhole size={16} />
            <div>
              <strong>Privacy vault</strong>
              <small>Server-side ownership detail storage</small>
            </div>
            <span className="setting-status enabled">ACTIVE</span>
          </div>
          <div className="settings-detail">
            <span>Storage</span>
            <strong>Local SQLite · private table</strong>
          </div>
          <div className="settings-detail">
            <span>Answer storage</span>
            <strong>Salted PBKDF2 digest · never returned</strong>
          </div>
          <div className="settings-note">
            {config?.privacy ||
              "Private details are isolated from public report responses."}{" "}
            Local demo storage is suitable for evaluation, not production
            personal data.
          </div>
        </section>
        <section className="settings-section">
          <div className="settings-title">
            <Activity size={16} />
            <div>
              <strong>System health</strong>
              <small>Transparent operational counters</small>
            </div>
            <span className="setting-status enabled">READY</span>
          </div>
          <div className="settings-detail">
            <span>Gemini requests</span>
            <strong>{metrics?.geminiRequests ?? 0}</strong>
          </div>
          <div className="settings-detail">
            <span>Upload limit</span>
            <strong>2 MB · PNG / JPEG / WebP</strong>
          </div>
          <div className="settings-detail">
            <span>Claim rate limit</span>
            <strong>5 attempts / 15 minutes</strong>
          </div>
          <div className="settings-detail">
            <span>Staff approval</span>
            <strong>
              {config?.staffApprovalMode === "token-required"
                ? "Bearer token required"
                : "Loopback-only demo"}
            </strong>
          </div>
        </section>
      </div>
    </>
  );
}

function RecoveryPage({
  claims,
  reports,
  lostId,
  foundId,
  question,
  answer,
  setAnswer,
  submit,
  onAdvance,
  busy,
  staffApprovalMode,
  staffToken,
  setStaffToken,
}: {
  claims: Claim[];
  reports: Report[];
  lostId: string;
  foundId: string;
  question: string;
  answer: string;
  setAnswer: (value: string) => void;
  submit: (event: FormEvent) => void;
  onAdvance: (claim: Claim, action: "approve" | "confirm") => void;
  busy: boolean;
  staffApprovalMode: string;
  staffToken: string;
  setStaffToken: (value: string) => void;
}) {
  const activeClaim = claims.find((claim) => claim.status !== "recovered");
  const getReport = (id: string) => reports.find((report) => report.id === id);
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-mark" /> SAFE HANDOVER{" "}
            <span className="heading-separator" aria-hidden="true">
              /
            </span>{" "}
            RECOVERY DESK
          </div>
          <h1>
            Return it with care<span className="heading-comma">.</span>
          </h1>
          <p>
            Prove ownership privately. Get human approval. Arrange a staffed
            handover.
          </p>
        </div>
        <span className="human-required-tag">
          <Eye size={13} /> HUMAN APPROVAL REQUIRED
        </span>
      </div>
      {lostId && foundId && question && (
        <section className="verification-panel">
          <div className="verification-lock">
            <Fingerprint size={22} />
          </div>
          <div className="verification-copy">
            <span className="eyebrow">PRIVATE OWNERSHIP CHECK</span>
            <h3>Only the owner should know.</h3>
            <p>
              This answer is checked on the server and is not shown to the
              finder or stored in an agent log.
            </p>
            <form onSubmit={submit}>
              <label htmlFor="ownership-answer">{question}</label>
              <input
                id="ownership-answer"
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
                autoComplete="off"
                required
                minLength={2}
                maxLength={200}
                placeholder="Your private answer"
              />
              <button className="primary-button" disabled={busy}>
                {busy ? "Checking…" : "Verify privately"}{" "}
                <ArrowRight size={14} />
              </button>
            </form>
          </div>
          <span className="vault-seal">
            <LockKeyhole size={15} /> SEALED
          </span>
        </section>
      )}
      {activeClaim && (
        <section className="handover-panel">
          <div className="handover-header">
            <div>
              <span className="eyebrow">ACTIVE RECOVERY</span>
              <h3>
                {getReport(activeClaim.lost_id)?.category || "Item"} handover
              </h3>
            </div>
            <span className={`claim-status status-${activeClaim.status}`}>
              {activeClaim.status.replaceAll("_", " ")}
            </span>
          </div>
          <div className="handover-route">
            <div>
              <span className="route-icon lost">
                <ObjectIcon
                  category={getReport(activeClaim.lost_id)?.category || ""}
                />
              </span>
              <span>
                <small>CLAIMANT</small>
                <strong>
                  {getReport(activeClaim.lost_id)?.category || "Lost item"}
                </strong>
              </span>
            </div>
            <span className="route-line">
              <ArrowRight size={14} />
            </span>
            <div>
              <span className="route-icon found">
                <ObjectIcon
                  category={getReport(activeClaim.found_id)?.category || ""}
                />
              </span>
              <span>
                <small>IN CUSTODY</small>
                <strong>
                  {getReport(activeClaim.found_id)?.location || "Campus desk"}
                </strong>
              </span>
            </div>
          </div>
          <div className="handover-steps">
            <span className="step-complete">
              <Check size={13} /> Private clue verified
            </span>
            <span
              className={
                activeClaim.status !== "pending_human_review"
                  ? "step-complete"
                  : ""
              }
            >
              <Eye size={13} /> Staff review
            </span>
            <span
              className={
                activeClaim.status === "recovered" ? "step-complete" : ""
              }
            >
              <CheckCheck size={13} /> Both parties confirm
            </span>
          </div>
          {activeClaim.status === "pending_human_review" && (
            <div className="staff-approval-controls">
              {staffApprovalMode === "token-required" && (
                <label className="staff-token-field">
                  Staff authorization token
                  <input
                    type="password"
                    autoComplete="off"
                    value={staffToken}
                    onChange={(event) => setStaffToken(event.target.value)}
                    maxLength={512}
                    aria-describedby="staff-token-help"
                  />
                  <small id="staff-token-help">
                    Sent only with this approval request and kept in memory.
                  </small>
                </label>
              )}
              <button
                className="primary-button"
                onClick={() => onAdvance(activeClaim, "approve")}
                disabled={
                  busy ||
                  (staffApprovalMode === "token-required" && !staffToken.trim())
                }
              >
                <BadgeCheck size={15} /> Record staff approval
              </button>
            </div>
          )}
          {activeClaim.status === "ready_for_handover" && (
            <button
              className="primary-button"
              onClick={() => onAdvance(activeClaim, "confirm")}
              disabled={busy}
            >
              <CheckCheck size={15} /> Confirm item returned
            </button>
          )}
        </section>
      )}
      {!lostId && !activeClaim && (
        <div className="recovery-empty">
          <div className="empty-seal">
            <ShieldCheck size={22} />
          </div>
          <h3>No recovery in progress</h3>
          <p>
            Open an evidence case and start a private ownership check when a
            candidate is strong enough.
          </p>
        </div>
      )}
      <div className="handover-guidance">
        <MapPin size={15} />
        <span>
          <strong>Meet at a staffed campus desk.</strong> TRACE records the safe
          handover status; it never exposes personal contact details.
        </span>
      </div>
      {claims
        .filter((claim) => claim.status === "recovered")
        .map((claim) => (
          <div className="recovered-row" key={claim.id}>
            <BadgeCheck size={16} />
            <span>
              <strong>
                {getReport(claim.lost_id)?.category} safely returned
              </strong>
              <small>
                Both parties confirmed ·{" "}
                {new Date(claim.created_at).toLocaleDateString()}
              </small>
            </span>
            <span>COMPLETE</span>
          </div>
        ))}
    </>
  );
}

function ReportModal({
  initialKind,
  onClose,
  onCreated,
}: {
  initialKind: "lost" | "found";
  onClose: () => void;
  onCreated: (message: string, report: Report) => void | Promise<void>;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const categoryRef = useRef<HTMLInputElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [form, setForm] = useState<ReportForm>({
    kind: initialKind,
    category: "",
    color: "",
    description: "",
    location: "",
    occurredAt: new Date().toISOString().slice(0, 16),
    distinctive: "",
    question: "",
    answer: "",
    imageData: "",
    shareImage: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const dialog = dialogRef.current;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    categoryRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const focusable = dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      const first = focusable.item(0);
      const last = focusable.item(focusable.length - 1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, []);
  const update = (key: keyof ReportForm, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));
  const upload = async (file?: File) => {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("Choose a PNG, JPEG, or WebP image.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError("Images must be smaller than 2 MB.");
      return;
    }
    const imageData = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Could not read the image."));
      reader.readAsDataURL(file);
    });
    update("imageData", imageData);
    setError("");
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api<{ report: Report; dna: { mode?: string } }>(
        "/api/reports",
        {
          method: "POST",
          body: JSON.stringify({
            kind: form.kind,
            category: form.category,
            color: form.color,
            description: form.description,
            location: form.location,
            occurredAt: new Date(form.occurredAt).toISOString(),
            privateDetails:
              form.kind === "lost"
                ? {
                    distinctive: form.distinctive,
                    question: form.question,
                    answer: form.answer,
                  }
                : {},
            imageData: form.imageData || null,
            shareImage: form.shareImage,
          }),
        },
      );
      const mode =
        result.dna?.mode === "gemini"
          ? "Gemini Object DNA created."
          : form.imageData
            ? "Object DNA saved with local fallback."
            : "Report saved. Add a photo later for visual analysis.";
      await onCreated(
        `${form.kind === "lost" ? "Lost" : "Found"} report saved. ${mode}${form.imageData && !form.shareImage ? " Photo remains private." : ""}`,
        result.report,
      );
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className="report-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-title"
        tabIndex={-1}
      >
        <div className="modal-heading">
          <div>
            <span className="eyebrow">CAMPUS INTAKE / NEW SIGNAL</span>
            <h2 id="report-title">
              Start a report<span>.</span>
            </h2>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close report form"
          >
            <X size={18} />
          </button>
        </div>
        <div className="kind-toggle" role="group" aria-label="Report type">
          <button
            type="button"
            className={form.kind === "lost" ? "selected" : ""}
            aria-pressed={form.kind === "lost"}
            onClick={() => update("kind", "lost")}
          >
            − I lost it
          </button>
          <button
            type="button"
            className={form.kind === "found" ? "selected" : ""}
            aria-pressed={form.kind === "found"}
            onClick={() => update("kind", "found")}
          >
            + I found it
          </button>
        </div>
        <form onSubmit={submit} className="report-form">
          <div className="form-two">
            <label>
              Object category
              <input
                ref={categoryRef}
                required
                maxLength={50}
                value={form.category}
                onChange={(event) => update("category", event.target.value)}
                placeholder="e.g. headphones, wallet"
              />
            </label>
            <label>
              Primary color
              <input
                required
                maxLength={40}
                value={form.color}
                onChange={(event) => update("color", event.target.value)}
                placeholder="e.g. forest green"
              />
            </label>
          </div>
          <label>
            Public description
            <textarea
              required
              maxLength={500}
              rows={3}
              value={form.description}
              onChange={(event) => update("description", event.target.value)}
              placeholder="Describe the item without revealing your private ownership clue."
            />
          </label>
          <div className="form-two">
            <label>
              Approximate location
              <input
                required
                maxLength={120}
                value={form.location}
                onChange={(event) => update("location", event.target.value)}
                placeholder="Building or campus area"
              />
            </label>
            <label>
              When was it {form.kind === "lost" ? "last seen" : "found"}?
              <input
                required
                type="datetime-local"
                value={form.occurredAt}
                onChange={(event) => update("occurredAt", event.target.value)}
              />
            </label>
          </div>
          <label className="upload-zone">
            <span className="upload-symbol">
              <FilePlus2 size={16} />
            </span>
            <span>
              <strong>
                {form.imageData ? "Image attached" : "Add an item photo"}
              </strong>
              <small>PNG, JPEG or WebP · up to 2 MB · private by default</small>
            </span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(event) => void upload(event.target.files?.[0])}
            />
          </label>
          {form.imageData && (
            <>
              <img
                className="upload-preview"
                src={form.imageData}
                alt="Selected item preview"
              />
              <label className="image-consent">
                <input
                  type="checkbox"
                  checked={form.shareImage}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      shareImage: event.target.checked,
                    }))
                  }
                />
                <span>
                  <strong>Allow finders to view this photo</strong>
                  <small>
                    Off by default. The image is still analyzed privately.
                  </small>
                </span>
              </label>
            </>
          )}
          {form.kind === "lost" && (
            <div className="private-form">
              <div className="private-form-heading">
                <LockKeyhole size={15} />
                <span>
                  <strong>PRIVATE OWNERSHIP CLUE</strong>
                  <small>
                    Never shown publicly. Used only for claimant verification.
                  </small>
                </span>
              </div>
              <label>
                Distinctive detail
                <input
                  required
                  minLength={3}
                  maxLength={300}
                  value={form.distinctive}
                  onChange={(event) =>
                    update("distinctive", event.target.value)
                  }
                  placeholder="A mark, lining, sticker, or contents"
                />
              </label>
              <label>
                Verification question
                <input
                  required
                  minLength={8}
                  maxLength={200}
                  value={form.question}
                  onChange={(event) => update("question", event.target.value)}
                  placeholder="Ask something only the owner can answer"
                />
              </label>
              <label>
                Expected answer
                <input
                  required
                  minLength={2}
                  maxLength={200}
                  autoComplete="off"
                  value={form.answer}
                  onChange={(event) => update("answer", event.target.value)}
                  placeholder="Stored as a one-way digest"
                />
              </label>
            </div>
          )}
          {error && (
            <div className="form-error" role="alert">
              <CircleAlert size={14} />
              {error}
            </div>
          )}
          <div className="form-submit-row">
            <span>
              <LockKeyhole size={13} />
              Private fields never enter public listings
            </span>
            <button className="primary-button" disabled={busy}>
              {busy ? "Saving…" : "Save report"} <ArrowRight size={14} />
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function EmptyState({ title, action }: { title: string; action: () => void }) {
  return (
    <div className="recovery-empty">
      <Search size={22} />
      <h3>{title}</h3>
      <button className="primary-button" onClick={action}>
        Create first report <ArrowRight size={14} />
      </button>
    </div>
  );
}
function LoadingState() {
  return (
    <div className="loading-state">
      <span className="loading-spinner" />
      Loading measured fixture results…
    </div>
  );
}

export default App;
