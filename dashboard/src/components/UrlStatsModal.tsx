import { Dialog, DialogPanel, DialogTitle, Transition, TransitionChild } from "@headlessui/react";
import { BarChart3, CalendarDays, ExternalLink, X } from "lucide-react";
import { useEffect, useState } from "react";
import { getUrlStats } from "../api/client";
import { useUrlStore } from "../store/urlStore";
import type { UrlRecord, UrlStats } from "../types/api";

interface UrlStatsModalProps {
  url: UrlRecord | null;
  onClose: () => void;
}

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});

function readableDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function UrlStatsModal({ url, onClose }: UrlStatsModalProps) {
  const [stats, setStats] = useState<UrlStats | null>(null);
  const [loading, setLoading] = useState(false);
  const addToast = useUrlStore((state) => state.addToast);

  useEffect(() => {
    if (!url) {
      setStats(null);
      return;
    }
    let active = true;
    setLoading(true);
    getUrlStats(url.id)
      .then(({ data }) => {
        if (active) setStats(data);
      })
      .catch((error: unknown) => {
        const message =
          typeof error === "object" &&
          error !== null &&
          "message" in error &&
          typeof error.message === "string"
            ? error.message
            : "Unable to load link analytics.";
        if (active) addToast(`Could not load analytics: ${message}`, "error");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [url, addToast]);

  const chartData = stats?.clicks_by_day ?? [];
  const maxClicks = Math.max(1, ...chartData.map((item) => item.clicks));

  return (
    <Transition appear show={url !== null} as="div">
      <Dialog as="div" className="modal-root" onClose={onClose}>
        <TransitionChild
          as="div"
          enter="ease-out duration-200"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-150"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="modal-backdrop" />
        </TransitionChild>
        <div className="modal-positioner">
          <TransitionChild
            as="div"
            enter="ease-out duration-200"
            enterFrom="opacity-0 translate-y-3 sm:scale-95"
            enterTo="opacity-100 translate-y-0 sm:scale-100"
            leave="ease-in duration-150"
            leaveFrom="opacity-100 translate-y-0 sm:scale-100"
            leaveTo="opacity-0 translate-y-3 sm:scale-95"
          >
            <DialogPanel className="stats-modal">
              <div className="modal-heading">
                <div>
                  <div className="eyebrow"><BarChart3 size={14} /> LINK ANALYTICS</div>
                  <DialogTitle className="modal-title">Performance overview</DialogTitle>
                </div>
                <button className="icon-button" onClick={onClose} aria-label="Close analytics">
                  <X size={19} />
                </button>
              </div>
              {url && (
                <a className="modal-url" href={url.short_url} rel="noreferrer" target="_blank">
                  <span>{url.short_url}</span><ExternalLink size={15} />
                </a>
              )}
              {loading ? (
                <div className="modal-loading"><span className="spinner" /> Loading analytics…</div>
              ) : stats ? (
                <>
                  <div className="stats-summary">
                    <div className="summary-card">
                      <span className="summary-label">Total clicks</span>
                      <strong>{stats.clicks.toLocaleString()}</strong>
                      <span className="summary-footnote">All time</span>
                    </div>
                    <div className="summary-card">
                      <span className="summary-label">Created</span>
                      <strong className="created-at"><CalendarDays size={17} /> {readableDate(stats.created_at)}</strong>
                      <span className="summary-footnote">Link creation time</span>
                    </div>
                  </div>
                  <section className="chart-section">
                    <div className="chart-title-row">
                      <div>
                        <h3>Clicks by day</h3>
                        <p>Your link activity over the last 7 days</p>
                      </div>
                      <span className="chart-period">LAST 7 DAYS</span>
                    </div>
                    <div className="bar-chart">
                      {chartData.map((item) => (
                        <div className="bar-column" key={item.date}>
                          <span className="bar-value">{item.clicks || ""}</span>
                          <div className="bar-track">
                            <div
                              className={`bar-fill ${item.clicks ? "" : "bar-empty"}`}
                              style={{ height: `${Math.max(4, (item.clicks / maxClicks) * 100)}%` }}
                            />
                          </div>
                          <span className="bar-date">{dateFormatter.format(new Date(`${item.date}T12:00:00`))}</span>
                        </div>
                      ))}
                    </div>
                  </section>
                </>
              ) : (
                <div className="modal-loading">Analytics aren’t available right now.</div>
              )}
            </DialogPanel>
          </TransitionChild>
        </div>
      </Dialog>
    </Transition>
  );
}
