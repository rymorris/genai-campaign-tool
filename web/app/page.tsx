import Link from "next/link";
import { listAllRuns, RunSummary } from "./lib/output-reader";

export default function HomePage() {
  const runs = listAllRuns();

  if (runs.length === 0) {
    return (
      <div style={{ textAlign: "center", paddingTop: 80, color: "var(--text-muted)" }}>
        <h1 style={{ fontSize: 20, marginBottom: 12, color: "var(--text)" }}>
          No pipeline runs yet
        </h1>
        <p style={{ marginBottom: 8 }}>Run the pipeline to generate creatives:</p>
        <pre style={{
          display:      "inline-block",
          background:   "var(--surface)",
          border:       "1px solid var(--border)",
          borderRadius: "var(--radius)",
          padding:      "10px 16px",
          color:        "var(--text)",
        }}>
          npx ts-node src/index.ts run --brief input/Campaign.yaml
        </pre>
      </div>
    );
  }

  return (
    <div>
      <h1 style={{ fontSize: 22, marginBottom: 24 }}>Pipeline Runs</h1>
      <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
        {runs.map((run, i) => (
          <RunCard key={run.runId} run={run} isLatest={i === 0} />
        ))}
      </div>
    </div>
  );
}

function formatRunId(runId: string): string {
  // "2026-05-17T14-30-00" → "2026-05-17T14:30:00" → locale date string
  const iso = runId.replace(/T(\d{2})-(\d{2})-(\d{2})$/, "T$1:$2:$3");
  return new Date(iso).toLocaleString(undefined, {
    year:   "numeric",
    month:  "short",
    day:    "numeric",
    hour:   "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function RunCard({ run, isLatest }: { run: RunSummary; isLatest: boolean }) {
  const { runId, report, products } = run;
  const hasFailed   = report.assetsFailed.length > 0;
  const hasWarnings = report.complianceWarnings.length > 0;

  return (
    <div style={{
      border:       `1px solid ${isLatest ? "var(--text-muted)" : "var(--border)"}`,
      borderRadius: "var(--radius)",
      overflow:     "hidden",
    }}>
      {/* Run header */}
      <div style={{
        display:        "flex",
        alignItems:     "center",
        justifyContent: "space-between",
        padding:        "12px 16px",
        background:     "var(--surface)",
        borderBottom:   "1px solid var(--border)",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontWeight: 600, fontSize: 14 }}>{formatRunId(runId)}</span>
          {isLatest && (
            <span style={{
              fontSize:      11,
              fontWeight:    600,
              padding:       "2px 7px",
              borderRadius:  4,
              background:    "var(--text-muted)",
              color:         "var(--bg)",
              textTransform: "uppercase",
              letterSpacing: "0.05em",
            }}>
              Latest
            </span>
          )}
        </div>
        <span style={{ fontSize: 12, color: "var(--text-muted)", fontFamily: "monospace" }}>
          {runId}
        </span>
      </div>

      <div style={{ padding: "14px 16px" }}>
        {/* Stats row */}
        <div style={{
          display:             "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))",
          gap:                 10,
          marginBottom:        16,
        }}>
          <MiniStat label="Products"  value={String(report.productsProcessed.length)} />
          <MiniStat label="Generated" value={String(report.assetsGenerated)} />
          <MiniStat label="Reused"    value={String(report.assetsReused)} />
          <MiniStat
            label="Failed"
            value={String(report.assetsFailed.length)}
            color={hasFailed ? "var(--warning)" : undefined}
          />
          <MiniStat label="Duration"  value={`${report.durationSeconds}s`} />
        </div>

        {/* Brief path */}
        <p style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: products.length ? 14 : 0 }}>
          Brief:{" "}
          <span style={{ fontFamily: "monospace", color: "var(--text)" }}>{report.briefPath}</span>
        </p>

        {/* Compliance warnings — collapsed by default */}
        {hasWarnings && (
          <details style={{
            marginTop:    10,
            marginBottom: 14,
            background:   "#2a1f00",
            border:       "1px solid #5a3e00",
            borderRadius: "var(--radius)",
            padding:      "10px 14px",
          }}>
            <summary style={{ color: "var(--warning)", fontWeight: 600, fontSize: 12, cursor: "pointer" }}>
              {report.complianceWarnings.length} brand compliance warning{report.complianceWarnings.length > 1 ? "s" : ""}
            </summary>
            <div style={{ marginTop: 6 }}>
              {report.complianceWarnings.map((w, i) => (
                <p key={i} style={{ color: "var(--text-muted)", fontSize: 12 }}>• {w}</p>
              ))}
            </div>
          </details>
        )}

        {/* Failed assets */}
        {hasFailed && (
          <div style={{
            marginTop:    10,
            marginBottom: 14,
            background:   "#1f0a0a",
            border:       "1px solid #5a1a1a",
            borderRadius: "var(--radius)",
            padding:      "10px 14px",
          }}>
            <p style={{ color: "#f87171", fontWeight: 600, fontSize: 12, marginBottom: 4 }}>
              {report.assetsFailed.length} failed asset{report.assetsFailed.length > 1 ? "s" : ""}
            </p>
            {report.assetsFailed.map((f, i) => (
              <p key={i} style={{ color: "var(--text-muted)", fontSize: 12 }}>• {f}</p>
            ))}
          </div>
        )}

        {/* Product links */}
        {products.length > 0 && (
          <div>
            <p style={{
              fontSize:      11,
              color:         "var(--text-muted)",
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              marginBottom:  8,
            }}>
              Products ({products.length})
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {products.map((productId) => (
                <Link
                  key={productId}
                  href={`/products/${productId}?run=${encodeURIComponent(runId)}`}
                  style={{
                    display:      "inline-block",
                    padding:      "6px 12px",
                    background:   "var(--surface)",
                    border:       "1px solid var(--border)",
                    borderRadius: "var(--radius)",
                    fontSize:     13,
                    color:        "var(--text)",
                  }}
                >
                  {productId} →
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function MiniStat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div style={{
      background:   "var(--surface)",
      border:       "1px solid var(--border)",
      borderRadius: "var(--radius)",
      padding:      "10px 12px",
    }}>
      <div style={{ fontSize: 10, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 3 }}>
        {label}
      </div>
      <div style={{ fontSize: 20, fontWeight: 700, color: color ?? "var(--text)" }}>{value}</div>
    </div>
  );
}
