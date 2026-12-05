import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Share2,
  ChevronDown,
  Key,
  Check,
  Settings,
  Plus,
  Copy,
  Calendar,
  BookOpen,
  RefreshCw,
  Activity,
  PlayCircle,
  Sparkles,
  FileJson,
} from "lucide-react";
import type { EventsTabType } from "../_types/events.types";
import { formatWindowLabel } from "../_utils/window-label";

interface EventsWorkspaceHeaderProps {
  pixelId: string;
  copiedDatasetId: boolean;
  onCopyDatasetId: () => void;
  datePreset: "today" | "7d" | "28d" | "month" | "year";
  setDatePreset: (p: "today" | "7d" | "28d" | "month" | "year") => void;
  datePresetLabel: string;
  isDateMenuOpen: boolean;
  setIsDateMenuOpen: (val: boolean | ((prev: boolean) => boolean)) => void;
  setChartPeriod: (p: "today" | "7d" | "28d" | "month" | "year") => void;
  onOpenGuide: () => void;
  syncStatus: "synchronizing" | "up_to_date" | "stale" | "failed" | "permission_required" | "unavailable";
  isSyncing: boolean;
  loading: boolean;
  lastSyncedAt: Date | null;
  nowMs: number;
  onManualSync: () => void;
  onOpenConnectModal: () => void;
  activeTab: EventsTabType;
  isTelemetryTab: boolean;
  onTabChange: (tab: EventsTabType) => void;
  /** Number of real problems found on the Diagnostics tab. */
  diagnosticsCount: number;
  hasCapiToken: boolean;
  settingsLoaded: boolean;
}

export function EventsWorkspaceHeader({
  pixelId,
  copiedDatasetId,
  onCopyDatasetId,
  datePreset,
  setDatePreset,
  datePresetLabel,
  isDateMenuOpen,
  setIsDateMenuOpen,
  setChartPeriod,
  onOpenGuide,
  syncStatus,
  isSyncing,
  loading,
  lastSyncedAt,
  nowMs,
  onManualSync,
  onOpenConnectModal,
  activeTab,
  isTelemetryTab,
  onTabChange,
  diagnosticsCount,
  hasCapiToken,
  settingsLoaded,
}: EventsWorkspaceHeaderProps) {
  // Dates come from the clock, so build them after mount instead of during
  // render. The base labels keep SSR output stable.
  const [windowLabels, setWindowLabels] = useState<Record<"today" | "7d" | "28d" | "month" | "year", string>>(
    () => ({
      today: "Today (Hourly)",
      "7d": "Last 7 Days",
      "28d": "Last 28 Days",
      month: "This Month",
      year: "This Year",
    })
  );

  useEffect(() => {
    const now = new Date(nowMs > 0 ? nowMs : Date.now());
    setWindowLabels({
      today: formatWindowLabel("today", now),
      "7d": formatWindowLabel("7d", now),
      "28d": formatWindowLabel("28d", now),
      month: formatWindowLabel("month", now),
      year: formatWindowLabel("year", now),
    });
  }, [nowMs]);

  const connection = !settingsLoaded
    ? { label: "Checking…", tone: "bg-slate-50 text-slate-500 border-slate-200", dot: "bg-slate-300" }
    : !pixelId
      ? { label: "Not set up", tone: "bg-rose-50 text-rose-700 border-rose-200", dot: "bg-rose-500" }
      : hasCapiToken
        ? { label: "Browser + server", tone: "bg-emerald-50 text-emerald-700 border-emerald-200", dot: "bg-emerald-500" }
        : { label: "Browser only", tone: "bg-amber-50 text-amber-800 border-amber-200", dot: "bg-amber-500" };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        {/* Left: the dataset this page reports on */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-10 w-10 rounded-xl bg-slate-100 border border-slate-200/80 flex items-center justify-center shrink-0">
            <Share2 className="h-5 w-5 text-slate-700" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-bold text-base sm:text-lg text-slate-900 tracking-tight">Events Manager</h1>
              <span
                className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${connection.tone}`}
                title="Browser = Meta Pixel on your site. Server = Conversions API."
              >
                <span className={`h-1.5 w-1.5 rounded-full ${connection.dot}`} />
                {connection.label}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-0.5">
              <span>Dataset</span>
              {pixelId ? (
                <>
                  <span className="font-mono text-slate-700">{pixelId}</span>
                  <button
                    type="button"
                    onClick={onCopyDatasetId}
                    className="p-0.5 text-slate-400 hover:text-slate-700 rounded transition cursor-pointer"
                    title="Copy Dataset ID"
                    aria-label="Copy Dataset ID"
                  >
                    {copiedDatasetId ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                  </button>
                </>
              ) : (
                <span className="text-slate-700">{settingsLoaded ? "not set" : "…"}</span>
              )}
              <span className="text-slate-300">·</span>
              <Link
                href="/admin/meta/settings?section=dataset"
                className="inline-flex items-center gap-1 text-[#1877F2] hover:text-blue-800 font-medium"
              >
                <Settings className="h-3 w-3" />
                Manage in Settings
              </Link>
            </div>
          </div>
        </div>

        {/* Right: date range, guide, sync status and connect */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 xl:flex-nowrap">
          {/* Date Range Selector Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsDateMenuOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 shadow-2xs transition cursor-pointer"
            >
              <Calendar className="h-3.5 w-3.5 text-slate-500" />
              <span>{datePresetLabel}</span>
              <ChevronDown className="h-3 w-3 text-slate-400" />
            </button>

            {isDateMenuOpen && (
              <div className="absolute right-0 top-11 z-50 bg-white border border-slate-200 rounded-xl shadow-xl py-1.5 w-56 text-xs">
                {(
                  [
                    { key: "today", label: windowLabels.today },
                    { key: "7d", label: windowLabels["7d"] },
                    { key: "28d", label: windowLabels["28d"] },
                    { key: "month", label: windowLabels.month },
                    { key: "year", label: windowLabels.year },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setDatePreset(item.key);
                      setChartPeriod(item.key);
                      setIsDateMenuOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2 hover:bg-slate-50 transition flex items-center justify-between cursor-pointer ${
                      datePreset === item.key ? "font-bold text-blue-600 bg-blue-50/50" : "text-slate-700"
                    }`}
                  >
                    <span>{item.label}</span>
                    {datePreset === item.key && <Check className="h-3 w-3 text-blue-600" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Meta Asset Locator Guide */}
          <button
            type="button"
            onClick={onOpenGuide}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-blue-200 bg-blue-50/80 hover:bg-blue-100 text-blue-800 text-xs font-semibold transition cursor-pointer shadow-2xs"
            title="Where to find all IDs and tokens in Facebook Business Manager"
          >
            <BookOpen className="h-3.5 w-3.5 text-blue-600" />
            <span className="hidden sm:inline">Asset Guide</span>
          </button>

          {/* Server-Side Auto-Sync Status & Manual Trigger */}
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs shadow-2xs">
            {syncStatus === "synchronizing" || isSyncing ? (
              <>
                <RefreshCw className="h-3.5 w-3.5 text-blue-600 animate-spin" />
                <span className="font-semibold text-blue-700">Syncing...</span>
              </>
            ) : syncStatus === "up_to_date" ? (
              <>
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                <span className="font-semibold text-slate-800">Up to date</span>
                {lastSyncedAt && (
                  <span className="text-[10px] text-slate-400 hidden md:inline">
                    · {nowMs > 0 ? Math.max(0, Math.round((nowMs - lastSyncedAt.getTime()) / 60000)) : 0}m ago
                  </span>
                )}
              </>
            ) : syncStatus === "stale" ? (
              <>
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                <span className="font-semibold text-amber-700">Out of date</span>
              </>
            ) : syncStatus === "permission_required" ? (
              <>
                <span className="h-2 w-2 rounded-full bg-purple-500" />
                <span className="font-semibold text-purple-700">Permission needed</span>
              </>
            ) : syncStatus === "unavailable" || loading ? (
              <>
                <span className="h-2 w-2 rounded-full bg-slate-300 animate-pulse" />
                <span className="font-semibold text-slate-500">Checking sync…</span>
              </>
            ) : (
              <>
                <span className="h-2 w-2 rounded-full bg-rose-500" />
                <span className="font-semibold text-rose-700">Sync error</span>
              </>
            )}

            <button
              type="button"
              onClick={onManualSync}
              disabled={isSyncing}
              className="p-1 hover:bg-slate-100 rounded text-slate-500 hover:text-slate-800 transition cursor-pointer ml-1"
              title="Fetch the latest figures from Meta now"
              aria-label="Fetch the latest figures from Meta now"
            >
              <RefreshCw className={`h-3 w-3 ${isSyncing ? "animate-spin text-blue-600" : ""}`} />
            </button>
          </div>

          {/* Connect a data source */}
          <button
            type="button"
            onClick={onOpenConnectModal}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#1877F2] hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 text-white" />
            <span>Connect data</span>
          </button>
        </div>
      </div>

      {/* 6 Main Workspace Tabs directly underneath */}
      <div className="flex items-center gap-1 border-t border-slate-100 mt-4 pt-3 overflow-x-auto scrollbar-none text-xs">
        {[
          { id: "telemetry", label: "Overview", icon: Activity },
          { id: "integrations", label: "Conversions API", icon: Share2 },
          { id: "test-events", label: "Test events", icon: PlayCircle },
          {
            id: "diagnostics",
            label: "Diagnostics",
            icon: Sparkles,
            badge: diagnosticsCount > 0 ? diagnosticsCount : null,
          },
          { id: "history", label: "History", icon: FileJson },
          { id: "settings", label: "Settings", icon: Key },
        ].map((tab) => {
          const isActive =
            (tab.id === "telemetry" && isTelemetryTab) ||
            (tab.id === "integrations" && activeTab === "integrations") ||
            (tab.id === "test-events" && activeTab === "test-events") ||
            (tab.id === "diagnostics" && activeTab === "diagnostics") ||
            (tab.id === "history" && (activeTab === "history" || activeTab === "event-logs")) ||
            (tab.id === "settings" && activeTab === "settings");

          const IconComp = tab.icon;

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id as EventsTabType)}
              className={`flex items-center gap-2 pb-2.5 pt-1 px-3 sm:px-4 font-semibold text-xs sm:text-sm border-b-2 transition cursor-pointer shrink-0 ${
                isActive
                  ? "border-blue-600 text-blue-600 font-bold"
                  : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300"
              }`}
            >
              <IconComp className="h-4 w-4" />
              <span>{tab.label}</span>
              {typeof tab.badge === "number" && (
                <span className="h-4 min-w-[16px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center shadow-xs">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
