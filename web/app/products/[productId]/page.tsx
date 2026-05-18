import Link from "next/link";
import { notFound } from "next/navigation";
import { readProductCreatives } from "../../lib/output-reader";

// The aspect ratio display order — rendered side by side for visual comparison.
const RATIO_ORDER = ["1:1", "9:16", "16:9"];

// Width percentages for each ratio in the preview grid.
// 1:1 is square, 9:16 is tall, 16:9 is wide — scaled proportionally for display.
const RATIO_WIDTHS: Record<string, string> = {
  "1:1":  "30%",
  "9:16": "20%",
  "16:9": "45%",
};

interface PageProps {
  params: Promise<{ productId: string }>;
}

export default async function ProductPage({ params }: PageProps) {
  const { productId } = await params;
  const creatives = readProductCreatives(productId);

  if (!creatives) notFound();

  const { manifest, ratios } = creatives;

  // Sort ratios into display order
  const sortedRatios = [...ratios].sort(
    (a, b) => RATIO_ORDER.indexOf(a.ratio) - RATIO_ORDER.indexOf(b.ratio)
  );

  return (
    <div>
      {/* Breadcrumb */}
      <div style={{ marginBottom: 20, fontSize: 13, color: "var(--text-muted)" }}>
        <Link href="/">Run Report</Link>
        <span style={{ margin: "0 8px" }}>›</span>
        <span style={{ color: "var(--text)" }}>{manifest.productName}</span>
      </div>

      {/* Product metadata */}
      <h1 style={{ fontSize: 22, marginBottom: 6 }}>{manifest.productName}</h1>
      <p style={{ color: "var(--text-muted)", marginBottom: 24, fontSize: 13 }}>
        {manifest.locale} · {manifest.region} · via {manifest.generator} ·{" "}
        {new Date(manifest.generatedAt).toLocaleString()}
      </p>

      {/* Campaign message */}
      <div style={{
        background:   "var(--surface)",
        border:       "1px solid var(--border)",
        borderRadius: "var(--radius)",
        padding:      "14px 16px",
        marginBottom: 32,
      }}>
        <span style={{ color: "var(--text-muted)", fontSize: 12, textTransform: "uppercase", letterSpacing: "0.06em" }}>
          Campaign Message
        </span>
        <p style={{ marginTop: 6, fontSize: 16, fontStyle: "italic" }}>
          "{manifest.message}"
        </p>
      </div>

      {/* Creative previews */}
      {sortedRatios.length === 0 ? (
        <p style={{ color: "var(--text-muted)" }}>No creatives found for this product.</p>
      ) : (
        <div>
          <h2 style={{ fontSize: 14, color: "var(--text-muted)", fontWeight: 500, marginBottom: 16, textTransform: "uppercase", letterSpacing: "0.06em" }}>
            Creatives ({sortedRatios.length} variants)
          </h2>
          <div style={{
            display:    "flex",
            gap:        16,
            alignItems: "flex-start",
            flexWrap:   "wrap",
          }}>
            {sortedRatios.map(({ ratio, relativePath }) => (
              <CreativeCard
                key={ratio}
                ratio={ratio}
                src={`/api/image?path=${encodeURIComponent(relativePath)}`}
                width={RATIO_WIDTHS[ratio] ?? "30%"}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function CreativeCard({ ratio, src, width }: { ratio: string; src: string; width: string }) {
  return (
    <div style={{
      width,
      minWidth: 160,
      background:   "var(--surface)",
      border:       "1px solid var(--border)",
      borderRadius: "var(--radius)",
      overflow:     "hidden",
    }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={`${ratio} creative`}
        style={{ display: "block", width: "100%", height: "auto" }}
      />
      <div style={{
        padding:     "10px 12px",
        display:     "flex",
        alignItems:  "center",
        justifyContent: "space-between",
      }}>
        <span style={{ fontWeight: 600, fontSize: 13 }}>{ratio}</span>
        <a
          href={src}
          download={`creative-${ratio.replace(":", "x")}.jpg`}
          style={{ fontSize: 12, color: "var(--text-muted)" }}
        >
          Download
        </a>
      </div>
    </div>
  );
}
