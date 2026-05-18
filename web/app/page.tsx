import Link from "next/link";
import { readRunReport, listProducts } from "./lib/output-reader";

// All data reading happens server-side — no client JavaScript required for this page.
export default function HomePage() {
  const report   = readRunReport();
  const products = listProducts();

  if (!report && products.length === 0) {
    return (
      <div style={{ textAlign: "center", paddingTop: 80, color: "var(--text-muted)" }}>
        <h1 style={{ fontSize: 20, marginBottom: 12, color: "var(--text)" }}>
          No pipeline runs yet
        </h1>
        <p style={{ marginBottom: 8 }}>Run the pipeline to generate creatives:</p>
        <pre style={{
          display: "inline-block",
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius)",
          padding: "10px 16px",
          color: "var(--text)",
        }}>
          npx ts-node src/index.ts run --brief input/Campaign.yaml
        </pre>
      </div>
    );
  }

  return (
    <div>
      <h1 style={{ fontSize: 22, marginBottom: 24 }}>Run Report</h1>

      {/* Run summary stats */}
      {report && (
        <div style={{ marginBottom: 32 }}>
          <div style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
            gap: 12,
            marginBottom: 20,
          }}>
            <StatCard label="Products" value={String(report.productsProcessed.length)} />
            <StatCard label="Generated" value={String(report.assetsGenerated)} />
            <StatCard label="Reused" value={String(report.assetsReused)} />
            <StatCard
              label="Failed"
              value={String(report.assetsFailed.length)}
              highlight={report.assetsFailed.length > 0 ? "warning" : undefined}
            />
            <StatCard label="Duration" value={`${report.durationSeconds}s`} />
          </div>

          <div style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius)",
            padding: "14px 16px",
          }}>
            <Row label="Brief"      value={report.briefPath} mono />
            <Row label="Output"     value={report.outputDir} mono />
            <Row label="Completed"  value={new Date(report.completedAt).toLocaleString()} />
          </div>

          {report.complianceWarnings.length > 0 && (
            <div style={{
              marginTop: 12,
              background: "#2a1f00",
              border: "1px solid #5a3e00",
              borderRadius: "var(--radius)",
              padding: "12px 16px",
            }}>
              <p style={{ color: "var(--warning)", fontWeight: 600, marginBottom: 6 }}>
                Brand Compliance Warnings ({report.complianceWarnings.length})
              </p>
              {report.complianceWarnings.map((w, i) => (
                <p key={i} style={{ color: "var(--text-muted)", fontSize: 12 }}>• {w}</p>
              ))}
            </div>
          )}

          {report.assetsFailed.length > 0 && (
            <div style={{
              marginTop: 12,
              background: "#1f0a0a",
              border: "1px solid #5a1a1a",
              borderRadius: "var(--radius)",
              padding: "12px 16px",
            }}>
              <p style={{ color: "#f87171", fontWeight: 600, marginBottom: 6 }}>
                Failed Assets ({report.assetsFailed.length})
              </p>
              {report.assetsFailed.map((f, i) => (
                <p key={i} style={{ color: "var(--text-muted)", fontSize: 12 }}>• {f}</p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Product list */}
      {products.length > 0 && (
        <div>
          <h2 style={{ fontSize: 16, marginBottom: 14, color: "var(--text-muted)", fontWeight: 500 }}>
            PRODUCTS ({products.length})
          </h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {products.map((productId) => (
              <Link key={productId} href={`/products/${productId}`} style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius)",
                padding: "14px 16px",
                color: "var(--text)",
                transition: "border-color 0.15s",
              }}>
                <span style={{ fontWeight: 500 }}>{productId}</span>
                <span style={{ color: "var(--text-muted)", fontSize: 12 }}>View creatives →</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, highlight }: {
  label:      string;
  value:      string;
  highlight?: "warning" | "success";
}) {
  const color =
    highlight === "warning" ? "var(--warning)" :
    highlight === "success" ? "var(--success)"  :
    "var(--text)";

  return (
    <div style={{
      background:   "var(--surface)",
      border:       "1px solid var(--border)",
      borderRadius: "var(--radius)",
      padding:      "14px 16px",
    }}>
      <div style={{ color: "var(--text-muted)", fontSize: 11, marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.06em" }}>
        {label}
      </div>
      <div style={{ fontSize: 24, fontWeight: 700, color }}>{value}</div>
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div style={{ display: "flex", gap: 12, marginBottom: 6, fontSize: 13 }}>
      <span style={{ color: "var(--text-muted)", minWidth: 80 }}>{label}</span>
      <span style={{ color: "var(--text)", fontFamily: mono ? "monospace" : undefined, wordBreak: "break-all" }}>
        {value}
      </span>
    </div>
  );
}
