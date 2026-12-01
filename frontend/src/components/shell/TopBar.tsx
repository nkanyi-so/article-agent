import Link from "next/link";
import { BackendStatus } from "./BackendStatus";
import { ThemeToggle } from "./ThemeToggle";

interface TopBarProps {
  runId?: string | null;
}

export function TopBar({ runId }: TopBarProps) {
  return (
    <header
      className="topbar"
      style={{
        height: 56,
        padding: "0 20px",
        borderBottom: "1px solid var(--border)",
        background: "var(--bgSub)",
        display: "flex",
        alignItems: "center",
        gap: 16,
        flexShrink: 0,
        zIndex: 10,
        position: "sticky",
        top: 0,
      }}
    >
      {/* Brand — links home */}
      <Link
        href="/"
        className="tap-44"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          textDecoration: "none",
        }}
      >
        {/* The mark: the whole tile from app/icon.svg, drawn inline so it keeps its own
            colours in both themes. Named "A", as the letter tile it replaces was. */}
        <span className="brand-mark">
          <svg viewBox="0 0 64 64" role="img" aria-label="A">
            <rect width="64" height="64" rx="16" fill="#14161b" />
            <g transform="translate(5.6 5.6) scale(1.1)">
              <path
                d="M13 37L24.0 10L35 37"
                stroke="#ededf0"
                strokeWidth="4.2"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M17.5 28.0 q1.62 -3.80 3.25 0 q1.62 3.80 3.25 0 q1.62 -3.80 3.25 0 q1.62 3.80 3.25 0"
                stroke="#ffb454"
                strokeWidth="3.2"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          </svg>
        </span>
        <div style={{ display: "flex", flexDirection: "column", lineHeight: 1.1 }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: "var(--text)", whiteSpace: "nowrap" }}>
            Article Agent
          </span>
          <span
            className="topbar-tagline"
            style={{
              whiteSpace: "nowrap",
              fontSize: 10,
              fontWeight: 600,
              fontFamily: "var(--font-mono), monospace",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "var(--text3)",
            }}
          >
            Checked against the transcript
          </span>
        </div>
      </Link>

      <div style={{ flex: 1 }} />

      {/* Run ID badge — only on run pages */}
      {runId && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            padding: "4px 10px",
            borderRadius: 8,
            border: "1px solid var(--border)",
            background: "var(--surface)",
          }}
        >
          <span
            style={{
              fontSize: 11,
              color: "var(--text3)",
              fontFamily: "var(--font-mono), monospace",
            }}
          >
            run
          </span>
          <span
            style={{
              fontSize: 11,
              fontWeight: 600,
              color: "var(--text2)",
              fontFamily: "var(--font-mono), monospace",
            }}
          >
            {runId.slice(0, 8)}
          </span>
        </div>
      )}

      <BackendStatus />

      <ThemeToggle />
    </header>
  );
}
