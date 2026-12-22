import { useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  ArrowDown,
  ArrowDownUp,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  Clipboard,
  ExternalLink,
  FileText,
  Link2,
  LoaderCircle,
  Moon,
  Plus,
  Search,
  ShieldCheck,
  Sun,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { ChartBarIcon } from "@heroicons/react/24/outline";
import { useUrls } from "./hooks/useUrls";
import { checkRedirect } from "./api/client";
import { ToastViewport } from "./components/ToastViewport";
import { UrlStatsModal } from "./components/UrlStatsModal";
import type { UrlRecord } from "./types/api";

type SortKey = "short_url" | "long_url" | "clicks" | "created_at" | "expires_at";
type SortDirection = "asc" | "desc";

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});

function formatDate(value: string | null) {
  return value ? dateFormatter.format(new Date(value)) : "Never";
}

function isValidWebUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function App() {
  const {
    urls,
    page,
    pageSize,
    total,
    loading,
    creating,
    deletingId,
    fetchUrls,
    createUrl,
    removeUrl,
    addToast,
  } = useUrls();
  const [longUrl, setLongUrl] = useState("");
  const [ttlDays, setTtlDays] = useState("30");
  const [submitted, setSubmitted] = useState(false);
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("created_at");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const [selectedUrl, setSelectedUrl] = useState<UrlRecord | null>(null);
  const [redirectingId, setRedirectingId] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [darkMode, setDarkMode] = useState(false);

  const urlValid = isValidWebUrl(longUrl.trim());
  const ttlNumber = Number(ttlDays);
  const ttlValid =
    ttlDays.trim() !== "" &&
    Number.isInteger(ttlNumber) &&
    ttlNumber >= 1 &&
    ttlNumber <= 365;
  const urlError =
    (submitted || longUrl.length > 0) && !urlValid
      ? "Enter a valid http:// or https:// URL."
      : "";
  const ttlError =
    (submitted || ttlDays !== "30") && !ttlValid
      ? "TTL must be a whole number between 1 and 365."
      : "";

  const sortedUrls = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = urls.filter(
      (url) =>
        !query ||
        url.short_code.toLowerCase().includes(query) ||
        url.short_url.toLowerCase().includes(query) ||
        url.long_url.toLowerCase().includes(query),
    );
    return filtered.sort((left, right) => {
      const a = left[sortKey] ?? "";
      const b = right[sortKey] ?? "";
      const comparison =
        typeof a === "number" && typeof b === "number"
          ? a - b
          : String(a).localeCompare(String(b));
      return sortDirection === "asc" ? comparison : -comparison;
    });
  }, [urls, search, sortKey, sortDirection]);

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    if (!urlValid || !ttlValid) return;
    try {
      await createUrl(longUrl.trim(), ttlNumber);
      setLongUrl("");
      setTtlDays("30");
      setSubmitted(false);
    } catch {
      // The store reports the request failure with a toast.
    }
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDirection((direction) => (direction === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDirection(key === "created_at" ? "desc" : "asc");
    }
  };

  const handleRedirect = async (url: UrlRecord) => {
    setRedirectingId(url.id);
    try {
      const { data } = await checkRedirect(url.short_code);
      window.location.assign(data.short_url);
    } catch (error) {
      const message =
        typeof error === "object" &&
        error !== null &&
        "message" in error &&
        typeof error.message === "string"
          ? error.message
          : "The short link could not be reached.";
      addToast(`Redirect check failed: ${message}`, "error");
      setRedirectingId(null);
    }
  };

  const handleCopy = async (url: UrlRecord) => {
    try {
      await navigator.clipboard.writeText(url.short_url);
      setCopiedId(url.id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      addToast("Clipboard access is unavailable in this browser.", "error");
    }
  };

  const openRow = (event: KeyboardEvent<HTMLTableRowElement>, url: UrlRecord) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setSelectedUrl(url);
    }
  };

  const lastPage = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className={`app-shell ${darkMode ? "dark-theme" : ""}`}>
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="Shortly home">
          <span className="brand-mark"><Link2 size={20} strokeWidth={2.6} /></span>
          <span>shortly<span className="brand-period">.</span></span>
        </a>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          <a className="nav-item active" href="#dashboard">
            <ChartBarIcon className="nav-hero-icon" />
            <span>Dashboard</span>
            <span className="nav-active-dot" />
          </a>
          <a
            className="nav-item"
            href="http://127.0.0.1:8000/docs"
            target="_blank"
            rel="noreferrer"
          >
            <FileText size={18} />
            <span>API docs</span>
            <ExternalLink className="nav-external" size={14} />
          </a>
        </nav>
        <div className="sidebar-bottom">
          <div className="secure-card">
            <div className="secure-icon"><ShieldCheck size={18} /></div>
            <div><strong>All systems go</strong><span>Your links are working normally.</span></div>
            <span className="status-dot" />
          </div>
          <div className="sidebar-user">
            <div className="avatar">JD</div>
            <div className="user-copy"><strong>Jordan Davis</strong><span>Personal workspace</span></div>
            <ChevronDown size={16} />
          </div>
        </div>
      </aside>

      <main className="main-content" id="dashboard">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><span className="crumb-slash">/</span><strong>Dashboard</strong></div>
          <div className="topbar-actions">
            <span className="live-indicator"><span className="status-dot" /> All systems operational</span>
            <button
              className="theme-toggle"
              onClick={() => setDarkMode((enabled) => !enabled)}
              aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              type="button"
            >
              {darkMode ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <div className="avatar avatar-small">JD</div>
          </div>
        </header>

        <div className="page-wrap">
          <section className="welcome-row">
            <div>
              <div className="welcome-overline"><span className="welcome-spark">✳</span> YOUR LINK HUB</div>
              <h1>Good afternoon, Jordan <span className="wave">✦</span></h1>
              <p>One place to manage links and see what’s getting clicked.</p>
            </div>
            <div className="total-links-card">
              <div className="total-icon"><Link2 size={18} /></div>
              <div><span>Total links</span><strong>{total.toLocaleString()}</strong></div>
              <TrendingUp className="total-trend" size={18} />
            </div>
          </section>

          <section className="create-card" aria-labelledby="create-heading">
            <div className="create-card-heading">
              <div className="create-icon"><Plus size={19} /></div>
              <div><h2 id="create-heading">Create a new short link</h2><p>Make your next link easy to share and track.</p></div>
            </div>
            <form className="create-form" onSubmit={handleCreate} noValidate>
              <div className={`floating-field url-field ${urlError ? "field-invalid" : ""} ${longUrl ? "has-value" : ""}`}>
                <input
                  id="long-url"
                  type="url"
                  value={longUrl}
                  placeholder=" "
                  autoComplete="url"
                  aria-invalid={Boolean(urlError)}
                  aria-describedby={urlError ? "url-error" : "url-hint"}
                  onChange={(event) => setLongUrl(event.target.value)}
                />
                <label htmlFor="long-url">Paste your long URL</label>
                <span className="field-icon"><Link2 size={17} /></span>
                <span className="field-hint" id={urlError ? "url-error" : "url-hint"}>
                  {urlError || "https://example.com/your-amazing-link"}
                </span>
              </div>
              <div className={`floating-field ttl-field ${ttlError ? "field-invalid" : ""} ${ttlDays ? "has-value" : ""}`}>
                <input
                  id="ttl-days"
                  type="number"
                  min={1}
                  max={365}
                  step={1}
                  value={ttlDays}
                  placeholder=" "
                  aria-invalid={Boolean(ttlError)}
                  aria-describedby={ttlError ? "ttl-error" : undefined}
                  onChange={(event) => setTtlDays(event.target.value)}
                />
                <label htmlFor="ttl-days">Expires in</label>
                <span className="ttl-suffix">days</span>
                {ttlError && <span className="field-hint" id="ttl-error">{ttlError}</span>}
              </div>
              <button className="create-button" type="submit" disabled={creating}>
                {creating ? <LoaderCircle className="spin" size={18} /> : <Plus size={18} />}
                <span>{creating ? "Creating…" : "Shorten URL"}</span>
                {!creating && <ArrowRight size={17} />}
              </button>
            </form>
            <div className="create-footnote"><ShieldCheck size={14} /> Links are secure and trackable <span>·</span> Default expiry is 30 days</div>
          </section>

          <section className="links-section" aria-labelledby="links-heading">
            <div className="section-heading">
              <div>
                <div className="section-kicker">LINK MANAGEMENT</div>
                <h2 id="links-heading">Your links <span className="count-pill">{total}</span></h2>
                <p>Keep an eye on your links and how they’re performing.</p>
              </div>
              <div className="table-controls">
                <label className="search-box">
                  <Search size={17} />
                  <input
                    type="search"
                    placeholder="Search links…"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    aria-label="Search links"
                  />
                  {search && <button onClick={() => setSearch("")} type="button" aria-label="Clear search"><X size={15} /></button>}
                </label>
                <span className="page-count">{total === 0 ? "0 links" : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total}`}</span>
              </div>
            </div>

            <div className="table-card">
              {loading ? (
                <div className="table-loading"><span className="spinner" /><span>Loading your links…</span></div>
              ) : urls.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-icon"><Link2 size={25} /></div>
                  <h3>No links yet</h3>
                  <p>Your shortened URLs will show up here. Create your first one above.</p>
                  <button type="button" onClick={() => document.getElementById("long-url")?.focus()}><Plus size={16} /> Create your first link</button>
                </div>
              ) : sortedUrls.length === 0 ? (
                <div className="empty-state search-empty">
                  <div className="empty-icon"><Search size={23} /></div>
                  <h3>No matching links</h3>
                  <p>Try a different search term.</p>
                </div>
              ) : (
                <>
                  <div className="table-scroll">
                    <table className="links-table">
                      <thead>
                        <tr>
                          <SortableHeader label="Short URL" sortKey="short_url" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
                          <SortableHeader label="Destination" sortKey="long_url" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
                          <SortableHeader label="Clicks" sortKey="clicks" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
                          <SortableHeader label="Created" sortKey="created_at" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
                          <SortableHeader label="Expires" sortKey="expires_at" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
                          <th className="actions-heading">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedUrls.map((url) => (
                          <tr
                            key={url.id}
                            onClick={(event) => {
                              if (!(event.target as HTMLElement).closest("button")) setSelectedUrl(url);
                            }}
                            onKeyDown={(event) => openRow(event, url)}
                            tabIndex={0}
                            aria-label={`View analytics for ${url.short_code}`}
                          >
                            <td>
                              <div className="short-url-cell">
                                <span className="link-symbol"><Link2 size={15} /></span>
                                <button
                                  className="short-url-button"
                                  title="Check link and follow redirect"
                                  type="button"
                                  onClick={() => void handleRedirect(url)}
                                >
                                  {redirectingId === url.id ? <LoaderCircle className="spin" size={14} /> : null}
                                  {url.short_url.replace(/^https?:\/\//, "")}
                                </button>
                                <button className="copy-button" type="button" aria-label="Copy short link" onClick={() => void handleCopy(url)}>
                                  {copiedId === url.id ? <Check size={14} /> : <Clipboard size={14} />}
                                </button>
                              </div>
                            </td>
                            <td className="long-url-cell" title={url.long_url}>{url.long_url}</td>
                            <td><span className="click-count">{url.clicks.toLocaleString()}</span></td>
                            <td className="date-cell">{formatDate(url.created_at)}</td>
                            <td className="date-cell">{formatDate(url.expires_at)}</td>
                            <td>
                              <div className="row-actions">
                                <button className="row-action" type="button" aria-label="View analytics" title="View analytics" onClick={() => setSelectedUrl(url)}>
                                  <TrendingUp size={16} />
                                </button>
                                <button
                                  className="row-action delete-action"
                                  type="button"
                                  aria-label="Delete link"
                                  title="Delete link"
                                  disabled={deletingId === url.id}
                                  onClick={() => {
                                    if (window.confirm(`Move ${url.short_code} to the trash?`)) void removeUrl(url.id);
                                  }}
                                >
                                  {deletingId === url.id ? <LoaderCircle className="spin" size={16} /> : <Trash2 size={16} />}
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="table-footer">
                    <span>Showing <strong>{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)}</strong> of <strong>{total}</strong> links</span>
                    <div className="pagination">
                      <button type="button" disabled={page <= 1 || loading} onClick={() => void fetchUrls(page - 1)} aria-label="Previous page"><ArrowLeft size={15} /> <span>Previous</span></button>
                      <span className="page-indicator">{page} <span>/</span> {lastPage}</span>
                      <button type="button" disabled={page >= lastPage || loading} onClick={() => void fetchUrls(page + 1)} aria-label="Next page"><span>Next</span> <ArrowRight size={15} /></button>
                    </div>
                  </div>
                </>
              )}
            </div>
            <footer className="page-footer"><span>© 2025 Shortly</span><span>Made for links that go places <span className="footer-heart">♥</span></span></footer>
          </section>
        </div>
      </main>
      <UrlStatsModal url={selectedUrl} onClose={() => setSelectedUrl(null)} />
      <ToastViewport />
    </div>
  );
}

interface SortableHeaderProps {
  label: string;
  sortKey: SortKey;
  activeKey: SortKey;
  direction: SortDirection;
  onSort: (key: SortKey) => void;
}

function SortableHeader({ label, sortKey, activeKey, direction, onSort }: SortableHeaderProps) {
  const active = sortKey === activeKey;
  return (
    <th aria-sort={active ? (direction === "asc" ? "ascending" : "descending") : "none"}>
      <button className={`sort-button ${active ? "sort-active" : ""}`} onClick={() => onSort(sortKey)} type="button">
        {label}
        {active ? direction === "asc" ? <ArrowUp size={13} /> : <ArrowDown size={13} /> : <ArrowDownUp className="sort-idle" size={13} />}
      </button>
    </th>
  );
}

export default App;
